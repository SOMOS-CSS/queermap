import * as adminsService from '../../services/adminsService.js';
import * as auditoria from '../../services/auditoriaService.js';
import * as doisFatores from './doisFatoresController.js';
import { gerarHash, SENHA_MINIMO } from '../../utils/senha.js';
import { validar, senhaNova, z } from '../../utils/validacao.js';

const esquema = z
  .object({
    t: z.string().max(100).default(''),
    nova: senhaNova(SENHA_MINIMO),
    confirmacao: z.string().optional(),
  })
  .refine((d) => d.nova === d.confirmacao, {
    path: ['confirmacao'],
    message: 'As senhas não conferem.',
  });

export async function formulario(req, res) {
  const token = String(req.query.t ?? '');
  const pessoa = await adminsService.buscarPorConvite(token);
  if (!pessoa) return invalido(res);
  renderizar(res, pessoa, token);
}

export async function aceitar(req, res, next) {
  const token = String(req.body?.t ?? '');
  const pessoa = await adminsService.buscarPorConvite(token);
  if (!pessoa) return invalido(res);

  const { dados, erros } = validar(esquema, req.body);
  if (erros) return renderizar(res.status(400), pessoa, token, erros);

  const senhaHash = await gerarHash(dados.nova);
  if (!(await adminsService.aceitarConvite(pessoa.id, pessoa.conviteHash, senhaHash))) {
    return invalido(res);
  }
  await auditoria.registrar({ admin: pessoa }, 'conta.aceitar_convite', 'Admin', pessoa.id);
  doisFatores.iniciar(req, res, next, { ...pessoa, senhaHash }, '/painel');
}

function invalido(res) {
  res.status(410).render('painel/convite', { title: 'Link inválido ou vencido', invalido: true });
}

function renderizar(res, pessoa, token, erros = {}) {
  res.render('painel/convite', {
    title: 'Crie sua senha',
    invalido: false,
    pessoa,
    token,
    erros,
    minimo: SENHA_MINIMO,
    scripts: ['/js/conferir-senha.js'],
  });
}
