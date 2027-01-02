# Architecture de Mire

Ce document décrit Mire tel qu'il est à la fin de la phase 6 de la refonte (point d'étape G8) : un cœur et des
plugins. Il est tenu à jour à chaque changement d'architecture. L'architecture proposée au point G2c
(`docs/architecture-cible.md`, gardé pour l'historique) est devenue celle-ci ; ce qui n'en est pas encore fait est dit
dans « Ce qui n'est pas encore fait ». Pour installer et lancer le projet, voir la section « Développer Mire » du
README.

## Vue d'ensemble

Mire est une application Electron (castLabs Electron for Content Security, qui embarque Widevine). Trois sortes
de code tournent dans trois endroits séparés :

- le **processus principal** (`src/main/`, Node) : fichiers, réseau, configuration, programmes externes, vues web ;
- l'**interface** (`src/renderer/`, une page web dans la fenêtre principale) : affichage, clavier, manette,
  lecteurs intégrés. Elle n'a pas accès à Node ;
- les **vues web** : les sites ouverts dans Mire (Netflix, sites de jeux, portails TV…). Chaque site tourne dans sa
  propre vue, posée par-dessus la fenêtre, dans une session séparée.

Le code partagé (types, fonctions pures, contrat IPC, textes) est dans le paquet `@mire/shared`
(`packages/shared/`). `npm run build` assemble le tout dans `dist/` avec esbuild (`scripts/build.mjs`).

```text
┌──────────────────────── Fenêtre principale ────────────────────────┐
│  Interface (src/renderer/)            Vue web (un site)            │
│  main.ts + root/ core/ state/ api/    WebContentsView              │
│  domain/ nav/ players/                session persist:web          │
│        │ window.api                   preload : web-preload.js     │
│  preload.js (contextBridge)                  │                     │
└────────┼─────────────────────────────────────┼─────────────────────┘
         │ IPC (contrat @mire/shared/ipc)      │ mire:before-page,
         │ media://local/?p=…                  │ requêtes réseau
┌────────┴─────────────────────────────────────┴─────────────────────┐
│ Processus principal (src/main/)                                    │
│  index.ts : racine de composition                                  │
│  ipc/handlers/ ──► services : config, usage, library, games,       │
│                    scrape, downloads, store, tv, web, i18n…        │
│  media-protocol/ ──► security/ (politique d'accès)                 │
│  storage/ ──► dossier de données (userData)                        │
└────────────────────────────────────────────────────────────────────┘
```

## Le cœur et les plugins

Proposé au point G2c (`docs/architecture-cible.md`, décisions D-14 à D-23), réalisé par les phases 2 à 5 (bilan
au point G7, P5-21) ; la phase 6 a ajouté les nouveaux plugins et les contrats du cœur dont ils avaient besoin (bilan
au point G8, P6-31).

- **Un cœur, des plugins.** Le cœur garde la sécurité, les données, les écrans système, les lecteurs, la vue web et
  la mécanique des plugins. Le reste est un plugin, inclus (livré avec Mire) ou à installer depuis un dépôt :
  sources, infos en ligne, services, émulateurs, packs, pages prêtes à l'emploi, thème Mire, palettes, manettes,
  lecteurs externes, et les langues sauf l'anglais. La décision prise pour chaque élément, et où il se trouve :
  `docs/plan/inventaire-plugins.md`.
- **Plus de sections.** Chaque élément du catalogue porte des **tags** et des **infos** ; une **page** affiche les
  éléments qui portent ses tags et les regroupe d'après leurs infos ; une **liste** est un regroupement fait à la
  main (voir « Catalogue d'éléments »).
- **L'explorateur** montre tout en colonnes, avec l'habillage du cœur et les seules palettes de couleurs ; il reste
  toujours accessible : c'est le mode secours.
- **Les thèmes** dessinent l'accueil et les pages : sans code (format du cœur, `docs/themes.md`), ou avec leur propre
  code, dans un cadre isolé (D-23, voir « Thèmes avec leur propre code »).
- **Le Centre** réunit téléchargements, apps (émulateurs), plugins et dépôts. Le dépôt officiel est signé ;
  l'utilisateur peut ajouter des dépôts tiers.
- **L'assistant du premier lancement** installe ce dont l'utilisateur a besoin ; tout se change ensuite dans le
  Centre et les Réglages.
- **Trois niveaux de sécurité** : données seules, code limité (hôte isolé), code sensible (processus principal,
  dépôt officiel ou accord explicite de l'utilisateur). Rien n'affaiblit l'isolation de la fenêtre principale.

### Vocabulaire

| Terme | Sens |
| --- | --- |
| Élément | Ce que l'utilisateur ouvre : un fichier (vidéo, morceau, image), un jeu, un site, une chaîne. |
| Tag | Une étiquette simple portée par un élément : `video`, `series`, `stream`, `favori`. Sert à choisir ce qu'une page affiche. |
| Info | Une propriété d'un élément, avec sa valeur : `series` = « Friends », `season` = 1, `artist`, `system`, `year`. Sert à regrouper, trier et afficher. |
| Page | Une vue enregistrée : tags requis et exclus, tri, regroupements, affichage, place dans le menu. |
| Regroupement | Un niveau de classement dans une page, d'après une info (« par série », puis « par saison »). |
| Liste | Un regroupement fait à la main et ordonné, comme une playlist. |
| Source | Ce qui fournit des éléments : un dossier, un serveur, un service, le service de télévision choisi, les dossiers de jeux d'une console. |
| Plugin | Un paquet installable qui apporte une ou plusieurs contributions : source, infos, tags automatiques, site, émulateur, pages, thème, palette, langue… |
| Dépôt | Une liste signée de plugins, publiée en ligne. Le dépôt officiel est `jezoock/mire-addons` (D-09). |
| Centre | L'écran qui installe et met à jour les plugins et suit les téléchargements. |
| Thème | Une façon d'afficher l'accueil, les pages, les regroupements et les éléments. |
| Palette | Un jeu de couleurs (Écran éteint, Contraste élevé…), repris par les thèmes et par l'explorateur. |

### Ce qui est au cœur

Les 71 éléments « Cœur » de l'inventaire, en résumé :

- **socle** : fenêtre principale et ses protections, politique d'accès et `media://` ; configuration, dossier de
  données, contrat IPC, client HTTP ; moteur de traduction, navigation au clavier, à la télécommande et à la manette,
  cycle de vie ; hôte de plugins, dépôts, signatures, dépendances entre plugins ;
- **modèle** : catalogue d'éléments, moteur de tags et d'infos, formats reconnus ; tags selon le type de fichier et
  selon la source ; tags et infos ajoutés à la main, administration des tags ; pages, regroupements, listes ; ouvrir
  un fichier ; moteur de récupération des infos (sans fournisseur propre) ;
- **écrans** : coquille et menu, accueil, recherche, Centre, réglages ; explorateur et mode secours ; moteur de
  thèmes, format des thèmes sans code, cadre des thèmes avec code, thème d'essai Papier ;
- **lecture** : lecteurs vidéo, musique et images, reprise et volume ; lecteur externe choisi à la main, navigateur du
  système, lanceur de programmes ;
- **web** : vues web, Widevine, identité « Chrome », raccourcis, fenêtres surgissantes ; sites ajoutés par
  l'utilisateur, recherche mémorisée d'un site, marque-pages ;
- **téléchargements** : centre, HTTP, décompression, fin d'un téléchargement ;
- **jeux** : référentiel des consoles, consoles créées à la main, émulateur choisi par console, installateurs
  génériques de la boutique, nettoyage et suppression ; jeux PC ajoutés à la main (P5-13b), marque-pages de jeux
  (P5-14c) et jeux sur disque (P5-14), reclassés au cœur pendant la phase 5 ;
- **apparence** : palettes Écran éteint et Contraste élevé, police Archivo, langue anglaise (langue de repli).

### Les plugins

- **Inclus** (24, livrés avec Mire, copies dans `plugins/`, voir « Hôte de plugins ») : sources `mire.source.local`
  et `mire.source.network`, sous-titres `mire.subtitles`, jeux `mire.games.pc` et `mire.games.roms` ; tags
  automatiques `mire.tags.series`, `mire.tags.movies`, `mire.tags.music`, `mire.tags.consoles`, `mire.tags.photos`,
  infos des fichiers audio `mire.tags.audio` (P6-01) et des photos `mire.tags.exif` (P6-02) ;
  pages `mire.page.movies`, `mire.page.series`, `mire.page.music`, `mire.page.images`, `mire.page.streaming`,
  `mire.page.tv`, `mire.page.games` ; thème `mire.theme.mire` ; lecteurs externes `mire.players.external` ; manettes
  `mire.gamepad.xbox`, `mire.gamepad.playstation`, `mire.gamepad.nintendo`. S'y ajoute `mire.exemple.inclus`, un pack
  vide qui sert aux tests.
- **À installer** (112, publiés dans `jezoock/mire-addons`) :
  - sources : `mire.source.http`, `mire.source.m3u`, `mire.source.webdav`, `mire.source.jellyfin` (Jellyfin et Emby),
    `mire.source.plex`, `mire.source.dlna` ; radios `mire.radios` et podcasts `mire.podcasts` ;
  - télévision : `mire.tv.m3u`, `mire.tv.web`, les packs de box `mire.tv.freebox`, `mire.tv.orange`, `mire.tv.sfr`,
    `mire.tv.btv`, `mire.tv.molotov`, et le programme `mire.epg.xmltv` ;
  - 35 sites `mire.web.*` : streaming, musique, jeux dans le cloud ;
  - infos en ligne : `mire.tmdb` (avec « Où regarder »), `mire.tvmaze`, `mire.tvdb`, `mire.anilist`, `mire.fanart`,
    `mire.omdb`, `mire.wikidata`, `mire.trakt` ; `mire.musicbrainz`, `mire.lastfm`, `mire.discogs`,
    `mire.deezer-covers`, paroles `mire.lrclib` ; `mire.libretro`, `mire.steam`, `mire.screenscraper`, `mire.igdb`,
    `mire.thegamesdb`, `mire.steamgriddb`, `mire.retroachievements` ; sous-titres `mire.opensubtitles` ; lieux des
    photos `mire.places.osm` ;
  - extensions des vues web `mire.adblock` et `mire.google-signin` ; téléchargements `mire.torrents` ;
  - 25 émulateurs `mire.emulator.*` ; packs `mire.game-sites` et `mire.free-games` ;
  - thèmes sans code `mire.theme.affiches`, `mire.theme.salon`, `mire.theme.compact`, thèmes avec code
    `mire.theme.crt90` et `mire.theme.sumi` ; palettes `mire.palette.jour`, `mire.palette.minuit`,
    `mire.palette.velours` ;
  - langue `mire.lang.fr`, produite depuis `packages/shared/src/i18n/locales/fr.json` (`npm run lang:pack`).
- **Continuité** : une installation d'avant la phase 5 retrouve ses fonctions (P5-01 : plugins inclus activés,
  plugins à installer installés dès que la connexion le permet, réglages repris, récapitulatif ; voir « Dépôts de
  plugins »).

### Contributions et ce que le cœur en fait

Liste fermée (`packages/plugin-sdk/src/manifest.ts`). Les conditions propres à chaque contribution (origine du
plugin, permissions, bornes) sont décrites dans « Hôte de plugins ».

| Contribution | Niveau | Lue par | Plugins |
| --- | --- | --- | --- |
| `sources` | `code` | pont des sources (`plugins/bridges.ts`) : emplacements de la bibliothèque, dossiers de jeux, dossiers et adresses des consoles, service de télévision choisi ; clés et fichiers vérifiés | `mire.source.*`, `mire.games.*`, `mire.tv.m3u`, `mire.tv.web`, `mire.radios`, `mire.podcasts` |
| `metadata` | `code` | moteur de récupération (`scrape/engine.ts`), par les ponts ; nature `tv` : programme de la télévision (`tv/guide.ts`, P6-24a) ; nature `track` : paroles du morceau lu (`catalog/lyrics.ts`, P6-18a) | `mire.tmdb`, `mire.musicbrainz`, `mire.libretro`, `mire.steam` et les autres infos en ligne ; `mire.lrclib` (paroles) ; `mire.epg.xmltv` (programme) |
| `taggers` | `code` | moteur de tags (`plugins/taggers.ts`) ; un tag qui lit des fichiers (`reads`, P6-02) reçoit en prêt ceux de son lot, un tag qui attend des infos (`needs`, P6-23a) passe après les autres | `mire.tags.*`, `mire.places.osm` |
| `search` | `code` | « Où regarder » (`search/watch.ts`) | `mire.tmdb` |
| `subtitles` | `code` | sous-titres d'une vidéo locale (`library/subtitles.ts`), par les ponts | `mire.subtitles`, `mire.opensubtitles` |
| `webExtensions` | `privileged` | relais des vues web (`web/plugin-extensions.ts`) | `mire.adblock`, `mire.google-signin` |
| `downloaders` | `privileged` | relais des téléchargements (`downloads/providers.ts`) | `mire.torrents` |
| `webApps` | `data` | sites de streaming (`plugins/web-apps.ts`) ; champs `gamepad` (P6-06a) et `permissions` (P7-11, dépôt officiel seulement) validés par le SDK | `mire.web.*` |
| `apps` | `data` | émulateurs (`plugins/emulators.ts`, `store/catalog/read.ts`) et lecteurs externes (`plugins/apps.ts`) ; c'est le cœur qui installe et lance | `mire.emulator.*`, `mire.players.external` |
| `packs` | `data` | sites de jeux et jeux libres (`plugins/packs.ts`), services de télévision (`plugins/tv-services.ts`) | `mire.game-sites`, `mire.free-games`, packs de box |
| `pages` | `data` | pages prêtes à l'emploi (`plugins/pages.ts`) | `mire.page.*` |
| `themes` | `data` ; `code` pour un thème avec code (champ `entry`) | thèmes sans code (`plugins/themes.ts`), thèmes avec code (`plugins/code-themes.ts`) | `mire.theme.*` |
| `palettes` | `data` | `plugins/palettes.ts` | `mire.palette.*`, `mire.theme.affiches`, `mire.theme.salon`, `mire.theme.compact` |
| `languages` | `data` | service de langue (`plugins/languages.ts`), installation au premier lancement (`plugins/language-install.ts`) | `mire.lang.fr` |
| `gamepads` | `data` | profils de manettes (`plugins/gamepads.ts`) | `mire.gamepad.*` |
| `systems` | `data` | consoles ajoutées au référentiel (`plugins/systems.ts`, P6-25a ; voir « Jeux, télévision et sites ») | `mire.emulator.*` qui ajoutent une console (`ares`, `dosbox`, `eden`, `flycast`, `mame`, `mednafen`, `mesen`, `rpcs3`, `scummvm`, `shadps4`, `xemu`, `xenia`) |

### Contrats du cœur ajoutés en phase 6

Chacun a été ajouté pour un plugin de la phase 6, sans changer la liste des contributions. Le détail est dans la section
indiquée.

| Tâche | Contrat | Section |
| --- | --- | --- |
| P6-01 | `ctx.files.stat` (taille et date) ; pochette rendue par un tag automatique | « Contexte et permissions des plugins », « Tags et infos » |
| P6-02 | `reads` : fichiers prêtés à un tag automatique, le temps d'un lot ; lecture d'une partie d'un fichier | « Contexte et permissions des plugins » |
| P6-06a | `gamepad: "site"` : manette transmise au site | « Manette transmise au site » |
| P6-09a | Genres d'emplacements `jellyfin`, `plex`, `podcast` ; jeton de serveur gardé et envoyé par le cœur | « Sources de la bibliothèque », « Identifiants des emplacements » |
| P6-12a | Genre `webdav`, requêtes `PROPFIND`, identifiant et mot de passe d'un emplacement | « Sources de la bibliothèque », « Identifiants des emplacements » |
| P6-18a | Nature `track` des infos en ligne : paroles du morceau lu | « Paroles du morceau en cours » |
| P6-23a | `needs` : tag automatique qui attend les infos d'un autre | « Tags et infos » |
| P6-24a | Nature `tv` des infos en ligne : programme de la télévision | « Jeux, télévision et sites » |
| P6-24b | Réglage `url` accordé au plugin ; réponse HTTP en octets | « Contexte et permissions des plugins » |
| P6-25a | `systems` : consoles ajoutées par les plugins | « Jeux, télévision et sites » |

### Ce qui n'est pas encore fait

Écarts entre l'architecture proposée au point G2c et le Mire d'aujourd'hui :

- **Fichiers d'un thème sans code venu d'un plugin** (polices, images, sons) : pas encore servis à l'interface
  (champs retirés, P5-10).
- **Fin d'un téléchargement** : des actions fixes (décompression, programme d'installation, fichiers d'un jeu sur
  disque), pas encore des règles paramétrables.
- **Éléments sans plugin** : Vita3K (reporté, P6-28) et les packs des autres langues. LaunchBox est écarté (P6-21).
- **Manques du cœur relevés par les plugins de la phase 6** (envoi des visionnages, émulateurs livrés en archive `.exe`
  ou installés sous macOS, jeux rangés en dossier, lecture à la suite depuis un serveur multimédia…) : à arbitrer, dans
  les « Pistes » de `docs/plan/BACKLOG.md`.
- 🧑 **Vérifications sur une vraie machine**, dont la sandbox de l'hôte isolé (point G4) : liste dans
  `docs/plan/verifications-manuelles.md`.

## Processus principal : les modules

Chaque dossier de `src/main/` est un domaine. Un service reçoit ses dépendances en paramètre (configuration,
client HTTP, fonction `toUi`…) : il ne lit ni variable globale ni `userData`, et la plupart ne connaissent pas
Electron. Les tests passent donc de fausses dépendances. Tout le processus principal est en TypeScript.

| Dossier | Rôle |
| --- | --- |
| `index.ts` | Racine de composition : crée les services, les relie, enregistre l'IPC, ouvre la fenêtre. Aucune logique. |
| `app/` | Cycle de vie (`lifecycle.ts`) : instance unique, fichiers passés en argument, menu de macOS, écritures attendues avant de quitter. |
| `window/` | Fenêtre principale (`main-window.ts` : réglages de sécurité, F11, F12, liens externes, `toUi`, réduction pendant un jeu) et boîtes de dialogue système (`dialogs.ts`). |
| `ipc/` | Contexte des handlers (`context.ts`, `main-context.ts`), enregistrement générique (`register.ts`), un fichier de handlers par domaine (`handlers/`). |
| `config/` | Configuration (`config.json`) : défauts, migrations (dont la continuité, P5-01), normalisation, fusion, service. Voir « Configuration ». |
| `usage/` | Données d'usage (`usage.json`) : « Reprendre », positions de reprise, volume, recherches récentes. Voir « Données d'usage ». |
| `storage/` | Arborescence du dossier de données (`paths.ts`) et stockage JSON atomique (`json-store.ts`). Voir « Stockage JSON ». |
| `security/` | Politique d'accès aux fichiers locaux (`access-policy.ts`) et ce que la configuration autorise (`allowed.ts`). |
| `media-protocol/` | Protocole `media://` : sert les fichiers locaux à l'interface, avec les plages d'octets. |
| `library/` | Bibliothèque : emplacements (dossier, partage, adresse), proposés aux sources des plugins (dossiers et partages : `mire.source.local` et `mire.source.network` ; serveurs web et listes M3U : `mire.source.http` et `mire.source.m3u`) ; analyse (état de chaque emplacement, fichiers tirés du catalogue, `from-element.ts`), sous-titres, élément d'un fichier ouvert. Le cœur ne lit lui-même aucun emplacement (P5-12). |
| `catalog/` | Catalogue d'éléments (P2-01, P2-02, P2-04) : interface `ElementSource` (`types.ts`), clés stables (`keys.ts`), stockage en mémoire et événements (`index.ts`), un fichier par emplacement de source (`persistence.ts`) ; moteur de tags et d'infos (`tags/`), modifications faites à la main (`overrides.ts`, `legacy-meta.ts`) ; pages et regroupements (`pages/`, P2-07) ; listes (`lists/`, P2-08). Voir « Catalogue d'éléments ». |
| `scrape/` | Récupération d'infos et d'images : moteur (`engine.ts`) ; les fournisseurs sont des plugins (P5-15, P5-16, phase 6 ; voir « Les plugins »). |
| `search/` | Recherche « où regarder » (`watch.ts`) : réponse d'un plugin `search` (comme `mire.tmdb`) vérifiée et rapprochée des sites configurés. |
| `net/` | Client HTTP unique (`http.ts` : délais, identité, erreurs). |
| `web/` | Vues web intégrées : gestionnaire des vues, entrées (`netflix`, `rom:`, `bm:`, `tv:`), session `persist:web`, extensions (relais des extensions des plugins, masquage d'après la page `cosmetics.ts`, repli des éléments annulés `collapse.ts`), identité, raccourcis, Widevine. |
| `copies/` | Copies d'éléments distants (P7-08) : ce qui est proposé et ce que lit un lecteur (`service.ts`), lien entre un élément et son fichier (`links.ts`), nom (`naming.ts`) et dossier (`place.ts`) d'une copie. Voir « Télécharger un élément distant ». |
| `downloads/` | Téléchargements : gestionnaire (`manager.ts`), moteur HTTP (`http.ts`), copies d'éléments distants (`element.ts`, P7-08), relais des fournisseurs des plugins (`providers.ts`, P5-18), liens torrent et logiciel de torrent du système (`torrent-links.ts`), fin d'un téléchargement (`finish.ts` : décompression, programme d'installation, fichiers d'un jeu sur disque). |
| `games/` | Jeux : jeux PC (dossiers, ajout manuel, lancement), jeux de console (liste, lancement, copie locale), jeux sur disque, marque-pages de jeux, nettoyage, suppression, sites « Ajouter des jeux », fin d'un téléchargement vue des jeux. |
| `store/` | Boutique : émulateurs décrits par les plugins (`catalog/`, P5-19), installateurs (GitHub, page de téléchargement, RetroArch), consoles créées, BIOS. |
| `tv/` | Télévision : service choisi, proposé aux sources des plugins comme emplacement de type `tv` (`locations.ts`, P5-06 : la liste M3U est lue par le plugin `mire.tv.m3u`, les services viennent des packs de box, `plugins/tv-services.ts`) ; chaînes relues dans le catalogue (`tvChannels`) et `tvWatch(clé)` : l'interface ne donne que la clé de la chaîne, le flux vient du catalogue (P4-16) ; un portail web est lu de la même façon par le plugin `mire.tv.web` (P5-06b) ; `element-sources.ts` retire du catalogue les éléments des anciennes sources du cœur. |
| `platform/` | Ce qui dépend du système : lancement de programmes (`launcher.ts`), lecteurs externes (décrits par les plugins, P5-20) et navigateur (`players.ts`), détection (`detect.ts`). |
| `archive/` | Décompression `.zip` et `.7z` avec le 7za de `7zip-bin` (boutique, téléchargements). |
| `i18n/` | Langue de l'interface (`index.ts`), traduction des textes du processus principal (`current.ts`, fonction `t`), langue des fiches (`metadata.ts`). |
| `fs/` | Parcours générique d'une arborescence de dossiers (`walk.ts`). |
| `files/` | Gestion des fichiers (P2-10) : renommer, déplacer, mettre à la corbeille sous les dossiers locaux de la configuration (`service.ts`, `guard.ts`, `roots.ts`) ; le catalogue suit (`follow.ts`). |
| `repos/` | Client des dépôts de plugins (P3-07) : index signé et clé officielle (`official.ts`), téléchargement, lecture des `.tgz`, cache hors ligne, installation en transaction. Voir « Dépôts de plugins ». |
| `plugins/` | Hôte de plugins (P3-03) : découverte et vérification, état, journal par plugin, registre des contributions, tags automatiques des plugins, canal et runtime d'un plugin, hôte isolé (page et Worker dans `host/`, construits à part dans `dist/plugin-host/`), plugins sensibles dans ce processus, protocole `mire-plugin://`. Voir « Hôte de plugins ». |
| `lib/` | Petites fonctions pures : chemin sous un dossier autorisé (`paths.ts`), arguments d'une ligne de commande (`args.ts`), texte (`text.ts`), entrées des vues web (`web-entry.ts`). |

Les preloads sont dans `src/preload/` (JavaScript, CommonJS) :

- `preload.js` : celui de la fenêtre principale. Il expose `window.api` (contrat IPC) et `pathForFile` (chemin d'un
  fichier glissé-déposé), et rien d'autre ;
- `web-preload.js` : celui des vues web. Il demande au processus principal le script à exécuter avant le code de la
  page (canal synchrone `mire:before-page`) et l'exécute. Il n'expose rien aux pages.

## Racine de composition

`src/main/index.ts` est le seul endroit où les services sont créés et reliés. L'ordre compte.

**Avant qu'Electron soit prêt** (au chargement du module) :

1. `MIRE_USER_DATA`, si elle est définie, remplace le dossier `userData`. Aucun module ne lit `userData` avant.
2. L'identité « Chrome » est fixée pour toute l'application (`app.userAgentFallback`, `web/user-agent.ts`).
3. Le schéma `media://` est déclaré (`registerMediaScheme`) : cela doit se faire avant `app.whenReady()`.
4. `runApp` (`app/lifecycle.ts`) prend le verrou d'instance unique (sinon, Mire quitte et l'instance déjà ouverte
   reçoit les fichiers), relève les fichiers passés en argument, puis appelle `start` une fois Electron prêt.

**Dans `start`** :

1. Chemins du dossier de données (`dataPaths`).
2. Services de configuration et d'usage, catalogue d'éléments et modifications faites à la main (créés, pas encore
   lus).
3. Politique d'accès. Un abonné à `config.onChange` la remet à zéro et met à jour les sites ouverts.
4. Fenêtre principale (créée, pas encore ouverte) ; elle fournit `toUi`, qui envoie un événement à l'interface.
5. Bibliothèque, boîtes de dialogue, infos modifiées à la main, télévision.
6. Lanceur de programmes et lecteurs externes.
7. Service de langue, branché sur `toUi('i18n:changed')` et sur la fonction `t` du processus principal
   (`useLanguage`).
8. Couche web (`createWebLayer`) : Widevine et gestionnaire des vues.
9. Recherche « où regarder », service des jeux.
10. Lecture des données : `config.load()`, `usage.load()`, `catalog.load()`, puis `overrides.load()` (après le
    catalogue : reprise de `meta/meta.json` au premier démarrage), et création du moteur de tags (calcul de tous les
    éléments, abonné aux changements du catalogue et de `catalog.fileTags`).
11. Archives, moteur de récupération d'infos, puis `access.invalidate()` : les racines autorisées se calculeront à
    la première question.
12. Boutique, puis téléchargements. Les téléchargements reprennent (`downloads.start()`). La box de télévision n'est
    plus cherchée sur le réseau (P5-06) : elle se choisit par son pack.
13. Menu de l'application, gestionnaire du protocole `media://` (branché sur la politique d'accès).
14. Démarrage de la couche web (`webLayer.start()`) : extensions des plugins (P5-17) branchées sur la session
    `persist:web`, Widevine lancé.
