# Phase 7 — Finitions du cœur

But : les manques du cœur relevés pendant les phases 1 à 6 et retenus au point **G8** (pistes de `BACKLOG.md`).
Chaque tâche part d'une piste ; la piste citée donne le constat d'origine et la PR où il a été fait.

Prérequis : point **G8** validé. Les tâches sont indépendantes sauf mention dans la colonne « Dépend de ».

Règles communes :

- une PR dans Mire par tâche ; si le SDK change, une PR compagne dans `mire-addons` (`npm run update-sdk -- <sha>`),
  fusionnée avant celle de Mire ; si un plugin doit suivre, sa nouvelle version est une PR de `mire-addons` à part,
  citée dans la fiche ;
- pas d'affaiblissement de la sécurité de la fenêtre principale ni de `media://` (voir `CLAUDE.md`) ;
- textes en français et en anglais ; tests `node:test` pour toute logique ajoutée ou corrigée ;
- 🧑 : essai réel sur une vraie machine, décrit dans la PR et ajouté à `verifications-manuelles.md`.

La phase se termine par son bilan (P7-14), puis par le point d'étape **G9**.

## Correctifs et sécurité

| Tâche | Contenu | Pistes | Dépend de | Taille | 🧑 |
| --- | --- | --- | --- | --- | --- |
| P7-01 | Petits correctifs de la récupération des infos et du contrat IPC | 18, 19, 20, 22, 23 ; 7, 8, 9 à vérifier | G8 | S | |
| P7-02 | Liens symboliques : `media://` et fichiers prêtés aux tags automatiques | 4, 33 | G8 | S | 🧑 |

- **P7-01** :
  - récupération groupée (`src/main/scrape/engine.ts`) : l'annulation est remise à zéro à la fin de `run`, et
    `running` repasse à faux même si la préparation échoue (`try`/`finally`) ; tests des deux cas ;
  - « Effacer les infos » vide aussi les caches en mémoire des fournisseurs (méthode `reset` facultative de
    `MetadataProvider`, appelée par le cœur ; si le SDK change, PR compagne) ; une liste vide renvoyée par un
    fournisseur n'est pas gardée en cache ;
  - en-tête de `packages/shared/src/ipc.ts` (canaux cités) et type de `onWebAdblocked` (`id` envoyé aussi) ;
  - `.prettierignore` : retirer les fichiers qui n'existent plus ;
  - pistes 7 (image d'un marque-page de jeu retiré), 8 (plein écran resté actif après Ctrl+W) et 9 (nom d'une vue
    ouverte renommée) : vérifier dans le code actuel si le défaut existe encore ; corriger s'il tient en quelques
    lignes, sinon le dire dans la PR. Chaque piste vérifiée est notée dans `BACKLOG.md` (traitée ou dépassée).
- **P7-02** : `media://` (`src/main/media-protocol/`) compare les chemins réels (`fs.realpath`) du fichier et des
  dossiers autorisés ; un fichier dont le chemin réel sort des dossiers réels est refusé. Même règle pour un fichier
  prêté à un tag automatique (`reads`) : il n'est prêté que si son chemin réel reste sous un dossier de la
  bibliothèque. Tests avec des liens symboliques (dans un dossier temporaire ; sautés là où on ne peut pas en créer).
  🧑 Windows : `subst`, lecteur réseau, lien vers un autre disque, jonction.

## Infos et sources

| Tâche | Contenu | Pistes | Dépend de | Taille | 🧑 |
| --- | --- | --- | --- | --- | --- |
| P7-03 | Artiste du morceau transmis aux infos en ligne de nature `track` ; `mire.lrclib` 1.1.0 | 24 | G8 | S | |
| P7-04 | Infos sûres d'une source : elles passent avant ce qui est deviné du nom | 35 | G8 | S | |
| P7-05 | Délai d'analyse d'une source sans emplacement (DLNA) | 34 | G8 | S | |
| P7-06 | Plex et Jellyfin : élément suivant d'après les infos, pas d'après le dossier | 31 | G8 | M | 🧑 |

