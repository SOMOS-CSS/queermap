const regras = (minimo) => [
  [(v) => v.length >= minimo, `Use pelo menos ${minimo} caracteres.`],
  [(v) => v.length <= 200, 'Use no máximo 200 caracteres.'],
  [(v) => /\p{Ll}/u.test(v), 'Use pelo menos uma letra minúscula.'],
  [(v) => /\p{Lu}/u.test(v), 'Use pelo menos uma letra maiúscula.'],
  [(v) => /[^\p{L}\p{N}\s]/u.test(v), 'Use pelo menos um caractere especial, como ! @ # $ % ou -.'],
];

function mostrarErro(campo, mensagem) {
  const bloco = campo.closest('.campo');
  const id = `${campo.id}-erro`;
  let erro = document.getElementById(id);
  if (mensagem && !erro) {
    erro = document.createElement('span');
    erro.className = 'campo__erro';
    erro.id = id;
    bloco.append(erro);
  }
  if (erro) erro.textContent = mensagem ?? '';
  if (erro && !mensagem) erro.remove();

  const descritores = (campo.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter((d) => d && d !== id);
  if (mensagem) descritores.push(id);
  if (descritores.length) campo.setAttribute('aria-describedby', descritores.join(' '));
  else campo.removeAttribute('aria-describedby');

  if (mensagem) campo.setAttribute('aria-invalid', 'true');
  else campo.removeAttribute('aria-invalid');
  bloco.classList.toggle('campo--invalido', Boolean(mensagem));
}

function ligar(campo, conferir) {
  let conferido = false;
  const rodar = () => mostrarErro(campo, campo.value ? conferir() : null);
  campo.addEventListener('blur', () => {
    conferido = true;
    rodar();
  });
  campo.addEventListener('input', () => {
    if (conferido) rodar();
  });
  return rodar;
}

for (const nova of document.querySelectorAll('input[data-senha-nova]')) {
  const lista = regras(Number(nova.dataset.senhaNova) || 10);
  const conferirNova = ligar(nova, () => lista.find(([ok]) => !ok(nova.value))?.[1] ?? null);

  const confirmacao = document.querySelector(`input[data-confirma="${nova.id}"]`);
  if (!confirmacao) continue;
  const conferirConfirmacao = ligar(confirmacao, () =>
    confirmacao.value === nova.value ? null : 'As senhas não conferem.',
  );
  nova.addEventListener('input', () => {
    if (confirmacao.value) conferirConfirmacao();
  });
  nova.form?.addEventListener('submit', (e) => {
    conferirNova();
    if (confirmacao.value || nova.value) conferirConfirmacao();
    const invalido = [nova, confirmacao].find((c) => c.hasAttribute('aria-invalid'));
    if (invalido) {
      e.preventDefault();
      invalido.focus();
    }
  });
}
