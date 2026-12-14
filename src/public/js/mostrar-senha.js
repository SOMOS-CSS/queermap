for (const botao of document.querySelectorAll('[data-mostrar-senha]')) {
  const campo = document.getElementById(botao.getAttribute('aria-controls'));
  if (!campo) continue;

  const mostrar = (visivel) => {
    campo.type = visivel ? 'text' : 'password';
    botao.setAttribute('aria-pressed', String(visivel));
    botao.setAttribute('aria-label', visivel ? 'Ocultar senha' : 'Mostrar senha');
  };

  botao.hidden = false;
  botao.addEventListener('click', () => {
    mostrar(campo.type === 'password');
    campo.focus();
  });
  campo.form?.addEventListener('submit', () => mostrar(false));
}
