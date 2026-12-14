import { prisma } from '../db/prisma.js';

// O Render chama /health o tempo todo: sem consultar o banco, o Neon pode dormir.
export function check(req, res) {
  res.json({ status: 'ok' });
}

export async function banco(req, res) {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', db: 'ok' });
  } catch (err) {
    // Só o código: a mensagem do Prisma traz o endereço do servidor do banco.
    console.error('Health check falhou:', err.code ?? err.name);
    res.status(503).json({ status: 'erro', db: 'indisponível' });
  }
}
