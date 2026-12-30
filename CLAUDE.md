# Mire — consignes pour les sessions de travail

Mire est une application Electron (castLabs Electron for Content Security, Widevine) : lecteur multimédia,
frontend de streaming, télévision et jeux, pilotable au clavier, à la souris et à la manette.

## Où en est le projet

Le projet est en cours de refonte. Les phases 0 à 6 sont terminées (point G8, 24/12/2026) : refacto modulaire ;
éléments, tags et pages ; socle des plugins ; interface avec la librairie de composants dot-stash
(`jezoock/dot-stash`), explorateur et thèmes ; extraction en plugins ; nouveaux plugins. La phase 7 (finitions du
cœur) reprend les manques du cœur retenus au point G8.

- Architecture (cœur et plugins, modules, flux, contrat IPC, sécurité) : `docs/architecture.md` ; tri de tous les
  éléments de Mire : `docs/plan/inventaire-plugins.md`
- Architecture proposée au point G2c, gardée pour l'historique : `docs/architecture-cible.md`
- Analyse du code existant : `docs/analyse/ANALYSE.md`
- Mode d'emploi du plan (phases, points d'étape, lancer une tâche) : `docs/plan/README.md`
- Tableau de suivi de toutes les tâches : `docs/plan/BACKLOG.md`
- Fiches des tâches : `docs/plan/phase-0.md` à `docs/plan/phase-7.md`

Quand on te demande de « réaliser la tâche Px-yy », lis d'abord `docs/plan/README.md`, puis la fiche de la tâche,
et reste strictement dans son périmètre. Une tâche dont une dépendance n'est pas « faite » dans `BACKLOG.md`
ne se commence pas : signale-le.

## Conventions

- Langue : commentaires et documentation en français. Textes destinés à l'utilisateur : simples, sans jargon
  (voir le ton des messages existants). Tout nouveau texte destiné à l'utilisateur passe par les catalogues
  (`@mire/shared/i18n`, voir `docs/i18n.md`) et est fourni en français **et** en anglais dans la même PR
  (décision D-11).
- Style : 2 espaces, guillemets simples, points-virgules, fonctions courtes. Commentaires seulement pour le « pourquoi ».
- Pas de changement de comportement dans une tâche de refacto, sauf si la fiche le demande explicitement.
- Toute logique déplacée ou dédoublonnée est couverte par un test (voir la fiche pour le runner).
- Une tâche = une branche = une pull request vers `main`. Le titre de la PR commence par l'identifiant (`P1-05 — …`).
- Mettre à jour le statut de la tâche dans `docs/plan/BACKLOG.md` dans la même PR.

## Commandes

- `npm install` puis `npm start` : lancer l'application (télécharge le moteur Electron au premier lancement).
- `npm run lint` : ESLint (fichiers `.js` et `.mjs` seulement ; le TypeScript est vérifié par `npm run typecheck`, D-12) ; `npm run format:check` : vérifie le formatage Prettier (`npm run format` le corrige).
- `npm run i18n:check` : vérifie les catalogues de textes (mêmes clés et variables en français et en anglais, aucun texte vide).
  Après un changement de `fr.json`, `npm run lang:pack` met à jour le pack de langue française (`plugins/mire.lang.fr/`,
  P5-08) ; un test échoue s'il diverge.
- `npm run check:actions` : chaque action d'un `ds-trigger` désigne une méthode existante d'un contrôleur
  (`src/renderer/controllers/`) ; il refuse tout `data-action` (pont retiré en P4-24a1).
- `npm run build` : construit `dist/` (esbuild) ; `npm run dev` : reconstruit en continu et lance Mire ;
  `npm run typecheck` : TypeScript (strict, variables et paramètres inutilisés refusés : préfixer d'un `_` un
  paramètre imposé mais inutile). L'installateur de `npm run dist` sort dans `release/`.
- `npm test` : tests unitaires (`node:test`, sans Electron). Un test de décodage Windows-1252 est sauté si le Node utilisé décode mal
  ce jeu de caractères (constaté avec un Node 22 compilé avec l'ICU du système) ; les Node officiels 22 et 24 le passent.
- `npm run test:e2e` : test de fumée dans Electron (construit `dist/`, compare chaque capture à sa référence de
  `test/e2e/__screenshots__/` : échec au-delà de 1 % des pixels écartés de plus de 64, images `.actual.png` et `.diff.png`
  écrites à côté, non versionnées ; hors Linux, les captures sont prises mais non comparées) ; sous Linux sans écran : `xvfb-run -a -s "-screen 0 1920x1080x24" npm run test:e2e`.
  Après un changement d'interface voulu : `MIRE_UPDATE_SCREENSHOTS=1` réécrit les références ; ne versionner que celles
  que le changement modifie vraiment (`git checkout` des autres). Vérifie aussi l'arbre d'accessibilité des parcours principaux.
- `npm run perf` : mesures sur un catalogue factice de 20 000 éléments (hors CI ; `MIRE_PERF_COUNT` pour un autre nombre).
- `node test/perf/startup.perf.js [--runs=7] [dossier…]` (après `npm run build`, sous `xvfb-run` sans écran) : temps de
  démarrage et mémoire, médianes ; avec plusieurs dossiers (un `git worktree` d'un autre commit, construit), lancements
  alternés pour comparer (hors CI).
- La CI (`.github/workflows/ci.yml`) lance lint, formatage, types, catalogues, actions, tests (sous Node 22 et 24) et le test
  de fumée (Linux et Windows ; macOS retiré tant qu'on le met de côté) à chaque push et à chaque PR ; l'écart de chaque capture est résumé en annotation du job.
- `MIRE_USER_DATA=<dossier>` : dossier de données à utiliser à la place de celui de Mire (essais, test de fumée).

## Points sensibles

- Sécurité de la fenêtre principale : `contextIsolation`, `sandbox`, CSP `script-src 'self'`, protocole `media://`
  limité aux dossiers autorisés. Ne jamais affaiblir ces protections.
- Plus de dossier `vendor/` ni de section `overrides` dans `package.json` (P5-18) : WebTorrent est dans le plugin
  `mire.torrents` (mire-addons), qui remplace ses modules natifs à sa construction. Ne pas en réintroduire sans
  décision (voir « Dépendances et scripts d’installation » dans le README).
- Widevine et la signature VMP (`scripts/drm.js`) ne se testent que sur une vraie machine Windows ou macOS.
