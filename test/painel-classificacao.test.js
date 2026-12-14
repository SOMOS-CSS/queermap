import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db/prisma.js';
import { mockPrisma, restaurarPrisma } from './helpers/mockPrisma.js';
import { prepararAdmins, enviar, logar } from './helpers/painel.js';

const app = createApp();
let auditoria;
let categorias;

beforeEach(async () => {
  ({ auditoria } = await prepararAdmins());
  categorias = [
    {
      id: 1,
      nome: 'Ambulatório',
      slug: 'ambulatorio',
      icone: 'trans',
      ordem: 0,
      ativa: true,
    },
    { id: 2, nome: 'ONG', slug: 'ong', icone: 'arco-iris', ordem: 1, ativa: true },
    {
      id: 3,
      nome: 'Saúde Sexual',
      slug: 'saude-sexual',
      icone: 'bissexual',
      ordem: 2,
      ativa: true,
    },
  ];

  mockPrisma(prisma, '$transaction', async (fn) =>
    typeof fn === 'function' ? fn(prisma) : Promise.all(fn),
  );
  mockPrisma(prisma.categoria, 'findMany', async () =>
    [...categorias].sort((a, b) => a.ordem - b.ordem),
  );
  mockPrisma(
    prisma.categoria,
    'findUnique',
    async ({ where }) =>
      categorias.find((c) => (where.id ? c.id === where.id : c.nome === where.nome)) ?? null,
  );
  mockPrisma(prisma.categoria, 'aggregate', async () => ({
    _max: { ordem: Math.max(...categorias.map((c) => c.ordem), -1) },
  }));
  mockPrisma(prisma.categoria, 'create', async ({ data }) => {
    const criada = { id: categorias.length + 1, ...data };
    categorias.push(criada);
    return criada;
  });
  mockPrisma(prisma.categoria, 'update', async ({ where, data }) => {
    const c = categorias.find((item) => item.id === where.id);
    if (c) Object.assign(c, data);
    return c;
  });
  mockPrisma(prisma.categoria, 'updateMany', async ({ where, data }) => {
    const c = categorias.find((item) => item.id === where.id);
    if (c) Object.assign(c, data);
    return { count: c ? 1 : 0 };
  });
});

let coresSalvas;

beforeEach(() => {
  coresSalvas = [{ id: 1, nome: 'Verde-oliva', hex: '6b8e23' }];
  mockPrisma(prisma.corPersonalizada, 'findMany', async () => coresSalvas);
  mockPrisma(
    prisma.corPersonalizada,
    'findUnique',
    async ({ where }) =>
      coresSalvas.find((c) => (where.id ? c.id === where.id : c.hex === where.hex)) ?? null,
  );
  mockPrisma(prisma.corPersonalizada, 'create', async ({ data }) => {
    const salva = { id: coresSalvas.length + 1, ...data };
    coresSalvas.push(salva);
    return salva;
  });
  mockPrisma(prisma.corPersonalizada, 'delete', async ({ where }) => {
    coresSalvas = coresSalvas.filter((c) => c.id !== where.id);
  });
});

afterEach(() => {
  restaurarPrisma();
  mock.restoreAll();
});

test('cria nova categoria calculando ordem automaticamente no final da fila', async () => {
  const admin = await logar(app, 'admin@teste.test');
  const res = await enviar(admin, '/painel/classificacao/categoria', {
    nome: 'Casa de Acolhimento',
    icone: 'progresso',
  });

  assert.equal(res.status, 302);
  const criada = categorias.find((c) => c.slug === 'casa-de-acolhimento');
  assert.ok(criada);
  assert.equal(criada.ordem, 3);
  assert.equal(criada.icone, 'progresso');
  assert.ok(auditoria.some((l) => l.acao === 'categoria.criar' && l.entidadeId === criada.id));
});