15. Handlers IPC (`registerIpc`, avec le contexte assemblé par `mainContext`), puis ouverture de la fenêtre.

Quelques services sont créés après ceux qui les utilisent (téléchargements, moteur de récupération, vues web). Ils
sont alors passés par un accesseur (`downloads: () => downloads`), lu au moment de l'appel.

`start` rend trois points d'entrée au cycle de vie : deuxième lancement (les fichiers sont ouverts dans la fenêtre
existante), clic sur l'icône du Dock (macOS), et `beforeQuit`. Avant de quitter, les téléchargements s'arrêtent et
les écritures différées de `catalog/metadata.json`, `telechargements.json`, `usage.json`, du catalogue et de
`catalog/overrides.json` sont attendues
deux secondes au plus.

## Interface (renderer)

`src/renderer/index.html` charge le script de l'interface, `dist/renderer/main.js`, construit par esbuild à partir
de `main.ts` (format IIFE, sans script en ligne ni `eval`, à cause de la CSP). La page ne contient que `<mire-app>`, la
coquille (P4-07) : `main.ts` définit les composants `mire-*` de `@mire/ui`, attend le rendu de la coquille (menu,
en-tête, lecteurs), puis importe la racine de composition (`root/index.ts`), qui importe les modules. La page charge aussi, en module, le chargeur des
composants `ds-*` de dot-stash (`vendor/dot-stash/`), et la feuille de `@mire/ui` (`ui/mire-ui.css`) : voir
`docs/adr/0001-dot-stash.md`.

| Dossier ou fichier | Rôle |
| --- | --- |
| `root/` | Racine de composition de la page, en TypeScript (P4-24a2, à la place d'`app.js`), un module par rôle : `index.ts` (démarrage : configuration, textes, pages du menu, données, premier écran) ; `screens.ts` (coquille, accueil, Recherche, explorateur, vue de page, mode secours) et `tools.ts` (Centre, assistant, Réglages, vue web) créent les écrans, `common.ts` porte ce qu'ils partagent ; `navigation.ts` (section affichée et son hôte dans `#view`, en-tête, focus demandé au contenu, retour, page de démonstration) ; `ui.ts` (contrôleurs et opérations qu'ils demandent, `RootUi`) ; `config.ts` (palette, thème des pages, menu, réglages enregistrés, état de la lecture protégée) ; `library.ts` (analyse des sources, sources ajoutées ou retirées, récupération des infos) ; `playback.ts` (lecteurs, clavier, manette, touches multimédias, glisser-déposer) ; `sites.ts` (vues web et leurs événements) ; `bookmarks.ts` (marque-pages pris depuis la barre d'un site) ; `tv.ts` (chaînes) ; `centre.ts` (téléchargements, boutique, plugins) ; `usage.ts` (« Reprendre », recherches récentes) ; `model.ts` (leur logique sans DOM ni état, testée sous Node). Règle : un module ne lit les valeurs d'un autre (écrans, contrôleurs) que dans ses fonctions, jamais au premier niveau (les imports sont circulaires : l'ordre d'évaluation n'est pas garanti). |
| `shell/` | Coquille (P4-07), côté page : montage de `<mire-app>`, entrées du menu (écrans du cœur et pages épinglées, `menu.ts`), en-tête, aide de la manette, zone de dépôt des fichiers, et routeur par état (cible de `@mire/shared` et chemin dans les regroupements, `router.ts`) ; une page s'affiche dans la vue de page (section `page`, P4-11), un écran du cœur dans la sienne. Le rouage de l'en-tête ouvre les Réglages sur la partie de la page affichée (`settingsPartOf`, P4-24a1). |
| `pages/` | Vue de page (P4-11) : l'hôte `<mire-page>` et sa `mire-page-view`, remplis d'après la route (page et chemin) ; niveaux chargés par tranches (`catalog.page`), regroupements (« Autres », « Saison 1 »), chemin parcouru, rangées (`model.ts`, sans DOM). |
| `explorer/` | Explorateur (P4-08) : l'hôte `<mire-explorer>` et sa `mire-explorer-view` ; colonnes Pages, Listes, Tags, Sources et Dossiers, puis les niveaux de `catalog.page` (page, `list:<id>`, `tag:<id>`) ou les dossiers de `catalog.folder` (source et chemin relatif) par tranches, et l'aperçu d'un élément (`model.ts`, sans DOM). Une ligne qui reçoit le focus montre ce qu'elle ouvre ; B revient à la colonne précédente. Affichage fixe : habillage du cœur, jamais le thème. Gérer ses fichiers (P4-09, `files.ts` sans DOM) : renommer, déplacer, mettre à la corbeille depuis l'aperçu, avec confirmation, désactivés hors des dossiers autorisés (`filesCheck`) ; sélection multiple (Ctrl + clic, Maj + clic pour une plage, Espace, Y à la manette) avec une barre : ajouter ou retirer un tag, ranger dans une liste, mettre à la corbeille. |
| `home/` | Accueil (P4-12) : l'hôte `<mire-home>` et sa `mire-home-view`, remplis d'après `ui.home` (rangées : barres de la mire vers des cibles, sites épinglés, « Reprendre », pages et listes ; `model.ts`, sans DOM) ; réglages de l'accueil (rangées, barres, sites, ordre ; `settings.ts`, sans DOM). |
| `centre/` | Centre (P4-18) : l'hôte `<mire-centre>` et sa `mire-centre-view` (onglets Téléchargements et Apps) ; lignes des téléchargements, mises à jour fines (`mire-download-row` : une ligne qui avance ne redessine qu'elle), cartes des émulateurs, consoles de RetroArch, rappels de BIOS, jeux libres, avancement des installations et annonces (« jeu ajouté »), rédigés par les catalogues (`centre.*`) à partir des données du processus principal (`model.ts`, sans DOM). Onglets Plugins et Dépôts (P4-19, `plugins.ts`, sans DOM) : plugins présents, proposés et mises à jour, fiche d'un plugin (apports, origine, niveau, permissions, dépendances), cartes des dépôts ; l'accord pour un plugin tiers de code sensible et l'ajout d'un dépôt en deux temps passent par des boîtes (`controllers/centre.ts`). Les listes des dépôts ne sont lues en ligne que sur « Rechercher des mises à jour ». |
| `themes/` | Moteur de thèmes (P4-11) et thème intégré Papier (`papier/theme.json` et ses fichiers) : palette, polices et fond posés sur `<mire-page>` et `<mire-home>` (portée commune, P4-12), mise en page transmise à la vue de page et à l'accueil. Le thème Mire vient du plugin inclus `mire.theme.mire` et les autres thèmes des plugins actifs (P5-10, `setThemes`) ; un repli minimal du thème Mire reste dans l'interface. Voir `docs/themes.md`. |
| `controllers/` | Contrôleurs (P4-04) : un par écran (`mire-app`, `mire-page`…), dont les méthodes publiques sont les actions de Mire, appelées par `ds-trigger`, par la navigation et les lecteurs ; registre des actions (`registry.ts`). Le pont des `data-action` historiques est retiré (P4-24a1). Voir `docs/adr/0001-dot-stash.md` § 8. |
| `i18n/` | Traduction de l'interface : catalogues reçus du processus principal, `t()`, langue courante, `lang` du document. |
| `core/` | Outils sans état : accès au DOM et échappement (`dom.ts`), mise en forme (`format.ts`), icônes (`icons.ts`), couleurs (`colors.ts`), adresse de lecture d'un média (`media.ts`). |
| `state/` | État partagé par toutes les vues : `S` (section, données reçues, caches, choix en cours), `Q` (file de musique), `V` (lecteur vidéo), `I` (visionneuse d'images), et `PAGE` (nombre d'éléments affichés d'abord, puis à chaque « Afficher plus »). |
| `api/` | Seul accès à `window.api` (`api`), typé par le contrat IPC. |
| `domain/` | Logique sans DOM ni état : ordre alphabétique, sites et arguments saisis en texte, états des téléchargements. Les fonctions reçoivent leurs données en paramètre ; elles sont testées sous Node. Ce qui ne servait qu'aux vues historiques (vidéos et séries, jeux, recherche, infos fusionnées) est retiré (P4-24a2). |
| `nav/` | Navigation : choix du voisin à l'écran (`spatial.ts`, `pickNeighbor`), service de focus sur les composants `ds-*` / `mire-*` (`focus.ts`, règles sans DOM dans `targets.ts`, P4-03 ; voir l'ADR 0001, § 10), clavier et télécommande (`keyboard.ts`), manette (`gamepad.ts` et ses données `gamepad-data.ts`). |
| `players/` | Lecteurs intégrés (`playback-end.ts` : fin de chaque lecture, P7-07) : vidéo (`video.ts`, qui pilote `mire-video-player` ; règles sans DOM dans `video-model.ts`, P4-14), musique (`audio.ts`, qui pilote `mire-mini-player` ; règles dans `music-model.ts`, P4-15 ; paroles, P6-18a), visionneuse d'images (`images.ts`, qui pilote `mire-image-viewer` ; règles dans `images-model.ts`, P4-15), volume commun (`volume.ts`). |
| `ui/` | `toast.ts` : message bref en bas de l'écran (`#toast` de la coquille), avec un bouton d'action ; `dialogs.ts` : boîtes sur `ds-modal` (P4-06). |
| `demo/` | Page de démonstration interne des composants, cachée (adresse `#demo`). |
| `fonts/` | Police Archivo. Les styles sont ceux de `@mire/ui` (`ui/mire-ui.css`) : la feuille historique `styles.css` est retirée (P4-24a1), ses règles encore employées sont dans les feuilles de la coquille, du menu, de l'en-tête et de l'aide de la manette. |
| `palettes/` | Palettes du cœur (Écran éteint, Contraste élevé) : jetons de couleurs (`<id>/<id>.css`) et métadonnées (`palette.json`), choisies par `data-palette` sur `<html>` (voir `docs/themes.md`). Les autres palettes viennent des plugins (P5-02). |

Les modules `nav/` et `players/` ne connaissent pas l'interface : ils reçoivent les contrôleurs à leur
initialisation (`initKeyboard`, `initVideo`…) et appellent leurs méthodes (retour, modifier, ouvrir le lecteur
externe…) ; la racine de composition (`root/playback.ts`) ne leur fournit que ce qu'ils doivent savoir de
l'affichage (lecteur ouvert, site affiché) ; la boîte au premier plan, un `ds-modal`, est trouvée par `nav/focus.ts`.

Le service de traduction (`i18n/`) reçoit les catalogues au démarrage et suit les changements de langue ; la langue
de l'interface est sur `<html lang>`. Les messages de la racine de composition viennent des catalogues (`app.*`).

## `@mire/shared`

`packages/shared/` est un espace de travail npm. Il ne dépend ni de Node ni du DOM : il sert au processus
principal, aux preloads, à l'interface et aux scripts. esbuild l'intègre aux bundles.

| Point d'entrée | Contenu |
| --- | --- |
| `@mire/shared` | Fonctions pures et référentiels : texte (`fold`, noms de fichiers, épisodes), adresses (`hostOf`, `isHttpUrl`), identifiants (`newId`), formats de fichiers (`KIND`, `NATIVE`, `MIME`, `EXT`), systèmes de jeu (`guessSystem`, alias, noms) ; types de la configuration (`Config`, `WebSite`, `TvService`, `Emulator`…). |
| `@mire/shared` (`element.ts`) | Types du catalogue d'éléments, réexportés de `@mire/plugin-sdk` (P3-01) : `Element`, `ElementKey`, `ElementSourceRef`, `OpenSpec` (fichier, site, jeu, programme, flux), `InfoValue`, `ValueOrigin` (origine d'un tag ou d'une info : `file`, `source`, `tagger`, `metadata`, `user`). |
| `@mire/shared` (`targets.ts`) | Cibles (P2-12), réexportées de `@mire/plugin-sdk` (P3-01) : ce qu'une rangée de l'accueil, puis un plugin ou un thème, peut ouvrir, écrit en un texte : une page par son identifiant (`movies` ; un identifiant de page n'a jamais de `:`, `PAGE_ID_RE`), une liste par `list:<id>` (`LIST_PAGE_PREFIX`, comme `catalogPage`), un écran du cœur par `screen:<nom>` (`CORE_SCREENS`, liste fermée : `home`, `search`, `center`, `settings`, `explorer` ; ni la coquille ni les lecteurs). `parseTarget` lit (`null` si invalide), `isTarget` reconnaît, `formatTarget` écrit (lève `RangeError` pour une cible invalide). La normalisation de la configuration retire des rangées de l'accueil une cible invalide. |
| `@mire/shared` (`lyrics.ts`) | Paroles d'un morceau (P6-18a), réexportées de `@mire/plugin-sdk` : `cleanLyrics` (vérification), `parseLyrics` (LRC ou texte simple), `lyricLineAt` (ligne à un moment du morceau). |
| `@mire/shared/ipc` | Contrat IPC : tables des méthodes et des événements, leurs types, `createApi`. |
| `@mire/shared/settings/schema` | Schéma des réglages (voir `docs/settings-schema.md`). |
| `@mire/shared/i18n` | Moteur de traduction, formats, choix de la langue, catalogue intégré `en` (le français est le pack `mire.lang.fr`, P5-08), vérification des catalogues (voir `docs/i18n.md`). |

## `@mire/ui`

`packages/ui/` : les composants `mire-*` (Stencil, light DOM), construits dans `packages/ui/dist/components/` puis
intégrés au script de l'interface, et la feuille de style compilée avec le moteur SCSS de dot-stash
(`src/styles/index.scss`). Ses fonctions sans DOM (`@mire/ui/utils`) sont testées sous Node. Décisions et
conventions : `docs/adr/0001-dot-stash.md`.

## `@mire/plugin-sdk`

`packages/plugin-sdk/` (P3-01) : le contrat public des plugins, sans aucune dépendance. Mode d'emploi pour les auteurs
de plugins : `packages/plugin-sdk/README.md`.

- **Types** (`src/`) : éléments (`element.ts`) et cibles (`targets.ts`), que `@mire/shared` réexporte sans les
  recopier (un test le garde, `test/plugin-sdk/shared.test.ts`) ; interfaces des contributions de code
  (`contributions.ts` : `ElementSource`, `Tagger`, `InfoDeclaration`, `MetadataProvider`, `SearchProvider`,
  `WebExtension`, `Downloader`), que les interfaces internes de `src/main/` reprennent, génériques quand le cœur
  leur prête un contexte plus riche ; contexte d'un plugin de code (`context.ts` : `http`, `files`, `storage`,
  `settings`, `log`, `events`, types seulement) ; manifeste (`manifest.ts` : champs, niveaux, contributions et
  permissions, listes fermées).
- **Manifeste** : `schema/mire-plugin.schema.json` (schéma JSON) et `validate.ts` (validateur écrit à la main,
  `validateManifest`), gardés d'accord par `test/plugin-sdk/schema.test.ts`. `validate-dir.ts` vérifie un dossier
  (fichiers déclarés, textes anglais, et français avec `official`).
- **Thèmes avec code** (P4-27a) : `theme-api.ts` (version, messages, méthodes et événements, bornes, types de ce que
  voit un thème) et `theme-client.ts` (client sans dépendance, `@mire/plugin-sdk/theme` : `connect()`, puis
  `pages.list`, `pages.level`, `elements.get`, `tags.list`, `lists.list`, `search`, `app.info`, `on(événement)` ;
  version 2, P4-27b : `elements.open`, `elements.edit`, `screens.open`, `playback.state`, `playback.control` et ses
  raccourcis, `storage.get`, `storage.set`, `storage.remove`, `storage.keys`, `settings.get`, événements
  `playback.changed`, `view.changed`, `input` ; images des éléments dans `images`). L'interface de Mire lit les mêmes constantes. Voir « Thèmes avec leur propre code » dans Sécurité.
- **Valider un plugin** : `node packages/plugin-sdk/src/cli.ts validate <dossier> [--official]` dans Mire,
  `npx mire-plugin validate <dossier>` une fois l'archive installée. `--official` : validation pour le dépôt
  officiel (préfixe `mire.` permis, textes français obligatoires).