- **P7-03** : `MetadataTrack` (`packages/plugin-sdk/src/contributions.ts`) gagne `trackArtist`, rempli quand l'artiste
  du morceau diffère de celui de l'album ; PR compagne du SDK ; puis `mire.lrclib` 1.1.0 l'envoie à la place de
  `artist` quand il est là (PR de `mire-addons`, tests sur une compilation « Various Artists »).
- **P7-04** : une source peut marquer les infos qu'elle donne comme sûres (champ du SDK à définir dans la tâche ;
  réservé aux infos que la source lit d'un serveur, pas d'un nom de fichier). Dans `catalog/tags/merge.ts`, une info
  sûre passe avant celle d'un tag automatique ; sans ce marquage, rien ne change. Tests : titre de Plex non raccourci,
  émission numérotée par année non classée en film. Puis, à part, nouvelles versions de `mire.source.plex` et
  `mire.source.jellyfin` qui s'en servent.
- **P7-05** : une source sans emplacement a le même délai d'analyse qu'un emplacement (`plugins/bridges.ts`,
  `BRIDGE_LIMITS`), ou un délai propre déclaré dans son manifeste et borné par le cœur ; choisir le plus simple et le
  justifier dans la PR. Test du délai appliqué.
- **P7-06** : pour un élément du catalogue, la suite de lecture (`contextOf`, `src/renderer/root/model.ts`) vient
  d'abord de ses infos (`series` et `season` triés par épisode, `artist` et `album` triés par disque puis piste) ou du
  niveau de page ouvert ; le dossier reste le repli. Tests sur des éléments d'adresse `/Videos/<id>/` et
  `/library/parts/<n>/`. 🧑 vrai serveur Plex et Jellyfin.

## Lecture et plugins

| Tâche | Contenu | Pistes | Dépend de | Taille | 🧑 |
| --- | --- | --- | --- | --- | --- |
| P7-07 | Événement de fin de lecture pour les plugins, avec l'accord de l'utilisateur ; `mire.trakt` l'envoie | 25 | G8 | M | 🧑 |
| P7-08 | Télécharger un élément distant et lire ensuite la copie locale | 26 | G8 | L | 🧑 |
| P7-08b | Téléchargement : accord de l'utilisateur pour un hôte non déclaré | 26 | P7-08 | M | 🧑 |

- **P7-07** : `ctx.events` annonce la fin de lecture d'un élément (clé, nature, infos utiles : titre, série, saison,
  épisode, identifiants connus ; position et durée). Donnée personnelle : seul un plugin qui déclare cet événement
  dans son manifeste le reçoit, et seulement après l'accord de l'utilisateur (demandé à l'activation, retirable dans
  les réglages du plugin, refusé par défaut). Rien d'autre que ces champs. PR compagne du SDK ; puis `mire.trakt`
  (envoi de ce qui est vu) et, si utile, `mire.radios` (écoute signalée à Radio Browser), une PR de `mire-addons`
  chacun. 🧑 un vrai compte Trakt.