test('mover para cima troca posição com categoria anterior e audita', async () => {
  const admin = await logar(app, 'admin@teste.test');
  const res = await enviar(admin, '/painel/classificacao/categoria/2/mover', {
    direcao: 'subir',
  });

  assert.equal(res.status, 302);
  assert.equal(categorias.find((c) => c.id === 2).ordem, 0);
  assert.equal(categorias.find((c) => c.id === 1).ordem, 1);
  assert.ok(auditoria.some((l) => l.acao === 'categoria.reordenar' && l.entidadeId === 2));
});

test('mover para baixo troca posição com categoria seguinte e audita', async () => {
  const admin = await logar(app, 'admin@teste.test');
  const res = await enviar(admin, '/painel/classificacao/categoria/1/mover', {
    direcao: 'descer',
  });

  assert.equal(res.status, 302);
  assert.equal(categorias.find((c) => c.id === 1).ordem, 1);
  assert.equal(categorias.find((c) => c.id === 2).ordem, 0);
  assert.ok(auditoria.some((l) => l.acao === 'categoria.reordenar' && l.entidadeId === 1));
});

test('mover além dos limites mantém ordem inalterada', async () => {
  const admin = await logar(app, 'admin@teste.test');
  const res = await enviar(admin, '/painel/classificacao/categoria/1/mover', {
    direcao: 'subir',
  });

  assert.equal(res.status, 302);
  assert.equal(categorias.find((c) => c.id === 1).ordem, 0);
});

test('reordenar via requisição com array de IDs atualiza ordem completa', async () => {
  const admin = await logar(app, 'admin@teste.test');
  const res = await enviar(admin, '/painel/classificacao/categoria/reordenar', {
    ordem: [3, 1, 2],
  });

  assert.equal(res.status, 302);
  assert.equal(categorias.find((c) => c.id === 3).ordem, 0);
  assert.equal(categorias.find((c) => c.id === 1).ordem, 1);
  assert.equal(categorias.find((c) => c.id === 2).ordem, 2);
  assert.ok(auditoria.some((l) => l.acao === 'categoria.reordenar'));
});

test('reordenar com JSON via drag and drop retorna ok: true', async () => {
  const admin = await logar(app, 'admin@teste.test');
  const res = await admin
    .post('/painel/classificacao/categoria/reordenar')
    .set('Origin', 'http://localhost:3000')
    .set('Accept', 'application/json')
    .send({ ordem: [2, 3, 1] });

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
  assert.equal(categorias.find((c) => c.id === 2).ordem, 0);
  assert.equal(categorias.find((c) => c.id === 3).ordem, 1);
  assert.equal(categorias.find((c) => c.id === 1).ordem, 2);
});

test('reordenar com dados inválidos retorna erro 400 em JSON', async () => {
  const admin = await logar(app, 'admin@teste.test');
  const res = await admin
    .post('/painel/classificacao/categoria/reordenar')
    .set('Origin', 'http://localhost:3000')
    .set('Accept', 'application/json')
    .send({ ordem: 'invalido' });

  assert.equal(res.status, 400);
  assert.match(res.body.erro, /Lista de IDs inválida/);
});

test('editor sem permissão de admin recebe 403 ao tentar reordenar', async () => {
  const editor = await logar(app, 'editor@teste.test');
  const res = await enviar(editor, '/painel/classificacao/categoria/reordenar', {
    ordem: [1, 2, 3],
  });
  assert.equal(res.status, 403);
});

test('ao criar um tipo, aceita cores lisas e bandeiras novas', async () => {
  const admin = await logar(app, 'admin@teste.test');

  for (const [nome, icone] of [
    ['Tipo Turquesa', 'cor-turquesa'],
    ['Tipo Gay', 'gay'],
    ['Tipo Gênero Fluido', 'genero-fluido'],
  ]) {
    const res = await enviar(admin, '/painel/classificacao/categoria', { nome, icone });
    assert.equal(res.status, 302, icone);
    assert.equal(categorias.find((c) => c.nome === nome).icone, icone);
  }
});

