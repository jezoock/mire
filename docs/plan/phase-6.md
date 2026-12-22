# Phase 6 — Nouveaux plugins

But : les plugins ajoutés au tri du 16/11/2026 (`docs/plan/inventaire-plugins.md`, éléments « à créer ») :
services de streaming, radios et podcasts, jeux dans le cloud, serveurs multimédias, infos en ligne, émulateurs,
thèmes. Ils sont publiés dans `jezoock/mire-addons`.

Prérequis : phase 3 terminée (point **G4**), et la tâche de la phase 5 qui a posé le modèle de la même famille
(colonne « Dépend de »). Les tâches de la phase 6 peuvent commencer avant la fin de la phase 5, dans l'ordre que tu
choisis.

Règles communes :

- une PR dans `mire-addons` par tâche ; une PR dans Mire seulement si le cœur doit changer (c'est alors dit dans la
  ligne de la tâche) ;
- le niveau le plus bas possible, les hôtes Internet déclarés un par un, les textes en français et en anglais ;
- les tests n'appellent jamais le vrai service : réponses enregistrées, rejouées en CI ;
- un service qui demande une clé ou un compte le dit dans sa fiche du Centre, et fonctionne avec la clé de
  l'utilisateur (réglage `secret`) ; aucune clé n'est publiée dans le dépôt ;
- **émulateurs** : Mire ne fournit jamais de BIOS, de firmware ni de clés (D-21) ; chaque plugin d'émulateur porte
  ses rappels de BIOS et les consoles qu'il ajoute (`systems`) ;
- 🧑 : essai réel sur une vraie machine (service en ligne, émulateur, manette).

La phase se termine par son bilan (P6-31), puis par le point d'étape **G8** : plugins publiés, manques du cœur à
arbitrer (« Pistes » de `BACKLOG.md`) et vérifications à la main (`verifications-manuelles.md`).

## Tags automatiques inclus

| Tâche | Plugin(s) | Éléments | Dépend de | Taille | 🧑 |
| --- | --- | --- | --- | --- | --- |
| P6-01 | Infos des fichiers audio : artiste, album, piste, pochette (ID3, Vorbis, MP4) | `info-tags-audio` | P5-09 | M | |
| P6-02 | Infos des photos : date, appareil, position (EXIF) | `info-exif` | P5-09 | S | |

- **P6-01** (faite ; change le cœur et le SDK) : plugin inclus `mire.tags.audio` (`code` + `folders`, `reads:
  ['audio']`), lecteur écrit dans le plugin, sans dépendance (ID3v2/ID3v1, commentaires Vorbis de FLAC, Ogg et Opus,
  atomes MP4/M4A), borné. Socle : reprend celui de P6-02 (`reads`, fichiers prêtés le temps du lot, lecture partielle)
  et y ajoute : les tags automatiques qui lisent les fichiers passent avant ceux des noms ; ils peuvent rendre une
  pochette (`TaggerResult.images`), rangée par le cœur dans `meta/img/tags/` ; `ctx.files.stat`. `artist` est l'artiste
  de l'album (à défaut, du morceau), `trackArtist` celui du morceau ; la page Musique trie par disque puis piste
  (`mire.page.music` 1.1.0). Une info absente des tags vient toujours des dossiers (`mire.tags.music`).
