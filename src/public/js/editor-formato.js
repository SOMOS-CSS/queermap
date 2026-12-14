const ELEMENTO = 1;
const TEXTO = 3;
const BLOCOS = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'BLOCKQUOTE', 'PRE', 'LI']);

const filhos = (no) => Array.from(no.childNodes ?? []);
const tagDe = (no) => (no.nodeType === ELEMENTO ? no.nodeName.toUpperCase() : '');
const ehTitulo = (tag) => /^H[1-6]$/.test(tag);
const ehLista = (tag) => tag === 'UL' || tag === 'OL';

export function normalizarLink(valor) {
  const url = String(valor ?? '').trim();
  if (!url) return null;
  if (/^\/(?!\/)[\w\-./?=&#%]*$/.test(url)) return url;
  if (url.startsWith('/')) return null;
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(url)) return url;
  if (/^tel:\+?[\d\s-]+$/i.test(url)) return url;
  if (/^[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/.test(url)) return `mailto:${url}`;
  if (/^\+?[\d\s().-]{8,}$/.test(url)) return `tel:${url.replace(/[^\d+]/g, '')}`;
  const comEsquema = /^[a-z][a-z\d+.-]*:/i.test(url) ? url : `https://${url}`;
  try {
    const endereco = new URL(comEsquema);
    if (!['http:', 'https:'].includes(endereco.protocol)) return null;
    if (comEsquema !== url && !endereco.hostname.includes('.')) return null;
    return endereco.href;
  } catch {
    return null;
  }
}

function negritar(texto) {
  if (!texto.trim()) return texto;
  const [, antes, meio, depois] = texto.match(/^(\s*)(.*?)(\s*)$/s);
  return `${antes}**${meio}**${depois}`;
}

function emLinha(no, negrito = false) {
  if (no.nodeType === TEXTO) {
    const texto = no.textContent.replace(/\s+/g, ' ');
    return negrito ? negritar(texto) : texto;
  }
  const tag = tagDe(no);
  if (!tag || ehLista(tag)) return '';
  if (tag === 'BR') return ' ';
  const forte = negrito || tag === 'STRONG' || tag === 'B';
  const dentro = filhos(no)
    .map((f) => emLinha(f, forte))
    .join('');
  if (tag !== 'A') return dentro;

  const destino = normalizarLink(no.getAttribute('href'));
  const rotulo = dentro.replace(/]/g, '').trim();
  if (!destino || !rotulo) return dentro;
  return `[${rotulo}](${destino.replace(/ /g, '%20').replace(/\)/g, '%29')})`;
}

const limpar = (texto) => texto.replace(/ {2,}/g, ' ').trim();

function itensDaLista(lista) {
  const itens = [];
  for (const li of filhos(lista)) {
    const texto = limpar(emLinha(li));
    if (texto) itens.push(texto);
    for (const sub of filhos(li).filter((f) => ehLista(tagDe(f)))) itens.push(...itensDaLista(sub));
  }
  return itens;
}

const temBloco = (no) =>
  filhos(no).some((f) => {
    const tag = tagDe(f);
    return BLOCOS.has(tag) || ehTitulo(tag) || ehLista(tag);
  });

function blocos(raiz) {
  const saida = [];
  let solto = '';
  const fecharSolto = () => {
    if (limpar(solto)) saida.push(limpar(solto));
    solto = '';
  };

  for (const no of filhos(raiz)) {
    const tag = tagDe(no);
    if (ehTitulo(tag)) {
      fecharSolto();
      const titulo = limpar(emLinha(no));
      if (titulo) saida.push(`## ${titulo}`);
    } else if (ehLista(tag)) {
      fecharSolto();
      const itens = itensDaLista(no);
      if (itens.length) saida.push(itens.map((item) => `- ${item}`).join('\n'));
    } else if (BLOCOS.has(tag)) {
      fecharSolto();
      const destaque = tag === 'P' && /(^|\s)lead(\s|$)/.test(no.getAttribute('class') ?? '');
      if (temBloco(no)) saida.push(...blocos(no));
      else if (limpar(emLinha(no))) saida.push(`${destaque ? '> ' : ''}${limpar(emLinha(no))}`);
    } else if (tag === 'BR') {
      fecharSolto();
    } else {
      solto += emLinha(no);
    }
  }
  fecharSolto();
  return saida;
}

export function serializar(raiz) {
  return blocos(raiz).join('\n\n');
}
