import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db/prisma.js';
import { mockPrisma, restaurarPrisma } from './helpers/mockPrisma.js';
import { prepararAdmins, enviar, logar, codigoTotp, SENHA } from './helpers/painel.js';
import { verificarSenha } from '../src/utils/senha.js';
import { hmac } from '../src/utils/hash.js';

const app = createApp();
let admins;
let auditoria;
let emails;
let logs;

beforeEach(async () => {
  ({ admins, auditoria } = await prepararAdmins());
  emails = [];
  logs = [];
  mock.method(console, 'info', (...args) => {
    const texto = args.join(' ');
    if (texto.includes('[e-mail de desenvolvimento]')) emails.push(texto);
    else logs.push(texto);
  });
  mock.method(console, 'error', (...args) => logs.push(args.join(' ')));
  mock.method(console, 'warn', (...args) => logs.push(args.join(' ')));
  mockPrisma(prisma.admin, 'findUnique', async ({ where }) => {
    if (where.conviteHash) return admins.find((a) => a.conviteHash === where.conviteHash) ?? null;
    return admins.find((a) => (where.id ? a.id === where.id : a.email === where.email)) ?? null;
  });

  mockPrisma(prisma.admin, 'updateMany', async ({ where, data }) => {
    if (!where.conviteHash) return { count: 1 };
    const conta = admins.find(
      (a) =>
        a.id === where.id &&
        a.conviteHash === where.conviteHash &&
        a.ativo &&
        a.conviteAte > where.conviteAte.gt,
    );
    if (!conta) return { count: 0 };
    Object.assign(conta, data);
    return { count: 1 };
  });
});

afterEach(() => {
  restaurarPrisma();
  mock.restoreAll();
});

const linkDoEmail = () => {
  const link = emails.at(-1)?.match(/https?:\/\/\S+\/painel\/convite\?t=([\w-]+)/);
  assert.ok(link, 'o e-mail deveria trazer o link do convite');
  return link[1];
};

async function convidar(dados = {}) {
  const agente = await logar(app, 'admin@teste.test');
  const res = await enviar(agente, '/painel/pessoas', {
    nome: 'Nova Pessoa',
    email: 'nova@teste.test',
    papel: 'EDITOR',
    ...dados,
  });
  const nova = admins.find((a) => a.email === 'nova@teste.test');
  if (nova) nova._count = { logs: 0, locaisCriados: 0, locaisAtualizados: 0 };
  return { agente, res, nova };
}

test('cadastrar envia o convite por e-mail e guarda só o hash do link', async () => {
  const { res, nova } = await convidar();

  assert.equal(res.status, 302);
  assert.equal(res.headers.location, `/painel/pessoas/${nova.id}`);
  assert.equal(emails.length, 1);
  assert.match(emails[0], /Para: nova@teste\.test/);
  assert.match(emails[0], /Assunto: Convite para o painel do Mapa SerQueer/);
  assert.match(emails[0], /vale por 48 horas/);

  const token = linkDoEmail();
  assert.equal(nova.conviteHash, hmac(`convite:${token}`));
  assert.ok(!JSON.stringify(nova).includes(token), 'o token não fica no banco');
  const horas = (nova.conviteAte - Date.now()) / (60 * 60 * 1000);
  assert.ok(horas > 47 && horas <= 48, 'o convite vale por 48 h');
  assert.equal(nova.precisaTrocarSenha, true);
  assert.equal(await verificarSenha(SENHA, nova.senhaHash), false);

  const log = auditoria.find((l) => l.acao === 'admin.criar');
  assert.equal(log.detalhes.conviteEnviado, true);
  assert.ok(!JSON.stringify(auditoria).includes(token));
  assert.ok(!logs.join('\n').includes(token), 'o link não vai para o log');
});

