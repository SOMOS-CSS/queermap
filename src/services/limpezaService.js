import { prisma } from '../db/prisma.js';
import { JANELA_DIAS } from './enviosService.js';

// Apaga os dados vencidos que a página de Privacidade promete não guardar.

export const RETENCAO_VERIFICACAO_HORAS = 1;

const HORA = 60 * 60 * 1000;
const DIA = 24 * HORA;

export async function limparDadosVencidos(agora = new Date()) {
  const [verificacoes, registros, sessoes] = await prisma.$transaction([
    prisma.verificacaoEmail.deleteMany({
      where: { criadoEm: { lt: new Date(agora.getTime() - RETENCAO_VERIFICACAO_HORAS * HORA) } },
    }),
    prisma.registroEnvio.deleteMany({
      where: { criadoEm: { lt: new Date(agora.getTime() - JANELA_DIAS * DIA) } },
    }),
    prisma.session.deleteMany({ where: { expire: { lt: agora } } }),
  ]);
  return {
    verificacoes: verificacoes.count,
    registros: registros.count,
    sessoes: sessoes.count,
  };
}

export function agendarLimpeza({ intervaloHoras = 6 } = {}) {
  const executar = async () => {
    try {
      const { verificacoes, registros, sessoes } = await limparDadosVencidos();
      console.info(
        `Limpeza de privacidade: ${verificacoes} código(s), ${registros} registro(s) de limite e ${sessoes} sessão(ões) vencida(s) apagados.`,
      );
    } catch (erro) {
      console.error(`Limpeza de privacidade falhou (${erro.code ?? erro.name}).`);
    }
  };

  executar();
  const temporizador = setInterval(executar, intervaloHoras * HORA);
  temporizador.unref();
  return () => clearInterval(temporizador);
}