- **Sources et archive** : dans Mire, `@mire/plugin-sdk` désigne ses sources par la condition d'export `mire-source`
  (`customConditions` de `tsconfig.base.json`, `conditions` d'esbuild) ; `@mire/shared` l'importe par chemin relatif
  (aucune condition à prévoir pour Stencil). `npm pack -w @mire/plugin-sdk` construit `dist/` (`tsconfig.build.json` :
  JavaScript et déclarations) et produit l'archive ; `test/plugin-sdk/pack.test.ts` l'installe dans un dossier vide,
  en compile les types et lance l'outil.

## Hôte de plugins

`src/main/plugins/` (P3-03, ADR `docs/adr/0002-hote-isole.md`). Le service (`service.ts`) est créé par la racine de
composition après la recherche ; `start()` est lancé après l'ouverture de la fenêtre. Sans plugin, rien n'est créé :
ni dossier, ni fichier, ni hôte.

- **Plugins inclus** (P3-05) : leurs sources sont dans `plugins/<id>/` à la racine du dépôt ; `npm run build` les copie
  dans `resources/plugins/` (non versionné), que l'hôte lit en développement et qu'electron-builder emporte dans
  l'installateur (`extraResources` de `package.json`, lu une fois installé dans `process.resourcesPath/plugins`).
  `test/plugins/bundled-sources.test.ts` les valide (plugin officiel, compatible, textes en français et en anglais).
  Un plugin inclus est **installé au premier lancement** (et à chaque nouvelle version livrée avec Mire) : sa version
  est notée dans l'état (`bundled`), son journal le dit ; il est actif, sauf si l'utilisateur l'avait désactivé. Il
  se désactive comme les autres mais ne se désinstalle pas ; une version plus haute installée dans
  `userData/plugins/` (mise à jour par le dépôt, P3-07) passe devant, et sa désinstallation lui rend la place.
  Aujourd'hui : les 24 plugins inclus de « Le cœur et les plugins », et `mire.exemple.inclus`, un plugin de données
  neutre (un pack vide : ni chaîne, ni site, ni jeu).
- **Ajouter un plugin inclus** (phase 5, mécanisme posé par P5-04) : la source de vérité est `jezoock/mire-addons`
  (`plugins/<id>/`, publié comme les autres) ; Mire en versionne une copie dans `plugins/<id>/`, faite par
  `node scripts/bundle-plugin.mjs <clone de mire-addons> <id…>` : identifiant du dépôt officiel (`mire.`) seulement,
  manifeste et fichiers listés dans `files` du `package.json` du plugin et rien d'autre, liens symboliques et chemins
  qui sortent du plugin refusés, dossier cible vidé avant la copie (une copie refusée laisse l'ancienne en place). On
  ne modifie jamais la copie à la main : on change le plugin dans mire-addons (nouvelle version), puis on relance le
  script. `test/plugins/bundled-sources.test.ts` vérifie que chaque dossier est accepté par la découverte sans refus.
  La tâche ajoute aussi sa règle de continuité (mode `bundled`).
- **Dépendances** (D-19, `dependencies.ts`, plages de `semver.ts`) : au démarrage, un plugin dont une dépendance
  manque, n'est pas dans une version qui convient, est refusée ou forme un cycle est refusé
  (`plugins.refused.dependency`, `dependency-refused`, `cycle`), de proche en proche ; les autres sont activés dans
  l'ordre (dépendances d'abord). Un plugin dont une dépendance est désactivée (ou en panne) s'arrête avec elle, reste
  voulu actif et revient avec elle (`plugins.waiting`). `resolveInstall` choisit les versions à installer avec un
  plugin (la version installée si elle convient, sinon la plus haute qui convient à toutes les demandes ; conflit,
  dépendance introuvable, cycle) dans l'ordre d'installation : le client des dépôts (P3-07) s'en servira.
- **Désinstallation** (`service.uninstall(id, { keepData })`, demandée par le Centre, `pluginsUninstall`) :
  refusée si un plugin présent en a besoin (`plugins.uninstall.needed`, en le nommant) ou si le plugin est livré avec
  Mire (`plugins.uninstall.bundled`). Sinon : arrêt, `userData/plugins/<id>/` effacé, `userData/plugin-data/<id>/`
  gardé ou effacé (stockage écrit puis fermé d'abord), état oublié (sauf si la version incluse reprend la place).

- **Découverte** (`discovery.ts`) : plugins inclus `resources/plugins/<id>/` (`process.resourcesPath` une fois
  empaqueté ; le dossier est construit par P3-05) et installés `userData/plugins/<id>/<version>/` (la version la plus
  haute ; à version égale, l'inclus). Le dossier d'un plugin et chaque fichier qu'il contient doivent rester sous leur
  racine une fois les liens symboliques résolus ; au plus 5 000 fichiers sur 16 niveaux.
- **Vérification** : `validatePluginDir` du SDK (`official` pour un plugin inclus), identifiant et version d'accord
  avec le dossier, `engines.mire` (`satisfies` de `semver.ts`, écrit à la main : `^`, `~`, comparateurs, `1.x`, `*`,
  `||`, pré-publications à la manière de npm) contre `app.getVersion()`. Le niveau est vérifié d'après le contenu :
  un plugin `data` ne contient aucun fichier de code (`.js`, `.mjs`, `.cjs`, `.wasm`, `.node`) ; un plugin `code` ou
  `privileged` a au moins une contribution de code. Un plugin installé depuis le dépôt officiel (`origin.json`, P3-07)
  est traité comme un plugin inclus (`official`, `privileged` permis) ; tout autre plugin `privileged` installé est
  refusé (dépôts tiers et accord par plugin : P3-08). Textes (`i18n`, langues de Mire) et fichiers JSON des contributions de données (2 Mo au plus)
  sont lus par le cœur. Un plugin refusé reste dans la liste, avec la raison (`plugins.refused.<code>`).
- **Exécution** : `data`, rien ne s'exécute ; `code`, un Worker par plugin dans l'hôte isolé (`host.ts`), démarré à la
  première demande et arrêté quand il n'a plus de plugin ; `privileged`, le runtime dans le processus principal
  (`in-process.ts`), relié au cœur par une paire de ports : même canal, même API. Le runtime (`runtime.ts`) charge
  l'export par défaut de chaque `main` (une `ContributionFactory`), vérifie l'identifiant de la contribution rendue,
  répond à `runtime.ping`, `runtime.load`, `runtime.computeBatch` et aux méthodes des contributions
  (`<nature>/<id>`), et passe son propre contexte aux méthodes du SDK qui en reçoivent un.
- **Canal** (`channel.ts`) : requête, réponse, événement, annulation ; délai par requête (5 s) ; `host-gone` pour
  toutes les requêtes en attente quand l'autre côté disparaît ; méthodes refusées (`_…`, `constructor`, noms
  d'`Object.prototype`, propriétés qui ne sont pas des fonctions). Codes stables : `timeout`, `cancelled`,
  `not-found`, `plugin-error`, `host-gone`, `not-available`.
- **Contexte** (P3-04) : `log` (journal du plugin) et `events.on` (événements de Mire : `language` ; `systems`, consoles des plugins, P6-25a ; `playback.ended`, fin de lecture, P7-07, avec l'accord de l'utilisateur) restent dans le
  runtime ; `settings.get` lit les réglages reçus au chargement, tenus à jour par l'événement `settings`
  (`onChange`) ; `http`, `files` et `storage` sont relayés au processus principal (cible `ctx`, méthode
  `http.request`, `files.walk`…), par **le port du plugin** : `context.ts` y applique les permissions du plugin
  auquel ce port est attribué, jamais d'après un champ du message. Voir « Contexte et permissions des plugins ».
  `http.request` accepte aussi `PROPFIND` (WebDAV, P6-12a) ; sous l'adresse d'un emplacement protégé que le plugin
  lit, le cœur ajoute lui-même ses identifiants (voir « Identifiants des emplacements »).
- **Pannes** : une exception (requête, lot, ou erreur non rattrapée du Worker), une requête sans réponse dans son
  délai, un chien de garde sans réponse (ping toutes les 250 ms, délai 1 s) ou un hôte planté (le plugin qui avait une
  requête en cours ; les autres plugins de l'hôte redémarrent) : le plugin est désactivé, son Worker arrêté, l'erreur
  gardée dans son état avec un message des catalogues (`plugins.faults.<code>`), et écrite dans son journal.
- **Activation** (`setEnabled`, IPC `pluginsSetEnabled`) : à chaud pour toutes les natures (`RESTART_KINDS` est vide) ;
  les `webExtensions` (P5-17) et les `downloaders` (P5-18) suivent les plugins actifs. L'état est mémorisé dans `userData/plugins/state.json`
  (un plugin absent de l'état est actif). Désactiver un plugin `privileged` coupe ses ports, son code reste chargé
  jusqu'au redémarrage.
- **Branchements** (`registry.ts`) : tags et infos déclarés (`tags`, `infos` des contributions) au registre du
  catalogue (`declarePlugin`, `removePlugin`), qui prévient la recherche (elle oublie ce qu'elle savait des infos) ;
  textes au moteur de traduction sous `pluginTexts.<id, points remplacés par _>` (`setPluginTexts`, l'interface reçoit
  les catalogues à jour) ; tags automatiques (`taggers.ts`) au moteur de tags : le moteur appelle ses contributions de
  façon synchrone, le pont rend le dernier résultat connu de chaque élément et calcule les éléments nouveaux ou changés
  par lots de 500 dans l'hôte, puis fait recalculer ces éléments ; seuls les tags et infos déclarés par la
  contribution sont gardés, au type déclaré. `sources`, `metadata` et `search` sont branchées par `bridges.ts`
  (P3-04) : chaque source active est analysée à son activation (emplacement `null` en attendant les réglages de
  P4-20) et ses éléments vont au catalogue sous `{ plugin: <id>, instance: <contribution> }`, puis le quittent à sa
  désactivation ; les fournisseurs d'infos en ligne s'ajoutent après ceux du cœur (`extraProviders` du moteur) :
  une contribution de nature `tv` (programme de la télévision, P6-24a) en est exclue et passe par
  `tvGuideProviders` ; `requires` est relayé, une fiche est rangée sous la clé du cœur pour sa nature (`v:<chemin>`, `a:<dossier>`,
  `r:<chemin>`, `g:<nom>` : elle rejoint son élément), les images d'une fiche (adresses) sont copiées dans
  `scrape/img/` seulement depuis un hôte
  `https:` déclaré par le plugin, et un échec attendu se rend comme résultat, `{ failure: "<message du plugin>" }`
  (une erreur levée désactive le plugin), que l'utilisateur voit comme l'erreur d'une recherche de fiches ;
  `pluginBridges.search(query)` interroge les fournisseurs de recherche ; « Où regarder » (`search/watch.ts`, IPC
  `searchStreaming`) garde la première réponse de la forme `{ ok: true, results, attribution }` ou
  `{ ok: false, message, setup? }`, la vérifie et rapproche chaque service d'un site configuré (P5-15).
  Ce qu'un plugin rend y est vérifié d'après son niveau : un plugin de code limité ne fournit ni programme ni jeu à
  lancer, ni fichier local hors de ses dossiers accordés, et ses clés sont préfixées par `plugin:<id>|` ; une fiche
  porte la source du plugin, une image seulement en `http(s)`. `webExtensions` et `downloaders` (P3-05) : code sensible,
  seulement d'un plugin `privileged` inclus ou du dépôt officiel (P5-17), qui tourne dans le processus principal ; une
  extension des vues web demande en plus la permission `webViews`. Leur interface est appelée de façon synchrone à
  chaque requête : le runtime en processus principal les rend au cœur par référence (`local`, `service.local(kind)`),
  au lieu de messages. Les extensions passent par un relais par contribution (`web/plugin-extensions.ts`), ajouté à
  l'hôte des extensions (`webLayer.syncPluginExtensions`, `createWebExtensions().add`, écouteurs `webRequest` recomposés) et remis
  à jour à chaque changement des plugins actifs (`onContributionsChange`) : le plugin ne reçoit qu'`ExtensionSession`
  (`pageUrl` d'une vue web de Mire, `nativeUserAgent`), des détails de requête copiés champ par champ, et ce qu'il rend
  est vérifié (redirection `http:`, `https:` ou `data:`, en-têtes faits de textes, script d'avant-page de 1 Mio au
  plus, CSS de masquage de 256 Kio au plus) ; désactivé, il n'est plus appelé. Un plugin change ses propres réglages
  déclarés par `ctx.settings.set` (valeur vérifiée d'après le type déclaré, P5-17b ; jamais un réglage `url`, P6-24b).
  Les fournisseurs de téléchargements (P5-18) passent par un relais (`downloads/providers.ts`), remis à jour à chaque
  changement des plugins actifs (`downloads.setProviders`) : le manifeste déclare ce que la contribution prend
  (`schemes` comme `magnet`, `fileTypes` comme `.torrent` ; jamais `http`, `https`, `file`…), ses fiches portent la
  nature `plugin:<plugin>/<contribution>` et restent au cœur (file, affichage, reprise, fin d'un téléchargement). Le
  fournisseur reçoit une demande (`DownloadJob` : dossier désigné par le cœur, lien ou contenu du fichier lu par le
  cœur, jamais son chemin, données de reprise gardées par le cœur dans `torrents/`) et un hôte qui n'agit que sur ses
  fiches (`progress`, `done`, `failed`, `saveResume`) ; ce qu'il rend est vérifié (nombres, nom sans chemin, fichiers
  de fin dans le dossier désigné sur le chemin réel, liens symboliques refusés). Désactivé, il est arrêté et ses fiches
  attendent son retour ; branché, ses fiches en attente et celles d'avant P5-18 (`torrent`) dont il prend le lien
  reprennent. Sans fournisseur, un lien magnet ou un `.torrent` rend `missingProvider` (l'interface propose
  d'installer un plugin) ; le logiciel de torrent du système reste au cœur (`downloads.torrentClient`). Les contributions de données (pages, thèmes, palettes, langues, manettes, apps, consoles,
  packs, sites) sont exposées au registre par nature avec le contenu de leur fichier JSON : leur lecteur viendra avec
  leur tâche.
- **Manettes** (P5-04, `gamepads.ts`) : lecteur des contributions `gamepads` (format en tête du fichier). Motifs de
  l'identifiant de la manette : expressions courtes et en nombre borné, sans groupe répété ni référence arrière,
  compilées sans distinction de casse ; une expression invalide ou refusée est ignorée. Libellés : symbole court (affiché
  comme du texte) ou texte du plugin (`pluginTexts.<plugin>.<clé>`). `gamepadsProfiles()` (`gamepads:profiles`, sans
  argument) rend les profils des plugins actifs dans leur ordre d'essai ; l'événement `onGamepadsChange`
  (`gamepads:changed`) prévient l'interface quand un plugin de manettes est activé ou désactivé. L'interface
  (`nav/gamepad-data.ts`) garde la mécanique et un profil générique, utilisé pour une manette qu'aucun profil ne
  reconnaît.
- **Palettes** (P5-02, `palettes.ts`) : lecteur des contributions `palettes` (format en tête du fichier, détail dans
  `docs/themes.md`). Une palette de plugin est une donnée, jamais du CSS : mode (`light`, `dark`) et jetons, chacun
  vérifié selon sa forme (`checkPaletteToken` de `@mire/shared` : couleur `#rrggbb`, pourcentage, longueur bornée) ;
  un jeton obligatoire invalide refuse la palette. Identifiant de la palette = celui de la contribution ; une palette
  du cœur ne se remplace pas ; entre deux plugins, le premier activé l'emporte. `palettesList()` (`palettes:list`,
  sans argument) rend `{ ready, palettes }` (`ready` : plugins démarrés) ; l'événement `onPalettesChange`
  (`palettes:changed`) prévient l'interface. L'interface fabrique elle-même la feuille de chaque palette par le CSSOM,
  après avoir revérifié les jetons ; la CSP ne change pas. Le fond de la fenêtre suit la palette d'un plugin
  (`setPalettes` de `window/main-window.ts`).
- **Thèmes** (P5-10, `themes.ts`) : lecteur des contributions `themes` (format en tête du fichier, détail dans
  `docs/themes.md`). Le fichier désigné par le manifeste est lu comme celui d'une palette (sous le dossier du plugin,
  lien qui en sort refusé, taille bornée) puis vérifié par `validateTheme` de `@mire/shared` ; un thème invalide est
  ignoré avec une entrée de journal (une seule fois : la liste n'est relue que quand les contributions `themes`
  changent), sans écarter les autres. Identifiant = celui de la contribution ; Papier (`CORE_THEMES`) ne se remplace
  pas, `mire` ne vient que du plugin inclus `mire.theme.mire` (`MIRE_THEME_PLUGIN`) ; entre deux plugins, le premier
  activé l'emporte. Nom et description en clés du plugin (`pluginTexts.<plugin>.…`) ou en texte. Les fichiers d'un
  thème de plugin (polices, images, sons) ne sont pas encore servis à l'interface : ces champs sont retirés, avec une
  entrée de journal. Même canal que les palettes, sans nouvelle méthode IPC : `palettesList()` rend
  `{ ready, palettes, themes }` et `palettes:changed` part aussi quand un plugin de thème est activé ou désactivé.
  L'interface revérifie chaque thème (`mergeThemes` de `src/renderer/themes/`) et garde un repli minimal du thème
  Mire (`FALLBACK_THEME` : mise en page par défaut, palette des réglages) quand le plugin manque ; avant le démarrage
  des plugins, un thème choisi absent n'est pas encore « introuvable » (mode secours).
- **Lecteurs externes** (P5-20, `apps.ts`) : lecteur des contributions `apps` de genre `player` (format en tête du
  fichier). Le plugin décrit le programme (noms, emplacements par système, options plein écran, titre et position,
  chacune limitée à sa forme) ; le cœur garde le seul mécanisme qui lance un programme (`platform/players.ts`, sans
  shell) : il cherche lui-même l'exécutable aux emplacements décrits (absolus, sans `..` ni partage réseau, dont le nom
  de fichier est celui du lecteur) ou prend celui choisi par l'utilisateur (`externalPlayer.path`), et fabrique la ligne
  de commande (titre et position remplacés par lui, fichier à lire en dernier, désigné par sa clé ou vérifié contre les
  dossiers autorisés). Seuls comptent les lecteurs des plugins inclus ou du dépôt officiel signé. `externalPlayers()`
  (`player:externalList`, sans argument) rend les lecteurs disponibles ; `onExternalPlayersChange`
  (`player:externalChanged`) prévient l'interface. Sans lecteur (plugin désactivé), le bouton « Lecteur externe » du
  lecteur vidéo disparaît et `playExternal` répond par un message (`platform.errors.externalPlayersOff`).
- **IPC** : `pluginsList()` (canal `plugins:list`) et `pluginsSetEnabled(id, enabled)` (`plugins:setEnabled`)
  rendent des `PluginSummary` (identifiant, version, origine, niveau, nom, état, message, contributions).
- **Réglages des plugins** (P4-20) : `pluginsSettings()` (`plugins:settings`) rend, pour chaque plugin qui en déclare,
  ses réglages (manifeste) et leurs valeurs, sans celles des secrets (seulement la liste des secrets saisis) ; la
  valeur d'un réglage `url` (P6-24b) y est, avec une aide qui dit que la saisir laisse le plugin lire cette adresse ;
  `pluginsSetSetting(id, key, value)` (`plugins:setSetting`) en change un (`null` : valeur par défaut) et rend les
  réglages du plugin, ou le message d'un refus, qui ne cite jamais la valeur. L'écran Réglages en tire un panneau par
  plugin, avec ses textes (`pluginTexts.<id>.settings.<clé>.label`).
- **Fournisseurs d'infos des plugins** (P4-20) : `pluginsMetadataProviders()` (`plugins:metadataProviders`) rend ceux
  des plugins actifs (identifiant `<plugin>/<contribution>` en minuscules, nom du plugin, natures). Ils rejoignent
  l'ordre des fournisseurs (`catalog.metadataProviders`) : après ceux du cœur, sauf ordre choisi ; leurs fiches
  contribuent aux infos des éléments dans cet ordre.

## Dépôts de plugins

`src/main/repos/` (P3-07). Format de l'index et chaîne de publication : `docs/index-format.md` de `jezoock/mire-addons`,
dont `index-file.ts` et `tar.ts` reproduisent la vérification de référence (mêmes vecteurs dans `test/repos/`).

- **Dépôts configurés** : le dépôt officiel (`official.ts`), dont la clé publique ed25519 est intégrée à Mire à cet
  endroit seulement (empreinte vérifiée par `test/repos/index-file.test.ts`), et les dépôts tiers ajoutés par
  l'utilisateur (P3-08, `client.ts`) : adresse `https:`, clé ed25519 donnée à l'ajout, empreinte confirmée ; un
  identifiant appartient au dépôt qui l'a installé, seul ce dépôt le met à jour ; un plugin tiers de code sensible
  n'est installé qu'avec l'accord de l'utilisateur pour cette version (`userData/repos/trust.json`).
- **Index** (`repositories.ts`) : téléchargé à la demande (`reposRefresh` ; rien au démarrage, sauf installation de
  la continuité en attente, voir plus bas), `https:` seulement,
  redirections comprises, 8 Mo et 30 s au plus ; signature vérifiée avec la clé du dépôt, puis la structure (préfixe
  `mire.` refusé hors du dépôt officiel). Gardé tel quel dans `userData/repos/<dépôt>/index.json` et vérifié de nouveau
  à chaque lecture ; un index plus ancien que celui du cache est refusé. Sans réseau, le cache sert.
- **Installation** (`installer.ts`, `client.ts`) : versions choisies par `resolveInstall` (P3-05) parmi celles
  compatibles avec Mire ; chaque paquet est téléchargé (taille de l'index, 100 Mo et 5 min au plus), sa taille et son
  sha256 comparés à l'index avant d'ouvrir l'archive ; l'archive n'est faite que de fichiers ordinaires aux chemins
  relatifs sûrs ; le manifeste est validé par le SDK et identique à l'index (identifiant, version, niveau,
  permissions, dépendances). Les fichiers sont écrits dans `userData/plugins/<id>/.staging-…/`, puis mis en place par
  renommage quand TOUS les paquets de l'opération sont prêts ; l'hôte reprend les plugins (`reload`). Si l'un est
  refusé, toute l'opération revient en arrière (version précédente remise). Une fois confirmée, les anciennes
  versions sont effacées. Aucun code du paquet ne s'exécute pendant l'installation.
- **Origine** : `userData/plugins/<id>/origin.json` (`{ repository, version, sha256, installedAt }`), lu par la
  découverte et exposé dans `PluginSummary.repository`.
- **API** : `reposList`, `reposRefresh`, `reposPlugins` (disponibles, version installée, mise à jour, niveau,
  permissions, dépendances), `pluginsInstall`, `pluginsUpdate`, `pluginsUninstall`, événement `plugins:progress`.
  Une opération à la fois. Erreurs : code stable et message `repos.errors.<code>`.
- **Continuité** (P5-01, `src/main/plugins/continuity.ts`) : reprend les règles notées par la migration v10 (ou
  par l'import d'un fichier ancien), une fois l'hôte de plugins démarré. Plugin inclus : activé. Plugin à installer :
  en attente dans `userData/plugins/continuity.json`, installé par `installOfficial` (dépôt officiel seulement, même
  transaction et mêmes vérifications que `pluginsInstall`) dès que l'index officiel se lit en ligne : au démarrage,
  sans le retarder (seul accès réseau aux dépôts sans demande de l'interface, et seulement s'il reste une installation
  en attente), ou après `reposRefresh`. Hors ligne : en attente sans compter d'essai. Raison définitive (introuvable,
  aucune version compatible, dépendance, refusé, manifeste) ou `MAX_ATTEMPTS` échecs passagers : impossible, avec la
  raison. API `pluginsContinuity` (récapitulatif et message de ce qui a changé), `pluginsContinuitySeen`, événement
  `plugins:continuity-changed` ; l'interface montre le message dans un toast.

## Contrat IPC

L'interface et le processus principal ne se parlent que par le contrat décrit dans
`packages/shared/src/ipc.ts`, une seule fois pour les deux côtés :

- `IpcMethods` : signature de chaque méthode de `window.api` ; `IPC_METHODS` : méthode → canal
  (`getConfig` → `config:get`). Le renderer appelle par `ipcRenderer.invoke`, le processus principal répond par
  `ipcMain.handle` ;
- `IpcEvents` : contenu de chaque événement ; `IPC_EVENTS` : abonnement → canal (`onDownload` → `download`). Le
  processus principal envoie par `toUi(canal, contenu)` ;
- `createApi(ipcRenderer)` construit `window.api` à partir des deux tables, et seulement d'elles : la page ne peut
  appeler aucun canal de son choix. Chaque `onX(rappel)` rend une fonction de désabonnement.

Côté processus principal, `registerHandlers` vérifie au démarrage que chaque méthode a une implémentation et une
seule, puis enregistre un handler par canal. Une erreur levée dans un handler est journalisée et arrive à
l'interface sous la forme `{ ok: false, error }`. Les handlers sont rangés par domaine dans `src/main/ipc/handlers/`
et reçoivent les services par le contexte (`MainContext`).

Les vues web ont un seul canal, synchrone et hors contrat : `mire:before-page` (`web/session.ts`). Il ne répond
qu'aux pages de la session `persist:web`.

### Ajouter une méthode

1. Dans `packages/shared/src/ipc.ts` : la signature dans `IpcMethods`, puis le canal dans `IPC_METHODS`
   (`domaine:action`).
2. L'implémentation dans le fichier du domaine, `src/main/ipc/handlers/<domaine>.ts`. Si elle a besoin d'un service
   que le contexte n'a pas encore, l'ajouter à `MainContext` (`context.ts`) et à `mainContext` (`main-context.ts`),
   puis le passer depuis `src/main/index.ts`.
3. Dans `test/ipc/contract.test.ts` : la méthode et son canal dans `ADDED_METHODS`. Le test vérifie que les canaux
   d'origine n'ont pas changé.
4. Côté interface : `api.maMethode(...)`. Le type vient du contrat.

Pour un événement : `IpcEvents` et `IPC_EVENTS`, l'envoi par `toUi('canal', contenu)`, et `ADDED_EVENTS` dans le
même test. Le test vérifie aussi que chaque `toUi('…')` de `src/main/` correspond à un événement de la table.

Les noms des méthodes et des canaux d'origine sont ceux de l'ancienne interface : ne pas les renommer sans migrer
le renderer.

## Flux principaux

### Ouvrir un fichier

Un fichier arrive de quatre façons : la boîte de dialogue « Ouvrir un fichier » (`openMediaDialog`), un
glisser-déposer (le preload donne son chemin par `pathForFile`, puis `fromPaths`), la ligne de commande au
démarrage (`takePendingFiles`) ou un deuxième lancement de Mire (événement `open-files`).

Dans tous les cas, `library/item-from-path.ts` (`itemFromPath`) vérifie que c'est un fichier d'un format connu,
cherche sa pochette, et **autorise le fichier et sa pochette** dans la politique d'accès (`allowFile`). L'interface
reçoit un élément de bibliothèque et l'ouvre dans le bon lecteur.

### Lire un fichier : `media://` et la politique d'accès

L'interface lit un fichier local par l'adresse `media://local/?p=<chemin>` (`core/media.ts`) ; une adresse web est
lue directement. Le gestionnaire de `media://` (`media-protocol/index.ts`) :

1. demande à la politique d'accès le fichier à ouvrir (`realFile`) : 403 si le chemin n'est pas autorisé, tel qu'écrit
   ou une fois les liens symboliques résolus (P7-02), 404 s'il n'existe pas ;
2. vérifie que c'est un fichier (sinon : 404) ;
3. sert le fichier entier, ou la plage d'octets demandée (206) pour l'avance rapide.

La politique d'accès (`security/access-policy.ts`) est la seule réponse à « l'interface peut-elle lire ou lancer ce
fichier ? ». Est autorisé :

- un fichier strictement sous une racine autorisée : dossiers de la bibliothèque, sources de jeux, dossiers des
  consoles (jeux, images, sources), et les dossiers d'images de Mire (`scrape/img`, `meta/img`, `cache/roms`) ;
- un fichier désigné par la configuration : image d'un jeu PC, bannière d'une console ;
- un fichier ouvert explicitement par l'utilisateur (voir plus haut).

Liens symboliques (P7-02) : `realFile` compare le chemin réel du fichier (`realpath`) aux chemins réels des racines, et
rend ce chemin réel, le seul ouvert. Un lien (ou une jonction) qui mène hors des racines est refusé ; une racine qui
est elle-même un lien, un lecteur `subst` ou un lecteur réseau marche, car elle est résolue aussi. Un fichier désigné
ou ouvert un par un est servi tel quel, lien compris : l'utilisateur l'a choisi (une pochette que Mire trouve à côté
d'un fichier ouvert, non). Les chemins réels des racines sont gardés 30 s (`REAL_ROOT_TTL`) et oubliés à chaque
changement de configuration ; celles qui contiennent le fichier sont relues avant un refus (disque rebranché). Les
autres usages (`isAllowed` : lancer un jeu, un lecteur externe, sous-titres) comparent toujours le chemin écrit.

Un chemin relatif, ou qui contient `..`, est refusé (`lib/paths.ts`). Sous Windows, la comparaison ignore la casse.
Racines et fichiers sont calculés une fois, puis à nouveau après chaque changement de configuration. La même
politique sert aux sous-titres, au lecteur externe et au lancement des jeux.

### Suite de lecture

P7-06. Un fichier ouvert seul (page, accueil, recherche, « Reprendre ») est lu avec une suite, choisie dans cet ordre :

1. `catalogPlaySequence(chemin, clés du niveau)` (`main/catalog/play-sequence.ts`), d'après les infos effectives : les
   épisodes de la même `series` et de la même `season`, par `episode` ; les morceaux du même `album` (même `artist`, ou
   même dossier), par `disc` puis `track`. Un même numéro rangé à deux endroits n'est lu qu'une fois, de préférence
   dans le dossier du fichier ouvert.
2. Sinon, pour un fichier d'un serveur (adresse `http`) ouvert depuis une page : les fichiers du niveau affiché.
3. Sinon, `contextOf` (`renderer/root/model.ts`) prend les fichiers du même genre du même dossier.

Une adresse de Plex (`/library/parts/<n>/`) ou de Jellyfin (`/Videos/<id>/`) a un dossier à elle : sans les deux
premières règles, le fichier serait lu seul. « Tout lire » et une sélection de plusieurs fichiers gardent leur liste.

### Récupérer les infos : le moteur et ses fournisseurs

L'interface demande une récupération groupée (`scrapeRun`), une fiche (`scrapeOne`) ou une liste de fiches à choisir
(`scrapeCandidates`). Le moteur (`scrape/engine.ts`) :

1. choisit le fournisseur selon la nature de l'élément (`video`, `album`, `rom`, `pc`) ;
2. vérifie ce qui manque (`requires` : par exemple la clé d'un plugin ; celui d'un plugin répond plus tard, il est attendu) ;
3. pour `run`, rassemble les éléments de chaque fournisseur (`collect`), saute ceux qui sont déjà décrits ou en échec
   depuis moins de 14 jours, et lance les récupérations avec la concurrence du fournisseur ;
4. enregistre chaque fiche sous la clé du fournisseur (`v:<chemin>`, `a:<dossier>`…) dans la base des infos en ligne
   du catalogue (`catalog/metadata.json`, voir « Tags et infos » ; `ScrapeStore`) ; les images sont copiées dans
   `scrape/img/`. L'interface les affiche par `media://` ;
5. annonce la progression (événement `scrape-progress`).

Les sources d'infos en ligne sont toutes des plugins à installer (films et séries : `mire.tmdb`, P5-15 ; albums :
`mire.musicbrainz`, jeux de console : `mire.libretro`, jeux PC : `mire.steam`, P5-16 ; les autres viennent de la phase 6,
voir « Les plugins »), branchés par les ponts des
plugins (`plugins/bridges.ts`). Les jeux sont rassemblés par le cœur (`coreGames`) ; un plugin n'en reçoit que le nom,
la console et son système, ou l'identifiant Steam, jamais le chemin (`gameForPlugin`). La langue des fiches est un
réglage de chaque plugin (`language`, `auto` : celle de l'interface).

### Paroles du morceau en cours

P6-18a. Une info `lyrics` (texte LRC, ou texte simple) sur un morceau suffit pour que le lecteur de musique les montre.

1. La durée du morceau connue (`loadedmetadata`), le lecteur appelle `catalogLyrics(chemin, durée)`
   (`main/catalog/lyrics.ts`). La réponse d'un morceau qui n'est plus en cours est ignorée.
2. L'info `lyrics` de l'élément l'emporte (saisie par `catalogSetInfos`, ou déjà récupérée).
3. Sinon, `ensure` du moteur demande la fiche au fournisseur de nature `track` (`mire.lrclib`, P6-18), une fois les
   plugins démarrés : une seule demande à la fois par morceau, rien si le dernier échec date de moins de 14 jours. Le
   plugin reçoit le nom du fichier, le titre, l'artiste, l'album, l'artiste du morceau s'il diffère (P7-03) et la
   durée (`trackForPlugin`), jamais le chemin. Il
   n'est jamais appelé en groupe.
4. La fiche est rangée sous `t:<chemin>` ; seule sa partie `lyrics` devient une info (`recordParts`), pour que le titre
   ou l'artiste du service ne déplacent pas le morceau dans ses regroupements. Ces fiches ne sont pas dans `scrapeData`,
   et l'info n'est ni cherchée ni montrée aux thèmes avec code.
5. L'interface découpe le texte (`parseLyrics`) et `mire-mini-player` montre un bouton et une zone. À chaque `timeupdate`,
   `lyricLineAt` donne la ligne en cours, mise en avant et ramenée au milieu de la zone, sauf dans les 4 s qui suivent un
   défilement à la main.

Sécurité : le texte est vérifié par `cleanLyrics` du SDK (texte seulement, borné, sans caractère de contrôle) à la
réception de la fiche, à la lecture de la base et à la réponse IPC ; il n'est jamais interprété comme du HTML.

Accessibilité : la zone est une région nommée qui prend le focus ; les flèches et Page la font défiler (au bout, la flèche
en sort), Échap ou B la ferme et rend le focus au bouton (`aria-expanded`). La ligne en cours porte `aria-current` ; les
lignes ne sont pas annoncées une à une, elles couvriraient la musique.

### Télécharger un jeu, puis l'annoncer

1. Un téléchargement part d'une vue web (session `persist:web`, événement `will-download`), d'un lien magnet, de la
   page Téléchargements, de la boutique ou d'un marque-page de jeu. Le contexte du téléchargement dit la console de
   destination (`downloadContextOf` pour une vue « Ajouter des jeux »).
2. Le gestionnaire (`downloads/manager.ts`) crée une fiche, choisit le moteur (HTTP par Chromium, ou le fournisseur
   d'un plugin pour un lien magnet ou un `.torrent`, P5-18), range
   le fichier dans le dossier principal de la console, et enregistre la liste dans `telechargements.json`. Chaque
   changement part à l'interface (événement `download`).
3. À la fin, `downloads/finish.ts` décompresse une archive que l'émulateur ne sait pas lire, signale un programme
   d'installation, ou fait venir les fichiers cités par l'index d'un jeu sur disque.
4. Puis `games/download-finished.ts` (`onDownloadFinished`) : un marque-page de jeu téléchargé est terminé et sa
   fiche reportée sur le jeu ; l'interface reçoit `download-finished` ; et, pour un jeu de console, l'annonce
   « jeu ajouté » (`rom-download`), une seule fois pour un jeu en plusieurs fichiers.
5. L'interface oublie la liste de jeux de la console en cache et affiche le message.

### Télécharger un élément distant

P7-08. Une source peut proposer « Télécharger » pour un fichier en ligne : `download: true` sur l'élément (SDK). Le cœur
copie le fichier dans la bibliothèque et relie la copie à l'élément, qui ne change pas : même clé, même adresse, donc même
reprise, mêmes listes et mêmes infos.

1. **Proposer.** L'aperçu de l'explorateur demande `copiesState(clé)` : `offered`, `copying`, `copied`, ou `null`. Rien
   n'est proposé si le plugin de la source est désactivé ou n'a pas le droit de joindre l'adresse.
2. **Copier.** `copiesDownload(clé)` crée une fiche du gestionnaire (`kind: 'element'`), visible dans le Centre. Le moteur
   (`downloads/element.ts`) ne passe pas par Chromium : la requête est faite au nom du plugin par
   `plugins/guarded-fetch.ts`, le même code que `ctx.http`. Hôtes déclarés, emplacement qu'il lit ou réglage `url`, réseau
   local et identifiants sont donc vérifiés à la première adresse et à chaque redirection.
3. **Nommer et ranger.** L'extension vient du type de contenu, ou de l'adresse si ce type ne dit rien ; c'est toujours une
   extension de la bibliothèque (`KIND`, sans `.svg`), sinon rien n'est gardé. Le nom de l'élément est nettoyé
   (`copies/naming.ts`). Le fichier va dans `<dossier>/Mire/<série ou album>/` : le premier dossier de la bibliothèque du
   même type (vidéo, musique, image), à défaut un autre ; jamais un partage réseau. Sous ce dossier, aucun lien symbolique
   n'est suivi, et un fichier déjà là n'est jamais remplacé (« Nom (2) »).
4. **Terminer.** Le fichier est écrit sous `.mire-<fiche>.part` et ne prend son nom qu'une fois complet ; le lien est alors
   écrit dans `catalog/copies.json`, et ce dossier analysé de nouveau. Une copie arrêtée reprend où elle en était si le
   serveur donne de quoi vérifier que le fichier n'a pas changé (`If-Range`), sinon du début ; annulée ou retirée de la
   liste, sa partie reçue est effacée.
5. **Lire.** Pour une adresse web, les trois lecteurs (`players/source.ts`) demandent `copiesPlayPath(adresse)`, et le
   lecteur externe passe par la même question dans le processus principal. La réponse est la copie si elle est lisible, sinon
   l'adresse. Le lien n'ouvre aucun accès : la copie est servie par `media://` parce qu'elle est dans un dossier de la
   bibliothèque.
6. **Effacer.** `copiesRemove(clé)` met la copie à la corbeille par la gestion des fichiers. Copie effacée, déplacée hors
   de Mire ou disque débranché : la lecture revient en ligne ; le lien est gardé tant que Mire n'a pas effacé la copie
   lui-même, le fichier peut revenir. Une copie renommée ou déplacée dans Mire garde son lien.

**Hôte non déclaré (P7-08b).** Les fichiers d'un podcast sont chez des hébergeurs que le plugin ne peut pas connaître
d'avance. Un plugin qui déclare `permissions.downloadHosts` (niveau `code` suffisant) peut en proposer la copie :

- `copiesDownload(clé)` ne lance rien et répond `ask` : l'hôte et le nom du plugin. L'interface le demande dans une boîte
  (`controllers/copy-consent.ts`) ; « Refuser » a le focus, et un refus n'est pas retenu. `copiesAllowHost(clé, hôte)`
  n'accepte que l'hôte que le processus principal demande à cet instant pour cet élément.
- Une redirection vers un nouvel hôte arrête la copie avant toute requête vers lui (`askHost` sur la fiche). L'interface le
  demande aussitôt, ou au prochain essai si un lecteur ou une autre boîte est ouvert. Une copie derrière trois hôtes pose
  donc trois questions, la première fois.
- L'accord vaut pour un plugin et un hôte exact (pas ses sous-domaines), en `https:`. Il est gardé dans
  `plugins/state.json` (200 par plugin), se retire dans les Réglages du plugin et s'oublie à la désinstallation. Retiré, il
  ne sert plus dès la requête suivante ; une copie en cours continue.
- Il n'existe que pour la copie : `createGuardedFetch` ne le reçoit que de là, jamais de `ctx.http`. Le réseau local et les
  adresses IP restent refusés, nom résolu compris, même pour un plugin `privileged` qui a `localNetwork` ; aucun
  identifiant d'emplacement n'est envoyé à cet hôte.

Bornes (`ELEMENT_LIMITS`, `COPIES_MAX`) : 64 Gio par fichier, 512 Mio laissés libres sur le disque, 2 copies à la fois, 100
en file, 5 000 copies reliées, coupure après 60 s de silence du serveur.

La copie est un fichier de la bibliothèque comme un autre : elle apparaît aussi dans les pages sous son propre nom, à côté
de l'élément distant.

### Vues web et extensions

1. L'interface appelle `webOpen(id)`. Le registre d'entrées (`web/entries.ts`) traduit l'identifiant : un site
   enregistré (`netflix`), les sites de jeux d'une console (`rom:<console>`), un marque-page (`bm:<id>`), un portail
   TV (`tv:<id>`).
2. Une entrée en mode `browser` s'ouvre dans le navigateur du système. Sinon, le premier site attend Widevine et le
   démarrage des plugins (dix secondes au plus : le bloqueur de publicités est un plugin), puis une `WebContentsView` est créée avec `WEB_PREFERENCES`.
   Une vue par site : on revient sur un site sans le recharger.
3. `webShow(id, rectangle)` pose la vue sur la zone que l'interface lui réserve ; `webHide` la masque et met en pause
   ses vidéos. L'état de la vue part à l'interface (événement `web-state`) : titre, navigation, bouclier (`shield` : une extension
   sait s'activer ou se désactiver sur un site, `toggleSite` ; `adOn`, `blocked`), et le genre
   (`kind` : `site`, `rom`, `bookmark`, `tv`), le nom et la couleur de la vue, tirés de l'entrée résolue (couleur
   contrôlée : `#rrggbb` ou la couleur neutre). Une adresse donnée par l'interface (`webOpen`) n'est chargée que si
   c'est une adresse http(s) ; le rectangle est arrondi et jamais négatif (`roundRect`).
   Quand la fenêtre se ferme, les vues sont fermées avant elle (`onWindowClosing`) : sous Windows, une vue encore dans
   la fenêtre détruite empêche Mire de se terminer.
4. Côté interface (P4-16), `src/renderer/web/` place l'hôte `<mire-web>` (contrôleur `mire-web`), la barre du site
   (`mire-webbar`, rédigée d'après `web-state` sans relire la configuration) et la place de la vue native
   (`mire-web-slot`) : son `ResizeObserver` donne la zone réservée, moins le menu automatique déplié par-dessus
   (`slotBounds`), transmise par `webShow` et `webBounds`.
5. Les fenêtres surgissantes sont refusées : le lien est téléchargé (fichier de jeu), chargé dans la vue (même site)
   ou ignoré (`windowOpenAction`). Les liens magnet vont aux téléchargements.
6. Les extensions (`web/extensions.ts`) agissent sur toutes les vues, dans l'ordre : celles des plugins
   (`plugin-extensions.ts` : le bloqueur de publicités du plugin `mire.adblock`, la connexion Google du plugin
   `mire.google-signin`). L'hôte installe un seul écouteur par événement réseau et y appelle les extensions une à
   une ; une requête annulée met à jour le compteur du bouclier et, pour un cadre, une image, une vidéo ou un objet,
   le cœur cache l'élément (`collapse.ts`). Il fournit aussi le script d'avant-page (par `web-preload.js`, canal
   `mire:before-page`, qui dit aussi s'il faut relever la page) et annule les navigations vers une régie
   publicitaire (`guardNavigation`).
7. Masquage d'après la page (`web/cosmetics.ts`, P5-17b) : si une extension déclare le crochet `cosmetics`,
   `web-preload.js` (préchargement du cœur, aucun préchargement de plugin) relève les classes, identifiants et liens
   des éléments (au début de la page, puis à chaque changement) et les envoie par `mire:cosmetics`. Le processus
   principal n'accepte que le cadre principal d'une vue web de Mire, vérifie le relevé (1 000 textes au plus par
   liste, 256 ou 2 048 caractères), limite le débit (40 relevés par cadre et par 10 s), prend l'adresse sur le cadre,
   et insère le CSS rendu (256 Kio au plus) dans ce cadre (`insertCSS`), s'il montre toujours la même page. Aucun
   script de plugin n'est injecté pour cela ; sans extension qui le déclare, rien n'est relevé ni envoyé.

#### Manette transmise au site (P6-06a)

La manette est lue par l'interface (`nav/gamepad.ts`), même quand un site a la main. D'ordinaire, sur un site, ses
boutons deviennent des touches envoyées à la page (`WEB_PAD` : flèches, Entrée, Espace, Échap, Tab ; B revient à la
page précédente), et Select ou le bouton central passent la main du site à Mire et inversement. Un jeu dans le cloud
lit la manette lui-même : ces touches le gêneraient.

1. Un site de plugin le demande : `"gamepad": "site"` dans le fichier de sa contribution `webApps` (format et
   `readWebAppGamepad` dans `@mire/plugin-sdk`, `web-apps.ts` du SDK ; `mire-plugin validate` refuse une autre valeur,
   le cœur l'ignore). `syncWebApps` le reporte sur le site de la configuration (`gamepadWanted`).
2. L'utilisateur a le dernier mot : le bouton « Manette au site » de la barre du site (sites enregistrés seulement ; ni
   sites de jeux d'une console, ni marque-pages, ni portails de télévision) enregistre `gamepadToSite` pour ce site
   (contrôleur `mire-web`, `toggleGamepad`, par `saveConfig` : aucune méthode IPC nouvelle). `siteGetsGamepad` de
   `@mire/shared` décide : le choix de l'utilisateur, sinon la demande du plugin, sinon non.
3. Le processus principal publie la décision dans l'état du site (`web-state`, `padToSite`), et le republie quand la
   configuration la change (`refreshEntries`).
4. L'interface laisse la manette à la page (`padGoesToSite`) seulement si la vue web est au premier plan (contexte
   « site » : pas de dialogue ni de lecteur devant), qu'elle a la main (`web-focus`) et que le site affiché a
   `padToSite`. Elle ne traduit alors aucun bouton, ni la combinaison du mode secours (le raccourci clavier reste) ;
   les boutons enfoncés sont retenus (`holdPad`) : revenu dans Mire, un bouton encore tenu ne fait rien avant d'être
   relâché. Un message rappelle F9 en y entrant.
5. F9 (lu par `before-input-event` de la vue, avant la page) rend la main à Mire : la vue perd la main, l'interface
   reprend la manette (barre du site, menu) ; Select ou le bouton central la redonnent au site. Pas de combinaison de
   manette pour revenir : celles qu'on pourrait prendre servent déjà aux services (bouton Xbox pour Xbox Cloud Gaming,
   Start tenu pour GeForce NOW) ou aux jeux.

#### Souris, clavier et micro d'un site (P7-11)

Un jeu dans le cloud se joue aussi à la souris et au clavier, et permet de parler. `web/site-permissions.ts` accorde ces
permissions site par site ; `WEB_PERMISSIONS` (ce que toutes les pages ont) ne change pas.

1. Le fichier `webApps` d'un plugin les demande : `"permissions": ["pointerLock", "keyboardLock", "media"]` (`media` : le
   micro seulement). Réservé aux plugins inclus ou du dépôt officiel : la provenance vient de `origin.json`, écrit par
   Mire après avoir vérifié la signature de l'index et l'empreinte du paquet, jamais du préfixe `mire.`. Tout autre
   plugin qui déclare le champ est **refusé** par le validateur (`readWebAppPermissions`), donc jamais chargé ; et
   `plugins.webApps()` ignore de toute façon les permissions d'un plugin d'une autre provenance.
2. Elles sont relues des plugins actifs à chaque demande et ne passent pas par la configuration (que l'interface
   écrit) : un plugin désactivé ne donne plus rien.
3. Souris et clavier : accordés si l'origine de la page affichée **et** celle du cadre qui demande sont exactement celle
   de `url` (ni sous-domaine, ni autre port, ni cadre d'une autre origine, ni ce site montré dans une autre page).
4. Micro : mêmes règles, puis l'accord de l'utilisateur, gardé par origine dans `site-permissions.json`. À la première
   demande du site affiché, `web-microphone` fait ouvrir une boîte (« Non » en premier ; la fermer vaut un refus) ; la
   réponse revient par `webSetMicrophone`. Un site qui n'est pas affiché est refusé sans question. Le bouton du micro
   de la barre change ensuite d'avis ; le retirer, ou désactiver le plugin, recharge la page qui l'écoutait (seul
   moyen de couper une capture en cours). Caméra et capture d'écran : toujours refusées.
5. Vérifications (`setPermissionCheckHandler`) : sans gestionnaire, Electron répond toujours oui. Celles de la souris,
   du clavier et du micro suivent désormais les mêmes règles ; le nom des micros et des caméras n'est plus donné aux
   pages. Les autres gardent la réponse d'Electron (leur demande reste refusée).
6. **Échap** est lu par Chromium avant la page. Souris capturée : un appui la rend, la page ne le voit pas. Si la page a
   aussi capturé le clavier en plein écran, un appui court va au jeu (son menu) et un appui tenu (une seconde et demie)
   rend la souris, le clavier et le plein écran, comme dans Chrome. F9 rend la main à Mire dans tous les cas et la page
   ne peut rien reprendre sans avoir la main. Mire le rappelle en arrivant sur un tel site. Vérifié dans le moteur par
   `test/e2e/site-permissions.e2e.js`.

### Langue

1. Le réglage est `ui.language` : `auto` (langue du système) ou un code de langue.
2. Le service de langue (`src/main/i18n/index.ts`) choisit une langue disponible (`resolveLanguage` : code exact,
   puis même langue sans région ; sinon l'anglais). Il construit le moteur avec la chaîne de repli : langue choisie,
   puis anglais, puis français.
3. Les textes du processus principal (erreurs, boîtes de dialogue, boutique) passent par `t()` de
   `src/main/i18n/current.ts`, branché sur ce service par la racine de composition. Sans service (tests), les
   textes sont en français.
4. Quand la configuration change de langue, le service prévient ses abonnés ; la racine de composition envoie
   alors `i18n:changed` (`onLanguageChange`) à l'interface, avec les catalogues à consulter. L'interface peut aussi
   les demander par `i18nGet`. Elle n'utilise encore ni l'un ni l'autre (phase 2).
5. Les fiches sont demandées dans la langue de l'interface, sauf si le réglage `language` du plugin qui les fournit est
   fixé (`mire.tmdb`, `mire.steam`).

## Interfaces d'extension

Leurs types publics sont dans `@mire/plugin-sdk` (contributions des plugins, P3-01) et les fichiers ci-dessous les
reprennent. Depuis la phase 5, ce sont surtout les plugins qui les implémentent ; le cœur les branche par ses ponts
(`plugins/bridges.ts`).

| Interface | Fichier | Ce qu'elle décrit | Implémentations |
| --- | --- | --- | --- |
| `MetadataProvider` | `src/main/scrape/types.ts` | Une source d'infos : natures décrites (`kinds`), famille (`group`), concurrence, `requires`, `key`, `collect`, `scrape`, `candidates`, `byId`. | plugins d'infos en ligne (`mire.tmdb`, `mire.musicbrainz`, `mire.igdb`…), par `bridges.ts` (le cœur n'en a plus, P5-16) |
| `SearchProvider` | `@mire/plugin-sdk` (contribution `search`) | Un catalogue interrogé par la recherche : `id`, `search(query, ctx)`. | `mire.tmdb` (« où regarder », lu par `src/main/search/watch.ts`) |
| `WebExtension` | `src/main/web/extensions.ts` | Ce qui s'ajoute aux vues web : `attach`/`detach`, filtres réseau (`onBeforeRequest`, `onBeforeSendHeaders`, `onHeadersReceived`), `beforePageScript`, `guardNavigation`, `cosmetics` (masquage d'après la page), compteurs et `toggleSite` du bouclier. Celle d'un plugin passe par `plugin-extensions.ts` (session réduite `ExtensionSession`). | plugins `mire.adblock`, `mire.google-signin` |
| `ElementSource` | `src/main/catalog/types.ts` | Une source d'éléments du catalogue : `id` (celui du plugin prévu), `tags` de source, `handles(emplacement)`, `instance(emplacement)`, `scan(emplacement)` → éléments. | sources des plugins, par `bridges.ts` (dossiers, partages, serveurs web, listes M3U, jeux PC et de console, télévision) ; au cœur : `jeux-pc-manuel`, `jeux-marque` (`src/main/games/element-sources.ts`), `svc-<id>`, `web-perso`, `web-bm` (`src/main/web/element-sources.ts`) |
| Catalogue de langue (`Catalog`) | `packages/shared/src/i18n/types.ts` | Un fichier JSON par langue : `meta` (`code`, `name`, `app`) et `messages`. Contrat détaillé dans `docs/i18n.md`. | `locales/en.json` (cœur), `locales/fr.json` (source du pack `mire.lang.fr`) |

Autres points d'extension du même genre, plus internes :

- `EntryResolver` (`src/main/web/types.ts`) : traduit un préfixe d'identifiant de vue web (`rom:`, `bm:`, `tv:`) en
  entrée à afficher ; le registre refuse un préfixe déjà pris ;
- `Downloader` (`src/main/downloads/types.ts`) : un moteur de téléchargement (HTTP, copies d'éléments distants, relais d'un fournisseur de
  plugin, `DownloadProvider` du SDK) ;
- les contributions de données des plugins (`webApps`, `apps`, `packs`, `pages`, `palettes`, `gamepads`…), lues et
  validées par `src/main/plugins/` : voir « Contributions et ce que le cœur en fait ».

## Sécurité

### Fenêtre principale

- `webPreferences` : `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`
  (`window/main-window.ts`). L'interface n'a pas accès à Node.
- CSP de `index.html` : `script-src 'self'` (aucun script en ligne, aucun `eval`), `default-src 'self'`. Les images
  et médias peuvent venir de `media:` et du web ; `connect-src` se limite à `'self'` et `media:` ; `frame-src` à
  `mire-theme:` (cadre d'un thème avec code, P4-27). C'est pourquoi
  l'interface est un seul script construit par esbuild, plus le chargeur de dot-stash, chargé comme module depuis les
  fichiers de la page.
- Le preload n'expose que les méthodes et abonnements du contrat, et `pathForFile`. Aucun appel générique sur un
  canal choisi par la page (vérifié par `test/ipc/contract.test.ts`).
- La fenêtre ne navigue jamais (`will-navigate` annulé). Une nouvelle fenêtre est refusée ; une adresse web s'ouvre
  dans le navigateur du système.
- `media://` ne sert que ce qu'autorise la politique d'accès. Les commandes qui lancent un programme ou suppriment un
  jeu vérifient aussi le chemin (`isAllowed`, ou `isInside` sur les dossiers de la console).
- Mode secours (P4-10, `app/rescue.ts`) : l'option `--explorateur`, la touche Maj maintenue au lancement, le raccourci
  Ctrl+Maj+E (lu par `before-input-event`, avant la page) et les plantages de l'interface (`render-process-gone` :
  rechargée ; deux fois de suite, sur l'explorateur) ne choisissent que le premier écran ou ouvrent l'explorateur. Ils
  ne changent jamais `webPreferences`, la CSP ni les dossiers autorisés. Côté page, `rescue/` ouvre l'explorateur si
  le thème est introuvable, si sa palette échoue ou dépasse son délai.

### Vues web

- `WEB_PREFERENCES` (`web/manager.ts`) : partition `persist:web`, `contextIsolation`, `sandbox`, pas de Node. Les
  sites n'ont pas `window.api` : seul `web-preload.js` est chargé, et il n'expose rien.
- Session séparée de celle de l'interface. Permissions accordées : plein écran, écriture dans le presse-papiers,
  Widevine (`mediaKeySystem`, `protected-media-identifier`), accès au stockage (`WEB_PERMISSIONS`, `web/session.ts`).
  Capture de la souris, du clavier et micro : seulement pour l'origine exacte d'un site d'un plugin officiel qui les
  déclare, le micro avec l'accord de l'utilisateur (`web/site-permissions.ts`, P7-11). Tout le reste est refusé.
- Le canal `mire:before-page` ne répond qu'aux pages de la session `persist:web` ; la fenêtre principale reçoit une
  chaîne vide.
- Fenêtres surgissantes refusées (voir `windowOpenAction`).
- Manette transmise au site (P6-06a) : la page la lit par l'API Gamepad du navigateur, qui ne demande aucune
  permission ; rien n'est ajouté à `WEB_PERMISSIONS`, ni préchargement, ni canal. Le réglage ne change que ce que Mire
  envoie à la page (plus de touches traduites).

### Hôte de plugins (`mire-plugin://`)

Changement de sécurité de P3-03 (ADR 0002). **Ajout au démarrage** : `mire-plugin` est enregistré comme schéma
privilégié avant `ready` (`standard`, `secure`, `supportFetchAPI`, `corsEnabled` ; ni `bypassCSP`, ni `stream`, ni
service workers), dans le même appel que `media` (Electron n'en accepte qu'un ; `media://` ne change pas). Le
gestionnaire n'est installé **que sur la session de l'hôte isolé**, jamais sur celle de la fenêtre principale ni sur
`persist:web` : ailleurs, une adresse `mire-plugin://` ne mène à rien.

- **Session** : `mire-plugins-<groupe>`, en mémoire (sans `persist:`). `webRequest` annule toute requête qui n'est pas
  `mire-plugin:` ; permissions, appareils et téléchargements refusés.
- **Page** : `BrowserWindow` cachée, `sandbox`, `contextIsolation`, sans Node (ni dans les Workers ni dans les
  cadres), sans `<webview>` ; fenêtres refusées, navigation et redirections annulées, WebRTC sans UDP
  (`disable_non_proxied_udp`). CSP de la page et des Workers : `default-src 'none'; script-src mire-plugin:;
  worker-src mire-plugin:; connect-src mire-plugin:; base-uri 'none'; form-action 'none'`. Son preload n'expose rien
  et ne reçoit qu'un message IPC, une fois : le port de contrôle.
- **Protocole** (`protocol.ts`) : `GET` seulement ; `mire-plugin://host/` ne sert que `index.html`, `page.js` et
  `worker.js` de `dist/plugin-host/` ; `mire-plugin://<id>/` ne sert que les plugins de cet hôte, chemin décodé refusé
  s'il contient `..`, `\` ou un octet nul, chemin réel (liens résolus) refusé hors du dossier du plugin.
- **Workers** : un par plugin, avec un port à lui ; le processus principal reconnaît le plugin par ce port, jamais
  par un champ du message. Liste de retrait avant tout code de plugin (`host/worker.ts`) : `WebTransport`, `Worker`,
  `SharedWorker`, et ce que les Workers d'un même hôte partagent par leur origine commune (`BroadcastChannel`,
  `indexedDB`, `caches`, `navigator.locks`, `navigator.storage`). À revérifier à chaque montée d'Electron avec
  `spikes/hote-isole/main.mjs`.
- **Limites** : un plugin peut lire les fichiers d'un autre plugin du même hôte (`fetch` de `mire-plugin://<autre>/`) :
  du code public, sans secret ; la sandbox du système n'est éprouvée que sur une vraie machine (ADR 0002). Un plugin
  `privileged` (inclus seulement) tourne avec Node dans le processus principal : ce n'est pas un isolement.

### Thèmes avec leur propre code (`mire-theme://`, P4-27a)

Changement de sécurité de P4-27a (D-23). Un thème dont la contribution `themes` désigne une page d'entrée (`entry`,
fichier `.html` du plugin, niveau `code` exigé par le SDK) s'affiche dans un **cadre isolé** qui couvre la fenêtre.
Un thème sans page d'entrée reste un thème de données (P5-10).

- **Schéma** : `mire-theme` enregistré avant `ready` dans le même appel que `media` et `mire-plugin` (`standard`,
  `secure`, `supportFetchAPI`, `corsEnabled` ; ni `bypassCSP`, ni `stream`, ni service workers). Gestionnaire installé
  sur la session de la fenêtre seulement (celle par défaut), jamais sur `persist:web` ni sur celles de l'hôte isolé.
- **Protocole** (`plugins/theme-protocol.ts`, thèmes lus par `plugins/code-themes.ts`) : `GET` seulement ;
  `mire-theme://<id du thème>/<chemin>` ne sert que les thèmes actifs qui ont une page d'entrée, d'un plugin de niveau
  `code` au moins (sinon 404) ; chemin décodé refusé s'il contient `..`, `\` ou un octet nul ; **tout lien symbolique
  refusé** (le chemin réel doit être le chemin demandé, sous le dossier réel du plugin) ; type MIME d'après
  l'extension sur une liste fermée (`THEME_MIME`, autre extension : 403) ; 32 Mio au plus par fichier ;
  `nosniff`, `no-store`, `access-control-allow-origin: *` (modules chargés depuis l'origine opaque du cadre : des
  fichiers publics du thème).
- **CSP du cadre**, sur chaque réponse (`themeFrameCsp`) : `default-src 'none'` ; scripts, styles, polices, images et
  médias du seul `mire-theme://<id>` (pas de script ni de style en ligne, pas d'`eval`) ; `connect-src` limité aux
  hôtes de `permissions.hosts` en `https:` (hôte mal formé écarté ; aucun : `'none'`) ; `object-src`, `frame-src`,
  `worker-src`, `form-action` et `base-uri` à `'none'`.
- **Cadre** (`renderer/themes/code/frame.ts`) : `iframe` avec `sandbox="allow-scripts"` seul (origine opaque : ni
  `allow-same-origin`, ni fenêtres, ni navigation du haut, ni formulaires), `allow="gamepad; autoplay; fullscreen"`,
  `referrerpolicy="no-referrer"`. Il ne reçoit ni le préchargement ni `window.api` : seulement un port. Une navigation
  d'un cadre hors de `mire-theme://`, ou vers un autre thème, est annulée par le processus principal
  (`will-frame-navigate`, `frameNavigationAllowed`).
- **Poignée de main** : seul un message `{ "mire-theme": "ready" }` reçu du `contentWindow` de ce cadre crée un
  `MessageChannel` ; un port est transféré à ce même `contentWindow` (cible `'*'` inévitable : l'origine est opaque).
  Sur le port, le thème annonce ses versions (`hello`) ; Mire répond par la version servie (`welcome`) ou un refus
  (`refused` : `version`, `protocol`), puis ferme le port en cas de refus.
- **API v1, en lecture** (`renderer/themes/code/dispatcher.ts`, protocole et client dans `@mire/plugin-sdk/theme`) :
  `app.info`, `pages.list`, `pages.level`, `elements.get`, `tags.list`, `lists.list`, `search`, et les événements
  `pages.changed`, `lists.changed`, `language.changed`. Liste fermée ; chaque méthode vérifie le nombre, le type et la
  taille de ses arguments (`THEME_LIMITS` : message 64 Kio, 16 appels en cours, identifiants 256 caractères,
  recherche 200 caractères et 200 résultats) et n'appelle que des méthodes existantes de `window.api` (aucune
  méthode IPC nouvelle). Codes d'erreur : `unknown-method`, `invalid-args`, `too-large`, `busy`, `failed`.
- **API v2, actions et entrées** (P4-27b ; la version 1 reste servie à qui ne parle qu'elle, sans les méthodes ni les
  événements de la version 2) : `elements.open` (ouvrir, lire ou lancer, comme un choix dans Mire),
  `elements.edit` (éditeur des infos, par-dessus le thème), `screens.open` (liste fermée : `settings`, `centre`,
  `search`, `explorer`), `playback.state` (genre, lecture, position, durée, volume, nom sans chemin) et
  `playback.control` (`pause`, `resume`, `toggle`, `seek` borné à 24 h, `volume` de 0 à 1, `next`, `previous`,
  `stop`). Les éléments sont désignés par leur identifiant opaque, que l'aiguilleur traduit en clé ; les actions
  passent par les contrôleurs existants (`renderer/root/theme-actions.ts` : `mire-page.openElement`,
  `mire-editor.edit`, `mire-app.go`, `mire-video-player`, `mire-mini-player`, `mire-player.setVolume`), sans méthode
  IPC nouvelle. Une action n'est permise que si le cadre est affiché (code `inactive` sinon : un thème caché derrière
  un écran du cœur ne peut rien ouvrir). Ouvrir un élément, son éditeur ou un écran du cœur demande en plus une entrée
  récente de l'utilisateur (code `no-input` sinon : un thème ne le fait pas de lui-même) : une entrée transmise par
  Mire depuis moins de 2 s (`THEME_LIMITS.inputWindow`), ou l'activation par l'utilisateur du navigateur
  (`navigator.userActivation`, qu'un clic ou une touche dans le cadre donne aussi à la page de Mire, et qu'un
  événement fabriqué par le thème ne donne pas). Piloter la lecture n'en demande pas. Un message mal formé ou d'un type inconnu est ignoré (un appel est refusé)
  et signalé une seule fois par raison dans la console.
- **Entrées** : le cadre affiché reçoit le clavier (focus donné au cadre) et la souris de son propre document. La
  manette est lue par Mire ; sur l'écran du thème (hors dialogue et lecteurs), ses boutons sont transmis au thème
  (événement `input`, `{ device: 'pad', button, repeat }`), sauf Affichage et le bouton central, qui restent au cœur
  et ouvrent les Réglages (on peut toujours changer de thème), et la combinaison du mode secours. Une touche reçue
  par Mire alors que le thème est affiché lui est transmise (`{ device: 'key', key }`) et le clavier est rendu au
  cadre. Retour : les écrans du cœur, dialogues et lecteurs affichés par-dessus le traitent eux-mêmes ; sur l'écran
  du thème, où le cœur n'a rien à faire, B et Échap vont au thème.
- **Ce que le thème voit** : un élément est désigné par un identifiant opaque (sa clé contient souvent un chemin),
  sans `open`, sans source, sans chemin d'image ; les infos `folder`, `server`, `playlist` et `subtitles`, et toute valeur
  qui ressemble à un chemin ou à une adresse, sont retirées ; un regroupement est désigné par un identifiant opaque.
  Rien en écriture, aucun fichier, aucun réglage de Mire ni des plugins, aucun secret.
- **Images des éléments** (P4-27b, `main/plugins/theme-images.ts`) : jamais `media://` ni le disque pour le cadre.
  En version 2, l'aiguilleur demande en une fois, par la méthode IPC `themesImages(thème, [{ key, field }])`
  (`themes:images`), les adresses `mire-theme://<thème>/_core/image/<jeton>` des images (`poster`, `background`,
  `logo`) des éléments qu'il rend. Le processus principal vérifie ses arguments (thème avec code actif, liste d'au
  plus 500, clé texte bornée, champ sur liste fermée), lit le fichier d'après l'élément (jamais un chemin venu de
  l'interface), et ne délivre un jeton aléatoire, propre à ce thème, que pour un chemin absolu autorisé par la
  politique d'accès, sans lien symbolique, d'extension d'image sur liste fermée (ni SVG), fichier ordinaire d'au plus
  16 Mio. Le protocole revérifie tout à chaque requête ; `/_core/` est réservé au cœur (jamais un fichier du thème) ;
  20 000 jetons au plus, les plus anciens oubliés.
- **Stockage d'un thème** (P4-27b, `renderer/root/theme-resources.ts`) : un objet JSON par thème, gardé par Mire dans
  le stockage local de sa fenêtre (`mire.themeStorage.<thème>`), que le cadre (origine opaque) ne voit pas. Valeurs
  JSON simples seulement (objets ordinaires, nombres finis, profondeur 32) ; clé de 128 caractères au plus ; quota :
  512 Kio et 1 000 clés (`quota` au-delà) ; contenu illisible : il repart vide.
- **Réglages d'un thème** : ceux que déclare le manifeste de son plugin (`settings`, P4-20), modifiés dans les Réglages
  de Mire, lus par `settings.get` (méthode existante `pluginsSettings`), sans les secrets, les chemins ni les
  adresses (`url`, P6-24b). Le thème les relit quand il redevient visible (`view.changed`).
- **Hôtes déclarés** : la fiche du Centre d'un plugin proposé montre ses hôtes (`permissions.hosts`) avant
  l'installation, comme pour tout plugin ; les thèmes d'un plugin de niveau `code` y sont dits « thèmes qui ont leur
  propre code ».
- **Écrans du cœur et mode secours** : le cadre ne s'affiche qu'à la place de l'accueil et des pages
  (`renderer/themes/code/index.ts`) ; l'explorateur, les Réglages, le Centre, la recherche et les sites s'affichent à
  sa place, et la coquille sous le cadre est rendue inerte. Lecteurs, aide de la manette, messages et boîtes de
  dialogue passent par-dessus. Le raccourci du mode secours est lu par `before-input-event`, avant toute page ou
  cadre : un thème ne peut pas l'avaler. Une poignée de main refusée compte comme un thème qui échoue (mode secours).

### Contexte et permissions des plugins

P3-04, ADR 0002 (« Pour P3-04 »). Le plugin ne fait rien lui-même : tout passe par `ctx`, relayé par son port, et
s'applique dans le processus principal (`src/main/plugins/context.ts`, `permissions.ts`) d'après le plugin auquel le
port est attribué. Aucune vérification n'est laissée à l'hôte.

- **Niveau** : `grantedPermissions` ne donne une permission sensible (`localNetwork`, `launch`, `webViews`,
  `deleteFiles`) qu'au niveau `privileged`, même à un manifeste qui aurait échappé à la vérification (qui la refuse
  déjà) ; un plugin `data` n'a rien.
- **`http`** : client du cœur (`net/http.ts`, identité de Mire, ni cookie ni hôte forcé). Seuls `http:` et `https:`,
  sans nom d'utilisateur ; hôte exact ou sous-domaine d'une entrée `*.domaine` (pas le domaine lui-même) ; adresses
  IP, noms et adresses du réseau local refusés sans `localNetwork`. Les redirections sont suivies à la main (5 au
  plus), chacune vérifiée de même. `set-cookie` n'est pas rendu. Verbes : `GET`, `POST`, `PUT`, `PATCH`, `DELETE`,
  `HEAD` et `PROPFIND` (WebDAV, P6-12a : corps XML en texte, en-tête `Depth`), tous avec les mêmes règles d'hôtes.
  `request` rend le corps en texte, ou en octets (`Uint8Array`) avec `responseType: 'bytes'` (P6-24b : guide compressé
  servi sans `Content-Encoding`), mêmes bornes ; le plugin décompresse lui-même, dans son hôte.
- **Adresse saisie dans un réglage `url`** (P6-24b) : accordée au plugin qui déclare ce réglage (`service.settingUrls`,
  `entered` du contexte) selon la règle des adresses de la bibliothèque (`urlGranted` : origine exacte, chemin égal ou
  en dessous, réseau local compris, redirection suivie seulement vers une adresse permise), relue à chaque requête et à
  chaque saut. Adresse acceptée (`isGrantableUrl`) : complète, `https:`, ou `http:` vers le réseau local seulement ; ni
  identifiants, ni séparateur encodé dans le chemin. Valable pour tout plugin de code, dépôt tiers compris : c'est
  l'utilisateur qui la donne, dans le panneau de ce plugin. **Jamais une valeur venue d'ailleurs** : seul le réglage fait
  dans les Réglages l'écrit, sous la forme `{ "$url": "…" }` ; `ctx.settings.set` est refusé au plugin pour ce réglage
  (même pour le vider), un texte simple sous cette clé (réglage `text` devenu `url` à une mise à jour, continuité) n'est
  ni rendu ni accordé, un import n'en apporte pas, et le manifeste ne peut pas donner de valeur par défaut. Vidée, ou
  plugin désinstallé (même en gardant ses données) : l'accès part avec elle. Elle ne donne jamais droit aux
  identifiants d'un emplacement de la bibliothèque qui a la même adresse.
- **Identifiants d'un emplacement** (P6-12a, P6-09a) : voir « Identifiants des emplacements » plus bas ; le plugin ne
  les reçoit jamais, le cœur ajoute leur en-tête à ses requêtes de lecture (`Authorization` pour `GET`, `HEAD`,
  `PROPFIND` ; `X-Emby-Token` ou `X-Plex-Token` pour `GET`, `HEAD`) sous l'adresse d'un emplacement qu'il lit, à chaque
  saut d'une redirection, et ignore ces en-têtes posés par le plugin sous cette adresse.
- **`files`** : demande `folders`. `requestFolder` ouvre la boîte du système, titrée du nom du plugin ; le dossier
  choisi est mémorisé pour ce plugin dans `plugins/state.json`. Chaque chemin est vérifié par une politique d'accès
  propre au plugin (`createAccessPolicy` sur ses seuls dossiers : celle de l'interface n'est jamais élargie), puis une
  seconde fois une fois les liens résolus. `walk` parcourt dans le processus principal sans suivre les liens.
  `readText` et `readBytes` lisent aussi une partie d'un fichier (P6-02) : `length` octets au plus à partir de
  `offset` (entiers positifs, `length` borné par `maxBytes`), quelle que soit la taille du fichier. `stat`
  rend taille et date d'un fichier (`null` s'il n'en est pas un ; P6-01).
- **Fichiers prêtés à un tag automatique** (P6-02) : une contribution `taggers` qui déclare `reads` (types de fichiers
  lus : `video`, `audio`, `image`), d'un plugin inclus ou du dépôt officiel qui a `folders`, reçoit en prêt, le temps
  d'un lot, le chemin local de chaque élément du lot ouvert comme fichier qui porte l'un de ces types
  (`readableFiles`, `service.lentFiles`, ajoutés à ses dossiers par la racine de composition) : ni ses voisins, ni une
  adresse, ni après le lot. Un fichier n'est prêté que si son chemin réel reste sous un dossier de la bibliothèque
  (P7-02 : `lendable`, `libraryFolders` de `security/allowed.ts` ; une liste de lecture locale compte pour son dossier) ;
  sinon l'élément est calculé comme si le fichier était absent. Lots de 16 éléments (`READ_BATCH`), délai 60 s
  (`TAGGER_READ_TIMEOUT`), 4 éléments calculés à la fois dans le runtime (`BATCH_CONCURRENCY`). Un plugin installé d'ailleurs ne reçoit rien.
- **Fin des lectures** (P7-07, événement `playback.ended`) : ce que l'utilisateur regarde est une **donnée
  personnelle**. Un plugin de code (dépôt tiers compris) ne la reçoit que si les deux conditions sont vraies, relues à
  chaque envoi (`mayReceive`, `service.ts`) : son manifeste déclare `permissions.playback`, et l'utilisateur a dit oui.
  - **Accord** : refusé par défaut ; demandé par une boîte quand le plugin devient actif (Centre : activation,
    installation, mise à jour ; assistant), « Refuser » mis en avant, avec les hôtes que le plugin peut joindre
    (`controllers/playback-consent.ts`). Une boîte fermée sans réponse ne donne rien et la question revient à la
    prochaine activation ; une réponse n'est plus redemandée. Interrupteur dans le panneau du plugin (Réglages), même
    s'il ne déclare aucun réglage. La réponse est dans `plugins/state.json`, hors de portée du plugin (`ctx.settings`),
    de l'export et de l'import de la configuration ; elle est oubliée à la désinstallation, même en gardant les données.
    IPC : `pluginsSetPlayback`, refusé pour un plugin qui ne déclare pas la permission.
  - **Ce qui part** (`plugins/playback.ts`, `PlaybackEnded` du SDK) : clé, nature (`movie`, `episode`, `video`,
    `audio`), titre, série, saison, épisode, identifiants (infos `imdbId`, `tmdbId`, `tvdbId` si un plugin les donne),
    position et durée en secondes ; rien d'autre. Bornes dans `BRIDGE_LIMITS` (`playback…`). La clé contient souvent le
    chemin ou l'adresse du fichier : la boîte et les Réglages le disent.
  - **Quand** : le lecteur vidéo et le lecteur de musique annoncent chaque lecture une fois, quand elle finit, s'arrête ou
    laisse la place à une autre (`players/playback-end.ts`, IPC `usagePlaybackEnded` : chemin, position, durée). Le
    processus principal retrouve l'élément et compose l'événement ; un fichier ouvert hors de la bibliothèque n'est
    jamais annoncé. Ni le lecteur externe, ni les vues web, ni une lecture coupée par la fermeture de Mire ne sont suivis.
    Rien n'est gardé, ni écrit dans un journal, ni renvoyé après coup à un plugin accepté plus tard.
- **`storage`** : `userData/plugin-data/<id>/storage.json`, écriture atomique et différée (`json-store.ts`), écrite à
  la fermeture ; 1 000 clés, 8 Mio en tout.
- **`settings`** : `plugins.<id>` de la configuration, d'après le `settings` du manifeste (`settings.ts`). Un réglage
  `secret` est rangé `{ "$secret", "encrypted" }`, chiffré par `safeStorage` quand le système le permet ; il n'est
  jamais rendu à l'interface (`getConfig`, `saveConfig`), ni exporté, ni effacé par un import, ni écrit dans un
  journal ou un message d'erreur. Un réglage `url` (P6-24b) est rangé `{ "$url" }` : ni exporté (il porte souvent une
  clé personnelle), ni apporté ou effacé par un import ; seul l'écran Réglages le reçoit. L'interface ne peut pas écrire `plugins` (ce qu'elle renvoie est ignoré).
  `service.setSetting` change un réglage (pour P4-20).
- **Bornes** (`LIMITS`) : requête du plugin 1 Mio (en JSON) ; corps HTTP ou fichier relayé 8 Mio, jusqu'à 64 Mio
  sur demande (`maxBytes`, P5-06 : grandes listes de chaînes ; une telle lecture à la fois par plugin) ; 8 requêtes du
  contexte en cours par plugin, 64 en attente, au-delà `busy` ; délai HTTP 15 s (60 s au plus) ; `walk` 10 000
  fichiers (50 000 au plus). Côté ponts (`BRIDGE_LIMITS`) : 50 000 éléments par analyse, dix minutes par analyse (avec ou sans
  emplacement, P7-05), résultat de recherche 1 Mio.
- **Codes d'erreur** rendus au plugin : `refused`, `too-large`, `busy`, `http-error`, `io-error` (en plus de ceux du
  canal).
- **Résolution** : avant chaque requête et chaque redirection, le nom est résolu (`dns.lookup`, toutes les adresses) ;
  sans `localNetwork`, la requête est refusée si l'une d'elles est locale (IPv4, IPv6 ou IPv4 dans IPv6), pour qu'un
  hôte déclaré ne puisse pas pointer vers le routeur ou un service de la machine. **Risque qui reste** : un changement
  d'adresse entre cette résolution et la connexion (nom à TTL nul) ; le fermer demanderait de fixer l'adresse résolue
  pour la connexion, piste pour P3-08.

### Identifiants des emplacements (P6-12a, P6-09a)

Un serveur web, un stockage WebDAV (Nextcloud…) ou un flux de podcast de la bibliothèque peut demander un identifiant
et un mot de passe ; un serveur Jellyfin, Emby ou Plex, un jeton (clé d'API), qu'il attend dans un en-tête à lui et
pas en `Authorization: Basic`. Ils sont saisis avec l'adresse dans le formulaire « Ajouter une adresse », selon le genre
choisi. Une clé d'API Jellyfin vaut un administrateur : sans le cœur, elle finirait dans l'adresse (`api_key=`), donc
dans le catalogue, « Reprendre » et `usage.json` ; elle est gardée exactement comme un mot de passe.

- **Forme de l'en-tête** (`CREDENTIAL_SCHEMES` de `library/credentials.ts`, une seule table pour tous les chemins
  ci-dessous) :

  | Forme | Genres | En-tête | Verbes |
  | --- | --- | --- | --- |
  | `basic` | sans genre, `webdav`, `podcast` | `Authorization: Basic …` | `GET`, `HEAD`, `PROPFIND` |
  | `jellyfin` | `jellyfin` (Jellyfin ou Emby) | `X-Emby-Token: <jeton>` | `GET`, `HEAD` |
  | `plex` | `plex` | `X-Plex-Token: <jeton>` | `GET`, `HEAD` |

  Lire seulement : lister et lire un serveur se fait en `GET` (Jellyfin `GET /Items`, `GET /Items/{id}/PlaybackInfo`,
  `GET /Videos/{id}/stream` ; Plex `GET /library/sections/{id}/all`, `GET /library/parts/…`) ; un jeton n'accompagne
  jamais `POST` (ni `PUT`, `DELETE`…), qui, avec une clé d'administrateur, pourrait changer le serveur. La forme est
  rangée avec le secret (`librarySetCredentials` pour un mot de passe, `librarySetToken` pour un jeton) : le genre de
  l'emplacement ne la change pas après coup.

- **Le cœur les garde** (`library/credentials.ts`) : `library-credentials.json`, à part de la configuration, chiffrés
  par `safeStorage` quand le système le permet (sinon en clair avec `encrypted: false`, comme les réglages `secret` des
  plugins ; illisibles sur une autre machine : oubliés, à saisir de nouveau). Rangés par `librarySetCredentials`
  avant l'ajout de l'emplacement (la première analyse les a), rattachés à l'adresse telle que saisie, ils ne servent
  que tant qu'un emplacement de la bibliothèque a cette adresse et partent avec lui (`prune` à chaque changement des
  emplacements, et au démarrage).
- **Ils ne repartent jamais** : ni vers l'interface (la configuration rendue par `getConfig`, `saveConfig` et l'import
  dit seulement `credentials: true` sur l'emplacement, jamais enregistré), ni dans un export, un journal, une erreur,
  une adresse ou le catalogue (les éléments s'ouvrent par leur adresse, sans identifiants), ni vers un plugin.
- **Le cœur les envoie seul**, dans l'en-tête de leur forme, pour une adresse sous celle de l'emplacement (règle de
  `urlGranted` : origine exacte, chemin égal ou en dessous, aucun séparateur encodé), le plus précis s'ils sont
  imbriqués ; seulement en `https:`, ou en `http:` vers une adresse du réseau local (`isLocalHost` : beaucoup de NAS ne
  servent que `http:`, et le mot de passe ne quitte pas le réseau de la maison ; sur Internet il passerait en clair,
  donc la saisie est refusée et rien n'est envoyé). Trois chemins :
  - requêtes `ctx.http` du plugin qui lit l'emplacement (`context.ts`, verbes de la forme : rien n'est modifié chez
    l'utilisateur), recalculées à chaque saut d'une redirection, donc jamais vers une autre origine ni au-dessus du
    chemin ; sous ces adresses, les en-têtes `Authorization`, `X-Emby-Token` et `X-Plex-Token` du plugin sont ignorés
    (il ne peut ni les lire ni les remplacer) ;
  - requêtes du lecteur (vidéo, musique, images) : `webRequest.onBeforeSendHeaders` de la session de la fenêtre
    principale (`library/player-credentials.ts`, seul écouteur de cette session), seulement pour la page de
    l'interface (pas le cadre d'un thème avec code, ni une autre page), pour les verbes de la forme ; à chaque saut
    d'une redirection, l'en-tête du cœur est retiré d'une adresse qui n'y a pas droit ;
  - requêtes du cœur lui-même : sous-titres en ligne (`library/subtitles.ts`) et vérification de l'adresse à l'ajout
    (`checkLocation` : `PROPFIND` de profondeur 0 pour un stockage WebDAV, `GET <adresse>/System/Info` pour Jellyfin
    ou Emby, `GET <adresse>/library/sections` pour Plex, qui demandent le jeton ; `401` dit « il en faut » ou
    « refusés »), sans suivre de redirection.
- **Les éléments s'ouvrent par leur adresse, sans secret dedans** : une source de serveur multimédia donne
  `<adresse>/Videos/{id}/stream…`, jamais `api_key=` ni `X-Plex-Token=` ; le lecteur reçoit l'en-tête du cœur.

### Ce qu'il ne faut jamais affaiblir

- `contextIsolation`, `sandbox` et `nodeIntegration: false`, pour la fenêtre comme pour les vues web ;
- la CSP `script-src 'self'` ;
- un preload qui n'expose que le contrat ;
- `media://` toujours derrière la politique d'accès, limitée aux dossiers autorisés ;
- la séparation des sessions : les sites ne partagent ni la session ni le preload de l'interface ;
- le cadre des thèmes avec code : `sandbox="allow-scripts"` seul, aucun préchargement, `mire-theme://` en lecture
  seule (liens refusés) avec sa CSP stricte, navigation du cadre limitée à son thème ; la CSP de la fenêtre ne gagne
  que `frame-src mire-theme:` ;
- l'hôte des plugins : `mire-plugin://` seulement sur ses sessions, réseau refusé, un Worker et un port par plugin,
  liste de retrait, plugins `privileged` réservés aux plugins inclus ou du dépôt officiel (ou d'un dépôt tiers avec
  l'accord de l'utilisateur) ; `webExtensions` et `downloaders` rendus par référence seulement pour un plugin
  `privileged` inclus ou du dépôt officiel (`service.local`) ;
- les fournisseurs de téléchargements des plugins (P5-18) : chemins désignés par le cœur (dossier de destination ;
  fichier `.torrent` donné par son contenu) ; fichiers de fin vérifiés dans ce dossier sur le chemin réel ; un lien
  collé dans l'interface n'est jamais un chemin (`addLink`), et le contexte venu de l'interface se réduit à la console ;
- les copies d'éléments distants (P7-08) : requête faite avec les droits du plugin de la source, vérifiés à chaque
  redirection ; l'interface ne donne que la clé d'un élément, jamais une adresse ni un chemin ; extension de la
  bibliothèque seulement ; accord pour un hôte non déclaré (P7-08b) donné par l'utilisateur seul, hôte par hôte, jamais
  pour `ctx.http` ni pour le réseau local ; copie lue parce qu'elle est dans un dossier de la bibliothèque, sans exception dans
  `media://` ;
- les identifiants et jetons des emplacements (P6-12a, P6-09a) : gardés par le cœur, jamais rendus à l'interface ni à
  un plugin, envoyés seulement sous l'adresse de leur emplacement, en lecture, en `https:` ou vers le réseau local ;
- les adresses accordées par un réglage `url` (P6-24b) : seulement celles que l'utilisateur saisit dans les Réglages,
  jamais une valeur posée par le plugin, un import ou une mise à jour ;
- les extensions des vues web des plugins (P5-17) : permission `webViews` exigée ; branchées seulement sur la session
  des vues web, jamais sur la fenêtre de Mire ; elles ne reçoivent ni la session d'Electron ni de page, ne posent aucun
  préchargement (seul `web-preload.js` du cœur, qui leur demande le script d'avant-page), ne voient l'adresse que d'une
  vue web (`pageUrl`), et ce qu'elles rendent est vérifié (`web/plugin-extensions.ts`).

### Gestion des fichiers

Le service `files/` (P2-10, IPC `filesRename(path, name)`, `filesMove(path, folder)`, `filesRemove(path)` ; P4-09 :
`filesCheck(paths)`, le même contrôle sans rien changer, au plus 500 chemins, qui rend pour chacun `null` ou la raison
du refus) ne croit
jamais l'interface sur parole. Il n'agit que sous les dossiers **locaux** de la configuration (`managedRoots` :
bibliothèque, dossiers de jeux, dossiers des consoles), jamais sur un fichier autorisé un par un ou ouvert à part,
ni dans les dossiers de données de Mire, ni sur un partage réseau ou un serveur web. Sont refusés : un chemin
relatif, avec `..` ou hors de ces dossiers ; un lien symbolique (le fichier ou un dossier parent) dont le chemin réel
(`realpath`, comparé aux chemins réels des dossiers) en sort ; un dossier configuré lui-même et la racine d'un disque
(une racine de disque configurée est ignorée) ; une destination hors des dossiers, absente ou qui n'est pas un
dossier ; un nom déjà pris (rien n'est écrasé) ; un nouveau nom vide, `.`, `..` ou avec un séparateur. La
suppression passe par la corbeille du système (`shell.trashItem`). La confirmation est demandée par l'interface
(explorateur, P4-09 : un nouveau nom ou un dossier d'arrivée, puis une boîte qui dit l'ancien et le nouveau nom, le
dossier de départ et d'arrivée, ou les fichiers mis à la corbeille). L'explorateur ne propose ces actions que si
`filesCheck` accepte le fichier ; sinon elles sont désactivées et la raison est affichée. Le catalogue suit (`files/follow.ts`, `catalogFollow`, clés recalculées par `movedKey`) :

| Après… | Suit le nouveau chemin | Ne bouge pas |
| --- | --- | --- |
| un renommage ou un déplacement (fichier, ou tout ce que contient un dossier) | modifications faites à la main (`overrides.json`), infos en ligne (`metadata.json`), listes (`lists.json`), copies d'éléments distants (`copies.json`), positions de reprise et entrées de « Reprendre » (`usage.json` : chemin et clé ; nom et images gardés) ; l'élément revient sous sa nouvelle clé à l'analyse suivante | recherches récentes (des textes), adresses web et entrées M3U |
| une mise à la corbeille | l'élément quitte le catalogue | tout le reste : modifications, infos en ligne, positions de reprise et « Reprendre » sont gardés (un fichier remis de la corbeille retrouve tout) ; une liste garde l'élément, indisponible |

Détail : voir « Listes » et « Tags et infos » (`movePath`).

## Dossier de données

Mire range ses données dans le dossier `userData` d'Electron (sous Windows `%APPDATA%\Mire`, sous macOS
`~/Library/Application Support/Mire`, sous Linux `~/.config/Mire`). La variable d'environnement `MIRE_USER_DATA`
le remplace (tests de bout en bout, essais).

L'arborescence est décrite en un seul endroit : `dataPaths(dossier)` dans `src/main/storage/paths.ts`. Les modules
reçoivent le dossier de données (`dataDir`) et en tirent leurs chemins par cette fonction.

| Chemin | Contenu | Écrit par |
| --- | --- | --- |
| `config.json` | Configuration (bibliothèque, consoles, sites, TV, interface…) | service de configuration, stockage JSON |
| `config.json.illisible-<date>` | Configuration illisible mise de côté au démarrage | service de configuration |
| `catalog/overrides.json.illisible-<date>`, de même `metadata.json`, `pages.json`, `lists.json` | Fichier du catalogue illisible mis de côté à la lecture, signalé dans le journal (P2-12) : il n'est jamais écrasé ; un `overrides.json` ou `metadata.json` vide le remplace aussitôt, pour que l'ancien `meta.json` ou `db.json` ne soit pas repris | stockage JSON (`setAside`) |
| `library-credentials.json` | Identifiants des emplacements de la bibliothèque protégés par un mot de passe (P6-12a) ou un jeton de serveur (P6-09a), par adresse telle que saisie : `{ version, locations: { <adresse>: { $secret, encrypted } } }` (`$secret` : `{ user, password }` ou `{ scheme, token }`), chiffrés par `safeStorage` quand le système le permet ; ceux d'un emplacement retiré de la configuration partent avec lui ; absent tant qu'aucun n'a été saisi | `src/main/library/credentials.ts`, stockage JSON |
| `usage.json` | « Reprendre », positions de reprise des vidéos (par clé d'élément depuis P2-11), volume, recherches récentes | service des données d'usage, stockage JSON |
| `catalog/sources/<plugin>--<emplacement>-<empreinte>.json` | Catalogue d'éléments : résultat de la dernière analyse de chaque emplacement de source (`{ version, source, scanned, elements }`) | catalogue (`src/main/catalog/`), stockage JSON (écriture différée) |
| `catalog/overrides.json` | Modifications faites à la main : tags ajoutés ou retirés, infos et images, par clé d'élément ; tags créés par l'utilisateur ; fiches de l'ancien `meta.json` sans élément (`{ version, tags, elements, unmatched }`) | `src/main/catalog/overrides.ts`, stockage JSON |
| `meta/meta.json` | Ancien fichier des infos modifiées à la main : repris dans `catalog/overrides.json` au premier démarrage, puis laissé en place sans être écrit | `src/main/catalog/overrides.ts` (`legacy-meta.ts`) |
| `meta/img/` | Images choisies à la main (élément, regroupement) | `src/main/ipc/handlers/catalog.ts` (`pickImageFile`) |
| `meta/img/tags/` | Pochettes intégrées aux fichiers audio (P6-01), rendues par un tag automatique qui lit les fichiers : une par plugin et par identifiant d'image (`<sha1(plugin\|id)>.jpg`, `.png`, `.webp` ou `.gif`) ; jamais effacées par « Effacer les infos en ligne » | `src/main/plugins/tagger-images.ts` |
| `catalog/metadata.json` | Infos récupérées en ligne (films, séries, albums, jeux), par clé d'élément puis clé du fournisseur ; fiches sans élément ; titres introuvables (`{ version, elements, unmatched, misses }`) | `src/main/catalog/metadata.ts`, stockage JSON |
| `catalog/pages.json` | Pages créées ou modifiées par l'utilisateur, par identifiant, et pages prêtes à l'emploi supprimées (`{ version, pages, removed }`) ; absent tant que rien n'a changé | `src/main/catalog/pages/`, stockage JSON (écriture immédiate) |
| `catalog/lists.json` | Listes faites à la main, dans l'ordre de création ; pour chaque élément, sa clé et de quoi l'afficher s'il disparaît (`{ version, lists: [{ id, name, items: [{ key, name, source, open, added, poster? }] }] }`) ; absent tant qu'aucune liste n'a été créée | `src/main/catalog/lists/`, stockage JSON (écriture immédiate) |
| `scrape/db.json` | Ancien fichier des infos récupérées en ligne : repris dans `catalog/metadata.json` au premier démarrage, puis laissé en place sans être écrit | moteur de récupération (`scrape/`) jusqu'à P2-06 |
| `scrape/img/` | Affiches et images de fond téléchargées | moteur de récupération (`scrape/`) |
| `scrape/cache/` | Index des jaquettes et listes de jeux par console, gardés quelques jours (cache) | moteur de récupération (`scrape/`) |
| `catalog/copies.json` | Copies d'éléments distants (P7-08) : `{ version, copies: [{ key, url, file, at }] }` ; absent tant que rien n'a été copié | `src/main/copies/links.ts`, stockage JSON (écriture immédiate) |
| `telechargements.json` | Liste des téléchargements (en cours, terminés, en attente) | téléchargements (`src/main/downloads/`), stockage JSON |
| `torrents/` | Fichiers demandés (`.torrent`) et données de reprise gardés par le cœur pour relancer le téléchargement d'un plugin ; `.torrent` gardés par le moteur intégré d'avant P5-18, repris tels quels ; `recus/` : `.torrent` reçus d'une page | téléchargements (`src/main/downloads/providers.ts`, `manager.ts`) |
| `emulators/` | Émulateurs installés par la boutique, un dossier chacun | boutique (`src/main/store/`) |
| `emulators/installed.json` | Version et programme de chaque émulateur installé | boutique (`src/main/store/`), stockage JSON |
| `cache/roms/` | Jeux en ligne téléchargés pour être lancés | jeux (`src/main/games/`) |
| `plugins/<id>/<version>/` | Plugins installés (depuis un dépôt, P3-07, ou posés à la main) | client des dépôts (`src/main/repos/`) |
| `plugins/<id>/origin.json` | Dépôt qui a installé le plugin : `{ repository, version, sha256, installedAt }` | `src/main/repos/installer.ts` |
| `repos/<dépôt>/index.json` | Dernier index vérifié de chaque dépôt (octets reçus), pour le hors ligne | `src/main/repos/repositories.ts` |
| `site-permissions.json` | Micro accordé ou refusé par l'utilisateur à chaque site qui l'a demandé, par origine (`{ microphone: { <origine>: true\|false } }`, P7-11) ; absent tant qu'aucune réponse n'a été donnée ; à part de la configuration : un import n'accorde rien | `src/main/web/site-permissions.ts`, stockage JSON |
| `plugins/state.json` | État des plugins : activé ou non, erreur qui a fait désactiver, dossiers accordés, version d'un plugin inclus installée, réponse pour la fin des lectures (P7-07), hôtes acceptés pour les copies (P7-08b) (`{ version, plugins: { <id>: { enabled, fault?, folders?, bundled?, playback?, downloadHosts? } } }`) ; absent tant que rien n'a changé et qu'aucun plugin n'est inclus | hôte de plugins (`src/main/plugins/state.ts`), stockage JSON |
| `plugins/continuity.json` | Continuité (P5-01) : plugins qui reprennent des fonctions d'une installation existante, état (`pending`, `installed`, `failed`), raison, essais, dernier état montré (`{ version, plugins: { <id>: { mode, rules, status, reason?, attempts, seen? } } }`) ; absent tant qu'aucune règle ne s'est appliquée | `src/main/plugins/continuity.ts`, stockage JSON |
| `plugin-data/<id>/storage.json` | Stockage d'un plugin (`ctx.storage`) : `{ version, values }` | `src/main/plugins/plugin-storage.ts`, stockage JSON (écriture différée) |
| `plugins/logs/<id>.log` | Journal de chaque plugin (son `ctx.log`, refus, pannes), 256 Ko au plus puis `<id>.log.1` | `src/main/plugins/journal.ts` |
| `bin/7za` | Copie exécutable de 7-Zip, quand l'original ne peut pas l'être (application empaquetée) | service d'archives (`src/main/archive/`) |

Le dossier `userData` contient aussi les dossiers propres à Chromium (cache, cookies, `Local Storage`…), gérés
par Electron.

## Catalogue d'éléments

`src/main/catalog/` pose le modèle de l'architecture cible (« Éléments, tags et infos ») : tout ce que Mire peut ouvrir
deviendra un élément (`Element`, types dans `@mire/shared`). Depuis P2-02, chaque analyse de la bibliothèque
l'alimente (voir « Sources de la bibliothèque » plus bas), et depuis P2-03 les jeux, la télévision et les sites aussi
(« Jeux, télévision et sites »). L'interface historique ne s'en sert pas.

- **Clés stables** (`keys.ts`) : `<genre>:<partie>[|<partie>…]`, jamais d'après le rang ni le nom affiché. Une règle
  par genre d'élément :

  | Genre | Clé | Exemple |
  | --- | --- | --- |
  | Fichier local ou partage réseau | `local:<chemin>` | `local:/films/Intouchables.mkv`, `local:c:/films/intouchables.mkv` |
  | Fichier d'un serveur web | `remote:<adresse>` | `remote:https://nas.local/films/a.mkv` |
  | Entrée d'une liste M3U | `m3u:<liste>\|<adresse du flux>` | `m3u:https://box/liste.m3u\|http://box/stream?id=1` |
  | Jeu de console | `rom:<console>\|<fichier ou adresse>` | `rom:retroarch:snes\|d:/roms/snes/zelda.sfc` |
  | Jeu PC (dossier ou ajouté à la main) | `pc:<programme>` | `pc:c:/games/celeste/celeste.exe` |
  | Chaîne de télévision | `tv:<service>\|<numéro>` (sans numéro : la plus petite adresse de ses flux) | `tv:freebox\|2` |
  | Site | `web:<identifiant du site>` | `web:netflix` |
  | Marque-page d'une page / d'un jeu | `bm:<id>` / `gamebm:<id>` | `bm:a1b2c3` |

  Chemins : normalisés (`.`, `..`, séparateurs doublés et final retirés) ; sous Windows, sans casse et avec des `/`
  (la plateforme est un paramètre, ce qui permet de tester les deux règles partout). Adresses : forme canonique de
  `URL`, sans fragment. `%` et `|` sont échappés dans toutes les parties sauf la dernière.
- **Stockage** (`index.ts`, `createCatalog({ dir })`) : en mémoire, par emplacement de source
  (`{ plugin, instance }`). `setSource(source, éléments)` reçoit la liste complète d'une analyse et en déduit les
  ajouts, changements et retraits ; un élément déjà connu garde sa date d'ajout (`added`). Une clé fournie par deux
  emplacements reste tant que l'un d'eux la fournit ; l'élément est celui du premier. `removeSource(source)` retire
  un emplacement et son fichier. `element(clé)` rend une copie, ou `null`.
- **Événements** : `onChange(({ added, changed, removed }) => …)`, des listes de clés, une fois par analyse qui change
  quelque chose.
- **Persistance** (`persistence.ts`) : un fichier par emplacement dans `userData/catalog/sources/`, écrit par le
  stockage JSON (atomique, différé d'une seconde). Au démarrage, `load()` relit tous les fichiers ; un fichier
  illisible ou d'une autre version est écarté (journal), un élément mal formé aussi.
- **IPC** : `catalogElement(clé)` (canal `catalog:element`, le `catalog.element(key)` de l'architecture cible) rend
  l'élément avec ses tags, infos et images effectifs ; `catalogSetTags`, `catalogSetInfos`, `tagsList` : voir « Tags
  et infos ».
- `get(clé)` rend l'élément sans copie (lecture seule, pour le moteur de tags).
- **Écritures** : une analyse qui ne change rien à un emplacement ne copie rien, n'annonce rien et ne réécrit pas son
  fichier (`scanned` y est donc la date de la dernière analyse qui l'a changé). Les éléments se comparent par leur
  empreinte (leur JSON), calculée à la première comparaison et gardée ; un élément inchangé garde son objet, seuls
  ceux qui changent sont copiés (P2-04).

### Sources de la bibliothèque

Une source d'éléments (`ElementSource`, `catalog/types.ts`) trouve des éléments dans les emplacements qu'elle gère et
les donne au catalogue ; c'est la contribution `sources` des plugins. Une par plugin prévu à l'inventaire ; les deux
premières sont devenues les plugins inclus `mire.source.local` (P5-11c) et `mire.source.network` (P5-11d), les deux
autres les plugins à installer `mire.source.http` et `mire.source.m3u` (P5-12). Le cœur n'en garde aucune (mécanisme
des anciens fournisseurs retiré, P5-22) : `library/element-sources.ts` ne retient que leurs anciens identifiants, pour
retirer du catalogue les éléments qu'elles y avaient rangés. Tableau des sources d'avant P5-11c, dont les plugins
reprennent les clés :

| Source | Emplacements | Tags de source | Élément |
| --- | --- | --- | --- |
| `src-local` | dossier de cet ordinateur | `local` | `local:<chemin>`, ouvert comme un fichier |
| `src-smb` | partage réseau (`\\NAS\…`, `smb://…`) | `network` | `local:<chemin>`, ouvert comme un fichier |
| `src-http` | page d'index d'un serveur web | `remote` | `remote:<adresse>`, ouvert comme un fichier |
| `src-m3u` | liste M3U en ligne | `remote` | `m3u:<liste>\|<flux>`, ouvert comme un flux |

- **Instance** : l'emplacement normalisé (chemin selon les règles des clés, ou adresse canonique). Un même emplacement
  déclaré pour plusieurs types de fichiers est une seule instance.
- **Stockage WebDAV** (P6-12a) : une adresse que l'utilisateur déclare « Stockage WebDAV (Nextcloud…) » dans le
  formulaire est rangée avec `protocol: 'webdav'` (`LibrarySource`, gardé pour une adresse web seulement) et passée
  ainsi aux sources (`SourceLocation.protocol`) : `mire.source.webdav` (P6-12) la prend, `mire.source.http` la laisse.
  Sans ce champ, rien ne change pour les emplacements existants (aucune migration). Une adresse protégée par un mot de
  passe : voir « Identifiants des emplacements » dans « Sécurité ».
- **Serveur Jellyfin ou Emby, serveur Plex, flux de podcast** (P6-09a) : de même, `protocol: 'jellyfin'`, `'plex'` ou
  `'podcast'`, pris par `mire.source.jellyfin` (P6-09), `mire.source.plex` (P6-10) et `mire.podcasts` (P6-08) ;
  `mire.source.http` laisse tout emplacement qui a un genre. Le jeton d'un serveur (clé d'API) est gardé par le cœur et
  ajouté par lui dans l'en-tête du genre : voir « Identifiants des emplacements ».
- **Infos et images posées par la source** : `folder` (dossier), `server` (serveur web), `playlist` (liste M3U),
  `subtitles` (sous-titres `.srt`/`.vtt` trouvés à côté d'une vidéo, chemins ou adresses) ; affiche et fanart
  trouvés à côté du fichier (`poster`, `background`), logo d'une entrée M3U (`logo`) ; `mediaType` (`video`, `audio`,
  `image`) pour une entrée M3U sans extension reconnue, qui tient son type de celui de la source configurée. Le type de
  fichier vient du moteur de tags (« Tags et infos ») ; les séries, films, albums et systèmes viennent des tags automatiques (« Tags et infos »).
- **Une seule analyse** : `scanLibrary` ne lit aucun emplacement ; pour chacun (regroupé, un même emplacement
  déclaré pour plusieurs types n'est vu qu'une fois), il reprend les fichiers que le plugin qui le lit a mis au
  catalogue et rend ses `LibraryItem` à l'interface historique (inchangés). Sans plugin qui le lit, l'état de la
  source le dit (`note`).
- **Rien n'est retiré à tort** : un emplacement inaccessible, ou coupé par le nombre maximal d'éléments, garde les
  éléments de l'analyse précédente. Un emplacement qui n'est plus dans la configuration quitte le catalogue à
  l'analyse suivante. Deux emplacements qui se recouvrent (dossier inclus dans un autre) donnent un seul élément
  par fichier, qui reste tant que l'un des deux le fournit.
- Une erreur du catalogue est passée au journal ; elle n'empêche jamais `library.scan` de répondre.

### Jeux, télévision et sites

Les autres sources (P2-03) suivent le même modèle : une par plugin prévu à l'inventaire, identifiants repris de
l'inventaire. Leurs éléments entrent dans le catalogue quand l'interface historique demande ses listes, ou se
déduisent de la configuration :

| Source | Emplacement (`instance`) | Tags | Élément | Quand |
| --- | --- | --- | --- | --- |
| `jeux-roms` | retirée par P5-14 : dossiers (P5-14a) et sources en ligne (P5-14b) d'une console lus par le plugin inclus `mire.games.roms`, instance `rom:<console>\|<emplacement>` | `game` | `rom:<console>\|<fichier ou adresse>`, `open.kind` `game`, info `system`, jaquette (`poster`) | analyse du plugin, relancée par chaque `listRoms` (jeux sur disque : la liste `.m3u`, pas ses disques) |
| `jeux-pc` | dossier de jeux | `game` | `pc:<programme>`, `program`, `system` = `pc` | chaque `scanGameSources` |
| `jeux-pc-manuel` | `config` | `game` | `pc:<programme ou adresse>`, `program` (arguments), `system` = `pc`, image | configuration (`games`) |
| `jeux-marque` | `config` | `game` | `gamebm:<id>`, ouvert comme son lien (`site`), `system` du marque-page ou de sa console | configuration (`gameBookmarks` en attente) |
| `tv-m3u` | service | `tv` | `tv:<service>\|<numéro>`, `stream` (variante de la qualité préférée, `pickVariant` ; variantes), info `channel` (numéro, P2-07), info `tvgId` (identifiant dans les guides, P6-24a), logo | chaque `tvChannels` du service choisi |
| `tv-web` | service | `tv` | portail du service, `site` (`site` : `tv:<service>`, sa vue web) | configuration (service choisi, s'il est web) |
| `svc-<id>` / `web-perso` | `config` | `stream` | `web:<id>`, `site`, info `category` (`video`, `music`…) | configuration (`web`) : site du catalogue intégré / ajouté |
| `web-bm` | `config` | `stream` | `bm:<id>`, `site` (site au même domaine), `category`, `season`, `episode` | configuration (`bookmarks`) |

- **Configuration** (`catalog/sync.ts`, `syncFeeds`) : au démarrage et à chaque changement de la configuration, les
  sources qui s'en déduisent reçoivent leurs éléments ; un emplacement qui n'y est plus (console, dossier de jeux,
  site, service qui n'est plus choisi) quitte le catalogue. `setSource` n'écrit rien quand rien ne change.
- **Rien n'est retiré à tort** : comme pour la bibliothèque, un emplacement inaccessible (ou une liste coupée par le
  nombre maximal de jeux) garde ses éléments. Une erreur du catalogue passe au journal ; elle n'empêche jamais une
  liste de répondre.
- **`system`** : posé par la source et par le tag automatique « Consoles » (jeux de console) ; le tag automatique
  l'emporte (priorité des origines), une seule valeur par élément.
- **Fiches gardées sous une ancienne clé** : `r:<fichier>` rejoint le jeu ouvert par ce fichier, `g:<nom simplifié>`
  le jeu PC du même nom simplifié (cible `pcNameTarget`), `v:<adresse>` aussi un marque-page de page (l'interface
  historique le présente comme une vidéo à cette adresse). Le rattachement se fait à l'arrivée de l'élément
  (`adopt`), dans `overrides.json` comme dans `metadata.json`.
- Coût mesuré (750 jeux de console, 100 jeux PC, 300 chaînes, ~70 sites et marque-pages, à côté de 20 000 fichiers) :
  quelques millisecondes par liste, ~3 ms par changement de la configuration, rien de mesurable au chargement.
- **Consoles et émulateurs** (P4-17, `games/consoles.ts`, D-21) : `consoleSave(fiche, id?)` crée (sans `id`) ou
  modifie une console (nom et programme exigés, arguments, dossiers, extensions, sites de jeux propres ou `null` pour
  ceux que Mire propose), `consoleRemove(id)` la retire. L'émulateur d'une console, ce sont son programme et ses
  arguments : `consoleEmulators(id)` propose le sien puis ceux des consoles du même système,
  `consoleSetEmulator(id, autre | null)` choisit celui qui lance ses jeux (`emulator`), `gameSetEmulator(clé, autre |
  null)` celui d'un jeu (`gameEmulators`, par clé d'élément) ; `gameEmulators(clé)` rend les propositions et les deux
  choix. Au lancement (`gameLaunch(clé, autre?)`), l'ordre est : celui demandé pour cette fois, celui du
  jeu, celui de la console, le sien. Un choix qui ne fait plus partie des propositions est ignoré, et retiré au
  prochain enregistrement.
- **Consoles ajoutées par les plugins** (P6-25a, `plugins/systems.ts`, D-21) : le référentiel des consoles
  (`packages/shared/src/systems.ts`) est ouvert. Une contribution `systems` décrit une console (forme et validation
  stricte : `readSystemData` du SDK) : `libretro` (identifiant), `name`, `extensions`, `aliases` (mots entiers, jamais
  d'expression régulière) et `bios` (noms des fichiers attendus) ; le texte facultatif `systems.<contribution>.bios`
  du plugin complète le rappel. Une console ne porte jamais de fichier : Mire ne fournit ni BIOS, ni firmware, ni clés.
  Le service des plugins relit ces contributions à chaque changement et les pose dans le référentiel partagé
  (`setPluginSystems`), après celles du cœur :
  - une console du cœur ne se remplace jamais (identifiant comparé sans casse), la console du plugin est refusée ;
  - même console dans deux plugins : celle d'un plugin inclus ou du dépôt officiel d'abord, puis par identifiant de
    plugin, puis dans l'ordre des contributions ; la première l'emporte. Une extension déjà prise est retirée de la
    console, qui reste. 64 consoles de plugins au plus. Chaque refus va au journal du plugin ;
  - tout ce qui consulte le référentiel le voit : lecture des émulateurs (`readConsole` : un émulateur dont les
    consoles sont toutes des consoles de plugin est lu), `guessSystem` (expressions et extensions du cœur d'abord,
    puis mots et extensions des plugins : consoles, jeux, marque-pages, sites de jeux), `gameSystems` (l'interface,
    avec `plugin`), rappels de BIOS du Centre (fichiers attendus et texte du plugin, ajoutés à celui de l'émulateur) ;
  - le tag automatique « Consoles » (`mire.tags.consoles`, hôte isolé) reçoit les consoles des plugins par
    l'événement `systems` (`{ systems: [{ id, extensions }] }`), au démarrage du plugin et à chaque changement ; le
    pont des tags automatiques recalcule alors les jeux seulement (`refreshGames`) ;
  - plugin désactivé ou retiré : ses consoles quittent le référentiel, et un émulateur qui n'avait qu'elles quitte la
    boutique. Les jeux restent ; leur info `system` n'est plus reconnue, comme pour une console inconnue. Une console
    installée garde son système et se lance sans le plugin.
- **Jeux rangés en dossier** (P7-10, `games/folder-games.ts`) : une console d'un plugin peut déclarer `folderGame`
  (1 à 8 fichiers repères : nom, extension ou chemin sous le dossier du jeu ; `launch` : `folder` ou `file`). Le cœur
  met les repères dans `SourceConsole.folderMarkers` ; la source les passe à `ctx.files.walk`, qui rend un sous-dossier
  marqué (`folder: true`) à la place de son contenu, dans le même parcours, sans suivre les liens. Le dossier de la
  console n'est jamais un jeu. L'élément a pour chemin le dossier (`open.folder`), donc pour clé
  `rom:<console>|<dossier>`. Au lancement, l'émulateur reçoit le dossier ou le fichier repère : `folderLaunch` de la
  console de l'émulateur (tiré de ses données), sinon `launch` de la console du jeu. Un jeu en dossier ne se supprime
  pas depuis Mire. Les sources en ligne ne sont pas concernées.
- **Programme de la télévision** (P6-24a, `tv/guide.ts`) : la page Télévision montre sur la carte de chaque chaîne
  l'émission en cours (« Maintenant », heures et progression, courte description en ligne) et la suivante (« Ensuite
  »), quand un plugin de programme (`mire.epg.xmltv`, P6-24) le fournit (contribution `metadata` de nature `tv`, seule
  dans sa contribution : contrat `TvGuideProvider` du SDK). Sans un tel plugin, rien ne change.
  - L'interface (`pages/guide.ts`) donne les clés des chaînes du niveau affiché (`tvGuide(keys)`, canal `tv:guide`,
    200 au plus), puis redemande chaque minute tant que la page est à l'écran ; la progression avance à chaque fois.
  - Le service ne garde que les chaînes du service choisi qui sont des flux, et donne au plugin, pour chacune, un
    repère propre à la demande, son `tvg-id` (info du cœur `tvgId`, posée par la source des chaînes) et son nom :
    jamais sa clé, l'adresse de son flux ni rien qui désigne l'utilisateur. Le pont (`tvGuideProviders`) appelle
    `guide` avec un délai de 15 s ; une erreur levée désactive le plugin.
  - La réponse est relue par `readTvGuide` du SDK : chaînes demandées seulement, 8 émissions au plus par chaîne, sans
    chevauchement, titre et description bornés en texte brut (affichés comme du texte, jamais comme du HTML), dates
    vérifiées. Plusieurs plugins : pour chaque chaîne, le premier (par identifiant) qui en connaît le programme ; un
    échec rendu (`{ failure }`) va au journal.
  - Cache par chaîne : 15 minutes (2 si aucun plugin n'a répondu), ou jusqu'à la fin de la dernière émission connue ;
    vidé quand les plugins de programme changent ; une chaîne n'est demandée qu'une fois à la fois.
  - Une contribution de nature `tv` n'est ni un fournisseur de fiches (moteur de récupération) ni dans l'ordre des
    fournisseurs (`pluginsMetadataProviders`). Le lecteur des chaînes étant le lecteur externe, il ne montre pas le
    programme.
- **Suppression d'un jeu** (P4-17) : `gameDeleteElement(clé)`. Le processus principal retrouve l'élément ; un jeu de
  console n'est effacé que s'il est sous un dossier local de sa console (contrôle de P0-06, puis `checkExisting` de
  `files/guard.ts` : un lien symbolique qui mène ailleurs est refusé), un jeu PC ajouté à la main est retiré de la
  liste. La liste de la console est relue ensuite, et la carte quitte le catalogue.

### Tags et infos

Le moteur (`catalog/tags/engine.ts`, `createTagEngine`) calcule les tags, infos et images effectifs de chaque élément
et les garde dans un index en mémoire. Il suit les événements du catalogue, les modifications faites à la main et
les règles par extension de la configuration.

- **Origines** (`tags/merge.ts`) :

  | Origine | Tags | Infos et images |
  | --- | --- | --- |
  | Type de fichier (`tags/file-rules.ts`) | `video`, `audio`, `image` d'après l'extension du fichier ou de l'adresse (formats de `EXT`) ; sans extension reconnue, l'info `mediaType` posée par la source (entrée M3U) | `extension` (`mkv`) |
  | Source | tags de la source (`local`, `network`, `remote`, `game`, `tv`, `stream`) | `folder`, `server`, `playlist`, `subtitles`, `mediaType`, `system`, `category`, `season`, `episode`, images trouvées à côté, jaquette, logo |
  | Tags automatiques (plugins `taggers`, `plugins/taggers.ts`) | `series`, `movie` (plugins inclus `mire.tags.*`) | `series`, `season`, `episode`, `title`, `year`, `artist`, `album`, `track`, `system`, `folder` (détail ci-dessous) |
  | Infos en ligne (`catalog/metadata.ts`) | | `title`, `year`, `genres`, `overview`, `artist`, `lyrics` (P6-18a) ; images `poster`, `background` (un `Contributor` d'origine `metadata` par fournisseur) |
  | À la main (`overrides.json`) | ajout (`true`) ou **retrait** (`false`) | toute info, images |

  Tags : réunion des origines automatiques, puis les ajouts et les retraits faits à la main, qui l'emportent même
  après une nouvelle analyse. Infos et images : à la main, puis infos en ligne (le premier fournisseur l'emporte),
  puis tags automatiques, puis source, puis type de fichier.
- **Infos sûres d'une source (`sure`, P7-04)** : une source qui lit ses infos d'un serveur (Plex, Jellyfin), pas d'un
  nom de fichier, peut les garantir, élément par élément : `sure: { infos, tags }` (`SureValues` du SDK). `mergeLayers`
  pose alors ces infos au-dessus de celles des tags automatiques (toujours sous les infos en ligne et la saisie), et
  écarte un tag de `sure.tags` posé par un tag automatique quand la source ne le pose pas elle-même : une émission
  numérotée par année (`series` posé, `movie` non) n'est plus un film. `bridges.ts` ne garde que les infos vraiment
  données ; le marquage est enregistré avec l'élément et vaut dès le démarrage. Sans lui, rien ne change.
- **Tags automatiques** : interface `Tagger` du SDK (reçoit l'élément avec les tags du type de fichier et de la source,
  rend des tags et des infos ; rapide, sans réseau, sauf avec `needs`, voir plus bas). Depuis P5-09, le cœur n'en a plus : ce sont des plugins (niveau
  `code`, hôte isolé), branchés sur le moteur par le pont `src/main/plugins/taggers.ts` (calcul par lots, résultat
  ramené à ce que la contribution déclare ; plugin désactivé : ses tags et infos disparaissent, ce qui a été saisi à la
  main reste). Quand un réglage d'un plugin change (`service.setSetting`), ses tags automatiques sont recalculés
  (`invalidate`) ; chaque élément garde son résultat d'ici là. Cinq plugins inclus ne regardent que les noms des
  fichiers ; `mire.tags.audio` (P6-01) et `mire.tags.exif` (P6-02) lisent les fichiers (voir plus bas) :

  | Plugin | Éléments | Pose |
  | --- | --- | --- |
  | `mire.tags.series` | `video` | tag `series`, infos `series`, `season`, `episode` (`parseVideo`, « Friends S01E03 ») |
  | `mire.tags.movies` | `video` qui n'est pas un épisode | tag `movie`, infos `title`, `year` (`parseVideo`) |
  | `mire.tags.music` | `audio` | `artist` et `album` (dossier « Artiste - Album », sinon `album` : le dossier, ou son parent pour un « CD 2 »), `track` (numéro en tête du nom), `title` (nom sans ce numéro) |
  | `mire.tags.consoles` | jeux (`open.kind` `game`) sans `system` | `system` d'après l'extension du jeu (celui de la console est posé par la source des jeux) |
  | `mire.tags.photos` | `image` | `folder` : groupe de dossier de l'interface (« Mariage, Partie 2 » pour un dossier générique) |
  | `mire.tags.exif` | `image` (fichier local) | tag `photo` (date ou appareil connus) ; infos `taken` (« 2024-07-14T15:03:22 », heure de l'appareil, pour trier), `year`, `month` (« 2024-07 ») pour regrouper, `camera` ; `latitude` et `longitude` seulement avec le réglage `readPosition` ; page « Photos par date » (année, puis mois) |

  Coût sur 20 000 éléments factices : ~5 µs par élément (+100 à 150 ms par analyse complète).
- **Tags automatiques qui attendent des infos (`needs`, P6-23a)** : un tag automatique ne voit que les infos de la
  source. Avec `needs` (identifiants d'infos, 8 au plus), il passe **après** toutes les autres contributions
  (`engine.ts`) et n'est appelé que pour un élément qui a toutes ces infos, d'où qu'elles viennent (source, tag
  automatique, infos en ligne, saisie) ; elles seules sont ajoutées à l'élément qu'il reçoit, et un autre tag qui
  attend ne les complète pas. Il peut utiliser le réseau (ses hôtes déclarés) : lots de 16, délai de 120 s
  (`TAGGER_NEEDS_TIMEOUT`), résultats gardés en mémoire seulement. Un élément qui perd une info attendue quitte la
  file avant d'être donné au plugin. Réservé, comme `reads`, aux plugins inclus ou du dépôt officiel (une position est
  une donnée personnelle) ; `needs` et `reads` ne se combinent pas.
- **Tags automatiques qui lisent les fichiers : ce qu'y ajoute P6-01** (même mécanisme `reads`, voir « Fichiers
  prêtés à un tag automatique ») : ils passent **avant** les autres tags automatiques (`taggers.ts`, `contributors`) :
  sur une même info, ce qui est lu dans le fichier l'emporte sur ce qui est deviné du nom (le moteur garde la première
  couche de même origine). Ils peuvent rendre une pochette (`images.poster` : `{ id, data? }`) : `tagger-images.ts`
  vérifie ses premiers octets (JPEG, PNG, WebP, GIF), sa taille (4 Mio au plus) et l'identifiant
  (`[A-Za-z0-9_-]{1,64}`), l'écrit une fois dans `meta/img/tags/` (nom tiré du plugin et de l'identifiant : un plugin ne
  désigne jamais l'image d'un autre), et la pose comme image `poster` de l'élément ; une image désignée sans octets
  n'est posée que si elle est déjà rangée. L'interface l'affiche par `media://` (racine `meta/img` déjà autorisée) ;
  rien n'est écrit dans les dossiers de l'utilisateur. Un élément déjà dans le lot en cours n'est pas remis en file
  s'il n'a pas changé (un autre tag automatique peut le faire recalculer entre-temps).
- **Infos des fichiers audio** (`mire.tags.audio`, P6-01 ; inclus, `code` + `folders`, `reads: ['audio']`) : lit les
  fichiers `audio` locaux (`.mp3`, `.mp2`, `.aac`, `.flac`, `.ogg`, `.oga`, `.opus`, `.m4a`, `.m4b`, `.mp4`) :

  | Format | Lu |
  | --- | --- |
  | ID3v2.2, 2.3, 2.4 (et ID3v1 en complément) | cadres texte (Latin-1, UTF-16 avec ou sans marque, UTF-8 ; valeurs multiples), `TXXX:ALBUMARTIST`, `APIC`/`PIC` (face d'abord) ; désynchronisation défaite, cadres compressés ou chiffrés laissés |
  | FLAC | `STREAMINFO` (durée), `VORBIS_COMMENT`, `PICTURE` |
  | Ogg Vorbis, Opus | paquet de commentaires (sur plusieurs pages), `METADATA_BLOCK_PICTURE` en base64, durée par la dernière page |
  | MP4, M4A | `moov/mvhd` (durée), `moov/udta/meta/ilst` : `©nam`, `©ART`, `aART`, `©alb`, `trkn`, `disk`, `©day`, `©gen`, `gnre`, `covr` |

  Infos : `title`, `artist` (**artiste de l'album**, à défaut celui du morceau : c'est lui qui range la page Musique,
  pour qu'une compilation reste entière), `trackArtist` (artiste du morceau quand il diffère), `album`, `track`,
  `disc`, `year`, `genres`, `duration` (secondes). Une info absente des tags vient de `mire.tags.music` (dossiers) :
  une bibliothèque sans tags est rangée comme avant. Lecture bornée (`reader.mjs`) : 64 Kio lus d'abord, 48 lectures
  et 12 Mio par fichier, tag de 6 Mio, pochette de 4 Mio, 512 cadres, 64 blocs FLAC, 512 pages Ogg, valeurs de 300
  caractères ; un fichier malformé ne donne rien, sans erreur. Ce qui a été lu est gardé dans son `ctx.storage`
  (taille et date du fichier ; 20 000 fichiers, 5 Mio) : un fichier inchangé n'est pas relu au lancement suivant, sauf
  une fois par pochette (pour la redonner au cœur, qui la retrouve alors par son identifiant). Lecteur écrit dans le
  plugin, sans dépendance (P6-01 : un code court et borné suffit).
- **Infos des photos** (`mire.tags.exif`, P6-02) : niveau `code`, permission `folders` seule, aucun hôte. Lecteur EXIF
  écrit à la main, sans dépendance (`src/exif.mjs`) : JPEG (segment APP1 « Exif »), TIFF (infos au début du fichier),
  HEIF (HEIC, AVIF : élément `Exif` de la boîte `meta`, rangé dans le fichier) ; PNG et WebP ne sont pas lus. Lecture
  bornée : 16 Kio d'abord, puis seulement le nécessaire (64 Kio par lecture, 8 lectures par fichier), segments et
  boîtes parcourus, éléments, entrées et répertoires bornés, chaque décalage vérifié, un répertoire jamais lu deux
  fois ; dates impossibles, positions hors limites, dénominateurs nuls et « 0, 0 » ignorés, textes nettoyés et coupés.
  Un fichier illisible ou malformé ne donne rien (aucune erreur ne remonte, le plugin reste actif). La **position** est
  une donnée personnelle : le réglage `readPosition` (« Lire l'endroit où chaque photo a été prise ») est **désactivé
  par défaut**, et sans lui le répertoire GPS n'est pas ouvert ; activée, elle reste dans le catalogue de cet
  ordinateur (le plugin n'a aucun hôte, la recherche ne la lit pas, les autres tags automatiques ne voient que les
  infos de la source, sauf ceux de `needs`). Le plugin de lieux des photos (`mire.places.osm`, P6-23) en fait un nom de
  lieu, s'il est installé et activé. Les résultats ne sont gardés qu'en mémoire : chaque démarrage relit le début de
  chaque photo, en arrière-plan.
- **Règles par extension** : celles des formats reconnus ; seules les extensions changées sont gardées dans la
  configuration (`catalog.fileTags` : `{ ".ts": ["audio"], ".mkv": [] }`). La section est absente tant que rien n'y a
  été changé : la version de la configuration ne change pas.
- **Registre** (`tags/registry.ts`) : tags du cœur (`video`, `audio`, `image`, `local`, `network`, `remote`, `game`,
  `tv`, `stream` des sources de P2-03 ; `series` et `movie` sont déclarés par leurs plugins depuis P5-09) et infos
  du cœur (`InfoDeclaration` : leur type `text`, `number`, `boolean`, `list`, et `searchable`, vrai par défaut pour
  un texte ou une liste ; faux pour `extension`, `mediaType`, `server` et `subtitles`, qui n'ont pas de sens dans une
  recherche ; un plugin le déclarera pour ses infos, P3-01) ; noms affichés dans les catalogues de textes
  (`catalog.tags.<id>`, `catalog.infos.<id>`). Un tag inconnu ajouté à la main devient un tag de l'utilisateur, dont
  l'identifiant est le nom simplifié (« Vus en 2024 » → `vus-en-2024`).
- **Index** (`tags/tag-index.ts`) : tag → clés, info → valeur → clés (un élément de liste est indexé seul).
  `query(require, exclude)` intersecte les ensembles en partant du plus petit : « `video` et `series` » sur 20 000
  éléments factices répond en ~2 ms (`test/catalog/tags-bench.test.ts`, générateur `test/catalog/fake-catalog.ts`).
- **IPC** : `catalogSetTags(clé, { tag: true | false | null })`, `catalogSetInfos(clé, { info: valeur | null })`
  (`null` : retour à l'automatique ; une valeur est ramenée au type de l'info, une valeur invalide ignorée) rendent
  l'élément, ou `null` s'il n'est pas dans le catalogue (la modification est gardée). `tagsList()` : tags du cœur, de
  l'utilisateur, puis ceux posés sans être déclarés, avec le nombre d'éléments.
- **Éditeurs** (P4-22) : `catalogPickImage(clé, 'poster' | 'background')` (image choisie sur le disque, copiée dans
  les données de Mire ; l'interface ne donne jamais de chemin), `catalogClearImages(clé, [images])` (retour à
  l'automatique) et `catalogReset(clé)` (tags, infos et images reviennent à l'automatique). Un titre saisi à la main
  (info `title` d'origine `user`) devient le nom affiché de l'élément (`nameOf`), et sert au tri par nom des pages.
- **Éditeurs des regroupements** (P4-22, `catalog/groups.ts`) : un regroupement est désigné par sa page et son chemin
  (`catalogGroup(page, chemin)` rend l'info qui le forme, sa valeur et tous ses éléments, quel que soit le nombre de
  niveaux en dessous). `catalogEditGroup(page, chemin, { rename, infos, tags, clearImages, reset })` pose chaque
  modification sur chaque élément en une seule écriture (`overrides.batch` : un seul changement annoncé) ; `rename`
  change l'info qui sert à regrouper (une valeur d'une liste, comme un genre, est remplacée seule) et le regroupement
  est rendu à son nouveau chemin. `catalogGroupPickImage` (image choisie sur le disque) et `catalogGroupFetch` (fiche
  choisie en ligne, lue sans être enregistrée par le moteur de récupération, `lookup` ; ses images sont posées sur les
  éléments, ses infos rendues pour être proposées dans le formulaire) : l'interface ne donne jamais de chemin d'image.
- **Modifications à la main** (`overrides.ts`) : `userData/catalog/overrides.json`, écrit aussitôt. Il reprend
  l'ancien `meta/meta.json` au premier démarrage (`legacy-meta.ts`) :

  | Ancienne clé | Élément |
  | --- | --- |
  | `v:`, `t:`, `i:` + chemin local | `local:<chemin>` (clé déduite) |
  | `v:`, `t:`, `i:` + adresse | l'élément ouvert par cette adresse (`remote:` ou `m3u:`), cherché dans le catalogue |
  | `r:` + fichier | le jeu ouvert par ce fichier, cherché dans le catalogue |
  | `b:<id>` | `gamebm:<id>` |
  | `g:` + nom simplifié | le jeu PC du même nom (P2-03), cherché dans le catalogue |
  | `a:` (dossier d'album), `c:` (console) | aucun : gardée sous l'ancienne clé (`unmatched`) |

  Une fiche gardée sous une adresse rejoint son élément quand une analyse l'apporte. Champs : `title`, `overview`,
  `artist` → infos du même nom ; `year` → `year` (nombre) ; `genre` → `genres` (liste) ; `image`, `backdrop` →
  images `poster`, `background`. `meta.json` est laissé en place et n'est plus écrit.
- **Infos en ligne** (`metadata.ts`) : `userData/catalog/metadata.json` range les fiches des fournisseurs
  (`src/main/scrape/`) par clé d'élément, puis par clé du fournisseur (un élément peut en avoir plusieurs). Il reprend
  `scrape/db.json` au premier démarrage, avec la même correspondance des clés que `meta.json` (`r:`, `b:`, `v:` ; `a:`
  et `g:` gardées dans `unmatched`), et les échecs (`misses`, sous les clés des fournisseurs). Une fiche gardée sous
  une adresse rejoint son élément quand une analyse l'apporte, une fiche `g:` le jeu PC du même nom (P2-03) ; `db.json` est laissé en place et n'est plus écrit.
  - Le moteur de récupération lit et écrit toujours sous les clés des fournisseurs (`scrapeStore`) : recherches,
    annulation, « Tout effacer » et l'interface historique (`scrapeData`) ne changent pas. Chaque fiche enregistrée
    ou oubliée recalcule son élément (`engine.refresh`).
  - Une fiche devient des infos et des images avec les mêmes conversions que les infos modifiées à la main
    (`genre` → `genres`, `year` → nombre, `image` → `poster`, `backdrop` → `background`).
  - **Ordre des fournisseurs** : une contribution par fournisseur, dans l'ordre de `catalog.metadataProviders`
    (`["steam", "tmdb"]`), puis les autres dans l'ordre par défaut (`tmdb`, `musicbrainz`, `libretro`, `steam`). La
    section est facultative : la version de la configuration ne change pas. Un changement recalcule tout.
- **Façade** : `overrides.legacyAll` et `overrides.legacySet` lisent et écrivent les fiches sous leurs anciennes clés
  et avec les anciens champs (reprise de `meta.json`). L'API de l'interface historique qui s'en servait (`metaAll`,
  `metaSet`, `metaPickImage`, `metaReset`, `src/main/meta/user-meta.ts`) est retirée (P4-24a2).

### Pages et regroupements

Une page (`PageDefinition`, `@mire/shared` : type, schéma JSON `PAGE_DEFINITION_SCHEMA` et `validatePage`) garde les
éléments qui portent tous les tags de `require` et aucun de `exclude`, sous les conditions de `where`, puis les range
sur plusieurs niveaux (`groupBy`, une info par niveau). Le service (`catalog/pages/`, `createPages`) calcule un niveau
à la fois.

- **Conditions** (`where`) : `{ info, equals }` (valeur égale ; texte sans tenir compte de la casse ni des accents),
  `{ info, contains }` (contient un texte, sans tenir compte de la casse), `{ info, between: [min, max] }` (bornes
  comprises, deux nombres ou deux textes). Pour une info de liste (`genres`), l'un de ses éléments suffit.
- **Regroupements** : un niveau rend les valeurs de son info, avec le nombre d'éléments et l'affiche du premier qui en
  a une. Les nombres sont rangés entre eux, les textes dans l'ordre alphabétique (« 2 » avant « 10 »). Un élément
  sans l'info va dans « Autres » (`value: null`, nom tiré des catalogues `pages.others`), toujours en dernier. Un
  élément dont l'info est une liste est rangé dans chacun de ses groupes.
- **Tri** (`sort`) : une info, ou `name` et `added`, croissant ou décroissant ; un élément sans la valeur va après
  les autres ; on finit toujours par le nom.
- **Tranches** : 100 regroupements ou éléments par réponse ; `next` est le curseur de la suivante (`null` à la fin).
- **Pages prêtes à l'emploi** (P5-03) : sept plugins inclus `mire.page.movies`, `.series`, `.music`, `.images`, `.streaming`, `.tv`, `.games` (`plugins/<id>/pages/<page>.json`, nature `pages`) ; le cœur n'en garde aucune. `plugins/pages.ts` lit les contributions des plugins actifs (`PageDefinition` vérifiée par `validatePage`, nom en clé de texte du plugin, identifiant égal à celui de la contribution, le premier plugin l'emporte en cas de doublon) et `pages.setBuiltin` les fournit au moteur : une page de plugin désactivé disparaît (menu, Accueil, événement `pages:changed`), les pages de l'utilisateur (`pages.json`, y compris une copie modifiée ou une suppression) ne changent pas :

  | Page | `require` | `groupBy` | `sort` |
  | --- | --- | --- | --- |
  | `movies` (Films) | `video`, `movie` | `genres` | `title`, `year` |
  | `series` (Séries) | `video`, `series` | `series`, `season` | `episode` |
  | `music` (Musique) | `audio` | `artist`, `album` | `disc`, `track` (P6-01) |
  | `images` (Images) | `image` | `folder` | nom |
  | `streaming` (Streaming) | `stream` | `category` | nom |
  | `tv` (Télévision) | `tv` | — | `channel` (numéro de la chaîne, posé par `tv-m3u`) |
  | `games` (Jeux) | `game` | `system` | nom |

- **`pages.json`** : une page enregistrée remplace la page prête à l'emploi du même identifiant (et la rétablit si
  elle avait été supprimée) ; une page prête à l'emploi supprimée est notée dans `removed`. Une page mal formée est
  écartée à la lecture (journal).
- **Calcul à la demande** : rien n'est calculé au démarrage. À la première demande, les éléments de la page viennent
  de l'index du moteur de tags (`query(require, exclude)`), puis des conditions ; ils restent en cache avec les
  niveaux déjà demandés. À chaque changement du moteur (`engine.onChange`), les éléments changés sont réévalués pour
  chaque page : une page touchée met ses éléments à jour, oublie ses niveaux et est annoncée. Au-delà de 500 éléments
  changés d'un coup, toutes les pages sont oubliées et annoncées.
- **IPC** : `pagesList()`, `pagesGet(id)`, `pagesSave(page)` (rend `{ ok: true, page }` ou `{ ok: false, errors }`,
  les champs qui ne conviennent pas), `pagesRemove(id)`, `catalogPage(pageId, path, cursor)` (`path` : la valeur
  choisie à chaque niveau, `null` pour « Autres » ; rend `{ kind: 'groups', info, groups }` ou
  `{ kind: 'elements', elements }`, avec `total` et `next`, ou `null`). Événement `onPagesChange` (`pages:changed`,
  `{ pages: [...] }`) : le contenu de ces pages est à redemander.
- **Tag vu comme une page** (explorateur, P4-08) : `catalogPage('tag:<id>', [], cursor)` rend les éléments qui portent
  ce tag, triés par nom, sans regroupement (`TAG_PAGE_PREFIX`, `tagPageId`). Calculé et gardé en cache comme une page,
  il n'est ni listé ni annoncé : un changement du moteur l'efface, l'explorateur relit ses colonnes à chaque
  `pages:changed`.
- **Sources et dossiers** (explorateur, P4-08, `catalog/folders.ts`) : `catalogSources()` rend `{ sources, folders }`,
  les emplacements de source du catalogue et les dossiers autorisés de la gestion des fichiers (`managedRoots`), chacun
  avec un identifiant opaque (empreinte), son emplacement et son nombre d'éléments. `catalogFolder(source, path, cursor)`
  rend un dossier par tranches de 100 : `{ folders, elements, total, next }`, les sous-dossiers d'abord. L'interface
  désigne un dossier par l'identifiant de sa source et un chemin relatif (`Films/Action`, `''` pour la source), jamais
  par un chemin absolu. Les dossiers se déduisent de l'emplacement des éléments du catalogue, sans lire le disque. Le
  chemin est refusé (`null`) s'il contient `..`, `.`, un segment vide, `\` ou un caractère nul (`:` sous Windows) ;
  pour un dossier de cet ordinateur, le contrôle de chemin de la gestion des fichiers (`checkFolder`, P0-06 puis P2-10)
  refuse en plus un lien symbolique qui sort de la source. Un dossier absent du disque reste parcourable. Événement
  `onFoldersChange` (`folders:changed`) à chaque changement du moteur ou des dossiers autorisés.
- Coût sur 20 000 éléments factices (`test/catalog/pages-bench.test.ts`) : 2 à 4 ms pour un niveau jamais calculé
  (première page des Séries, épisodes d'une saison, 4 000 films triés), moins de 0,5 ms en cache ; ~1 ms pour un
  élément changé avec les sept pages en cache.

### Listes

Une liste (`ListDefinition`, `@mire/shared` : types, `validateList`) est un regroupement fait à la main : des clés
d'éléments dans l'ordre choisi, sans doublon. Le service (`catalog/lists/`, `createLists`) lit `lists.json` au
démarrage et ne calcule rien d'autre.

- **Élément disparu** : pour chaque élément, la liste garde ce qu'il faut pour l'afficher (nom, source, ouverture,
  date d'ajout, affiche), mis à jour à chaque changement du moteur de tags. Un élément qui quitte le catalogue reste à
  sa place, indisponible (`available: false`), jusqu'à ce qu'il revienne ou qu'on le retire. Le moteur suit les
  événements du catalogue : un élément disparu ou revenu (ou changé) fait annoncer les listes qui le contiennent
  (index clé → listes, construit à la lecture du fichier).
- **Liste vue comme une page** : `catalogPage('list:<id>', [], cursor)` rend `{ kind: 'elements', elements }` dans
  l'ordre de la liste, sans regroupement ni tri, par tranches de 100. Le préfixe `list:` ne peut pas désigner une page
  (un identifiant de page n'a pas de `:`). Un élément indisponible y est reconstitué d'après ce que la liste garde,
  sans tags ni infos, avec `unavailable: true` (`PageElement`) : il ne s'ouvre pas.
- **Ajout** : seuls les éléments présents dans le catalogue s'ajoutent (à une position, à la fin par défaut) ; un
  élément déjà dans la liste n'y est pas mis deux fois. Une position trop grande met l'élément à la fin.
- **`lists.json`** : une liste mal formée (identifiant, nom, doublon d'identifiant) est écartée à la lecture, un
  élément mal formé ou en double aussi, sans perdre le reste (journal).
- **Fichier renommé ou déplacé par Mire** (P2-10, `movePath`) : ses éléments (et ceux de tout ce que contient un
  dossier) gardent leur place sous leur nouvelle clé, comme les modifications faites à la main et les infos en ligne
  (`overrides.movePath`, `metadata.movePath`). Les anciens éléments quittent le catalogue (`catalog.forget`) et une
  analyse de la bibliothèque est relancée peu après. Un fichier mis à la corbeille quitte le catalogue ; les listes
  le gardent, indisponible.
- **IPC** : `listsList()` (`{ id, name, count }`), `listsCreate(name)`, `listsRename(id, name)`, `listsRemove(id)`,
  `listsAdd(id, keys, at?)`, `listsReorder(ids)` ; `name` : un texte ou une clé des catalogues (`{ key }`). Le service
  garde `get`, `removeItems` et `move`, sans méthode IPC depuis P4-24a2 (aucun écran ne s'en servait) ; une liste
  s'affiche par sa page `list:<id>`. Événement `onListsChange`
  (`lists:changed`, `{ lists: [...] }`) : ces listes, et leur page `list:<id>`, sont à redemander.

### Recherche

Le service (`catalog/search/`, `createSearch`, `catalog.search(query, options)` de l'architecture cible) cherche dans
les éléments effectifs du moteur de tags. Les fournisseurs « Où regarder » (`SearchProvider`) restent interrogés à
part, comme avant.

- **Comparaison** : celle de l'ancienne recherche de l'interface : un élément est trouvé s'il contient tous les mots de
  la recherche, dans n'importe quel ordre, sans tenir compte des accents ni de la casse (`fold`). Une recherche vide
  ou faite d'espaces ne trouve rien.
- **Ce qui est cherché** : le nom de l'élément, ses infos texte cherchables (type `text` du registre, éléments texte
  des infos de liste comme `genres`, et une info non déclarée si sa valeur est un texte ; pas les nombres, ni une info
  déclarée `searchable: false` comme l'extension ou les sous-titres, `searchedAs`) et le nom affiché de
  ses tags, dans la langue de l'interface (« films » trouve les films en français, « movies » en anglais).
- **Calcul à la demande** : rien n'est calculé au démarrage. À la première recherche, le nom et les infos texte de
  chaque élément sont simplifiés et gardés (une valeur qui se répète, comme un dossier, n'est simplifiée qu'une
  fois) ; ensuite, `engine.onChange` les tient à jour. Au-delà de 500 éléments changés d'un coup, ils sont oubliés et
  préparés de nouveau à la recherche suivante. Les noms des tags sont comparés à chaque recherche (il y en a peu).
- **Résultats groupés par page** : pour chaque page (`pages.list()`, dans l'ordre du menu), les éléments trouvés qui y
  entrent (même règle que la page : `require`, `exclude`, `where`) ; un élément peut être dans plusieurs groupes. Les
  éléments qui n'entrent dans aucune page forment un dernier groupe (`page: null`, « Autres éléments », catalogues
  `pages.outside`). Les listes ne sont pas des groupes. Un groupe rend ses `limit` premiers éléments (24 par défaut,
  100 au plus) et son `total` : ceux dont le nom contient tous les mots d'abord, puis par nom.
- **IPC** : `catalogSearch(query, options?)` (canal `catalog:search`) rend `{ query, total, groups }`
  (`SearchResult`, `@mire/shared`) ; `total` compte chaque élément trouvé une fois.
- Coût sur 20 000 éléments factices (`test/catalog/search-bench.test.ts`) : 30 à 40 ms pour la première recherche,
  qui prépare les textes (davantage quand le ramasse-miettes passe) ; 3 à 7 ms pour les suivantes, ~15 ms pour une
  recherche qui trouve presque tout (« e ») ; ~1 ms pour un élément changé, textes préparés.

## Configuration

`src/main/config/` détient la configuration (`config.json`) ; ses types (`Config`, `WebSite`, `TvService`,
`Emulator`…) sont dans `@mire/shared`.

- `defaults.ts` (`DEFAULT_CONFIG`, valeurs admises) ;
- `migrations/` : une étape par version (`v2.ts` … `v10.ts`) et leur registre ; `migrate(brut)` rend
  `{ config, from, changed }`. Nouvelle version : ajouter `vN.ts`, l'inscrire dans `MIGRATIONS`, monter
  `CONFIG_VERSION` ;
- v9 (P2-11, sections → pages) : les pages prêtes à l'emploi reprennent les sections de la v8 telles quelles (toutes
  épinglées, dans l'ordre du menu de la v8, qui n'était ni modifiable ni masquable) : rien n'est écrit dans
  `catalog/pages.json` ni dans `catalog/lists.json` (la v8 n'a pas de favoris). La position et le repli du menu
  (`ui.menu`) ne bougent pas. Les barres de la mire, « Vos services » et « Reprendre » deviennent les rangées de
  l'accueil (`ui.home.rows`, `HomeRow` : `bars` vers des cibles, voir `targets.ts` dans « `@mire/shared` » ; `sites` par clé
  `web:<id>` ; `recent` ; `page` ; `list`). `ui.home.clock`, `recent`, `bars`, `services` et `ui.start` restent en
  place pour l'interface historique ; une configuration sans rangées (installation neuve) reçoit celles qu'on tire de
  ces réglages. Les réglages qui iront aux plugins ne bougent pas (P5-01) ;
- v10 (P5-01, continuité) : la table `CONTINUITY_RULES` de `migrations/continuity.ts` dit, pour chaque fonction
  devenue un plugin, quand une configuration s'en sert, quel plugin du dépôt officiel la reprend (inclus : activé ;
  à installer : mis en attente) et quels réglages déplacer sous `plugins.<id>`. Les règles appliquées sont notées dans
  `continuity` (identifiants de règles seulement), que le service de continuité reprend puis efface (voir « Dépôts de
  plugins »). **Chaque tâche P5-xx ajoute sa règle** (mode d'emploi en tête de `continuity.ts`) et son test dans
  `test/config/continuity.test.ts`. Un réglage peut être traduit (`convert`) ou copié (`keep`, le cœur s'en sert
  encore) ; un secret déplacé est rangé en clair puis chiffré par le service de continuité dès que son plugin est
  là (`seal`). Une règle peut renommer un fournisseur d'infos repris par son plugin (`providers` : `tmdb` →
  `mire.tmdb/tmdb`) : l'ordre `catalog.metadataProviders` suit, et les fiches déjà enregistrées sont montrées sous le
  fournisseur du plugin (`providerRenames`, magasin des infos en ligne). Règles : `P5-15` (clé TMDB → `mire.tmdb`) ;
- `normalize/` : une fonction par section ; `normalizeConfig(valeur)` rend toujours une configuration complète. La
  section `catalog` (règles par extension du moteur de tags, P2-04) est facultative : absente, elle n'est pas ajoutée ;
- `merge.ts` : import « compléter » ;
- `service.ts` : `createConfigService({ file })`, seul point d'accès dans le processus principal. `load()` au
  démarrage (fichier absent → valeurs par défaut écrites ; illisible → mis de côté en `config.json.illisible-<date>`) ;
  `get()` ; `update(mutateur)` et `replace(config)` normalisent, écrivent (stockage JSON, écriture immédiate) puis
  appellent chaque abonné de `onChange((suivante, précédente) => …)` une fois. Les modules reçoivent `get` (et
  `replace` pour ceux qui enregistrent) ; les handlers IPC passent par `ctx.config`.

## Données d'usage

`src/main/usage/` détient « Reprendre » (18 au plus), les positions de reprise des vidéos (gardées entre 30 s et la
fin moins 90 s, pour les vidéos de 5 min et plus), le volume (0,9 par défaut) et les recherches récentes (10 au
plus), dans `usage.json` (décision D-06). Les règles sont des fonctions pures (`rules.ts`) ; le service
(`createUsageService({ file })`) est passé aux handlers IPC par `ctx.usage` (canaux `usage:*`).

- **Clés d'éléments** (P2-11) : chaque entrée de « Reprendre » porte la clé de son élément (`key`, `null` pour un
  lien magnet ou un chemin relatif) et les positions de reprise sont rangées par clé (`local:` pour un chemin absolu
  ou un partage, `remote:` pour une adresse web ; par chemin pour le reste). Le contrat IPC reste par chemin : le
  service en tire la clé. Un `usage.json` d'avant (positions par chemin) est rattaché au chargement et réécrit une
  fois ; un import ou le `localStorage` d'une version précédente aussi. Les recherches récentes sont des textes : elles
  ne désignent aucun élément et restent telles quelles.
- **Fichier renommé ou déplacé par Mire** (P2-12, `rules.movePath`, appelé par `catalogFollow`) : les positions de
  reprise et les entrées de « Reprendre » passent sous le nouveau chemin et la nouvelle clé ; la position du fichier
  déplacé remplace une ancienne restée sous le nouveau chemin. Après une mise à la corbeille, rien ne change.
- L'interface lit `usageGet()` au démarrage et garde une copie de « Reprendre », du volume et des recherches pour
  l'affichage ; chaque modification part au processus principal. La position de reprise se demande vidéo par vidéo.
- Au premier lancement après la mise à jour, l'interface envoie ce que gardait son `localStorage` (`recent`,
  `resume:<chemin>`, `volume`, `queries`) à `usageMigrate`, puis retire ces clés.
- L'export de configuration ajoute la clé `usage` ; l'import la retire avant la migration de la configuration.
  « Remplacer » remplace les données d'usage, « compléter » les fusionne sans doublon (« Reprendre » par chemin,
  recherches par texte, position de reprise existante gardée, volume inchangé). Un fichier sans `usage` n'y touche pas.

## Stockage JSON

`createJsonStore(fichier, { defaults, debounceMs, onCorrupt, onError, space })` dans
`src/main/storage/json-store.ts` est la seule façon de lire et d'écrire un fichier de données JSON :

- **lecture tolérante** (`load()`) : fichier absent → valeurs par défaut ; fichier illisible (JSON invalide, ou
  contenu qui n'est pas un objet) → `onCorrupt(erreur, fichier, misDeCôté)` puis valeurs par défaut. Avec `setAside`
  (fichiers du catalogue), le fichier illisible est d'abord renommé en `<fichier>.illisible-<date>` (`setAsideFile`),
  comme `config.json`, pour qu'une écriture ne l'écrase pas en silence. Les clés lues complètent les valeurs par
  défaut ;
- **écriture atomique** : le JSON est écrit dans `<fichier>.<pid>.tmp`, mis sur le disque (`fsync`), puis renommé
  par-dessus l'ancien. Une coupure pendant l'écriture laisse l'ancien fichier intact. Sous Windows, un renommage
  refusé un instant (antivirus, indexation) est réessayé ;
- **écriture immédiate** (sans `debounceMs`) : synchrone, une erreur remonte à l'appelant. Réservée aux petits
  fichiers dont l'appelant attend l'enregistrement ;
- **écriture différée** (`debounceMs`) : asynchrone, pour ne pas bloquer le processus principal (et donc les
  réponses à l'interface) sur un gros fichier ou un disque lent. Les modifications rapprochées donnent une seule
  écriture ; une seule écriture est en cours à la fois par fichier, et si la valeur a été modifiée pendant ce temps,
  elle est réécrite ensuite. Un échec est signalé à `onError` (journal par défaut) et n'empêche pas les suivantes ;
- **`flush()`** écrit tout de suite ce qui attend et se résout quand tout est sur le disque. À la fermeture
  (`before-quit`), `src/main/app/lifecycle.ts` suspend la sortie, attend `flush()` de `scrape/db.json`,
  `telechargements.json`, `usage.json` et du catalogue deux secondes au plus (`flushWithin`), puis quitte ;
- le format est celui d'avant : `JSON.stringify(valeur, null, space)`, en UTF-8, sans saut de ligne final.

| Fichier | Indentation | Écriture |
| --- | --- | --- |
| `scrape/db.json` | aucune | différée (400 ms) |
| `telechargements.json` | 1 | différée (300 ms) ; la liste est relevée au moment de l'écriture |
| `usage.json` | 1 | différée (1 s) : position de reprise toutes les 5 s, volume à chaque cran |
| `emulators/installed.json` | 2 | immédiate |
| `meta/meta.json` | 2 | immédiate |

Ordre de grandeur (mesuré sous Linux, SSD) : un `scrape/db.json` de 5 000 fiches pèse 3,6 Mo ; `JSON.stringify`
prend environ 13 ms (toujours sur le processus principal), l'écriture sur le disque environ 11 ms (hors du
processus principal grâce à l'écriture différée asynchrone).

## Mesures du cœur (P5-21)

Fin de la phase 4 (`3e00e94`, fusion de la PR #136) comparée à la fin de la phase 5 (branche de P5-21), sur la même
machine, dans la même session : conteneur Linux 6.18 x64, Intel Xeon 2,10 GHz, 4 cœurs, 16 Go, xvfb (rendu
logiciel) ; Electron 44.9.3 (Chrome 152) aux deux commits. Mêmes plugins inclus aux deux commits (22, plus le pack
d'exemple).

**Démarrage et mémoire** : `node test/perf/startup.perf.js --runs=11 <arbre de 3e00e94> <arbre de la branche>`
(chaque arbre construit par `npm run build`). Dossier de données minimal (aucune source, assistant passé, anglais),
premier lancement non compté (installation des plugins inclus), puis 11 lancements alternés d'un commit à l'autre ;
médiane, et extrêmes entre parenthèses. Mémoire relevée 5 s après l'hydratation, déchets ramassés dans le rendu ; la
PSS répartit les pages partagées entre les processus qui les partagent.

| Mesure | Fin de la phase 4 | Fin de la phase 5 |
| --- | --- | --- |
| Fenêtre affichée (ms) | 510 (475–1 585) | 486 (447–582) |
| Composants hydratés (ms) | 691 (613–1 614) | 652 (519–887) |
| Processus principal, mémoire résidente (Mo) | 199 (194–201) | 195 (194–197) |
| Processus principal, tas JS (Mo) | 16 | 14 |
| Processus principal, PSS (Mo) | 117 | 114 |
| Rendu de la fenêtre, mémoire résidente (Mo) | 153 (152–156) | 154 (151–155) |
| Rendu de la fenêtre, PSS (Mo) | 74 | 74 |
| Autres processus (GPU, réseau, hôte des plugins), mémoire résidente (Mo) | 381 | 380 |
| Total, mémoire résidente / PSS (Mo) | 732 / 384 | 729 / 382 |

Aucun écart au-delà de 20 % : le démarrage gagne quelques pour cent, dans la dispersion des mesures, et la mémoire
ne bouge pas. Le script du processus principal (`dist/main/index.js`) passe de 875 à 790 Ko : le
bloqueur et les torrents sont partis dans des plugins depuis (P5-17b, P5-18).

**Catalogue de 20 000 éléments** (`npm run perf`, P4-24b) : deux passages par commit, dans l'ordre fin de la phase 4,
branche, branche, fin de la phase 4.

| Mesure (20 000 éléments) | Fin de la phase 4 | Fin de la phase 5 |
| --- | --- | --- |
| Analyse de la source | 3,5 / 4,7 s | 4,4 / 4,5 s |
| Lancement → accueil affiché | 815 / 806 ms | 683 / 678 ms |
| Ouverture de la page Films | 482 / 709 ms | 576 / 658 ms |
| Ouverture du regroupement (200 éléments montrés) | 391 / 446 ms | 413 / 222 ms |
| Flèche bas dans la grille (médiane / max) | 11 / 21 ms ; 11 / 23 ms | 12 / 49 ms ; 11 / 26 ms |
| « Afficher plus » (médiane / max) | 44 / 74 ms ; 44 / 74 ms | 44 / 72 ms ; 45 / 74 ms |
| Recherche par le processus principal | 25 / 28 ms | 25 / 42 ms |
| Recherche à l'écran | 229 / 229 ms | 236 / 232 ms |
| Tas JS du rendu : accueil / page / après défilement | 5 / 10 / 12 Mo | 5 / 10 / 12 Mo |
| Processus principal, tas / mémoire résidente (page ouverte) | 187 / 428 ; 195 / 435 Mo | 190 / 432 ; 199 / 430 Mo |
| Rendu, mémoire résidente (page ouverte) | 472 / 474 Mo | 473 / 465 Mo |

Écarts de plus de 20 % sur un passage (regroupement, recherche par le processus principal) : ce sont des mesures
uniques de quelques dizaines à quelques centaines de millisecondes, qui varient autant d'un passage à l'autre au même
commit (page Films : 482 puis 709 ms à la fin de la phase 4) ; le code du catalogue, des pages et de la recherche n'a
pas changé pendant la phase 5. L'analyse, faite par le plugin `mire.source.local` aux deux commits, suit le disque
(la création des fichiers factices a pris de 0,4 à 2,4 s selon le passage). L'accueil s'affiche plus tôt à la fin de
la phase 5 (−16 %), sans doute en partie parce que le script de `npm run perf` demande le français, qui n'est plus au
cœur (P5-08c) : sans le pack, l'interface est en anglais.
