// Cœur de la veille : pour chaque site, lire les pages de liste, repérer les annonces qui passent les critères,
// ouvrir la fiche des nouvelles pour vérifier qu'elles sont disponibles, et tenir l'état à jour.

import { extraire } from './extract.js';
import { document, analyserFiche } from './fiche.js';
import { lire, lieu, typeExclu, indisponible, montants, disponibilite } from './parse.js';

/** Pages de liste d'une source : [{ adresses: [...], arr, paris, methode, corps }]. */
export function pagesDe(source) {
  return (source.urls || []).map((u) => {
    const e = typeof u === 'string' ? { url: u } : u;
    const pages = e.pages ?? source.pages ?? 1;
    const debut = e.pageDebut ?? source.pageDebut ?? 1;
    const adresses = e.url.includes('{p}') ? Array.from({ length: pages }, (_, i) => e.url.replace('{p}', String(debut + i))) : [e.url];
    return { adresses, arr: e.arr ?? null, paris: e.paris ?? source.paris ?? false, methode: e.methode, corps: e.corps };
  });
}

/** Juge une carte de liste d'après ce qu'elle affiche. Ce qui manque sera lu sur la fiche. */
export function jugerCarte(carte, entree, criteres, source, jour) {
  const infos = lire(carte.texte);
  if (entree.arr) infos.arr = entree.arr;
  const rejet = (raison) => ({ ok: false, raison, infos });
  const type = typeExclu(carte.texte);
  if (type) return rejet('type de bien');
  if (carte.url && /parking|stationnement|garage|bureau|local-commercial|commerce/i.test(carte.url)) return rejet('type de bien');
  if (/parking|\bbox\b|garage|\bcave\b/i.test(carte.texte) && infos.surface === null && Math.min(...montants(carte.texte), Infinity) < 300) return rejet('type de bien');
  if (montants(carte.texte).some((v) => v > 20000)) return rejet('vente');
  if (infos.loyer !== null && infos.loyer > criteres.loyerMax) return rejet('loyer');
  if (infos.surface !== null && (infos.surface < criteres.surfaceMin || infos.surface > criteres.surfaceMax)) return rejet('surface');
  if (infos.arr && criteres.arrondissementsExclus.includes(infos.arr)) return rejet('arrondissement');
  if (infos.horsParis) return rejet('hors Paris');
  const dispo = disponibilite(carte.texte);
  if (jour && dispo.date && dispo.date > ajouterJours(jour, criteres.disponibleSousJours)) return rejet('libre trop tard');
  if (indisponible(carte.texte) || (source.indispo && new RegExp(source.indispo).test(carte.texte))) return rejet('déjà loué');
  return { ok: true, infos };
}

