// Repère les annonces dans une page de liste, sans connaître le site à l'avance.
// Idée : une annonce est un lien dont le plus petit bloc englobant affiche un prix en euros et une surface en m².

import { norm, surfaces } from './parse.js';

const IGNORES = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|IFRAME)$/i;
const LIEN_PARASITE = /contact|agence[s]?\/|mentions|estimation|login|connexion|compte|favori|selection|alerte|honoraires|bar[èe]me|facebook|twitter|linkedin|instagram|whatsapp|mailto:|tel:|javascript:/i;

/** Texte visible d'un élément, les morceaux séparés par des espaces. */
export function texteDe(el, cache) {
  if (cache?.has(el)) return cache.get(el);
  const morceaux = [];
  (function visiter(n) {
    for (const c of n.childNodes || []) {
      if (c.nodeType === 3) morceaux.push(c.nodeValue);
      else if (c.nodeType === 1 && !IGNORES.test(c.nodeName)) visiter(c);
    }
  })(el);
  const t = norm(morceaux.join(' '));
  cache?.set(el, t);
  return t;
}

const A_PRIX = /€|\beuros?\b/i;
const A_SURFACE = /\d\s*m\s?(?:²|2(?![\d\w]))/i;

/**
 * Renvoie les annonces candidates d'une page : [{ url, texte }].
 * options.lien : expression régulière que l'adresse d'une annonce doit respecter (facultatif).
 * options.exclus : domaines dont on ne veut aucun lien.
 */
export function extraire(document, adressePage, options = {}) {
  const lien = options.lien ? new RegExp(options.lien, 'i') : null;
  const exclus = options.exclus || [];
  const tailleMax = options.tailleMax || 900;
  const cache = new Map();
  const page = sansAncre(adressePage);
  const cartes = new Map(); // texte de la carte -> Map(adresse -> nombre de liens)
  const formes = new Map(); // bloc -> formes des adresses de ses liens

  for (const a of document.querySelectorAll('a[href]')) {
    const brut = a.getAttribute('href') || '';
    if (!brut || brut.startsWith('#') || /^(mailto|tel|javascript|sms):/i.test(brut)) continue;
    let url;
    try {
      url = new URL(brut, adressePage);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol)) continue;
    url.hash = '';
    const adresse = url.href;
    if (adresse === page) continue;
    if (exclus.some((d) => url.hostname === d || url.hostname.endsWith('.' + d))) continue;
    if (lien && !lien.test(adresse)) continue;
    if (options.sansParametres) {
      url.search = '';
    }
    const adresseFinale = url.href;
    if (!lien) {
      // Sans modèle d'adresse : une annonce est sur le même site, à une adresse qui a un numéro ou au moins deux niveaux.
      if (domaine(url.hostname) !== domaine(new URL(adressePage).hostname)) continue;
      const niveaux = url.pathname.split('/').filter(Boolean).length;
      if (niveaux < 2 && !/\d/.test(url.pathname + url.search)) continue;
    }

    // Remonte jusqu'au plus petit bloc qui affiche un prix et une surface.
    let el = a;
    let carte = null;
    let repli = null;
    for (let niveau = 0; niveau < 9 && el; niveau++, el = el.parentElement) {
      const t = texteDe(el, cache);
      if (t.length > tailleMax) break;
      // Plus de deux surfaces différentes : ce bloc contient plusieurs annonces, on est sorti de la carte.
      if (surfaces(t).length > 2) break;
      // Le bloc contient un lien vers une autre annonce (adresse de même forme) : même conclusion.
      if (niveau > 0 && autresAnnonces(el, url, adressePage, formes)) break;
      if (A_PRIX.test(t)) {
        if (!repli) repli = t;
        if (A_SURFACE.test(t)) {
          carte = t;
          break;
        }
      }
    }
    // Avec un modèle d'adresse fourni, un bloc qui n'affiche que le prix suffit.
    if (!carte && lien && repli) carte = repli;
    if (!carte) continue;

    if (!cartes.has(carte)) cartes.set(carte, new Map());
    const liens = cartes.get(carte);
    liens.set(adresseFinale, (liens.get(adresseFinale) || 0) + 1);
  }

  // Une carte peut contenir plusieurs liens (annonce, agence, favoris) : on garde le plus probable.
  const parAdresse = new Map();
  for (const [texte, liens] of cartes) {
    let meilleur = null;
    let meilleurScore = -Infinity;
    for (const [adresse, n] of liens) {
      const chemin = new URL(adresse).pathname + new URL(adresse).search;
      let score = n * 2 + Math.min(chemin.length, 80) / 10;
      if (/\d/.test(chemin)) score += 10;
      if (lien) score += 100;
      if (LIEN_PARASITE.test(adresse)) score -= 50;
      if (score > meilleurScore) {
        meilleurScore = score;
        meilleur = adresse;
      }
    }
    if (!meilleur || meilleurScore < 0) continue;
    const deja = parAdresse.get(meilleur);
    if (!deja || deja.length > texte.length) parAdresse.set(meilleur, texte);
  }
  return [...parAdresse].map(([url, texte]) => ({ url, texte }));
}

function domaine(hote) {
  return hote.replace(/^www\./, '').split('.').slice(-2).join('.');
}

/** Forme d'une adresse : site, premier niveau et nombre de niveaux. Deux annonces d'un même site ont la même forme. */
function forme(url) {
  const niveaux = url.pathname.split('/').filter(Boolean);
  return `${url.hostname}/${niveaux[0] || ''}/${niveaux.length}/${[...url.searchParams.keys()].join(',')}`;
}

function autresAnnonces(el, url, adressePage, formes) {
  if (!formes.has(el)) {
    const vues = new Map();
    for (const a of el.querySelectorAll('a[href]')) {
      try {
        const u = new URL(a.getAttribute('href'), adressePage);
        u.hash = '';
        const f = forme(u);
        if (!vues.has(f)) vues.set(f, new Set());
        vues.get(f).add(u.pathname + u.search);
      } catch {}
    }
    formes.set(el, vues);
  }
  const memes = formes.get(el).get(forme(url));
  return memes ? memes.size > 1 : false;
}

function sansAncre(adresse) {
  try {
    const u = new URL(adresse);
    u.hash = '';
    return u.href;
  } catch {
    return adresse;
  }
}