- **P7-08** : une source peut proposer « Télécharger » pour un élément distant (`remote:`) ; le cœur passe par le
  gestionnaire de téléchargements, range la copie dans un dossier de la bibliothèque et relie la copie à l'élément
  (la lecture prend la copie quand elle existe ; l'effacer revient à la lecture en ligne). Mêmes règles d'hôtes que
  la source. Premier usage : `mire.podcasts` ; puis serveurs web, WebDAV, Jellyfin et Plex. À découper dans la tâche
  si elle dépasse une PR (contrat et cœur d'abord, plugins ensuite).
- **P7-08b** : les épisodes d'un podcast sont chez des hébergeurs que `mire.podcasts` ne peut pas déclarer. Un plugin qui
  le dit dans son manifeste (niveau `code`) fait demander l'accord de l'utilisateur au moment de télécharger : hôte nommé,
  par plugin et par hôte, refusé par défaut, retirable dans les réglages du plugin. Une redirection vers un nouvel hôte le
  demande aussi. Jamais le réseau local, même avec l'accord, ni d'identifiants d'un emplacement ; l'accord ne sert qu'à la
  copie et ne donne aucun droit à `ctx.http`. PR compagne du SDK, puis `mire.podcasts`. 🧑 de vrais podcasts.

## Jeux et émulateurs

| Tâche | Contenu | Pistes | Dépend de | Taille | 🧑 |
| --- | --- | --- | --- | --- | --- |
| P7-09 | MAME installable : extraire un `.exe` déclaré comme archive, sans l'exécuter | 27 | G8 | S | 🧑 |
| P7-10 | Jeux rangés en dossier : fichier repère d'une console | 29 | G8 | M | 🧑 |
| P7-11 | Jeux dans le cloud : souris, clavier et micro accordés site par site | 32 | G8 | M | 🧑 |
| P7-12 | Émulateurs sous macOS | 30 | G8 | M | 🧑 |

- **P7-09** : les données d'un émulateur peuvent déclarer qu'un `.exe` est une archive auto-extractible ;
  l'installateur (`src/main/store/installers/standalone.ts`) l'extrait alors avec 7za, comme un `.7z`, sans jamais le
  lancer ; tout autre `.exe` reste traité comme aujourd'hui. Tests avec une petite archive d'essai fabriquée par le
  test. Puis `mire.emulator.mame` installable (PR de `mire-addons`). 🧑 installer MAME sous Windows.
- **P7-10** : une console peut déclarer un fichier repère (`eboot.bin`, `.scummvm`…) ; un dossier qui le contient est
  alors un seul jeu, nommé d'après le dossier, et ses fichiers ne sont plus listés un par un. PR compagne si le SDK
  change ; puis `mire.games.roms` (PS3, PS4, ScummVM, DOS). Tests sur une arborescence d'essai. 🧑 un émulateur
  qui lance un jeu en dossier (RPCS3 ou ScummVM). La piste Vita3K (28) se décide après cette tâche.
- **P7-11** : le fichier `webApps` d'un plugin **officiel** peut demander, site par site, la capture de la souris
  (`pointerLock`), celle du clavier (`keyboardLock`) et le micro (`media`, audio seulement). Les deux premières sont
  accordées à l'activation du site ; le micro est demandé à l'utilisateur pour chaque site, jamais accordé d'office,
  et retirable. Échap rend toujours la souris et le clavier. Toute autre demande reste refusée (`WEB_PERMISSIONS`,
  `src/main/web/session.ts`). Puis nouvelle version des sites de jeux dans le cloud. 🧑 Xbox Cloud Gaming ou
  GeForce NOW.
- **P7-12** : les données d'un émulateur gagnent une clé `macos` (archive `.zip`, `.tar.gz` ou `.dmg` qui contient
  un `.app`, lancé par son exécutable) ; l'installateur et `PLATFORMS` (`store/catalog/read.ts`) la lisent. Puis les
  plugins d'émulateurs un par un. 🧑 un vrai Mac (quarantaine, signature, Apple Silicon).

## Outillage et bilan

| Tâche | Contenu | Pistes | Dépend de | Taille | 🧑 |
| --- | --- | --- | --- | --- | --- |
| P7-13 | Test de fumée dans la CI sous Windows et macOS | 2 | G8 | M | |
| P7-14 | Bilan de la phase 7 | | P7-01…P7-13 | S | |

- **P7-13** : le job du test de fumée (`.github/workflows/ci.yml`) tourne aussi sur des runners Windows et macOS, avec
  des captures de référence propres à chaque système si elles diffèrent (ou seulement l'arbre d'accessibilité et les
  parcours, si les captures ne sont pas stables d'un runner à l'autre : à décider dans la PR). Widevine reste vérifié
  à la main.
- **P7-14** : tâches faites, pistes ouvertes, mise à jour de `docs/architecture.md`, de l'inventaire et de
  `verifications-manuelles.md`.
