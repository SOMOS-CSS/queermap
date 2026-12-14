const dialogo = document.getElementById('dialogo-excluir');

if (dialogo) {
  const titulo = dialogo.querySelector('[data-titulo-excluir]');
  let pendente = null;

  for (const form of document.querySelectorAll('form[data-confirmar-exclusao]')) {
    form.addEventListener('submit', (e) => {
      if (form === pendente) return;
      e.preventDefault();
      pendente = null;
      titulo.textContent = `Excluir “${form.dataset.confirmarExclusao}”?`;
      dialogo.alvo = form;
      dialogo.showModal();
      dialogo.querySelector('[data-cancelar-excluir]').focus();
    });
  }

  dialogo.querySelector('[data-confirmar-excluir]').addEventListener('click', () => {
    pendente = dialogo.alvo;
    dialogo.close();
    pendente.requestSubmit();
  });
  dialogo.querySelector('[data-cancelar-excluir]').addEventListener('click', () => dialogo.close());
  dialogo.addEventListener('click', (e) => {
    if (e.target === dialogo) dialogo.close();
  });
}
