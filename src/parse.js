// Lecture des informations d'une annonce à partir de son texte : loyer, surface, arrondissement,
// meublé ou non, disponibilité. Fonctions pures, sans réseau.

const ESPACES = /[    ]/g;

/** Texte sur une ligne, espaces normalisés. */
export function norm(s) {
  return (s || '').replace(ESPACES, ' ').replace(/\s+/g, ' ').trim();
}

function nombre(entier, decimales) {
  const v = parseInt(entier.replace(/[ .,]/g, ''), 10);
  return decimales ? v + parseInt(decimales, 10) / 10 ** decimales.length : v;
}

/** Tous les montants en euros du texte, dans l'ordre, hors prix au m². */
export function montants(texte) {
  const t = norm(texte);
  const trouves = [];
  // « 1 250 € », « 1.250 € », « 1 076,65 € », « 980 euros »
  const apres = /(\d{1,3}(?:[ .,]\d{3})+|\d+)(?:[.,](\d{1,2}))?\s*(?:€|euros?\b|eur\b)(\s*(?:\/|par)\s*m\s?(?:²|2(?![\d\w])))?/gi;
  // « €1,050 »
  const avant = /€\s*(\d{1,3}(?:[ .,]\d{3})+|\d+)(?:[.,](\d{1,2}))?(?!\d)/g;
  let m;
  while ((m = apres.exec(t))) if (!m[3]) trouves.push({ i: m.index, v: nombre(m[1], m[2]) });
  while ((m = avant.exec(t))) trouves.push({ i: m.index, v: nombre(m[1], m[2]) });
  return trouves.sort((a, b) => a.i - b.i).map((x) => x.v);
}

/** Loyer mensuel : premier montant plausible (300 à 20 000 €). */
export function loyer(texte) {
  return montants(texte).find((v) => v >= 300 && v <= 20000) ?? null;
}

/** Toutes les surfaces plausibles du texte (9 à 400 m²), sans doublon. */
export function surfaces(texte) {
  const t = norm(texte);
  const re = /(\d{1,3}(?:[.,]\d{1,2})?)\s*m\s?(?:²|2(?![\d\w])|&sup2;)/gi;
  const vues = [];
  let m;
  while ((m = re.exec(t))) {
    const v = parseFloat(m[1].replace(',', '.'));
    if (v >= 9 && v <= 400 && !vues.includes(v)) vues.push(v);
  }
  return vues;
}

export function surface(texte) {
  return surfaces(texte)[0] ?? null;
}

const ROMAINS = { I: 1, V: 5, X: 10 };
function romain(s) {
  let total = 0;
  for (let i = 0; i < s.length; i++) {
    const v = ROMAINS[s[i]];
    const suivant = ROMAINS[s[i + 1]] || 0;
    total += v < suivant ? -v : v;
  }
  return total;
}

/**
 * Localisation : arrondissement de Paris (1 à 20) si on le trouve, et deux indices,
 * « paris » (le texte parle de Paris) et « horsParis » (code postal de banlieue).
 */
export function lieu(texte) {
  const t = norm(texte);
  let arr = null;
  let m = t.match(/\b75[01](\d{2})\b/);
  if (m && +m[1] >= 1 && +m[1] <= 20) arr = +m[1];
  if (!arr) {
    m = t.match(/Paris[\s\-]*(\d{1,2})\s*(?:er|e|è|ème|eme|ième|st|nd|rd|th)(?![\wé])/i);
    if (m && +m[1] >= 1 && +m[1] <= 20) arr = +m[1];
  }
  if (!arr) {
    m = t.match(/(?<![\wé])(\d{1,2})\s*(?:er|e|è|ème|eme|ième)\s+arr/i);
    if (m && +m[1] >= 1 && +m[1] <= 20) arr = +m[1];
  }
  if (!arr) {
    m = t.match(/(?:Paris|PARIS)\s+([XVI]{1,5})(?:e|è|ème|eme|er|E|ÈME|EME|ER)?(?![\wé])/);
    if (m) {
      const v = romain(m[1]);
      if (v >= 1 && v <= 20) arr = v;
    }
  }
  if (!arr) {
    // « Paris 15 », mais pas « Paris 2 pièces » ni « Paris 30 m² »
    m = t.match(/Paris[\s\-]+(\d{1,2})(?![\d.,])(?!\s\d{3}(?:[.,]\d+)?\s*(?:€|euro))(?!\s*(?:pi[èe]ce|p\b|chambre|ch\b|m\s?[²2]|€|euro))/i);
    if (m && +m[1] >= 1 && +m[1] <= 20) arr = +m[1];
  }
  const paris = arr !== null || /\bparis\b/i.test(t) || /\b75\d{3}\b/.test(t);
  const horsParis = arr === null && !/\b75\d{3}\b/.test(t) && autreCodePostal(t);
  return { arr, paris, horsParis };
}

/** Vrai si le texte contient un code postal français qui n'est pas parisien (et pas une référence d'annonce). */
function autreCodePostal(t) {
  for (const m of t.matchAll(/(?<![\d.,])(?!75)(?:0[1-9]|[1-8]\d|9[0-5])\d{3}(?![\d.,]|\s*(?:€|m\s?[²2]|euros?))/g)) {
    const avant = t.slice(Math.max(0, m.index - 14), m.index);
    if (/(?:r\s?[ée]\s?f\w*|n°|mandat|lot|id)\W{0,4}$/i.test(avant)) continue;
    return true;
  }
  return false;
}