function tabelaTipos(mudancas = {}) {
  const corpo = new URLSearchParams();
  for (const c of categorias) {
    const linha = { nome: c.nome, icone: c.icone, ativa: c.ativa, ...mudancas[c.id] };
    corpo.append('id', String(c.id));
    corpo.append(`nome-${c.id}`, linha.nome);
    corpo.append(`icone-${c.id}`, linha.icone);
    if (linha.ativa) corpo.append(`ativa-${c.id}`, 'on');
  }
  return corpo.toString();
}

const salvarTipos = (agente, corpo) =>
  enviar(agente, '/painel/classificacao/categoria/salvar', corpo);

test('salva várias linhas de tipos de uma vez e audita cada uma', async () => {
  const admin = await logar(app, 'admin@teste.test');
  const res = await salvarTipos(
    admin,
    tabelaTipos({ 1: { icone: 'cor-vermelho' }, 3: { nome: 'Saúde sexual', ativa: false } }),
  );

  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/painel/classificacao');
  assert.equal(categorias[0].icone, 'cor-vermelho');
  assert.equal(categorias[2].nome, 'Saúde sexual');
  assert.equal(categorias[2].ativa, false);
  assert.equal(categorias[2].slug, 'saude-sexual');
  const atualizados = auditoria.filter((l) => l.acao === 'categoria.atualizar');
  assert.deepEqual(atualizados.map((l) => l.entidadeId).sort(), [1, 3]);
});

test('com uma linha inválida nada é salvo e o que foi digitado continua na tela', async () => {
  mockPrisma(prisma.categoria, 'findMany', async () =>
    categorias.map((c) => ({ ...c, _count: { locais: 0 } })),
  );
  mockPrisma(prisma.caracteristica, 'findMany', async () => []);
  const admin = await logar(app, 'admin@teste.test');
  const res = await salvarTipos(
    admin,
    tabelaTipos({ 1: { icone: 'somos-coral' }, 2: { nome: 'Saúde Sexual' } }),
  );

  assert.equal(res.status, 400);
  assert.match(res.text, /Nada foi salvo/);
  assert.match(res.text, /Já existe um item com este nome/);
  assert.match(res.text, /name="icone-1"[\s\S]*?value="somos-coral" selected/);
  assert.equal(categorias[0].icone, 'trans');
  assert.equal(categorias[1].nome, 'ONG');
  assert.ok(!auditoria.some((l) => l.acao === 'categoria.atualizar'));
});

test('ids que não estão na lista são ignorados', async () => {
  const admin = await logar(app, 'admin@teste.test');
  const res = await salvarTipos(admin, 'id=99&nome-99=Intruso&icone-99=trans');

  assert.equal(res.status, 302);
  assert.ok(!categorias.some((c) => c.nome === 'Intruso'));
  assert.ok(!auditoria.some((l) => l.acao === 'categoria.atualizar'));
});

test('editor não pode salvar a tabela de tipos', async () => {
  const editor = await logar(app, 'editor@teste.test');
  const res = await salvarTipos(editor, tabelaTipos({ 1: { nome: 'Outro' } }));

  assert.equal(res.status, 403);
  assert.equal(categorias[0].nome, 'Ambulatório');
});

test('cor ou bandeira inventada é recusada', async () => {
  mockPrisma(prisma.categoria, 'findMany', async () =>
    categorias.map((c) => ({ ...c, _count: { locais: 0 } })),
  );
  mockPrisma(prisma.caracteristica, 'findMany', async () => []);
  const admin = await logar(app, 'admin@teste.test');
  const antes = categorias.length;
  const res = await enviar(admin, '/painel/classificacao/categoria', {
    nome: 'Tipo Inventado',
    icone: 'cor-inexistente',
  });

  assert.equal(res.status, 400);
  assert.match(res.text, /Escolha uma cor/);
  assert.equal(categorias.length, antes);
  assert.ok(!auditoria.some((l) => l.acao === 'categoria.criar'));
});

