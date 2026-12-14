import * as adminsService from '../../services/adminsService.js';
import * as auditoria from '../../services/auditoriaService.js';
import { enviarEmail } from '../../services/emailService.js';
import { env } from '../../config/env.js';
import { gerarHash } from '../../utils/senha.js';
import { validar, texto, email, caixa, z } from '../../utils/validacao.js';

const papel = z.enum(['ADMIN', 'EDITOR'], { error: 'Escolha um papel.' });
const esquemaNova = z.object({ nome: texto('o nome', 120), email: email(), papel });
const esquemaEdicao = z.object({ nome: texto('o nome', 120), papel, ativo: caixa() });
const esquemaExclusao = z.object({
  confirmacao: z.literal('excluir', { error: 'Marque a confirmação para excluir a conta.' }),
});

const esquemaLista = z.object({ situacao: z.enum(['ativas', 'desativadas']).catch('ativas') });

export async function listar(req, res) {
  const { situacao } = esquemaLista.parse(req.query);
  const todas = await adminsService.listar();
  const desativadas = todas.filter((p) => !p.ativo);
  res.render('painel/pessoas/lista', {
    title: 'Pessoas',
    situacao,
    pessoas: situacao === 'desativadas' ? desativadas : todas.filter((p) => p.ativo),
    contagens: { ativas: todas.length - desativadas.length, desativadas: desativadas.length },
  });
}

export function nova(req, res) {
  renderizarFormulario(res, { pessoa: { papel: 'EDITOR' } });
}

export async function criar(req, res) {
  const { dados, erros } = validar(esquemaNova, req.body);
  if (erros) return renderizarFormulario(res.status(400), { pessoa: req.body, erros });

  if (await adminsService.buscarPorEmail(dados.email)) {
    return renderizarFormulario(res.status(400), {
      pessoa: req.body,
      erros: { email: 'Já existe uma pessoa com este e-mail.' },
    });
  }

  const convite = adminsService.novoConvite();
  const pessoa = await adminsService.criar({
    ...dados,
    senhaHash: await gerarHash(adminsService.senhaInutilizavel()),
    precisaTrocarSenha: true,
    ...convite.dados,
  });
  const enviado = await mandarConvite(req, pessoa, convite.token, { novo: true });
  await auditoria.registrar(req, 'admin.criar', 'Admin', pessoa.id, {
    email: pessoa.email,
    papel: pessoa.papel,
    conviteEnviado: enviado,
  });
  responderConvite(req, res, pessoa, convite.token, { novo: true, enviado });
}

export async function editar(req, res, next) {
  const pessoa = await adminsService.buscarParaSessao(Number(req.params.id));
  if (!pessoa) return next();
  renderizarFormulario(res, { pessoa, podeExcluir: await adminsService.nuncaUsada(pessoa.id) });
}

export async function salvar(req, res, next) {
  const id = Number(req.params.id);
  const pessoa = await adminsService.buscarParaSessao(id);
  if (!pessoa) return next();

  const { dados, erros } = validar(esquemaEdicao, req.body);
  if (erros)
    return renderizarFormulario(res.status(400), { pessoa: { ...pessoa, ...req.body }, erros });

  const perdeAdmin = pessoa.papel === 'ADMIN' && (dados.papel !== 'ADMIN' || !dados.ativo);
  if (perdeAdmin && id === req.admin.id) {
    return renderizarFormulario(res.status(400), {
      pessoa: { ...pessoa, ...dados },
      erroGeral: 'Você não pode tirar o seu próprio acesso de administração.',
    });
  }
  if (perdeAdmin && (await adminsService.contarOutrosAdminsAtivos(id)) === 0) {
    return renderizarFormulario(res.status(400), {
      pessoa: { ...pessoa, ...dados },
      erroGeral: 'O painel precisa ter pelo menos uma pessoa administradora ativa.',
    });
  }

  await adminsService.atualizar(id, dados);
  await auditoria.registrar(req, 'admin.atualizar', 'Admin', id, {
    antes: { nome: pessoa.nome, papel: pessoa.papel, ativo: pessoa.ativo },
    depois: dados,
  });
  req.flash('sucesso', `Dados de ${dados.nome} salvos.`);
  res.redirect('/painel/pessoas');
}

export async function redefinirSenha(req, res, next) {
  const id = Number(req.params.id);
  const pessoa = await adminsService.buscarParaSessao(id);
  if (!pessoa) return next();

  if (id === req.admin.id) return next();

  const novo = pessoa.precisaTrocarSenha;
  const convite = adminsService.novoConvite();
  await adminsService.atualizar(id, {
    senhaHash: await gerarHash(adminsService.senhaInutilizavel()),
    senhaProvisoriaAte: null,
    ...convite.dados,
  });
  const enviado = await mandarConvite(req, pessoa, convite.token, { novo });
  await auditoria.registrar(req, 'admin.redefinir_senha', 'Admin', id, {
    conviteEnviado: enviado,
  });
  responderConvite(req, res, pessoa, convite.token, { novo, enviado });
}

