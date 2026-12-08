// Lecture simplifiée de robots.txt : préfixes Allow et Disallow qui s'appliquent à notre robot.

export function lireRobots(texte, jeton) {
  const regles = { disallow: [], allow: [] };
  let agents = [];
  let dernierEtaitAgent = false;
  for (const brut of texte.replace(/\r/g, '').split('\n')) {
    const ligne = brut.replace(/#.*/, '').trim();
    const deux = ligne.indexOf(':');
    if (deux <= 0) continue;
    const cle = ligne.slice(0, deux).trim().toLowerCase();
    const valeur = ligne.slice(deux + 1).trim();
    if (cle === 'user-agent') {
      if (!dernierEtaitAgent) agents = [];
      agents.push(valeur.toLowerCase());
      dernierEtaitAgent = true;
      continue;
    }
    dernierEtaitAgent = false;
    if (!agents.some((a) => a === '*' || jeton.toLowerCase().includes(a))) continue;
    if (cle === 'disallow' && valeur) regles.disallow.push(valeur);
    else if (cle === 'allow' && valeur) regles.allow.push(valeur);
  }
  return regles;
}

function correspond(chemin, regle) {
  if (!regle.includes('*') && !regle.endsWith('$')) return chemin.startsWith(regle);
  const motif = '^' + regle.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(motif).test(chemin);
}

/** Vrai si le chemin (avec ses paramètres) peut être lu d'après ces règles. */
export function autorise(regles, chemin) {
  if (!regles) return true;
  const plusLong = (liste) => Math.max(-1, ...liste.filter((r) => correspond(chemin, r)).map((r) => r.length));
  const bloque = plusLong(regles.disallow);
  if (bloque < 0) return true;
  return plusLong(regles.allow) >= bloque;
}
