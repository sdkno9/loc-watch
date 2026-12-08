// Lecture des pages : requête simple, ou navigateur sans écran pour les sites qui s'affichent en JavaScript.
// Une requête à la fois par site, avec un délai, et respect de robots.txt.

import { lireRobots, autorise } from './robots.js';

const TAILLE_MAX = 20 * 1024 * 1024;

export class Lecteur {
  constructor({ userAgent, jeton, delaiMs, etat, jour, echeance }) {
    this.userAgent = userAgent;
    this.jeton = jeton;
    this.delaiMs = Math.max(300, delaiMs || 1000);
    this.etat = etat;
    this.jour = jour;
    this.echeance = echeance;
    this.files = new Map();
    this.requetes = 0;
    this.pagesNavigateur = 0;
    this.navigateurOuvert = null;
    this.placesNavigateur = 3;
    this.attenteNavigateur = [];
  }

  get tempsEcoule() {
    return Date.now() > this.echeance;
  }

  /** Fait passer les lectures d'un même site l'une après l'autre, espacées du délai. */
  async chacunSonTour(hote, travail) {
    const precedent = this.files.get(hote) || Promise.resolve();
    let liberer;
    const suivant = new Promise((r) => (liberer = r));
    this.files.set(hote, precedent.then(() => suivant));
    await precedent;
    try {
      return await travail();
    } finally {
      setTimeout(liberer, this.delaiMs);
    }
  }

  async reglesRobots(url) {
    const hote = url.host;
    this.etat.robots ||= {};
    const connu = this.etat.robots[hote];
    if (connu && connu.le === this.jour) return connu.regles;
    let regles = null;
    try {
      const rep = await this.chacunSonTour(hote, () =>
        fetch(new URL('/robots.txt', url), { headers: { 'User-Agent': this.userAgent }, signal: AbortSignal.timeout(15000) }),
      );
      this.requetes++;
      if (rep.ok) {
        const texte = await rep.text();
        if (!texte.trimStart().startsWith('<')) regles = lireRobots(texte, this.jeton);
      }
    } catch {
      regles = connu?.regles ?? null;
    }
    this.etat.robots[hote] = { le: this.jour, regles };
    return regles;
  }

  /** Lit une page. Renvoie { status, url, html } ou { erreur }. */
  async lire(adresse, mode = 'http', options = {}) {
    if (this.tempsEcoule) return { erreur: 'durée maximale du passage atteinte' };
    let url;
    try {
      url = new URL(adresse);
    } catch {
      return { erreur: 'adresse invalide' };
    }
    const regles = await this.reglesRobots(url);
    if (!autorise(regles, url.pathname + url.search)) return { erreur: 'lecture interdite par robots.txt' };
    try {
      return await this.chacunSonTour(url.host, () => (mode === 'navigateur' ? this.parNavigateur(url.href) : this.parRequete(url.href, options)));
    } catch (e) {
      return { erreur: `${e.name} ${e.message}`.slice(0, 160) };
    }
  }

  async parRequete(adresse, { methode, corps } = {}) {
    this.requetes++;
    const entetes = {
      'User-Agent': this.userAgent,
      Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
      'Accept-Language': 'fr-FR,fr;q=0.9',
    };
    if (corps) entetes['Content-Type'] = 'application/x-www-form-urlencoded';
    const rep = await fetch(adresse, { method: methode || 'GET', body: corps, headers: entetes, redirect: 'follow', signal: AbortSignal.timeout(30000) });
    const octets = Buffer.from(await rep.arrayBuffer());
    if (octets.length > TAILLE_MAX) return { status: rep.status, url: rep.url, html: '', erreur: 'page trop lourde' };
    return { status: rep.status, url: rep.url || adresse, html: decoder(octets, rep.headers.get('content-type')) };
  }

  async parNavigateur(adresse) {
    if (!this.navigateurOuvert) this.navigateurOuvert = this.ouvrirNavigateur();
    const contexte = await this.navigateurOuvert;
    await this.prendrePlace();
    this.pagesNavigateur++;
    const page = await contexte.newPage();
    try {
      const rep = await page.goto(adresse, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(700);
      return { status: rep?.status() ?? 0, url: page.url(), html: await page.content() };
    } finally {
      await page.close().catch(() => {});
      this.rendrePlace();
    }
  }

  async ouvrirNavigateur() {
    const { chromium } = await import('playwright');
    this.navigateur = await chromium.launch();
    const contexte = await this.navigateur.newContext({ locale: 'fr-FR' });
    // Les images, polices et vidéos ne servent pas à lire une annonce.
    await contexte.route('**/*', (route) => (['image', 'media', 'font'].includes(route.request().resourceType()) ? route.abort() : route.continue()));
    return contexte;
  }

  async prendrePlace() {
    if (this.placesNavigateur > 0) {
      this.placesNavigateur--;
      return;
    }
    await new Promise((r) => this.attenteNavigateur.push(r));
  }

  rendrePlace() {
    const suivant = this.attenteNavigateur.shift();
    if (suivant) suivant();
    else this.placesNavigateur++;
  }

  async fermer() {
    if (this.navigateur) await this.navigateur.close().catch(() => {});
  }
}

/** Décode une réponse : jeu de caractères de l'en-tête, sinon de la balise meta, sinon UTF-8. */
export function decoder(octets, typeContenu) {
  let jeu = /charset\s*=\s*["']?([\w-]+)/i.exec(typeContenu || '')?.[1];
  if (!jeu) jeu = /charset\s*=\s*["']?\s*([\w-]+)/i.exec(octets.subarray(0, 4096).toString('latin1'))?.[1];
  try {
    return new TextDecoder(jeu || 'utf-8').decode(octets);
  } catch {
    return new TextDecoder('utf-8').decode(octets);
  }
}
