import { serializar, normalizarLink } from './editor-formato.js';

const campo = document.querySelector('textarea[data-editor-campo]');
const editor = document.querySelector('[data-editor]');
const dialogo = document.getElementById('dialogo-link');

if (campo && editor && dialogo && typeof document.execCommand === 'function') {
  const area = editor.querySelector('[data-editor-area]');
  const botoes = Object.fromEntries(
    [...editor.querySelectorAll('[data-comando]')].map((b) => [b.dataset.comando, b]),
  );
  const form = campo.form;
  let enviando = false;

  editor.hidden = false;
  campo.closest('.campo').hidden = true;
  document.querySelector('[data-ajuda-formato]')?.setAttribute('hidden', '');
  document.execCommand('defaultParagraphSeparator', false, 'p');
  document.execCommand('styleWithCSS', false, false);

  const escapar = (texto) => texto.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  function garantirParagrafo() {
    if (area.textContent.trim() || area.querySelector('br')) return;
    const p = document.createElement('p');
    p.append(document.createElement('br'));
    area.replaceChildren(p);
  }

  function sincronizar() {
    garantirParagrafo();
    campo.value = serializar(area);
  }

  function elementoSelecionado() {
    const selecao = document.getSelection();
    if (!selecao?.rangeCount) return null;
    const no = selecao.anchorNode;
    const el = no?.nodeType === Node.ELEMENT_NODE ? no : no?.parentElement;
    return el && area.contains(el) ? el : null;
  }

  function atualizarBotoes() {
    const el = elementoSelecionado();
    const marcar = (nome, ativo) => botoes[nome]?.setAttribute('aria-pressed', String(ativo));
    marcar('titulo', Boolean(el?.closest('h1, h2, h3, h4, h5, h6')));
    marcar('destaque', Boolean(el?.closest('p.lead')));
    marcar('negrito', Boolean(el) && document.queryCommandState('bold'));
    marcar('lista', Boolean(el?.closest('ul, ol')));
    marcar('link', Boolean(el?.closest('a')));
  }

  function executar(comando, valor = null) {
    area.focus();
    document.execCommand(comando, false, valor);
    sincronizar();
    atualizarBotoes();
  }

  // ─── Link ───
  const formLink = dialogo.querySelector('form');
  const campoTexto = formLink.elements.texto;
  const campoEndereco = formLink.elements.endereco;
  const erroLink = dialogo.querySelector('[data-erro-link]');
  const removerLink = dialogo.querySelector('[data-remover-link]');
  let trecho = null;
  let linkAtual = null;

  function abrirLink() {
    const selecao = document.getSelection();
    trecho =
      selecao.rangeCount && elementoSelecionado() ? selecao.getRangeAt(0).cloneRange() : null;
    linkAtual = elementoSelecionado()?.closest('a') ?? null;

    campoTexto.closest('.campo').hidden = Boolean(trecho && !trecho.collapsed && !linkAtual);
    campoTexto.value = linkAtual ? linkAtual.textContent : '';
    campoEndereco.value = linkAtual?.getAttribute('href') ?? '';
    removerLink.hidden = !linkAtual;
    erroLink.hidden = true;
    campoEndereco.removeAttribute('aria-invalid');
    dialogo.showModal();
    (campoTexto.closest('.campo').hidden || linkAtual ? campoEndereco : campoTexto).focus();
  }

  function voltarAoTrecho() {
    area.focus();
    if (!trecho) return;
    const selecao = document.getSelection();
    selecao.removeAllRanges();
    selecao.addRange(trecho);
  }

  formLink.addEventListener('submit', (e) => {
    e.preventDefault();
    const destino = normalizarLink(campoEndereco.value);
    if (!destino) {
      erroLink.textContent =
        'Use um site (https://...), um e-mail, um telefone ou uma página do site (/enviar).';
      erroLink.hidden = false;
      campoEndereco.setAttribute('aria-invalid', 'true');
      campoEndereco.focus();
      return;
    }
    const texto = campoTexto.value.trim();
    dialogo.close();
    voltarAoTrecho();
    if (linkAtual) {
      linkAtual.setAttribute('href', destino);
      if (texto) linkAtual.textContent = texto;
    } else if (!trecho || trecho.collapsed) {
      document.execCommand(
        'insertHTML',
        false,
        `<a href="${escapar(destino)}">${escapar(texto || destino)}</a>&nbsp;`,
      );
    } else {
      document.execCommand('createLink', false, destino);
    }
    sincronizar();
    atualizarBotoes();
  });

  removerLink.addEventListener('click', () => {
    dialogo.close();
    voltarAoTrecho();
    if (linkAtual) {
      const selecao = document.getSelection();
      const tudo = document.createRange();
      tudo.selectNodeContents(linkAtual);
      selecao.removeAllRanges();
      selecao.addRange(tudo);
    }
    executar('unlink');
  });

  dialogo.querySelector('[data-cancelar-link]').addEventListener('click', () => {
    dialogo.close();
    voltarAoTrecho();
  });
  dialogo.addEventListener('click', (e) => {
    if (e.target === dialogo) dialogo.close();
  });

  // ─── Barra de botões ───
  const acoes = {
    titulo: () => {
      const emTitulo = elementoSelecionado()?.closest('h1, h2, h3, h4, h5, h6');
      executar('formatBlock', emTitulo ? 'p' : 'h2');
    },
    destaque: () => {
      if (!elementoSelecionado()?.closest('p')) executar('formatBlock', 'p');
      const paragrafo = elementoSelecionado()?.closest('p');
      if (!paragrafo) return;
      paragrafo.classList.toggle('lead');
      if (!paragrafo.classList.length) paragrafo.removeAttribute('class');
      sincronizar();
      atualizarBotoes();
    },
    negrito: () => executar('bold'),
    lista: () => executar('insertUnorderedList'),
    link: abrirLink,
    desfazer: () => executar('undo'),
    refazer: () => executar('redo'),
  };

  for (const [nome, botao] of Object.entries(botoes)) {
    botao.addEventListener('mousedown', (e) => e.preventDefault());
    botao.addEventListener('click', () => acoes[nome]?.());
  }

  area.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      abrirLink();
    }
  });

  area.addEventListener('paste', (e) => {
    e.preventDefault();
    const partes = (e.clipboardData?.getData('text/plain') ?? '')
      .replace(/\r\n?/g, '\n')
      .split(/\n\s*\n/)
      .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
      .filter(Boolean);
    if (partes.length > 1) {
      document.execCommand('insertHTML', false, partes.map((p) => `<p>${escapar(p)}</p>`).join(''));
    } else {
      document.execCommand('insertText', false, partes[0] ?? '');
    }
  });
  area.addEventListener('drop', (e) => e.preventDefault());

  area.addEventListener('input', (e) => {
    if (e.inputType === 'insertParagraph') {
      const novo = elementoSelecionado()?.closest('p.lead');
      if (novo?.previousElementSibling?.classList.contains('lead')) novo.removeAttribute('class');
    }
    sincronizar();
  });
  document.addEventListener('selectionchange', atualizarBotoes);

  form.addEventListener('submit', () => {
    sincronizar();
    enviando = true;
  });
  window.addEventListener('beforeunload', (e) => {
    if (!enviando && campo.value !== campo.defaultValue) e.preventDefault();
  });

  garantirParagrafo();
}
