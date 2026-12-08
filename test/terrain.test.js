// Cas tirés du premier passage sur les vrais sites.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { lieu, date } from '../src/parse.js';
import { extraire } from '../src/extract.js';
import { traiterSource, jugerCarte } from '../src/veille.js';

const criteres = { loyerMax: 1300, surfaceMin: 24, surfaceMax: 41, arrondissementsExclus: [10, 18, 19, 20], disponibleSousJours: 100 };
const reglages = { maxFichesParSource: 15, domainesExclus: [] };

test('« PARIS 1 409 € » n\'est pas le 1er arrondissement', () => {
  assert.equal(lieu('Location Bureaux 1 pièce - 35m² - Grenelle PARIS 1 409 €').arr, null);
  assert.equal(lieu('Studio Paris 15 1 250 €').arr, 15);
});

test('codes postaux hors Paris, références ignorées', () => {
  assert.equal(lieu('Studio 27 m² MONTROUGE 92120').horsParis, true);
  assert.equal(lieu('Appartement Lyon 69003 35 m²').horsParis, true);
  assert.equal(lieu('Réf : 69123 studio à Paris').horsParis, false);
  assert.equal(lieu('Studio 30 m² 75015 Paris, proche 92130').horsParis, false);
});

test('dates : tirets et anglais', () => {
  assert.equal(date('Disponible à partir du 31-05-2027'), '2027-05-31');
  assert.equal(date('Availability to be confirmed: 30 June 2027'), '2027-06-30');
  assert.equal(date('Available from 14 Sept. 2029'), '2029-09-14');
});

test('liens écartés : autre site, rubrique du menu, bloc à deux annonces', () => {
  const html = `<body><div class="liste">
    <div class="rang"><div class="bien"><a href="/annonces/fiches/7_61/parking-box.html">Parking / box</a> Loyer 150 €</div>
      <div class="bien"><a href="/annonces/fiches/3_43/appartement-2-pieces.html">Appartement 2 pièces</a> 35 m² Paris 17e 1 270 €</div></div>
    <div class="bien"><a href="https://view.visite360.example/abc">Visite</a><a href="/annonces/fiches/3_44/studio.html">Studio</a> 28 m² Paris 5e 1 150 €</div>
    <div class="promo"><a href="/louer/">Louer</a> un studio de 30 m² dès 900 €</div>
  </div></body>`;
  const r = extraire(parseHTML(html).document, 'https://agence.example/annonces/Location.html');
  assert.deepEqual(r.map((c) => c.url).sort(), ['https://agence.example/annonces/fiches/3_43/appartement-2-pieces.html', 'https://agence.example/annonces/fiches/3_44/studio.html']);
});

test('carte : date trop lointaine et adresse de parking', () => {
  const jour = '2026-12-08';
  assert.equal(jugerCarte({ url: 'https://x.example/a/1', texte: 'Studio meublé 30 m² 1 200 € Disponible à partir du 31-05-2027 Paris 1°' }, { arr: 1 }, criteres, {}, jour).raison, 'libre trop tard');
  assert.equal(jugerCarte({ url: 'https://x.example/a/1', texte: 'Studio meublé 30 m² 1 200 € Disponible à partir du 31-12-2026' }, { arr: 1 }, criteres, {}, jour).ok, true);
  assert.equal(jugerCarte({ url: 'https://x.example/fiches/7/parking-box-stationnement.html', texte: 'Loyer 1 270 € 35 m²' }, {}, criteres, {}, jour).raison, 'type de bien');
});

test('un bien de Lyon ou de Montrouge n\'est pas pris pour Paris', async () => {
  const carte = (href, t) => `<article><a href="${href}"><p>${t}</p></a></article>`;
  const fiche = (titre, corps) => `<html><body><main><h1>${titre}</h1><p>${corps}</p><p>Agence : 12 rue de la Paix, Paris 9e. Disponible immédiatement.</p></main></body></html>`;
  const pages = {
    'https://b.example/locations': `<body><main>${carte('/locations/appartement-lyon-1-pieces-35m2-2934', 'Appartement 1 pièce 35,17 m² 726 €')}${carte('/fr/bien-montrouge-92120-studio-27m2-3610', 'Studio 27 m² 881 €')}${carte('/locations/studio-paris-15-3611', 'Studio 29 m² 1 100 €')}</main></body>`,
    'https://b.example/locations/appartement-lyon-1-pieces-35m2-2934': fiche('Appartement Lyon 1 pièce', '35,17 m² pour 726 €'),
    'https://b.example/fr/bien-montrouge-92120-studio-27m2-3610': fiche('Studio de 27 m²', '881 € charges comprises'),
    'https://b.example/locations/studio-paris-15-3611': fiche('Studio', '29 m² pour 1 100 €'),
  };
  const lecteur = { tempsEcoule: false, async lire(url) { return pages[url] ? { status: 200, url, html: pages[url] } : { status: 404, url, html: '' }; } };
  const etat = { annonces: {}, sources: {} };
  const st = await traiterSource({ nom: 'B', urls: ['https://b.example/locations'], mode: 'http' }, { lecteur, etat, criteres, reglages, jour: '2026-12-08', maintenant: Date.now() });
  assert.deepEqual(st.signalees, ['https://b.example/locations/studio-paris-15-3611']);
  assert.equal(etat.annonces['https://b.example/locations/studio-paris-15-3611'].arr, 15);
  assert.equal(st.ecartees.length, 2);
});