function ajouterJours(jour, n) {
  const d = new Date(jour + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Photo déduite de l'adresse de la fiche, pour un site dont on connaît le rangement des images. */
function photoPropre(source, url) {
  if (!source.photo) return null;
  const m = new RegExp(source.photo.motif).exec(url);
  return m ? source.photo.modele.replace('$1', m[1]) : null;
}

function accueil(adresse) {
  try {
    return ['', '/'].includes(new URL(adresse).pathname);
  } catch {
    return false;
  }
}

/** Lit la fiche d'une annonce et décide de son sort. Renvoie l'entrée d'état, ou null si la fiche est illisible. */
export async function examinerFiche({ url, carte, infos, entree, source, mode, lecteur, criteres, jour }) {
  const r = await lecteur.lire(url, mode);
  if (r.erreur) return { erreur: r.erreur };
  const base = { source: source.nom, vuLe: jour, envoye: false };
  const retiree = (raison) => ({ ...base, titre: (carte?.texte || '').slice(0, 120), loyer: infos.loyer, surface: infos.surface, arr: infos.arr, statut: 'indisponible', raison });
  if (r.status === 404 || r.status === 410) return retiree('fiche retirée du site');
  if (r.status >= 400) return { erreur: `HTTP ${r.status}` };
  if (accueil(r.url) && !accueil(url)) return retiree("fiche retirée : renvoi vers l'accueil");

  const f = analyserFiche(r.html, r.url);
  const a = {
    ...base,
    titre: (f.titre || carte?.texte || '').slice(0, 140),
    loyer: infos.loyer ?? f.loyer,
    surface: infos.surface ?? f.surface,
    arr: null,
    meuble: infos.meuble ?? f.meuble,
    dispo: (disponibilite(carte?.texte || '').extrait || f.dispo.extrait || '').slice(0, 90) || null,
    photo: photoPropre(source, url) || f.photo,
    drapeaux: [],
  };
  // Où est le bien ? On ne croit que la carte, le titre de la fiche et l'adresse de la page ; le reste du texte
  // (adresse de l'agence, quartiers voisins) ne sert qu'à préciser l'arrondissement quand Paris est déjà établi.
  let adresseLisible = url;
  try {
    adresseLisible = decodeURIComponent(new URL(url).pathname);
  } catch {}
  const preuve = lieu(`${carte?.texte || ''} ${f.enTete}`);
  const preuveAdresse = lieu(adresseLisible.replace(/[\/\-_+.,]/g, ' '));
  const horsParis = preuve.arr === null && (preuve.horsParis || preuveAdresse.horsParis);
  const parisEtabli = entree.paris || preuve.paris || preuveAdresse.paris;
  a.arr = entree.arr ?? infos.arr ?? f.arrTitre ?? preuve.arr ?? preuveAdresse.arr ?? (parisEtabli && !horsParis ? f.arrTexte : null);
  const propre = source.indispo ? new RegExp(source.indispo).exec(f.texte) : null;
  const mention = f.indisponible || (propre ? propre[0] : null);
  const exclure = (statut, raison) => ({ ...a, statut, raison });
  if (mention) return exclure('indisponible', `mention « ${mention} »`);
  if (a.loyer == null) return exclure('ecartee', 'loyer non lu');
  if (a.loyer > criteres.loyerMax) return exclure('ecartee', 'loyer');
  if (a.surface != null && (a.surface < criteres.surfaceMin || a.surface > criteres.surfaceMax)) return exclure('ecartee', 'surface');
  if (a.arr && criteres.arrondissementsExclus.includes(a.arr)) return exclure('ecartee', 'arrondissement');
  if (!a.arr && (horsParis || !parisEtabli)) return exclure('ecartee', 'hors Paris');
  if (f.dispo.date && f.dispo.date > ajouterJours(jour, criteres.disponibleSousJours)) return exclure('ecartee', `libre trop tard (${f.dispo.date})`);
  if (infos.loyer == null) a.drapeaux.push('loyer (lu sur la fiche, pas sur la liste)');
  if (a.surface == null) a.drapeaux.push('surface');
  if (!a.arr) a.drapeaux.push('arrondissement');
  return { ...a, statut: 'signalee' };
}

/** Traite une source. Met à jour etat.annonces et etat.sources, renvoie les chiffres du passage. */
export async function traiterSource(source, { lecteur, etat, criteres, reglages, jour, maintenant }) {
  const st = { nom: source.nom, mode: '', pages: 0, statuts: {}, candidats: 0, retenus: 0, connus: 0, signalees: [], indisponibles: [], ecartees: [], motifs: {}, erreurs: [], exemple: null, saute: false };
  const es = (etat.sources[source.nom] ||= {});

  if (source.toutesLesMinutes && es.dernierPassage && maintenant - Date.parse(es.dernierPassage) < (source.toutesLesMinutes - 10) * 60000) {
    st.saute = true;
    return st;
  }

  const impose = source.mode && source.mode !== 'auto' ? source.mode : null;
  let mode = impose || es.mode || 'http';
  const candidats = new Map();
  let pagesLues = 0;
  let coupe = false; // passage interrompu par la durée maximale : ce n'est pas une panne du site

  const lirePages = async (m) => {
    for (const entree of pagesDe(source)) {
      for (const adresse of entree.adresses) {
        const r = await lecteur.lire(adresse, m, entree);
        st.pages++;
        if (r.erreur?.startsWith('durée maximale')) {
          coupe = true;
          if (!st.erreurs.includes(r.erreur)) st.erreurs.push(r.erreur);
          return;
        }
        if (r.erreur || r.status >= 400) {
          const quoi = r.erreur || `HTTP ${r.status}`;
          if (!st.erreurs.includes(quoi)) st.erreurs.push(quoi);
          if (r.status) st.statuts[r.status] = (st.statuts[r.status] || 0) + 1;
          break;
        }
        pagesLues++;
        st.statuts[r.status] = (st.statuts[r.status] || 0) + 1;
        let nouveaux = 0;
        for (const c of extraire(document(r.html), r.url, { lien: source.lien, exclus: reglages.domainesExclus, sansParametres: source.sansParametres })) {
          if (candidats.has(c.url)) continue;
          candidats.set(c.url, { ...c, entree });
          nouveaux++;
        }
        if (nouveaux === 0) break; // page vide ou répétée : inutile d'aller plus loin
      }
    }
  };

  await lirePages(mode);
  // Rien trouvé par simple requête : le site s'affiche peut-être en JavaScript. On essaie le navigateur, une fois par semaine au plus.
  const essaiAncien = !es.modeLe || es.modeLe < ajouterJours(jour, -7);
  if (candidats.size === 0 && !impose && mode === 'http' && essaiAncien && pagesLues > 0) {
    await lirePages('navigateur');
    es.modeLe = jour;
    if (candidats.size > 0) {
      es.mode = 'navigateur';
      mode = 'navigateur';
    }
  }
  st.mode = mode;
  st.candidats = candidats.size;
  if (source.toutesLesMinutes) es.dernierPassage = new Date(maintenant).toISOString();

  // Suivi des pannes : une source est en panne quand aucune de ses pages n'a pu être lue.
  if (pagesLues === 0 && coupe) {
    // rien à conclure
  } else if (pagesLues === 0) {
    es.enEchecDepuis ||= new Date(maintenant).toISOString();
  } else if (es.enEchecDepuis) {
    delete es.enEchecDepuis;
    delete es.alerte;
  }

  let fiches = 0;
  for (const [url, c] of candidats) {
    if (!st.exemple) st.exemple = `${c.texte.slice(0, 110)} → ${url}`;
    const avis = jugerCarte(c, c.entree, criteres, source, jour);
    if (!avis.ok) {
      st.motifs[avis.raison] = (st.motifs[avis.raison] || 0) + 1;
      continue;
    }
    st.retenus++;
    if (etat.annonces[url]) {
      st.connus++;
      continue;
    }
    if (fiches >= (source.maxFiches ?? reglages.maxFichesParSource) || lecteur.tempsEcoule) continue; // le reste au prochain passage
    fiches++;
    const a = await examinerFiche({ url, carte: c, infos: avis.infos, entree: c.entree, source, mode, lecteur, criteres, jour });
    if (a.erreur) {
      const quoi = `fiche illisible (${a.erreur})`;
      if (!st.erreurs.includes(quoi)) st.erreurs.push(quoi);
      continue;
    }
    etat.annonces[url] = a;
    if (a.statut === 'signalee') st.signalees.push(url);
    else if (a.statut === 'indisponible') st.indisponibles.push(`${url} — ${a.raison}`);
    else st.ecartees.push(`${url} — ${a.raison}`);
  }
  return st;
}

/** Une fois par jour : revérifie les annonces déjà signalées et oublie les très anciennes. */
export async function controleQuotidien({ sources, lecteur, etat, jour, reglages }) {
  const parNom = new Map(sources.map((s) => [s.nom, s]));
  const limite = ajouterJours(jour, -reglages.joursDeSuivi);
  const oubli = ajouterJours(jour, -reglages.joursDeMemoire);
  const retirees = [];
  const aVoir = Object.entries(etat.annonces).filter(([, a]) => a.statut === 'signalee' && a.vuLe >= limite);
  await enParallele(aVoir, reglages.parallele, async ([url, a]) => {
    const source = parNom.get(a.source);
    const mode = (source?.mode && source.mode !== 'auto' ? source.mode : etat.sources[a.source]?.mode) || 'http';
    const r = await lecteur.lire(url, mode);
    if (r.erreur) return;
    let raison = null;
    if (r.status === 404 || r.status === 410) raison = 'fiche retirée du site';
    else if (r.status >= 400) return;
    else if (accueil(r.url) && !accueil(url)) raison = "fiche retirée : renvoi vers l'accueil";
    else {
      const f = analyserFiche(r.html, r.url);
      const propre = source?.indispo ? new RegExp(source.indispo).exec(f.texte) : null;
      const mention = f.indisponible || (propre ? propre[0] : null);
      if (mention) raison = `mention « ${mention} »`;
    }
    if (raison) {
      Object.assign(a, { statut: 'indisponible', raison, indispoLe: jour, indispoEnvoye: false });
      retirees.push(url);
    }
  });
  for (const [url, a] of Object.entries(etat.annonces)) if (a.vuLe < oubli) delete etat.annonces[url];
  etat.dernierControle = jour;
  return retirees;
}

/** Exécute travail sur chaque élément, n à la fois. */
export async function enParallele(elements, n, travail) {
  const file = [...elements];
  const resultats = [];
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(n, file.length)) }, async () => {
      while (file.length) {
        const e = file.shift();
        resultats.push(await travail(e));
      }
    }),
  );
  return resultats;
}
