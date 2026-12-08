// Point d'entrée : un passage de veille.
//   node src/main.js                 passage complet
//   node src/main.js --sans-envoi    passage complet, sans e-mail
//   node src/main.js --source "Nom"  une seule source (pour mettre au point)

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Lecteur } from './lecture.js';
import { traiterSource, controleQuotidien, enParallele } from './veille.js';
import { composer, envoyer, envoiConfigure, titreCourt } from './courriel.js';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DONNEES = process.env.VEILLE_DONNEES || path.join(RACINE, 'data');
const args = process.argv.slice(2);
const SANS_ENVOI = args.includes('--sans-envoi');
const SEULE = args.includes('--source') ? args[args.indexOf('--source') + 1] : null;

const jourParis = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(d);
const heureParis = (d) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'full', timeStyle: 'short' }).format(d);

async function lireJson(fichier, defaut) {
  try {
    return JSON.parse(await fs.readFile(fichier, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT' && defaut !== undefined) return defaut;
    throw e;
  }
}

async function principal() {
  const debut = new Date();
  const jour = jourParis(debut);
  const config = await lireJson(process.env.VEILLE_CONFIG || path.join(RACINE, 'config.json'));
  const { criteres, reglages } = config;
  const sources = config.sources.filter((s) => s.actif !== false && (!SEULE || s.nom === SEULE));
  const fichierEtat = path.join(DONNEES, 'etat.json');
  const etat = await lireJson(fichierEtat, {});
  etat.annonces ||= {};
  etat.sources ||= {};
  etat.robots ||= {};
  const avant = JSON.stringify(etat);
  const initial = !etat.initialise;

  const lecteur = new Lecteur({
    userAgent: reglages.userAgent,
    jeton: reglages.jetonRobots,
    delaiMs: reglages.delaiMs,
    etat,
    jour,
    echeance: debut.getTime() + reglages.dureeMaxMinutes * 60000,
  });

  let stats = [];
  let retirees = [];
  try {
    stats = await enParallele(sources, reglages.parallele, async (source) => {
      try {
        return await traiterSource(source, { lecteur, etat, criteres, reglages, jour, maintenant: debut.getTime() });
      } catch (e) {
        return { nom: source.nom, mode: '', pages: 0, statuts: {}, candidats: 0, retenus: 0, connus: 0, signalees: [], indisponibles: [], ecartees: [], motifs: {}, erreurs: [`plantage : ${e.message}`.slice(0, 160)], exemple: null };
      }
    });
    if (!SEULE && etat.dernierControle !== jour && !initial) retirees = await controleQuotidien({ sources: config.sources, lecteur, etat, jour, reglages });
    else if (!SEULE && initial) etat.dernierControle = jour;
  } finally {
    await lecteur.fermer();
  }
  stats.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));

  // Sources en panne depuis plus de six heures : signalées une seule fois.
  const problemes = [];
  for (const s of stats) {
    const es = etat.sources[s.nom];
    if (es?.enEchecDepuis && !es.alerte && debut.getTime() - Date.parse(es.enEchecDepuis) > 6 * 3600000) {
      es.alerte = true;
      problemes.push(`${s.nom} : illisible depuis le ${heureParis(new Date(es.enEchecDepuis))} (${s.erreurs.join(' ; ') || 'raison inconnue'})`);
    }
  }

  // E-mail : tout ce qui est signalé et pas encore envoyé.
  const avecAdresse = ([url, a]) => ({ url, ...a });
  const nouvelles = Object.entries(etat.annonces).filter(([, a]) => a.statut === 'signalee' && !a.envoye).map(avecAdresse).sort((a, b) => (a.loyer ?? 0) - (b.loyer ?? 0));
  const plusLa = Object.entries(etat.annonces).filter(([, a]) => a.statut === 'indisponible' && a.indispoEnvoye === false).map(avecAdresse);
  let etatEnvoi = 'rien à envoyer';
  if (nouvelles.length + plusLa.length + problemes.length > 0) {
    const message = composer({ nouvelles, retirees: plusLa, problemes, quand: heureParis(debut), initial });
    await fs.mkdir(DONNEES, { recursive: true });
    await fs.writeFile(path.join(DONNEES, 'dernier-email.html'), `<!-- ${message.sujet} -->\n${message.html}\n`);
    if (SANS_ENVOI) etatEnvoi = `non envoyé (option --sans-envoi) : « ${message.sujet} »`;
    else if (!envoiConfigure()) etatEnvoi = `non envoyé, secrets SMTP_USER et SMTP_PASSWORD absents : « ${message.sujet} ». Il partira au premier passage après leur ajout.`;
    else {
      const echec = await envoyer(message);
      if (echec) etatEnvoi = `échec d'envoi (${echec}) : nouvel essai au prochain passage`;
      else {
        etatEnvoi = `envoyé : « ${message.sujet} »`;
        for (const a of nouvelles) etat.annonces[a.url].envoye = true;
        for (const a of plusLa) etat.annonces[a.url].indispoEnvoye = true;
      }
    }
  }
  if (!SEULE) etat.initialise = true;

  const rapport = redigerRapport({ debut, stats, retirees, nouvelles, etatEnvoi, etat, lecteur });
  await fs.mkdir(DONNEES, { recursive: true });
  await fs.writeFile(path.join(DONNEES, 'dernier-run.md'), rapport);
  if (process.env.GITHUB_STEP_SUMMARY) await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, rapport).catch(() => {});
  if (JSON.stringify(etat) !== avant) await fs.writeFile(fichierEtat, JSON.stringify(etat, null, 1) + '\n');
  console.log(rapport.split('\n').slice(0, 14).join('\n'));
}