export async function redefinirDoisFatores(req, res, next) {
  const id = Number(req.params.id);
  const pessoa = await adminsService.buscarParaSessao(id);
  if (!pessoa || id === req.admin.id) return next();

  await adminsService.redefinirDoisFatores(id);
  await auditoria.registrar(req, 'admin.redefinir_2fa', 'Admin', id);
  req.flash('sucesso', `Verificação em duas etapas de ${pessoa.nome} redefinida.`);
  res.redirect(`/painel/pessoas/${id}`);
}

export async function excluir(req, res, next) {
  const id = Number(req.params.id);
  const pessoa = await adminsService.buscarParaSessao(id);
  if (!pessoa || id === req.admin.id) return next();

  const { erros } = validar(esquemaExclusao, req.body);
  if (erros) {
    req.flash('erro', erros.confirmacao);
    return res.redirect(`/painel/pessoas/${id}`);
  }
  const excluida = await adminsService.excluirSeNuncaUsada(id, (tx) =>
    auditoria.registrar(
      req,
      'admin.excluir',
      'Admin',
      id,
      { nome: pessoa.nome, email: pessoa.email },
      tx,
    ),
  );
  if (!excluida) {
    req.flash(
      'erro',
      `${pessoa.nome} já usou o painel, então a conta não pode ser apagada. Para tirar o acesso, desmarque “Acesso ativo”.`,
    );
    return res.redirect(`/painel/pessoas/${id}`);
  }
  req.flash('sucesso', `Conta de ${pessoa.nome} excluída.`);
  res.redirect('/painel/pessoas');
}

const linkConvite = (token) => `${env.siteUrl}/painel/convite?t=${token}`;

function textoConvite(req, pessoa, link, novo) {
  const horas = adminsService.VALIDADE_CONVITE_HORAS;
  const doisFatores =
    'Depois, você vai ativar a verificação em duas etapas com um aplicativo autenticador no celular (Google Authenticator, Microsoft Authenticator ou outro).';
  if (novo) {
    return {
      assunto: 'Convite para o painel do Mapa SerQueer',
      texto: [
        `Olá, ${pessoa.nome}!`,
        `${req.admin.nome} convidou você para o painel do Mapa SerQueer, da ONG Somos.`,
        `Para criar sua senha, abra o link abaixo. Ele vale por ${horas} horas e só pode ser usado uma vez:\n${link}`,
        doisFatores,
        'Se você não esperava este convite, ignore este e-mail.',
      ].join('\n\n'),
    };
  }
  return {
    assunto: 'Crie uma nova senha para o painel do Mapa SerQueer',
    texto: [
      `Olá, ${pessoa.nome}!`,
      'Uma pessoa administradora pediu uma nova senha para a sua conta no painel do Mapa SerQueer. A senha antiga já não funciona.',
      `Para criar a nova senha, abra o link abaixo. Ele vale por ${horas} horas e só pode ser usado uma vez:\n${link}`,
      'Se você não esperava este e-mail, avise a equipe da ONG Somos.',
    ].join('\n\n'),
  };
}

async function mandarConvite(req, pessoa, token, { novo }) {
  try {
    await enviarEmail({
      para: pessoa.email,
      ...textoConvite(req, pessoa, linkConvite(token), novo),
    });
    return true;
  } catch {
    return false;
  }
}

function responderConvite(req, res, pessoa, token, { novo, enviado }) {
  if (enviado) {
    req.flash(
      'sucesso',
      novo
        ? `Convite enviado para ${pessoa.email}.`
        : `Link para criar nova senha enviado para ${pessoa.email}.`,
    );
    return res.redirect(`/painel/pessoas/${pessoa.id}`);
  }
  res.set('Cache-Control', 'no-store');
  res.render('painel/pessoas/convite', {
    title: 'O e-mail não foi enviado',
    pessoa,
    link: linkConvite(token),
    horas: adminsService.VALIDADE_CONVITE_HORAS,
  });
}

function renderizarFormulario(res, { pessoa, erros = {}, erroGeral = null, podeExcluir = false }) {
  const editando = Boolean(pessoa.id);
  res.render('painel/pessoas/form', {
    title: editando ? `Editar ${pessoa.nome}` : 'Nova pessoa',
    pessoa,
    editando,
    erros,
    erroGeral,
    podeExcluir,
  });
}
