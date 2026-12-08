# loc-watch — veille des annonces de location à Paris

Toutes les 30 minutes, cet outil lit les pages de location d'une cinquantaine de sites (petites agences,
administrateurs de biens, spécialistes du meublé, grands réseaux), garde les annonces qui passent les critères,
ouvre la fiche de chaque nouvelle annonce pour vérifier qu'elle est encore à louer, puis envoie un e-mail.
Chaque annonce n'est signalée qu'une fois.

L'outil ne fait que lire des pages publiques. Il ne contacte personne, ne remplit aucun formulaire de candidature
et ne crée aucun compte.

## Mise en route

1. **Créer un mot de passe d'application pour l'envoi des e-mails.**
   Avec Gmail : compte Google → Sécurité → Validation en deux étapes → Mots de passe des applications.
   Le mot de passe habituel du compte ne fonctionne pas.

2. **Ajouter deux secrets du dépôt** (Settings → Secrets and variables → Actions → New repository secret).

   | Secret | Valeur |
   |---|---|
   | `SMTP_USER` | adresse Gmail qui envoie |
   | `SMTP_PASSWORD` | mot de passe d'application |

   Secrets facultatifs : `MAIL_TO` (destinataires, séparés par des virgules ; par défaut `SMTP_USER`),
   `SMTP_HOST` (par défaut `smtp.gmail.com`), `SMTP_PORT` (par défaut `587`), `MAIL_FROM`.

3. **Lancer un premier passage à la main** : onglet Actions → « Veille location » → Run workflow.
   Le premier e-mail liste toutes les annonces en ligne qui passent les critères ; les suivants, seulement les nouveautés.

Sans secrets, l'outil tourne quand même : il n'envoie rien, écrit l'e-mail prévu dans `data/dernier-email.html`
et l'enverra au premier passage après l'ajout des secrets.

## Les critères (`config.json`, bloc `criteres`)

| Réglage | Valeur | Rôle |
|---|---|---|
| `loyerMax` | 1 300 | loyer mensuel maximum, en euros |
| `surfaceMin`, `surfaceMax` | 24 et 41 | surface en m² |
| `arrondissementsExclus` | 10, 18, 19, 20 | arrondissements dont on ne veut pas |
| `disponibleSousJours` | 100 | on écarte un bien libre plus tard que cela |

Seul Paris intra-muros est gardé. Meublé et non meublé sont acceptés.
Les liens vers PAP, SeLoger, 123loger, LocService, in'li et Gens de Confiance sont ignorés (`reglages.domainesExclus`).

## Les sources (`config.json`, bloc `sources`)

Chaque source a un nom et une ou plusieurs pages de liste. Réglages possibles :

| Réglage | Rôle |
|---|---|
| `urls` | pages de liste ; `{p}` est remplacé par le numéro de page |
| `pages`, `pageDebut` | nombre de pages à lire et numéro de la première |
| `mode` | `http` (simple requête), `navigateur` (site affiché en JavaScript) ; absent = essai automatique |
| `lien` | expression régulière que l'adresse d'une annonce doit respecter |
| `paris` | `true` si la page ne liste que des biens à Paris |
| `arr` | arrondissement d'une page de liste (dans une entrée de `urls`) |
| `indispo` | mention propre au site qui veut dire « plus à louer » |
| `toutesLesMinutes` | pour un gros catalogue : ne le relire qu'à cet intervalle |
| `actif` | `false` pour mettre une source de côté |

L'outil n'a pas de lecteur écrit pour chaque site. Il repère une annonce comme un lien dont le plus petit bloc
englobant affiche un prix en euros et une surface en m². Quand un site n'affiche rien par simple requête, il est
relu avec un navigateur sans écran (Playwright), et l'outil retient ce qui a marché.

## Comment une annonce est jugée « plus à louer »

Sur la fiche : mention « Loué », « déjà loué », « Currently rented », « candidatures closes »,
« n'est plus disponible », « n'est plus proposé à la location », fiche supprimée, ou renvoi vers l'accueil du site.
« Loué meublé » ou « loué vide » décrivent le bail et ne comptent pas. La lecture s'arrête aux « biens similaires »
pour ne pas confondre avec le statut d'un autre bien.

Une fois par jour, les annonces déjà signalées sont relues ; celles qui ne sont plus à louer sont listées dans l'e-mail suivant.

## Les fichiers écrits par la veille

| Fichier | Contenu |
|---|---|
| `data/etat.json` | mémoire : annonces déjà vues, mode de lecture de chaque site, règles robots.txt du jour |
| `data/dernier-run.md` | compte rendu du dernier passage enregistré : chiffres par source, problèmes, exemple de carte lue |
| `data/dernier-email.html` | dernier e-mail composé |

Pour ne pas remplir l'historique, un passage planifié n'enregistre ces fichiers que si la mémoire a changé.
Le compte rendu de chaque passage reste visible dans l'onglet Actions (résumé du passage).

## Lancer en local

```bash
npm ci
npx playwright install chromium
npm test                                   # vérifications, sans réseau
node src/main.js --sans-envoi              # passage complet, sans e-mail
node src/main.js --sans-envoi --source "Lodgis"   # une seule source
```

## Limites à connaître

- **Lecture générique.** Sur un site à la mise en page inhabituelle, des annonces peuvent être manquées ou mal lues.
  `data/dernier-run.md` montre, pour chaque source, combien d'annonces ont été repérées et un exemple de carte lue :
  c'est là qu'on voit ce qu'il faut régler (`lien`, `mode`, `pages`).
- **Première page seulement** pour la plupart des sites. Les nouveautés y apparaissent en général, mais ce n'est pas garanti partout.
- **Sites qui refusent les robots.** L'outil s'annonce comme un robot (`loc-watch`), respecte `robots.txt` et ne contourne
  aucune protection. Un site qui refuse l'accès est signalé par e-mail après six heures de panne, une seule fois.
  Leboncoin refuse l'accès et n'est pas suivi.
- **Courtoisie.** Une requête par seconde au plus par site.
- **À confirmer sur la fiche.** Loyer, surface et disponibilité sont lus automatiquement.