test('pelo link a pessoa cria a senha e segue para ativar a verificação em duas etapas', async () => {
  await convidar();
  const token = linkDoEmail();
  const pessoa = request.agent(app);

  const tela = await pessoa.get(`/painel/convite?t=${token}`);
  assert.equal(tela.status, 200);
  assert.match(tela.text, /Crie sua senha/);
  assert.match(tela.text, /value="nova@teste\.test"/);

  const curta = await enviar(pessoa, '/painel/convite', {
    t: token,
    nova: 'curta',
    confirmacao: 'curta',
  });
  assert.equal(curta.status, 400);
  assert.match(curta.text, /Use pelo menos 10 caracteres/);

  for (const semEspecial of ['Senhasemsimbolo', 'Senha com espaco 123']) {
    const res = await enviar(pessoa, '/painel/convite', {
      t: token,
      nova: semEspecial,
      confirmacao: semEspecial,
    });
    assert.equal(res.status, 400);
    assert.match(res.text, /pelo menos um caractere especial/);
  }

  const res = await enviar(pessoa, '/painel/convite', {
    t: token,
    nova: 'Minha senha nova!',
    confirmacao: 'Minha senha nova!',
  });
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/painel/entrar/2fa/ativar');

  const nova = admins.find((a) => a.email === 'nova@teste.test');
  assert.equal(await verificarSenha('Minha senha nova!', nova.senhaHash), true);
  assert.equal(nova.precisaTrocarSenha, false);
  assert.equal(nova.conviteHash, null);
  assert.ok(auditoria.some((l) => l.acao === 'conta.aceitar_convite' && l.entidadeId === nova.id));

  const ativar = await pessoa.get('/painel/entrar/2fa/ativar');
  assert.equal(ativar.status, 200);
});

test('o link só vale uma vez', async () => {
  await convidar();
  const token = linkDoEmail();
  const dados = { t: token, nova: 'Minha senha nova!', confirmacao: 'Minha senha nova!' };
  await enviar(request.agent(app), '/painel/convite', dados);

  const segunda = await enviar(request.agent(app), '/painel/convite', dados);
  assert.equal(segunda.status, 410);
  assert.match(segunda.text, /Link inválido ou vencido/);
  assert.equal((await request(app).get(`/painel/convite?t=${token}`)).status, 410);
});

test('link vencido, inventado ou de conta desativada não abre', async () => {
  await convidar();
  const token = linkDoEmail();
  const nova = admins.find((a) => a.email === 'nova@teste.test');

  nova.conviteAte = new Date(Date.now() - 1000);
  assert.equal((await request(app).get(`/painel/convite?t=${token}`)).status, 410);

  nova.conviteAte = new Date(Date.now() + 60 * 60 * 1000);
  nova.ativo = false;
  assert.equal((await request(app).get(`/painel/convite?t=${token}`)).status, 410);

  for (const t of ['', 'x', 'a'.repeat(43), `${token}a`]) {
    assert.equal((await request(app).get(`/painel/convite?t=${t}`)).status, 410);
  }
});

test('reenviar o convite troca o link: o anterior deixa de funcionar', async () => {
  const { agente, nova } = await convidar();
  const primeiro = linkDoEmail();

  const res = await enviar(agente, `/painel/pessoas/${nova.id}/senha`, {});
  assert.equal(res.status, 302);
  assert.equal(emails.length, 2);
  assert.match(emails[1], /Assunto: Convite para o painel/);
  const segundo = linkDoEmail();
  assert.notEqual(primeiro, segundo);

  assert.equal((await request(app).get(`/painel/convite?t=${primeiro}`)).status, 410);
  assert.equal((await request(app).get(`/painel/convite?t=${segundo}`)).status, 200);
});