/** true = meublé, false = vide, null = non précisé. */
export function meuble(texte) {
  const t = norm(texte);
  if (/non[\s-]meubl|\bvide\b(?!-)|\bnu[e]?\b|unfurnished/i.test(t)) return false;
  if (/meubl|furnished/i.test(t)) return true;
  return null;
}

/** Bien qui n'est pas un logement à louer à l'année. */
export function typeExclu(texte) {
  const t = norm(texte);
  const m = t.match(/\bbureaux?\b|local (?:commercial|d['’]activit)|fonds de commerce|\bcoloc|coliving|r[ée]sidence [ée]tudiant|student residence|location saisonni|\bboutique\b/i);
  if (m) return m[0].toLowerCase();
  return null;
}

/**
 * Indices qu'une annonce n'est plus à louer. Renvoie la mention trouvée, ou null.
 * Ne retient pas « loué meublé », « loué vide » et autres tournures où le mot décrit le bail.
 */
export function indisponible(texte) {
  const t = norm(texte);
  let m = t.match(
    /currently rented|already (?:rented|let)|d[ée]j[àa] lou[ée]e?|candidatures? clos|n['’]est plus (?:disponible|propos[ée]e?|en ligne)|n['’]existe plus|plus propos[ée]e? [àa] la location|annonce (?:expir[ée]e|supprim[ée]e|retir[ée]e|d[ée]sactiv[ée]e|archiv[ée]e)|bien (?:d[ée]j[àa] )?lou[ée](?![\wé])(?!\s+(?:meubl|non|vide|nu))|no longer available|not available anymore/i,
  );
  if (m) return m[0];
  // Badge « Loué » ou « LOUÉ » isolé (majuscule initiale), pas suivi d'un mot qui décrit le bail ou d'un prix.
  m = t.match(/(?<![\wé])(?:Lou[ée]e?|LOU[ÉE]E?)(?![\wé])(?!\s*(?:[Mm]eubl|[Nn]on\b|[Vv]ide|[Nn]u[e]?\b|avec|en\b|[àa]\b|au\b|par\b|pour|sous|jusqu|depuis|\d|:))/);
  if (m) return m[0];
  return null;
}

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** Première date du texte (jj/mm/aaaa, jj/mm/aa ou « 4 janvier 2027 »), en AAAA-MM-JJ. */
export function date(texte) {
  const t = norm(texte);
  let m = t.match(/(?<!\d)(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})(?!\d)/);
  if (m) {
    const [j, mo] = [+m[1], +m[2]];
    const a = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    if (j >= 1 && j <= 31 && mo >= 1 && mo <= 12 && a >= 2020 && a <= 2100) return iso(a, mo, j);
  }
  m = t.match(/(?<!\d)(\d{1,2})(?:er)?\s+(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)\s+(\d{4})/i);
  if (m) {
    const nom = m[2].toLowerCase().replace('fevrier', 'février').replace('aout', 'août').replace('decembre', 'décembre');
    const mo = MOIS.indexOf(nom) + 1;
    if (mo > 0) return iso(+m[3], mo, +m[1]);
  }
  m = t.match(/(?<!\d)(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{4})/i);
  if (m) return iso(+m[3], ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[2].toLowerCase()) + 1, +m[1]);
  return null;
}

function iso(a, m, j) {
  return `${a}-${String(m).padStart(2, '0')}-${String(j).padStart(2, '0')}`;
}

/**
 * Mention de disponibilité : l'extrait tel qu'écrit, et la date si elle est lisible.
 * Ne retient qu'une mention qui donne une date ou dit « tout de suite » ; le reste est trop vague pour être affiché.
 */
export function disponibilite(texte) {
  const t = norm(texte);
  const re = /(?:disponib\w*|available|availability|libre (?:le|au|d[èe]s|imm[ée]diatement|de suite|à partir))[^.|•]{0,70}/gi;
  for (const m of t.matchAll(re)) {
    const extrait = m[0].trim();
    if (/calendar updated|mis[e]? à jour|calendrier/i.test(extrait)) continue;
    const tout = extrait.match(/imm[ée]diat\w*|maintenant|de suite|\bnow\b|immediately/i);
    const quand = date(extrait);
    if (quand) {
      // On coupe juste après la date : ce qui suit appartient à une autre rubrique de la page.
      const annee = extrait.match(/^.*?(?:\d{1,2}[\/.\-]\d{1,2}[\/.\-](?:\d{4}|\d{2})|\d{1,2}(?:er)?\s+[A-Za-zéûÉ]+\.?\s+\d{4})/);
      return { extrait: (annee ? annee[0] : extrait).trim(), date: quand, immediate: false };
    }
    if (tout) return { extrait: extrait.slice(0, tout.index + tout[0].length).trim(), date: null, immediate: true };
  }
  return { extrait: null, date: null, immediate: false };
}

/** Lit d'un coup tout ce qu'on sait tirer d'un texte d'annonce. */
export function lire(texte) {
  return { loyer: loyer(texte), surface: surface(texte), ...lieu(texte), meuble: meuble(texte) };
}
