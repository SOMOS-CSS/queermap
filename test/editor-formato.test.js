import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { serializar, normalizarLink } from '../src/public/js/editor-formato.js';
import { textoParaHtml } from '../src/utils/textoPagina.js';
import { restaurarPrisma } from './helpers/mockPrisma.js';
import { prepararAdmins, logar } from './helpers/painel.js';
import { simularPaginas } from './helpers/paginas.js';

const t = (texto) => ({ nodeType: 3, textContent: texto });
const h = (tag, attrs, ...childNodes) => ({
  nodeType: 1,
  nodeName: tag.toUpperCase(),
  childNodes: childNodes.map((c) => (typeof c === 'string' ? t(c) : c)),
  getAttribute: (nome) => attrs?.[nome] ?? null,
});
const raiz = (...filhos) => h('div', null, ...filhos);

test('editor visual vira o formato simples: título, parágrafo, negrito, lista e link', () => {
  const texto = serializar(
    raiz(
      h('p', null, 'Somos uma ', h('strong', null, 'ONG'), ' de Porto Alegre.'),
      h('h2', null, 'Contato'),
      h(
        'ul',
        null,
        h('li', null, h('b', null, 'E-mail'), ': ', h('a', { href: 'mailto:a@b.org' }, 'escreva')),
        h('li', null, 'Site: ', h('a', { href: 'https://somos.org.br/' }, 'somos')),
      ),
      h('p', null, 'Faça um ', h('a', { href: '/enviar' }, 'envio'), '.'),
    ),
  );
  assert.equal(
    texto,
    [
      'Somos uma **ONG** de Porto Alegre.',
      '',
      '## Contato',
      '',
      '- **E-mail**: [escreva](mailto:a@b.org)',
      '- Site: [somos](https://somos.org.br/)',
      '',
      'Faça um [envio](/enviar).',
    ].join('\n'),
  );
});

test('o texto do editor volta igual ao abrir de novo', () => {
  const texto = serializar(
    raiz(
      h('p', null, 'Primeiro.'),
      h('h2', null, 'Título'),
      h('p', null, h('strong', null, 'forte '), 'e ', h('a', { href: 'tel:+5551' }, 'ligue')),
    ),
  );
  const html = textoParaHtml(texto);
  assert.match(html, /<h2>Título<\/h2>/);
  assert.match(html, /<strong>forte<\/strong> e <a href="tel:\+5551">ligue<\/a>/);
});

test('negrito com link dentro e espaços nas pontas não quebram o formato', () => {
  const texto = serializar(
    raiz(h('p', null, h('strong', null, ' veja ', h('a', { href: '/sobre' }, 'aqui'), ' '))),
  );
  assert.equal(texto, '**veja** [**aqui**](/sobre)');
  assert.match(textoParaHtml(texto), /<a href="\/sobre"><strong>aqui<\/strong><\/a>/);
});

test('blocos aninhados, quebras e texto solto viram parágrafos', () => {
  const texto = serializar(
    raiz(
      t('solto'),
      h('br'),
      h('div', null, h('div', null, 'um'), h('div', null, 'dois')),
      h('p', null, '   '),
      h('ul', null, h('li', null, 'a', h('ul', null, h('li', null, 'b')))),
    ),
  );
  assert.equal(texto, 'solto\n\num\n\ndois\n\n- a\n- b');
});

test('parágrafo em destaque vira "> " e volta com a mesma cor', () => {
  const texto = serializar(raiz(h('p', { class: 'lead' }, 'Introdução.'), h('p', null, 'Comum.')));
  assert.equal(texto, '> Introdução.\n\nComum.');
  assert.equal(textoParaHtml(texto), '<p class="lead">Introdução.</p>\n<p>Comum.</p>');
});

test('link perigoso do editor vira texto comum', () => {
  const texto = serializar(
    raiz(h('p', null, h('a', { href: 'javascript:alert(1)' }, 'clique'), ' ', h('a', null, 'x'))),
  );
  assert.equal(texto, 'clique x');
});

test('endereços digitados no pop-up de link', () => {
  assert.equal(normalizarLink('somos.org.br'), 'https://somos.org.br/');
  assert.equal(normalizarLink('https://somos.org.br/a b'), 'https://somos.org.br/a%20b');
  assert.equal(normalizarLink('contato@somos.org.br'), 'mailto:contato@somos.org.br');
  assert.equal(normalizarLink('(51) 3062-0070'), 'tel:5130620070');
  assert.equal(normalizarLink('/enviar'), '/enviar');
  assert.equal(normalizarLink('javascript:alert(1)'), null);
  assert.equal(normalizarLink('//outro.site'), null);
  assert.equal(normalizarLink('data:text/html,x'), null);
  assert.equal(normalizarLink('palavra'), null);
  assert.equal(normalizarLink(''), null);
});

test('a tela de edição traz o editor visual com o texto já formatado', async () => {
  await prepararAdmins();
  simularPaginas({ sobre: '## Quem somos\n\nTexto **forte**.', privacidade: 'P.' });
  try {
    const admin = await logar(createApp(), 'admin@teste.test');
    const res = await admin.get('/painel/paginas/sobre');
    assert.equal(res.status, 200);
    assert.match(res.text, /data-editor-area[^>]*><h2>Quem somos<\/h2>/);
    assert.match(res.text, /<strong>forte<\/strong>/);
    assert.match(res.text, /name="conteudo"[^>]*data-editor-campo/);
    assert.match(res.text, /\/js\/editor-texto\.js/);
    assert.match(res.text, /id="dialogo-link"/);
  } finally {
    restaurarPrisma();
  }
});

test('o site continua sem o script do editor', async () => {
  await prepararAdmins();
  simularPaginas({ sobre: 'Oi.', privacidade: 'P.' });
  try {
    const res = await request(createApp()).get('/sobre');
    assert.doesNotMatch(res.text, /editor-texto\.js/);
  } finally {
    restaurarPrisma();
  }
});