test('a tela de tipos oferece as cores da ONG, as salvas e as bandeiras', async () => {
  mockPrisma(prisma.categoria, 'findMany', async () =>
    categorias.map((c) => ({ ...c, _count: { locais: 0 } })),
  );
  mockPrisma(prisma.caracteristica, 'findMany', async () => []);
  const admin = await logar(app, 'admin@teste.test');
  const res = await admin.get('/painel/classificacao');

  assert.equal(res.status, 200);
  const seletores = res.text.match(/<select[^>]*name="icone(-\d+)?"/g) ?? [];
  assert.equal(seletores.length, categorias.length + 1);
  for (const grupo of ['Cores da ONG Somos', 'Cores salvas', 'Bandeiras do orgulho']) {
    assert.equal(
      res.text.match(new RegExp(`<optgroup label="${grupo}">`, 'g')).length,
      seletores.length,
    );
  }
  assert.match(res.text, /value="somos-turquesa"/);
  assert.match(res.text, /value="hex-6b8e23"/);
  assert.match(res.text, /value="genero-fluido"/);
  assert.doesNotMatch(res.text, /value="cor-verde"/);
  assert.match(res.text, /type="color"/);
  assert.match(res.text, /\/js\/classificacao-cores\.js/);
});

test('tipo com cor antiga continua com ela no seletor, como cor atual', async () => {
  categorias[0].icone = 'cor-verde';
  mockPrisma(prisma.categoria, 'findMany', async () =>
    categorias.map((c) => ({ ...c, _count: { locais: 0 } })),
  );
  mockPrisma(prisma.caracteristica, 'findMany', async () => []);
  const admin = await logar(app, 'admin@teste.test');
  const res = await admin.get('/painel/classificacao');
  assert.match(res.text, /<optgroup label="Cor atual">\s*<option value="cor-verde" selected/);
});

test('salva uma cor do seletor avançado e a usa num tipo', async () => {
  const admin = await logar(app, 'admin@teste.test');
  const res = await enviar(admin, '/painel/classificacao/cores', {
    nome: 'Azul-petróleo',
    hex: '#1B6E7D',
  });
  assert.equal(res.status, 302);
  assert.deepEqual(coresSalvas.at(-1), { id: 2, nome: 'Azul-petróleo', hex: '1b6e7d' });
  assert.ok(auditoria.some((l) => l.acao === 'cor.criar'));

  const repetida = await enviar(admin, '/painel/classificacao/cores', {
    nome: 'Outra',
    hex: '#1b6e7d',
  });
  assert.equal(repetida.status, 302);
  assert.equal(coresSalvas.length, 2);
  for (const hex of ['vermelho', '#12345', 'javascript:']) {
    await enviar(admin, '/painel/classificacao/cores', { nome: 'Inválida', hex });
  }
  assert.equal(coresSalvas.length, 2);

  const tipo = await enviar(admin, '/painel/classificacao/categoria', {
    nome: 'Tipo Petróleo',
    icone: 'hex-1b6e7d',
  });
  assert.equal(tipo.status, 302);
  assert.equal(categorias.find((c) => c.nome === 'Tipo Petróleo').icone, 'hex-1b6e7d');
});

test('o pop-up salva e remove cores em JSON, sem recarregar a página', async () => {
  const admin = await logar(app, 'admin@teste.test');
  const json = (url, dados) =>
    admin
      .post(url)
      .set('Origin', 'http://localhost:3000')
      .set('Accept', 'application/json')
      .type('form')
      .send(dados);
  const salva = await json('/painel/classificacao/cores', { nome: 'Mostarda', hex: '#C9A227' });
  assert.equal(salva.status, 201);
  assert.deepEqual(salva.body.cor, { id: 2, nome: 'Mostarda', hex: 'c9a227' });
  const repetida = await json('/painel/classificacao/cores', { nome: 'Outra', hex: '#c9a227' });
  assert.equal(repetida.status, 409);
  assert.match(repetida.body.erro, /já está salva como “Mostarda”/);
  assert.equal((await json('/painel/classificacao/cores', { nome: '', hex: 'x' })).status, 400);
  const removida = await json('/painel/classificacao/cores/2/excluir', {});
  assert.deepEqual(removida.body, { ok: true });
  assert.equal(coresSalvas.length, 1);
});

