const formularios = [...document.querySelectorAll('form[data-alteracoes-pendentes]')];
let enviando = null;

function alterado(campo) {
  if (campo.type === 'hidden' || campo.type === 'submit' || campo.tagName === 'BUTTON')
    return false;
  if (campo.type === 'checkbox') return campo.checked !== campo.defaultChecked;
  if (campo.tagName === 'SELECT')
    return [...campo.options].some((o) => o.selected !== o.defaultSelected);
  return campo.value !== campo.defaultValue;
}

function atualizar(form) {
  const linhas = new Map();
  for (const campo of form.elements) {
    const linha = campo.closest('tr');
    if (linha) linhas.set(linha, linhas.get(linha) || alterado(campo));
  }
  let total = 0;
  for (const [linha, mudou] of linhas) {
    linha.classList.toggle('linha-alterada', mudou);
    if (mudou) total += 1;
  }
  form.pendentes = total > 0 || form.hasAttribute('data-pendente');
  const aviso = form.querySelector('[data-aviso-pendente]');
  if (aviso) {
    aviso.textContent = total
      ? `${total === 1 ? '1 linha alterada' : `${total} linhas alteradas`}, ainda não salva${total === 1 ? '' : 's'}.`
      : '';
  }
}

for (const form of formularios) {
  atualizar(form);
  form.addEventListener('submit', () => {
    enviando = form;
  });
}

for (const evento of ['input', 'change']) {
  document.addEventListener(evento, (e) => {
    const form = e.target.form;
    if (formularios.includes(form)) atualizar(form);
  });
}

window.addEventListener('beforeunload', (e) => {
  if (formularios.some((f) => f.pendentes && f !== enviando)) {
    e.preventDefault();
    e.returnValue = '';
  }
  enviando = null;
});