test('nova senha por e-mail: a senha antiga para de funcionar na hora', async () => {
  const agente = await logar(app, 'admin@teste.test');
  const editora = admins.find((a) => a.email === 'editor@teste.test');

  const res = await enviar(agente, `/painel/pessoas/${editora.id}/senha`, {});
  assert.equal(res.status, 302);
  assert.match(emails[0], /Assunto: Crie uma nova senha/);
  assert.equal(await verificarSenha(SENHA, editora.senhaHash), false);

  const login = await enviar(request.agent(app), '/painel/entrar', {
    email: 'editor@teste.test',
    senha: SENHA,
  });
  assert.equal(login.status, 401);

  const token = linkDoEmail();
  const pessoa = request.agent(app);
  const aceite = await enviar(pessoa, '/painel/convite', {
    t: token,
    nova: 'Outra senha boa!',
    confirmacao: 'Outra senha boa!',
  });
  assert.equal(aceite.status, 302);
  assert.equal(
    aceite.headers.location,
    '/painel/entrar/2fa',
    'quem já tem a 2FA só confirma o código',
  );
  const codigo = await enviar(pessoa, '/painel/entrar/2fa', { codigo: codigoTotp() });
  assert.equal(codigo.status, 302);
  const painel = await pessoa.get('/painel/conta');
  assert.equal(painel.status, 200, logs.join('\n'));
});

test('se o e-mail falhar, o link aparece uma vez para ser repassado', async () => {
  // Sem SMTP nos testes, o e-mail "sai" pelo console.info; fazê-lo falhar simula o SMTP fora do ar.
  mock.method(console, 'info', (...args) => {
    if (args.join(' ').includes('[e-mail de desenvolvimento]')) throw new Error('SMTP fora do ar');
  });
  const { res, nova } = await convidar();

  assert.equal(res.status, 200);
  assert.match(res.text, /O e-mail não foi enviado/);
  const token = res.text.match(/\/painel\/convite\?t=([\w-]+)/)[1];
  assert.equal(nova.conviteHash, hmac(`convite:${token}`));
  assert.match(res.headers['cache-control'], /no-store/);
  assert.equal(auditoria.find((l) => l.acao === 'admin.criar').detalhes.conviteEnviado, false);
});

test('ninguém manda link de nova senha para a própria conta, e editor não manda para ninguém', async () => {
  const admin = await logar(app, 'admin@teste.test');
  assert.equal((await enviar(admin, '/painel/pessoas/1/senha', {})).status, 404);

  const editor = await logar(app, 'editor@teste.test');
  assert.equal((await enviar(editor, '/painel/pessoas/1/senha', {})).status, 403);
  assert.equal(emails.length, 0);
});

test('a lista mostra quem ainda não aceitou o convite', async () => {
  const { agente, nova } = await convidar();
  let lista = await agente.get('/painel/pessoas');
  assert.match(lista.text, /Convite enviado/);

  nova.conviteAte = new Date(Date.now() - 1000);
  lista = await agente.get('/painel/pessoas');
  assert.match(lista.text, /Convite vencido/);

  const pagina = await agente.get(`/painel/pessoas/${nova.id}`);
  assert.match(pagina.text, /Reenviar convite/);
});

test('senha sem maiúscula ou sem minúscula é recusada, e a tela confere ao sair do campo', async () => {
  await convidar();
  const token = linkDoEmail();
  const pessoa = request.agent(app);

  const tela = await pessoa.get(`/painel/convite?t=${token}`);
  assert.match(tela.text, /data-senha-nova="10"/);
  assert.match(tela.text, /data-confirma="campo-nova"/);
  assert.match(tela.text, /\/js\/conferir-senha\.js/);

  for (const [senha, mensagem] of [
    ['sem-maiuscula-aqui', /uma letra maiúscula/],
    ['SEM-MINUSCULA-AQUI', /uma letra minúscula/],
  ]) {
    const res = await enviar(pessoa, '/painel/convite', {
      t: token,
      nova: senha,
      confirmacao: senha,
    });
    assert.equal(res.status, 400);
    assert.match(res.text, mensagem);
  }
});