function redigerRapport({ debut, stats, retirees, nouvelles, etatEnvoi, etat, lecteur }) {
  const lignes = [];
  const total = (f) => stats.reduce((n, s) => n + f(s), 0);
  const lues = stats.filter((s) => !s.saute);
  lignes.push('# Dernier passage', '');
  lignes.push(`- Date : ${heureParis(debut)} (heure de Paris)`);
  lignes.push(`- Durée : ${Math.round((Date.now() - debut.getTime()) / 1000)} s — ${lecteur.requetes} requêtes, ${lecteur.pagesNavigateur} pages ouvertes au navigateur`);
  lignes.push(`- Sources lues : ${lues.length} (dont ${lues.filter((s) => s.candidats > 0).length} avec des annonces, ${lues.filter((s) => s.erreurs.length > 0).length} avec un problème)`);
  lignes.push(`- Annonces repérées : ${total((s) => s.candidats)} — dans les critères : ${total((s) => s.retenus)} — déjà connues : ${total((s) => s.connus)}`);
  lignes.push(`- Nouvelles annonces signalées ce passage : ${total((s) => s.signalees.length)}`);
  lignes.push(`- Annonces suivies en mémoire : ${Object.values(etat.annonces).filter((a) => a.statut === 'signalee').length}`);
  lignes.push(`- E-mail : ${etatEnvoi}`, '');

  lignes.push('## Par source', '', '| Source | Lecture | Pages | Repérées | Dans les critères | Connues | Signalées | Déjà louées | Écartées | Hors critères | Problème |', '|---|---|---|---|---|---|---|---|---|---|---|');
  for (const s of stats) {
    if (s.saute) {
      lignes.push(`| ${s.nom} | pas ce passage | | | | | | | | | |`);
      continue;
    }
    const motifs = Object.entries(s.motifs).map(([k, v]) => `${k} ${v}`).join(', ');
    lignes.push(`| ${s.nom} | ${s.mode} | ${s.pages} | ${s.candidats} | ${s.retenus} | ${s.connus} | ${s.signalees.length} | ${s.indisponibles.length} | ${s.ecartees.length} | ${motifs} | ${s.erreurs.join(' ; ').replace(/\|/g, '/')} |`);
  }

  const liste = (titre, elements) => {
    if (elements.length === 0) return;
    lignes.push('', `## ${titre}`, '');
    for (const e of elements) lignes.push(`- ${e}`);
  };
  liste('Signalées ce passage', stats.flatMap((s) => s.signalees.map((u) => `${s.nom} : ${titreCourt(etat.annonces[u])} — ${u}`)));
  liste('En attente d\'envoi', nouvelles.filter((a) => !etat.annonces[a.url].envoye).map((a) => `${a.source} : ${titreCourt(a)} — ${a.url}`));
  liste('Trouvées déjà louées ce passage', stats.flatMap((s) => s.indisponibles.map((x) => `${s.nom} : ${x}`)));
  liste('Écartées après lecture de la fiche', stats.flatMap((s) => s.ecartees.map((x) => `${s.nom} : ${x}`)));
  liste('Devenues indisponibles (contrôle du jour)', retirees);
  liste('Exemple de carte lue par source (pour vérifier la lecture)', stats.filter((s) => s.exemple).map((s) => `${s.nom} : ${s.exemple.replace(/\|/g, '/')}`));
  liste('Sources sans aucune annonce repérée', lues.filter((s) => s.candidats === 0).map((s) => `${s.nom} (${s.mode}, réponses : ${Object.entries(s.statuts).map(([k, v]) => `${k}×${v}`).join(', ') || 'aucune'})${s.erreurs.length ? ' — ' + s.erreurs.join(' ; ') : ''}`));
  return lignes.join('\n') + '\n';
}

principal().catch((e) => {
  console.error(e);
  process.exit(1);
});
