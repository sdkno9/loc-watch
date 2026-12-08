// Lecture de la page d'une annonce : titre, texte utile, photo, disponibilité.

import { parseHTML } from 'linkedom';
import { texteDe } from './extract.js';
import { norm, lire, indisponible, disponibilite } from './parse.js';

// Au-delà de ces intertitres, la page parle d'autres biens : on ne lit pas plus loin.
const AUTRES_BIENS = /biens? similaires?|annonces? similaires?|autres? biens|autres? annonces|vous aimerez|ces biens peuvent|à découvrir aussi|nos autres|similar (?:properties|listings|apartments)|other (?:properties|apartments)|view other available|you may also like|dans le même quartier|biens à proximité/i;

export function document(html) {
  return parseHTML(html).document;
}

export function analyserFiche(html, adresse) {
  const doc = document(html);
  const meta = (sel) => doc.querySelector(sel)?.getAttribute('content')?.trim() || null;
  const h1 = doc.querySelector('h1');
  const titre = norm(meta('meta[property="og:title"]') || (h1 ? texteDe(h1) : '') || doc.querySelector('title')?.textContent || '');
  let photo = meta('meta[property="og:image"]') || meta('meta[name="twitter:image"]');
  if (photo) {
    try {
      photo = new URL(photo, adresse).href;
    } catch {
      photo = null;
    }
  }
  for (const el of doc.querySelectorAll('nav, footer, body > header, [role="navigation"]')) el.remove();
  const zone = doc.querySelector('main') || doc.querySelector('article') || doc.body || doc.documentElement;
  if (!photo && zone) {
    // Pas de photo déclarée : première image de la fiche qui n'est ni un logo ni une icône.
    for (const img of zone.querySelectorAll('img')) {
      const src = img.getAttribute('src') || img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || '';
      if (!/\.(jpe?g|webp|png)(\?|$)/i.test(src) || /logo|icon|picto|sprite|avatar|flag|drapeau|marker|pixel/i.test(src)) continue;
      try {
        photo = new URL(src, adresse).href;
        break;
      } catch {}
    }
  }
  let texte = zone ? texteDe(zone) : '';
  if (texte.length < 200 && doc.body) texte = texteDe(doc.body);
  const depart = Math.min(300, Math.floor(texte.length / 3));
  const coupe = texte.slice(depart).search(AUTRES_BIENS);
  if (coupe >= 0) texte = texte.slice(0, depart + coupe);
  const description = norm(meta('meta[property="og:description"]') || meta('meta[name="description"]') || '');

  const enTete = `${titre} ${description}`;
  const infosTitre = lire(enTete);
  const infosTexte = lire(texte.slice(0, 6000));
  return {
    titre,
    photo,
    texte,
    loyer: infosTitre.loyer ?? infosTexte.loyer,
    surface: infosTitre.surface ?? infosTexte.surface,
    arrTitre: infosTitre.arr,
    arrTexte: infosTexte.arr,
    enTete,
    meuble: infosTitre.meuble ?? infosTexte.meuble,
    indisponible: indisponible(`${titre} ${texte}`),
    dispo: disponibilite(texte),
  };
}
