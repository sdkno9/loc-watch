import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lire, loyer, surface, lieu, meuble, indisponible, date, disponibilite, typeExclu } from '../src/parse.js';

test('cartes réelles : loyer, surface, arrondissement', () => {
  const cas = [
    ['Appartement à louer 1 076.65 €/mois 28 m² | réf. : 914 75011 Paris 11ème Disponible le 4/1/27', 1076.65, 28, 11],
    ['Rent Furnished studioin Paris 13th 1 room | 24.17m² living area with lift €1,050 / mois', 1050, 24.17, 13],
    ['Appartement 2 p. 38 m² paris 12e arrondissement (75012) 1 210 € 32 € / m²', 1210, 38, 12],
    ['Appartement Paris 2 pièce(s) 36.81 m2 2 500 € / mois PARIS 75007', 2500, 36.81, 7],
    ['PARIS XIème 2P 30,70m² 1 065 € CC', 1065, 30.7, 11],
    ['Appartement 1 172 €/mois PARIS (75013) 33 m² • 1 pièce', 1172, 33, 13],
    ['Appartement 2 pièces 46 m² Paris 16e Arrondissement 75116 1 940 € / mois', 1940, 46, 16],
    ['Studio meublé 25 m² Paris 15 Loyer 1.290 € charges comprises', 1290, 25, 15],
    ['Location Appartement 1 pièce de 17.33 m² Paris 550 €', 550, 17.33, null],
  ];
  for (const [texte, l, s, a] of cas) {
    const r = lire(texte);
    assert.equal(r.loyer, l, texte);
    assert.equal(r.surface, s, texte);
    assert.equal(r.arr, a, texte);
  }
});

test('le prix au m² et les petits montants ne sont pas pris pour le loyer', () => {
  assert.equal(loyer('32 € / m² puis 1 210 € par mois'), 1210);
  assert.equal(loyer('dont 50 € de charges, loyer 980 €'), 980);
  assert.equal(loyer('Parking 113 €'), null);
});

test('surface : ignore le m² du prix, accepte la virgule', () => {
  assert.equal(surface('1 210 € 32 € / m²'), null);
  assert.equal(surface('34,51 m²'), 34.51);
  assert.equal(surface('T2 28 m2 au 3e'), 28);
});

test('lieu : banlieue et Paris sans arrondissement', () => {
  assert.equal(lieu('Studio 92300 Levallois-Perret').horsParis, true);
  assert.equal(lieu('Studio à Paris, proche métro').paris, true);
  assert.equal(lieu('Studio à Paris, proche métro').arr, null);
  assert.equal(lieu('Lyon 3e 69003').paris, false);
  assert.equal(lieu('17e arrondissement, rue Jean Leclaire').arr, 17);
});

test('meublé ou non', () => {
  assert.equal(meuble('Studio meublé refait à neuf'), true);
  assert.equal(meuble('2 pièces vide 34 m²'), false);
  assert.equal(meuble('Appartement non meublé'), false);
  assert.equal(meuble('Unfurnished studio'), false);
  assert.equal(meuble('Studio 30 m² avec vide-ordures'), null);
});

test('indisponible : vraies mentions', () => {
  for (const t of [
    'Rent 1,050 Currently rented Rental duration',
    'LOUÉ : candidatures closes',
    "CE PRODUIT N'EST PLUS PROPOSE A LA LOCATION - Situé rue de la Butte aux Cailles",
    'Studio 25 m² Loué',
    'Disponibilité : Immédiate Loué Référence 123',
    "Cette annonce n'est plus disponible",
    'Appartement déjà loué',
  ])
    assert.ok(indisponible(t), t);
});

test('indisponible : faux amis', () => {
  for (const t of [
    'Appartement 2 pièces de 26 m² loué meublé',
    'Loué meublé, bail d’un an',
    'Studio Loué Meublé proche métro',
    'Si vous ne recevez pas de réponse, cela signifie que l’appartement a été réservé.',
    'À louer : charmant studio. Louez votre logement chez nous. LOUER',
    'Loué 980 € charges comprises',
    'sous compromis sous offre DÉJA VU',
    'Disponible immédiatement',
  ])
    assert.equal(indisponible(t), null, t);
});

test('dates et disponibilité', () => {
  assert.equal(date('Disponible le 4/1/27'), '2027-01-04');
  assert.equal(date('à partir du 28/02/2027'), '2027-02-28');
  assert.equal(date('libre le 1er mars 2027'), '2027-03-01');
  assert.equal(date('réf. 2899'), null);
  const d = disponibilite('Studio meublé. Disponible à partir du 31/12/2026. Bail de 3 mois.');
  assert.equal(d.date, '2026-12-31');
  assert.equal(disponibilite('Disponible immédiatement').immediate, true);
  assert.equal(disponibilite('Très beau studio').extrait, null);
});

test('types exclus', () => {
  assert.ok(typeExclu('Bureaux 176 m² paris 16e'));
  assert.ok(typeExclu('Chambre en colocation 12 m²'));
  assert.ok(typeExclu('Résidence étudiant - 18m²'));
  assert.equal(typeExclu('Studio 30 m² avec parking'), null);
});