- **P6-02** (faite ; change le cœur et le SDK) : plugin inclus `mire.tags.exif` (`code`, `folders`, aucun hôte), lecteur
  EXIF écrit à la main sans dépendance (JPEG, TIFF, HEIF ; PNG et WebP non lus), lecture bornée ; tag `photo`, infos
  `taken`, `year`, `month`, `camera`, et `latitude`, `longitude` seulement avec le réglage `readPosition`, **désactivé
  par défaut** (donnée personnelle, rien ne s'en sert avant P6-23) ; page « Photos par date ». Socle : une contribution
  `taggers` peut déclarer `reads` (types de fichiers lus) et rendre une promesse ; le cœur prête à un plugin inclus ou
  du dépôt officiel qui a `folders` le fichier local de chaque élément de ces types du lot, le temps du lot (lots de 16,
  délai 60 s) ; `ReadOptions.offset` et `length` lisent une partie d'un fichier ; un réglage changé fait recalculer les
  tags automatiques du plugin. P6-01 pourra s'en servir. Pas de règle de continuité : rien n'existait avant.

## Streaming, radios, podcasts et jeux dans le cloud

| Tâche | Plugin(s) | Éléments | Dépend de | Taille | 🧑 |
| --- | --- | --- | --- | --- | --- |
| P6-03 | ARTE, TF1+, M6+, TV5MONDEplus, Auvio, Play RTS, ICI TOU.TV | `svc-arte`, `svc-tf1`, `svc-m6`, `svc-tv5`, `svc-auvio`, `svc-rts`, `svc-toutv` | P5-05 | S | 🧑 |
| P6-04 | ADN, Rakuten TV, MUBI, Pluto TV, Twitch, Dailymotion | `svc-adn`, `svc-rakuten`, `svc-mubi`, `svc-pluto`, `svc-twitch`, `svc-dailymotion` | P5-05 | S | 🧑 |
| P6-05 | YouTube Music, Apple Music, Tidal, Qobuz, SoundCloud, Radio France | `svc-ytmusic`, `svc-applemusic`, `svc-tidal`, `svc-qobuz`, `svc-soundcloud`, `svc-radiofrance` | P5-05 | S | 🧑 |
| P6-06a | Manette transmise au site : champ `gamepad` des sites et réglage par site | cœur | P5-05 | M | 🧑 |
| P6-06 | Xbox Cloud Gaming, GeForce NOW, Boosteroid | `svc-xcloud`, `svc-gfn`, `svc-boosteroid` | P5-05, P6-06a | M | 🧑 |
| P6-07 | Radios du monde (annuaire Radio Browser) | `svc-radios` | P5-11 | M | |
| P6-08 | Podcasts (abonnement par flux, épisodes hors ligne) | `svc-podcasts` | P5-11, P6-09a | M | |

- **P6-06a** (faite ; change le cœur et le SDK) : un réglage par site pour **transmettre la manette au site** au lieu
  de la garder pour Mire. Un site de plugin le demande par `"gamepad": "site"` dans le fichier de sa contribution
  `webApps` (`readWebAppGamepad` du SDK, refusé par `mire-plugin validate` s'il est invalide) ; l'utilisateur a le
  dernier mot (bouton « Manette au site » de la barre du site, activé par défaut si le site le demande). Quand la vue du
  site a la main, Mire ne traduit plus ses boutons en touches : la page la lit par l'API Gamepad. F9 rend la main à
  Mire ; pas de combinaison de manette (celles qu'on pourrait prendre servent déjà aux services : bouton Xbox pour Xbox
  Cloud Gaming, Start tenu pour GeForce NOW). Détails : `docs/architecture.md`, « Manette transmise au site ».
- **P6-08** : un flux de podcast ajouté comme emplacement de la bibliothèque porte `protocol: 'podcast'` (P6-09a) et
  peut avoir un identifiant et un mot de passe (flux privé), ajoutés par le cœur en `Authorization: Basic`. `src-http`
  laisse les genres `jellyfin`, `plex` et `podcast`.
- **P6-06** : chaque plugin déclare `"gamepad": "site"` (P6-06a).

## Serveurs multimédias

| Tâche | Plugin(s) | Éléments | Dépend de | Taille | 🧑 |
| --- | --- | --- | --- | --- | --- |
| P6-09a | Genres d'emplacements (Jellyfin/Emby, Plex, flux de podcast) et jeton de serveur | cœur | P5-12, P6-12a | M | 🧑 |
| P6-09 | Serveur Jellyfin ou Emby | `src-jellyfin` | P5-12, P6-09a | M | 🧑 |
| P6-10 | Serveur Plex | `src-plex` | P5-12, P6-09a | M | 🧑 |
| P6-11 | Partages DLNA de la maison (code sensible : réseau local) | `src-dlna` | P5-12 | M | 🧑 |
| P6-12a | Accès WebDAV : requêtes PROPFIND et identifiants d'un emplacement | cœur | P5-12 | M | 🧑 |
| P6-12 | Stockage WebDAV (Nextcloud…) | `src-webdav` | P5-12, P6-12a | S | |

- **P6-09a** (faite, change le cœur et le SDK) : genres d'emplacements `jellyfin` (« Serveur Jellyfin ou Emby »),
  `plex` (« Serveur Plex ») et `podcast` (« Flux de podcast ») dans le formulaire « Ajouter une adresse »
  (`LibrarySource.protocol`, `SourceLocation.protocol`), comme `webdav` ; sans genre, rien ne change. Pour `jellyfin`
  et `plex`, l'utilisateur saisit la clé d'API du serveur à la place d'un identifiant et d'un mot de passe : le cœur la
  garde comme les identifiants de P6-12a et l'ajoute lui-même dans l'en-tête du genre (`X-Emby-Token`, `X-Plex-Token`),
  en `GET` et `HEAD` seulement, aux requêtes du plugin qui lit l'emplacement, au lecteur et aux sous-titres, avec les
  mêmes règles (sous l'adresse, jamais après une redirection ailleurs, `https:` ou réseau local, retirée avec
  l'emplacement). Une table genre → en-tête (`CREDENTIAL_SCHEMES`) sert à tous ces chemins. Détails :
  `docs/architecture.md`, « Identifiants des emplacements ». 🧑 : de vrais serveurs Jellyfin et Plex.
- **P6-09** : `src-jellyfin` prend les emplacements `protocol: 'jellyfin'` (Jellyfin et Emby) ; il liste et lit en
  `GET` (`/Items`, `/Items/{id}/PlaybackInfo`), sans jamais voir la clé ; ses éléments s'ouvrent par leur adresse nue
  (`/Videos/{id}/stream?static=true`), jamais avec `api_key=`. `src-http` (mire-addons) laisse les genres `jellyfin`,
  `plex` et `podcast`.
- **P6-10** : `src-plex` prend les emplacements `protocol: 'plex'`, en `GET` (`/library/sections/{id}/all`,
  `/library/parts/…`), sans jamais voir le jeton ni le mettre dans une adresse (`X-Plex-Token=`). `src-http` laisse les
  genres `jellyfin`, `plex` et `podcast`.
- **P6-12a** (faite, décision du 14/12/2026 ; change le cœur et le SDK) : `ctx.http` accepte `PROPFIND` (mêmes règles
  d'hôtes). Le formulaire « Ajouter une adresse » propose le genre « Stockage WebDAV (Nextcloud…) »
  (`LibrarySource.protocol`, `SourceLocation.protocol: 'webdav'` : `src-webdav` le prend, `src-http` doit le laisser ;
  sans ce champ, rien ne change, aucune migration) et un identifiant et un mot de passe, que le **cœur** garde
  (`library-credentials.json`, chiffrés par `safeStorage`), ne rend jamais (l'interface sait seulement qu'il y en a)
  et ajoute lui-même en `Authorization` : aux requêtes `GET`, `HEAD` et `PROPFIND` du plugin qui lit l'emplacement, au
  lecteur (session de la fenêtre), aux sous-titres en ligne et à la vérification de l'adresse ; seulement sous
  l'adresse de l'emplacement, jamais après une redirection ailleurs, en `https:` ou vers le réseau local. L'emplacement
  retiré, ils partent. Détails : `docs/architecture.md`, « Identifiants des emplacements ». 🧑 : un vrai Nextcloud.
- **P6-12** : `src-webdav` liste par `PROPFIND` (profondeur 1) les emplacements `protocol: 'webdav'` ; ses fichiers
  s'ouvrent par leur adresse (`open: { kind: 'file', path }`, clé `remote:<adresse>`), sans identifiants ; un `401`
  est rendu comme une erreur de `scan` affichable. `src-http` (même PR dans mire-addons) refuse un emplacement
  `protocol: 'webdav'`.

## Infos en ligne

| Tâche | Plugin(s) | Éléments | Dépend de | Taille | 🧑 |
| --- | --- | --- | --- | --- | --- |
| P6-13 | TVmaze, TheTVDB, AniList | `info-tvmaze`, `info-tvdb`, `info-anilist` | P5-15 | M | |
| P6-14 | fanart.tv, OMDb, Wikipédia et Wikidata | `info-fanart`, `info-omdb`, `info-wikidata` | P5-15 | M | |
| P6-15 | Trakt (synchronisation de ce qu'on a vu, à activer explicitement) | `info-trakt` | P5-15 | M | |
| P6-16 | OpenSubtitles | `info-opensubs` | P5-11 | M | |
| P6-17 | Last.fm, Discogs, pochettes Deezer | `info-lastfm`, `info-discogs`, `info-deezerapi` | P5-16 | M | |
| P6-18a | Paroles synchronisées dans le lecteur de musique (cœur, voir plus bas) | cœur | P5-16, P4-15 | M | |
| P6-18 | Paroles synchronisées (LRCLIB) | `info-paroles` | P5-16, P4-15, P6-18a | M | |
| P6-19 | ScreenScraper | `info-screenscraper` | P5-16 | M | |
| P6-20 | IGDB, TheGamesDB, SteamGridDB | `info-igdb`, `info-tgdb`, `info-sgdb` | P5-16 | M | |
| P6-21 | LaunchBox Games DB (base téléchargée, hors ligne) | `info-launchbox` | P5-16 | M | |
| P6-22 | RetroAchievements | `info-ra` | P5-16 | M | |
| P6-23a | Tags automatiques qui attendent les infos d'un autre (cœur, voir plus bas) | cœur | P6-02 | S | |
| P6-23 | Lieux des photos (OpenStreetMap, à activer explicitement) | `info-lieux` | P6-02, P6-23a | S | |
| P6-24a | Programme TV : maintenant et ensuite (cœur, voir plus bas) | cœur | P5-06 | M | |
| P6-24b | Réglage « adresse » accordé au plugin et réponse HTTP en octets (cœur, voir plus bas) | cœur | P6-24a | S | |
| P6-24 | Programme TV (guide XMLTV) | `info-epg` | P5-06, P6-24a, P6-24b | M | |

- **P6-18a** (faite, cœur ; change le SDK) : nature `track` d'une contribution `metadata` (seule dans sa contribution). Le
  plugin reçoit le nom, le titre, l'artiste, l'album et la durée du morceau lu, jamais son chemin, et rend `lyrics` : un
  texte LRC (synchronisé) ou simple, vérifié par `cleanLyrics` du SDK. Demandé une fois pendant la lecture
  (`catalogLyrics`), jamais en récupération groupée ; gardé comme info `lyrics`. Le mini-lecteur gagne alors un bouton
  « Paroles » et une zone qui suit la ligne en cours (clavier et manette). Sans paroles, rien ne change. Détails :
  `docs/architecture.md`, « Paroles du morceau en cours ».
- **P6-18** : plugin `info-paroles` (LRCLIB) dans mire-addons, sur le contrat de P6-18a (SDK à recopier) : paroles
  synchronisées, sinon simples ; un morceau instrumental rend une fiche sans `lyrics`.
- **P6-21** (abandonnée le 22/12) : LaunchBox Games DB écartée ; les infos des jeux viennent de ScreenScraper (P6-19)
  et d'IGDB, TheGamesDB, SteamGridDB (P6-20).
- **P6-23a** (cœur ; change le SDK) : un tag automatique ne voyait que les infos de la source, donc pas la position
  posée par `mire.tags.exif`. Une contribution `taggers` peut déclarer `needs` (identifiants d'infos) : elle passe après
  les autres, seulement pour un élément qui a toutes ces infos, et peut utiliser le réseau (lots de 16, délai 120 s).
  Réservé aux plugins inclus ou du dépôt officiel. Détails : `docs/architecture.md`, « Tags et infos ».
- **P6-23** : plugin `code` avec `needs: ["latitude", "longitude"]`, réglage désactivé par défaut, coordonnées
  arrondies (environ 1 km), une requête par seconde au plus, nombre de requêtes borné et réponses gardées dans
  `ctx.storage` (politique d'usage de Nominatim) ; SDK à recopier dans `mire-addons`.
- **P6-24a** (faite, cœur ; change le SDK) : nature `tv` d'une contribution `metadata` (seule dans sa contribution),
  contrat `TvGuideProvider.guide(channels)` : le plugin reçoit, par chaîne affichée, un repère, son `tvg-id` (info du
  cœur `tvgId`) et son nom, jamais l'adresse du flux ni rien de l'utilisateur ; il rend quelques émissions (titre,
  début, fin, description courte, texte brut), relues strictement par `readTvGuide` du SDK. Le cœur (`tv/guide.ts`) ne
  demande que les chaînes affichées, garde 15 minutes en cache ; la carte de la chaîne montre « Maintenant » (heures,
  progression) et « Ensuite ». Sans plugin, rien ne change. Le lecteur des chaînes (lecteur externe) ne le montre pas.
  Détails : `docs/architecture.md`, « Jeux, télévision et sites ».
- **P6-24b** (faite, décision du 21/12/2026 ; change le cœur et le SDK) : type de réglage `url` : l'adresse que
  l'utilisateur saisit dans les Réglages est accordée à `ctx.http` du plugin qui la déclare, comme une adresse de la
  bibliothèque (`urlGranted`) ; `https:`, ou `http:` vers le réseau local. Le plugin la lit mais ne la pose pas
  (`ctx.settings.set` refusé), un import ne l'apporte pas, et elle part avec le plugin désinstallé.
  `ctx.http.request(…, { responseType: 'bytes' })` rend le corps en octets (guide `.xml.gz`). Détails :
  `docs/architecture.md`, permissions du contexte.
- **P6-24** : plugin `info-epg` (lit un guide XMLTV choisi par l'utilisateur, `matchTvChannels` et `xmltvTime` du SDK,
  SDK à recopier dans `mire-addons`) ; dans la même PR de mire-addons, `mire.tv.m3u` pose l'info `tvgId` d'après
  l'attribut `tvg-id` de la liste (aujourd'hui il ne le garde pas : sans lui, seuls les noms des chaînes servent).

## Émulateurs

| Tâche | Plugin(s) | Éléments | Consoles ajoutées au référentiel | Dépend de | Taille | 🧑 |
| --- | --- | --- | --- | --- | --- | --- |
| P6-25a | Consoles ajoutées par les plugins : le cœur lit la contribution `systems` (cœur, voir plus bas) | `jeux-systemes-plugins` | — | P5-19 | M | |
| P6-25 | Mesen, Snes9x, mGBA, Rosalie's Mupen GUI | `emu-mesen`, `emu-snes9x`, `emu-mgba`, `emu-rmg` | WonderSwan | P5-19, P6-25a | M | 🧑 |
| P6-26 | ares, BlastEm, Mednafen, Flycast | `emu-ares`, `emu-blastem`, `emu-mednafen`, `emu-flycast` | Mega-CD, 32X, Lynx, Virtual Boy, NAOMI, Atomiswave | P5-19, P6-25a | M | 🧑 |
| P6-27 | MAME, Stella, DOSBox Staging, ScummVM | `emu-mame`, `emu-stella`, `emu-dosbox`, `emu-scummvm` | arcade, DOS, ScummVM | P5-19, P6-25a | M | 🧑 |
| P6-28 | RPCS3, shadPS4, Vita3K | `emu-rpcs3`, `emu-shadps4`, `emu-vita3k` | PS3, PS4, PS Vita | P5-19, P6-25a | M | 🧑 |
| P6-29 | xemu, Xenia, émulateur Switch | `emu-xemu`, `emu-xenia`, `emu-switch` | Xbox, Xbox 360, Switch | P5-19, P6-25a | M | 🧑 |

- **P6-25a** (faite, cœur) : le cœur lit la contribution `systems` des plugins actifs et l'ajoute au référentiel des
  consoles (`src/main/plugins/systems.ts`, format et validation stricte : `readSystemData` du SDK). Une console par
  contribution : `libretro`, `name`, `extensions`, `aliases` (mots, jamais d'expression régulière), `bios` (noms de
  fichiers attendus seulement, D-21) et le texte `systems.<contribution>.bios` du plugin. Une console du cœur ne se
  remplace jamais ; doublon entre plugins : inclus ou officiel d'abord, puis par identifiant de plugin. Référentiel
  ouvert pour les émulateurs, `guessSystem`, `gameSystems`, les rappels de BIOS du Centre et le tag automatique
  « Consoles » (`mire.tags.consoles` 1.1.0, événement `systems`). Plugin retiré : sa console disparaît, les jeux
  restent. Les plugins de P6-25 à P6-29 déclarent leurs consoles ainsi (SDK à recopier dans `mire-addons`).
- **P6-28 et P6-29** : chaque plugin dit d'où vient ce que l'utilisateur doit fournir (logiciel système téléchargeable
  chez Sony, fichiers tirés de sa propre console) ; l'émulateur Switch retenu est choisi au moment de la tâche parmi
  les plus suivis (D-21).

## Thèmes

| Tâche | Plugin(s) | Éléments | Dépend de | Taille | 🧑 |
| --- | --- | --- | --- | --- | --- |
| P6-30 | Thèmes Mur d'affiches, Salon, Liste compacte (sans code ou avec code, au choix de la tâche) | `theme-affiches`, `theme-salon`, `theme-compact` | P4-25, P4-28 | M | |

## Bilan

| Tâche | Plugin(s) | Éléments | Dépend de | Taille | 🧑 |
| --- | --- | --- | --- | --- | --- |
| P6-31 | Bilan de la phase 6 (documentation de Mire, voir plus bas) | — | P6-01 à P6-30 | S | |

- **P6-31** (documentation seulement) : `inventaire-plugins.md` donne le vrai plugin de chaque élément ;
  `docs/architecture.md` décrit Mire à la fin de la phase 6 ; les manques du cœur relevés par les plugins rejoignent les
  « Pistes » de `BACKLOG.md` ; `verifications-manuelles.md` rassemble tout ce qui reste à essayer sur une vraie machine.
