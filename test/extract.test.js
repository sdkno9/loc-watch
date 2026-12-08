import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { extraire } from '../src/extract.js';

const page = `<!doctype html><html><body>
<nav><a href="/">Accueil</a><a href="/contact">Contact</a><a href="/location">Location</a></nav>
<h1>Nos biens à louer</h1>
<div class="liste">
  <article><a href="/bien/studio-paris-15-101"><img src="a.jpg"></a><h2><a href="/bien/studio-paris-15-101">Studio meublé</a></h2>
    <span>75015 Paris</span><span>30 m²</span><b>1 200 €</b><a href="/agence/paris-15">Agence Paris 15</a></article>
  <article><a href="/bien/t2-paris-11-102"><h2>2 pièces</h2><p>Paris 11e</p><p>35,5 m²</p><p>1 260 € CC</p></a></article>
  <article><a href="https://www.seloger.com/annonces/123.htm"><h2>Studio</h2><p>Paris 14e</p><p>28 m²</p><p>990 €</p></a></article>
  <article><a href="/bien/parking-103">Parking</a><p>120 €</p></article>
</div>
<footer><a href="/mentions-legales">Mentions</a> 12 m² de bureaux à 300 €</footer>
</body></html>`;

test('repère les annonces et choisit le bon lien de chaque carte', () => {
  const { document } = parseHTML(page);
  const r = extraire(document, 'https://agence.example/location', { exclus: ['seloger.com'] });
  const adresses = r.map((c) => c.url).sort();
  assert.deepEqual(adresses, ['https://agence.example/bien/studio-paris-15-101', 'https://agence.example/bien/t2-paris-11-102']);
  assert.match(r.find((c) => c.url.endsWith('101')).texte, /30 m².*1 200 €/);
});

test('avec un modèle d\'adresse, un bloc qui n\'affiche que le prix suffit', () => {
  const { document } = parseHTML(page);
  const r = extraire(document, 'https://agence.example/location', { lien: '/bien/' });
  assert.equal(r.length, 3);
});

test('un bloc qui contient plusieurs annonces n\'est pas une carte', () => {
  const html = `<body><div><p>Studio 25 m² 900 €</p><p>T2 40 m² 1 500 €</p><p>T3 60 m² 2 100 €</p><a href="/tout">Tout voir</a></div></body>`;
  const { document } = parseHTML(html);
  assert.equal(extraire(document, 'https://x.example/').length, 0);
});
