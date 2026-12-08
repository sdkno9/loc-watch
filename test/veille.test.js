import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traiterSource, controleQuotidien, pagesDe, jugerCarte } from '../src/veille.js';
import { composer } from '../src/courriel.js';

const criteres = { loyerMax: 1300, surfaceMin: 24, surfaceMax: 41, arrondissementsExclus: [10, 18, 19, 20], disponibleSousJours: 100 };
const reglages = { maxFichesParSource: 15, domainesExclus: [], parallele: 3, joursDeSuivi: 45, joursDeMemoire: 120 };
const carte = (id, texte) => `<article><a href="/bien/${id}"><h2>Annonce</h2><p>${texte}</p></a></article>`;
const liste = `<html><body><main>
${carte(1, 'Studio meublé 30 m² Paris 15e 1 200 €')}
${carte(2, 'Studio 28 m² Paris 11e 1 100 €')}
${carte(3, '2 pièces 38 m² Paris 12e 1 900 €')}
${carte(4, 'Studio 27 m² Paris 18e 1 000 €')}
${carte(5, 'Studio 26 m² Paris 14e 1 150 €')}
${carte(6, 'Studio 29 m² 92300 Levallois 1 050 €')}
</main></body></html>`;
const fiche = (corps) => `<html><head><meta property="og:image" content="/photo.jpg"></head><body><nav>Loué Vendu</nav><main><h1>Studio</h1>${corps}</main></body></html>`;
const pages = {
  'https://a.example/location': liste,
  'https://a.example/bien/1': fiche('<p>Studio meublé 30 m², Paris 15e. Loyer 1 200 € CC.</p><p>Disponible à partir du 04/01/2027.</p><h2>Biens similaires</h2><p>Studio Loué</p>'),
  'https://a.example/bien/2': fiche('<span class="badge">Loué</span><p>Studio 28 m² Paris 11e, 1 100 €. Disponibilité : immédiate.</p>'),
  'https://a.example/bien/5': fiche('<p>Studio 26 m² Paris 14e 1 150 €. Disponible à partir du 01/09/2027.</p>'),
};
function fauxLecteur(pagesServies) {
  const lues = [];
  return {
    lues,
    tempsEcoule: false,
    async lire(url) {
      lues.push(url);
      const html = pagesServies[url];
      return html ? { status: 200, url, html } : { status: 404, url, html: '' };
    },
  };
}
const source = { nom: 'Agence A', urls: ['https://a.example/location'], mode: 'http' };

test('un passage : signale, écarte, mémorise', async () => {
  const etat = { annonces: {}, sources: {} };
  const lecteur = fauxLecteur(pages);
  const ctx = { lecteur, etat, criteres, reglages, jour: '2026-12-08', maintenant: Date.parse('2026-12-08T10:00:00Z') };
  const st = await traiterSource(source, ctx);
  assert.equal(st.candidats, 6);
  assert.equal(st.retenus, 3);
  assert.deepEqual(st.motifs, { loyer: 1, arrondissement: 1, 'hors Paris': 1 });
  assert.deepEqual(st.signalees, ['https://a.example/bien/1']);
  const a1 = etat.annonces['https://a.example/bien/1'];
  assert.equal(a1.statut, 'signalee');
  assert.equal(a1.arr, 15);
  assert.equal(a1.meuble, true);
  assert.equal(a1.photo, 'https://a.example/photo.jpg');
  assert.match(a1.dispo, /04\/01\/2027/);
  assert.equal(etat.annonces['https://a.example/bien/2'].statut, 'indisponible');
  assert.equal(etat.annonces['https://a.example/bien/5'].statut, 'ecartee');
  assert.match(etat.annonces['https://a.example/bien/5'].raison, /trop tard/);
  // Les fiches hors critères d'après la liste ne sont jamais ouvertes.
  assert.ok(!lecteur.lues.includes('https://a.example/bien/3'));

  // Deuxième passage : tout est connu, aucune fiche relue.
  const lecteur2 = fauxLecteur(pages);
  const st2 = await traiterSource(source, { ...ctx, lecteur: lecteur2 });
  assert.equal(st2.connus, 3);
  assert.deepEqual(lecteur2.lues, ['https://a.example/location']);

  // Contrôle du lendemain : la fiche 1 affiche maintenant « Loué ».
  const lecteur3 = fauxLecteur({ ...pages, 'https://a.example/bien/1': fiche('<span>Loué</span><p>Studio 30 m²</p>') });
  const retirees = await controleQuotidien({ sources: [source], lecteur: lecteur3, etat, jour: '2026-12-09', reglages });
  assert.deepEqual(retirees, ['https://a.example/bien/1']);
  assert.equal(etat.annonces['https://a.example/bien/1'].indispoEnvoye, false);
});

test('panne : mémorisée puis effacée', async () => {
  const etat = { annonces: {}, sources: {} };
  const ctx = { etat, criteres, reglages, jour: '2026-12-08', maintenant: Date.parse('2026-12-08T10:00:00Z') };
  const st = await traiterSource(source, { ...ctx, lecteur: fauxLecteur({}) });
  assert.deepEqual(st.erreurs, ['HTTP 404']);
  assert.ok(etat.sources['Agence A'].enEchecDepuis);
  await traiterSource(source, { ...ctx, lecteur: fauxLecteur(pages) });
  assert.equal(etat.sources['Agence A'].enEchecDepuis, undefined);
});

test('une annonce de vente est écartée dès la liste', () => {
  const avis = jugerCarte({ texte: 'Studio 30 m² Paris 15e 350 000 € honoraires 1 200 €' }, {}, criteres, {});
  assert.equal(avis.raison, 'vente');
});

test('pagination et e-mail', () => {
  const p = pagesDe({ urls: ['https://x.example/l?p={p}', { url: 'https://x.example/s', arr: 12 }], pages: 3 });
  assert.deepEqual(p[0].adresses, ['https://x.example/l?p=1', 'https://x.example/l?p=2', 'https://x.example/l?p=3']);
  assert.equal(p[1].arr, 12);
  const m = composer({ nouvelles: [{ url: 'https://a.example/bien/1', source: 'Agence A', titre: 'Studio <b>', loyer: 1200, surface: 30, arr: 15, meuble: true, dispo: null, drapeaux: [] }], retirees: [], problemes: [], quand: 'mardi', initial: false });
  assert.equal(m.sujet, 'Veille location : 1 nouvelle annonce');
  assert.match(m.html, /Paris 15e · 30 m² · 1[\s  ]200 €/);
  assert.ok(!m.html.includes('<b>'));
});
