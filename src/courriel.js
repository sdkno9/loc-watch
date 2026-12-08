// Composition et envoi de l'e-mail d'alerte.

const POLICE = 'font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;';

const h = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const euros = (n) => (n == null ? '?' : n.toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + ' €');
const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;

export function titreCourt(a) {
  const ou = a.arr ? `Paris ${a.arr}e` : 'Paris';
  const surface = a.surface ? ` · ${String(a.surface).replace('.', ',')} m²` : '';
  return `${ou}${surface} · ${euros(a.loyer)}`;
}

function carte(a, accent) {
  const type = a.meuble === true ? 'Meublé' : a.meuble === false ? 'Non meublé' : 'Meublé ou non : non précisé';
  const lignes = [type, a.dispo ? `Disponibilité : ${a.dispo}` : 'Disponibilité non indiquée sur la fiche', `Source : ${a.source}`];
  if (a.drapeaux?.length) lignes.push(`À vérifier : ${a.drapeaux.join(', ')}`);
  const photo = a.photo
    ? `<td style="width:170px;vertical-align:top;padding-right:14px"><a href="${h(a.url)}"><img src="${h(a.photo)}" width="160" alt="" style="display:block;border-radius:6px;border:0"></a></td>`
    : '';
  return (
    `<table role="presentation" style="border-collapse:collapse;width:100%;border:1px solid #ddd;border-left:4px solid ${accent};border-radius:6px;margin:0 0 14px"><tr><td style="padding:12px 14px">` +
    `<table role="presentation" style="border-collapse:collapse;width:100%"><tr>${photo}<td style="vertical-align:top">` +
    `<div style="font-size:17px;font-weight:600;margin-bottom:4px"><a href="${h(a.url)}" style="color:#1c1c1c;text-decoration:none">${h(titreCourt(a))}</a></div>` +
    (a.titre ? `<div style="color:#444;font-size:14px;margin-bottom:6px">${h(a.titre)}</div>` : '') +
    lignes.map((l) => `<div style="color:#555;font-size:13.5px">${h(l)}</div>`).join('') +
    `<div style="margin-top:8px;font-size:14px"><a href="${h(a.url)}">Ouvrir l'annonce</a></div>` +
    `</td></tr></table></td></tr></table>`
  );
}

/** nouvelles, retirees : listes d'annonces { url, ...champs de l'état } ; problemes : phrases. */
export function composer({ nouvelles, retirees, problemes, quand, initial }) {
  const n = nouvelles.length;
  const sujet =
    n > 0
      ? `Veille location : ${pluriel(n, 'nouvelle annonce', 'nouvelles annonces')}${initial ? ' (premier passage)' : ''}`
      : retirees.length > 0
        ? `Veille location : ${pluriel(retirees.length, "annonce n'est plus disponible", 'annonces ne sont plus disponibles')}`
        : 'Veille location : sites illisibles';

  let corps = `<div style="${POLICE}font-size:15px;line-height:1.5;color:#1c1c1c;max-width:680px;margin:0 auto">`;
  corps += `<p style="color:#555;margin:0 0 16px">Passage du ${h(quand)}.${initial ? " Premier passage : toutes les annonces en ligne qui passent tes critères sont listées, pas seulement les nouveautés." : ''}</p>`;
  if (n > 0) {
    corps += `<h2 style="font-size:18px;margin:20px 0 10px">${pluriel(n, 'nouvelle annonce', 'nouvelles annonces')}</h2>`;
    for (const a of nouvelles) corps += carte(a, '#1f7a4d');
  }
  if (retirees.length > 0) {
    corps += `<h2 style="font-size:18px;margin:24px 0 8px">Ne sont plus disponibles</h2><ul style="padding-left:20px;margin:0 0 16px">`;
    for (const a of retirees) corps += `<li style="margin-bottom:5px"><a href="${h(a.url)}">${h(titreCourt(a))}</a> — ${h(a.source)}${a.raison ? ` (${h(a.raison)})` : ''}</li>`;
    corps += '</ul>';
  }
  if (problemes.length > 0) {
    corps += `<h2 style="font-size:18px;margin:24px 0 8px">Sites qui ne répondent plus</h2><ul style="padding-left:20px;margin:0 0 16px;color:#8a1f1f">`;
    for (const p of problemes.slice(0, 20)) corps += `<li>${h(p)}</li>`;
    corps += '</ul>';
  }
  corps +=
    '<hr style="border:none;border-top:1px solid #ddd;margin:22px 0 10px">' +
    '<p style="color:#666;font-size:13px;margin:0">Lecture automatique : le loyer, la surface et la disponibilité sont à confirmer sur la fiche avant de se déplacer.</p></div>';
  return { sujet, html: corps };
}

function env(nom) {
  const v = process.env[nom];
  return v && v.trim() ? v.trim() : null;
}

export function envoiConfigure() {
  return Boolean(env('SMTP_USER') && env('SMTP_PASSWORD'));
}

/** Envoie l'e-mail. Renvoie null si tout va bien, sinon la raison de l'échec. */
export async function envoyer({ sujet, html }) {
  const utilisateur = env('SMTP_USER');
  const motDePasse = env('SMTP_PASSWORD');
  if (!utilisateur || !motDePasse) return "réglages d'envoi absents (secrets SMTP_USER et SMTP_PASSWORD)";
  const port = parseInt(env('SMTP_PORT') || '587', 10);
  try {
    const { default: nodemailer } = await import('nodemailer');
    const transport = nodemailer.createTransport({
      host: env('SMTP_HOST') || 'smtp.gmail.com',
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: { user: utilisateur, pass: motDePasse },
      connectionTimeout: 30000,
      socketTimeout: 60000,
    });
    await transport.sendMail({
      from: { name: 'Veille location', address: env('MAIL_FROM') || utilisateur },
      to: (env('MAIL_TO') || utilisateur).split(/[,;]/).map((s) => s.trim()).filter(Boolean),
      subject: sujet,
      html,
    });
    return null;
  } catch (e) {
    return `${e.name} : ${e.message}`.slice(0, 300);
  }
}