test('remover uma cor salva não apaga a cor dos tipos que a usam', async () => {
  categorias[0].icone = 'hex-6b8e23';
  mockPrisma(prisma.categoria, 'findMany', async ({ where } = {}) =>
    where?.icone ? categorias.filter((c) => c.icone.startsWith('hex-')) : categorias,
  );
  const admin = await logar(app, 'admin@teste.test');
  assert.equal((await enviar(admin, '/painel/classificacao/cores/1/excluir', {})).status, 302);
  assert.equal(coresSalvas.length, 0);
  assert.equal(categorias[0].icone, 'hex-6b8e23');
  const css = await admin.get('/css/cores-personalizadas.css');
  assert.match(css.headers['content-type'], /text\/css/);
  assert.match(css.text, /\.marcador--hex-6b8e23 \{ --cor-marcador: #6b8e23;/);
});

test('exclui um tipo sem locais e registra no histórico', async () => {
  mockPrisma(prisma.categoria, 'findUnique', async ({ where }) => {
    const c = categorias.find((item) => item.id === where.id);
    return c ? { ...c, _count: { locais: 0 } } : null;
  });
  mockPrisma(prisma.categoria, 'delete', async ({ where }) => {
    categorias = categorias.filter((c) => c.id !== where.id);
  });
  const admin = await logar(app, 'admin@teste.test');
  const res = await enviar(admin, '/painel/classificacao/categoria/2/excluir', {});

  assert.equal(res.status, 302);
  assert.ok(!categorias.some((c) => c.id === 2));
  assert.ok(auditoria.some((l) => l.acao === 'categoria.excluir' && l.entidadeId === 2));
});

test('tipo usado em locais não é excluído', async () => {
  mockPrisma(prisma.categoria, 'findUnique', async ({ where }) => {
    const c = categorias.find((item) => item.id === where.id);
    return c ? { ...c, _count: { locais: 3 } } : null;
  });
  const apagar = mock.fn();
  mockPrisma(prisma.categoria, 'delete', apagar);
  const admin = await logar(app, 'admin@teste.test');
  const res = await enviar(admin, '/painel/classificacao/categoria/1/excluir', {});

  assert.equal(res.status, 302);
  assert.equal(apagar.mock.callCount(), 0);
  assert.ok(categorias.some((c) => c.id === 1));
  assert.ok(!auditoria.some((l) => l.acao === 'categoria.excluir'));
});

test('exclui uma característica sem locais', async () => {
  const caracteristicas = [{ id: 7, nome: 'Acessível', slug: 'acessivel', ativa: true }];
  mockPrisma(prisma.caracteristica, 'findUnique', async ({ where }) => {
    const c = caracteristicas.find((item) => item.id === where.id);
    return c ? { ...c, _count: { locais: 0 } } : null;
  });
  const apagar = mock.fn(async () => {});
  mockPrisma(prisma.caracteristica, 'delete', apagar);
  const admin = await logar(app, 'admin@teste.test');
  const res = await enviar(admin, '/painel/classificacao/caracteristica/7/excluir', {});

  assert.equal(res.status, 302);
  assert.equal(apagar.mock.callCount(), 1);
  assert.ok(auditoria.some((l) => l.acao === 'caracteristica.excluir' && l.entidadeId === 7));
});

test('editor não pode excluir tipos', async () => {
  const editor = await logar(app, 'editor@teste.test');
  const res = await enviar(editor, '/painel/classificacao/categoria/2/excluir', {});

  assert.equal(res.status, 403);
  assert.ok(categorias.some((c) => c.id === 2));
});
