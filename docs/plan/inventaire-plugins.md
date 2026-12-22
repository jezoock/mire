# Inventaire des plugins

Tout ce qui ajoute quelque chose à Mire, relevé dans le code à la fin de la phase 1 et complété par les ajouts
demandés (explorateur, thèmes, streaming, infos en ligne, émulateurs). Chaque élément a été trié le 16/11/2026.
Les fichiers qu'on lance (jeu, vidéo, musique, flux) ne sont pas des plugins et ne figurent pas ici.
L'architecture qui découle de ce tri est décrite dans `docs/architecture.md` (proposée au point G2c dans
`docs/architecture-cible.md`, gardé pour l'historique).

Décisions :

- **Cœur** : fait partie de Mire, toujours présent, n'est pas un plugin ;
- **Plugin inclus** : livré avec Mire, désactivable, mis à jour par le dépôt officiel ;
- **À installer** : proposé par un dépôt, installé à la demande depuis le Centre ;
- **Retiré** : n'est plus proposé ;
- **Hors dépôt officiel** : retiré du dépôt officiel et du catalogue intégré ;
- **Mis de côté** : idée notée, pas planifiée ;

Colonne « Accès » : ce dont l'élément a besoin. ⚠ marque un accès sensible (réseau local, lancer des programmes,
vue web, supprimer des fichiers, dessiner l'interface) : un plugin qui le demande vient du dépôt officiel signé, ou
est installé après l'accord explicite de l'utilisateur. Colonne « Code actuel » : où se trouve l'élément
aujourd'hui (« à créer » pour un ajout).

Bilan (P6-31, fin de la phase 6) : 216 éléments. 71 au cœur ; 25 plugins inclus (24 plugins livrés avec Mire, et
`tagauto-genres`, sans rien à extraire) ; 115 à installer : 112 couverts par 110 plugins publiés dans mire-addons,
1 écarté (`info-launchbox`, P6-21), 1 reporté (`emu-vita3k`, P6-28), 1 à créer (`lang-packs`) ; 5 décisions
particulières (2 hors dépôt officiel, 1 retiré, 1 mis de côté, `dl-video`, 1 avec chaque émulateur).

Deux plugins couvrent chacun deux éléments : `mire.tmdb` (`info-tmdb`, `info-ouregarder`) et `mire.emulator.retroarch`
(`emu-retroarch`, `emu-consoles-ra`). Aucun plugin de la phase 6 n'en couvre plusieurs. Deux thèmes avec code publiés
dans mire-addons, `mire.theme.crt90` et `mire.theme.sumi`, sont nés hors de ce tri : ils n'ont pas de ligne ici.

## Sources de la bibliothèque

Ce qui remplit Vidéos, Musique et Images.

| ID | Élément | Décision | Nature | Accès | Code actuel | Note du tri |
| --- | --- | --- | --- | --- | --- | --- |
| `src-local` | Dossier sur cet ordinateur | Plugin inclus | Source | Fichiers | plugin `mire.source.local` (mire-addons ; copie incluse dans `plugins/`) ; cœur : emplacements (`library.sources`, src/main/library/locations.ts), pont des sources (src/main/plugins/bridges.ts), fichiers d'un emplacement tirés du catalogue pour la lecture et la récupération d'infos (src/main/library/from-element.ts) |  |
| `src-smb` | Partage réseau (NAS) | Plugin inclus | Source | Fichiers | plugin `mire.source.network` (mire-addons ; copie incluse dans `plugins/`) : un partage est lu comme un dossier monté par le système, sans « Réseau local » ; cœur : chemin d'un partage (`smb://…`, src/main/library/location.ts), état d'un partage absent (src/main/library/scan.ts) |  |
| `src-http` | Serveur web (page d'index) | À installer | Source | Internet | plugin `mire.source.http` (mire-addons, à installer) ; cœur : adresse accordée au plugin qui la lit (src/main/plugins/permissions.ts `urlGranted`, src/main/plugins/context.ts), clés `remote:` gardées (src/main/plugins/bridges.ts), sous-titres en ligne téléchargés par le cœur (src/main/library/service.ts) ; le parcours des pages d'index a quitté le cœur (P5-14b) |  |
| `src-m3u` | Liste M3U | À installer | Source | Fichiers, Internet | plugin `mire.source.m3u` (mire-addons, à installer) : liste en ligne (adresse accordée) ou de cet ordinateur (son dossier accordé) ; cœur : clés `m3u:<liste>\|<flux>` gardées (src/main/plugins/bridges.ts), flux tirés du catalogue pour la lecture (src/main/library/from-element.ts) |  |
| `src-subs` | Sous-titres | Plugin inclus | Fonction | Fichiers, Internet | plugin `mire.subtitles` (mire-addons, P5-11b ; copie incluse dans `plugins/`) ; cœur : pont `subtitles` (src/main/plugins/bridges.ts), lecture des sous-titres et sous-titres des serveurs web, trouvés par `mire.source.http` (src/main/library/subtitles.ts) | Les sous-titres d'un serveur web restent au cœur jusqu'à P5-12 |
| `src-open` | Ouvrir un fichier | Cœur | Socle | Fichiers | src/main/library/item-from-path.ts, app/lifecycle.ts |  |
| `src-formats` | Formats reconnus | Cœur | Socle | Données seules | packages/shared/src/media-formats.ts (KIND, NATIVE, MIME, EXT) |  |
| `src-meta` | Infos modifiées à la main | Cœur | Socle | Fichiers | src/main/catalog/overrides.ts (`catalog/overrides.json`), reprise de l'ancien `meta/meta.json` (src/main/catalog/legacy-meta.ts) |  |
| `src-jellyfin` | Serveur Jellyfin ou Emby | À installer | Source | Internet, Réseau local ⚠ | plugin `mire.source.jellyfin` (mire-addons, P6-09, [mire-addons#75](https://github.com/jezoock/mire-addons/pull/75)) ; cœur : genre d'emplacement `jellyfin`, clé d'API gardée et envoyée par le cœur (P6-09a, src/main/library/credentials.ts) |  |
| `src-plex` | Serveur Plex | À installer | Source | Internet, Réseau local ⚠ | plugin `mire.source.plex` (mire-addons, P6-10, [mire-addons#74](https://github.com/jezoock/mire-addons/pull/74)) ; cœur : genre d'emplacement `plex`, jeton gardé et envoyé par le cœur (P6-09a, src/main/library/credentials.ts) |  |
| `src-dlna` | Partages DLNA de la maison | À installer | Source | Réseau local ⚠ | plugin `mire.source.dlna` (mire-addons, P6-11, [mire-addons#72](https://github.com/jezoock/mire-addons/pull/72)) : niveau `privileged`, permission `localNetwork`, trouve les serveurs du réseau par SSDP |  |
| `src-webdav` | Stockage WebDAV (Nextcloud…) | À installer | Source | Internet | plugin `mire.source.webdav` (mire-addons, P6-12, [mire-addons#53](https://github.com/jezoock/mire-addons/pull/53)) ; cœur : genre d'emplacement `webdav`, `PROPFIND`, identifiants gardés et envoyés par le cœur (P6-12a, src/main/library/credentials.ts) |  |

## Sources de jeux

Ce qui remplit la section Jeux.

| ID | Élément | Décision | Nature | Accès | Code actuel | Note du tri |
| --- | --- | --- | --- | --- | --- | --- |
| `jeux-pc` | Dossiers de jeux PC | Plugin inclus | Source | Fichiers, Lance des programmes ⚠ | plugin `mire.games.pc` (mire-addons ; copie incluse dans `plugins/`, P5-13) ; cœur : dossiers proposés (src/main/games/pc/locations.ts), lancement par la clé (src/main/games/pc/launch.ts) | Niveau `privileged` : seul niveau dont le pont accepte un élément « programme » |
| `jeux-pc-manuel` | Jeu PC ajouté à la main | Cœur | Fonction | Lance des programmes ⚠ | src/main/games/pc/launch.ts, src/main/games/element-sources.ts | Décision de l'utilisateur (02/12/2026, P5-13b) : programme choisi par l'utilisateur, liste `config.games` éditée par les Réglages, aucun gain à l'isoler |
| `jeux-roms` | Dossiers et sources en ligne de jeux d'une console | Plugin inclus | Source | Fichiers, Internet | plugin `mire.games.roms` 1.1.0 (mire-addons ; copie incluse dans `plugins/`, P5-14a, P5-14b) ; cœur : dossiers et adresses proposés (src/main/games/roms/locations.ts), adresse accordée au plugin qui la lit (`urlGranted`), lancement par la clé, téléchargement, copie locale et cache des jeux en ligne (src/main/games/roms/download.ts, launch.ts) | Niveau `code` + `folders`, ni `hosts` ni `localNetwork` : le plugin liste des fichiers et lit les pages d'index des adresses que Mire lui accorde, le cœur lance l'émulateur |
| `jeux-disque` | Jeux sur disque | Cœur | Socle | Fichiers, Internet | src/main/games/disc/ | Reclassé (P5-14) : formats lus par les téléchargements, la copie locale et le cache des jeux en ligne du cœur |
| `jeux-sites` | Sites de jeux par console | À installer | Pack de données | Données seules, Vue web ⚠ | plugin `mire.game-sites` (le cœur lit les packs `romSites`, P5-07) |  |
| `jeux-marque` | Marque-pages de jeux à télécharger | Cœur | Fonction | Internet, Fichiers | src/main/games/bookmarks.ts, src/main/games/element-sources.ts | Décision de l'utilisateur (08/12/2026, P5-14c) : liés au gestionnaire de téléchargements, à la recherche d'infos du cœur et à `config.gameBookmarks` ; les isoler demanderait trois extensions du SDK (téléchargements, fin d'un téléchargement, action de l'interface vers un plugin) pour cette seule fonction |
| `jeux-libres` | Jeux libres | À installer | Pack de données | Données seules, Internet | plugin `mire.free-games` (le cœur lit les packs `freeGames`, P5-07) |  |
| `jeux-suppr` | Nettoyage et suppression de jeux | Cœur | Socle | Supprime des fichiers ⚠ | src/main/games/cleanup.ts, games/delete.ts |  |
| `jeux-systemes` | Référentiel des systèmes de jeu | Cœur | Socle | Données seules | packages/shared/src/systems.ts (`guessSystem`) |  |
| `jeux-consoles` | Consoles créées à la main | Cœur | Fonction | Fichiers, Lance des programmes ⚠ | src/main/store/consoles.ts, `config.emulators` (src/main/config/) |  |
| `jeux-choix-emu` | Émulateur choisi pour une console | Cœur | Fonction | Données seules | src/main/games/consoles.ts (`emulatorChoices`, `launcherOf`) |  |
| `jeux-systemes-plugins` | Consoles ajoutées par les plugins | Cœur | Socle | Données seules | packages/shared/src/systems.ts (`SYSTEMS`, référentiel ouvert) ; contribution `systems` lue par le cœur (`src/main/plugins/systems.ts`, P6-25a) : P6-25 à P6-29 ajoutent des consoles |  |

## Télévision

Les façons de regarder la télé et les services connus.

| ID | Élément | Décision | Nature | Accès | Code actuel | Note du tri |
| --- | --- | --- | --- | --- | --- | --- |
| `tv-m3u` | Télé par liste M3U | À installer | Source | Internet, Réseau local ⚠ | plugin `mire.tv.m3u` (mire-addons, à installer, `code` + `folders`) : liste du service choisi (emplacement `tv`, adresse accordée, réseau de la box compris) ; dépendance des packs Freebox et Orange ; cœur : chaînes relues dans le catalogue, clés `tv:<service>\|<numéro>` gardées (src/main/tv/, src/main/plugins/bridges.ts) | devrait être une dépendance et splitée en deux. Une liste pour free et une pour orange qui serait installée avec le pack de donnée correspondant |
| `tv-web` | Télé par portail web | À installer | Source | Vue web ⚠ | plugin `mire.tv.web` (mire-addons, à installer, `code` sans permission : il rend l'élément du portail, Mire ouvre lui-même la vue web `tv:<service>`) ; dépendance des packs SFR, B.tv et Molotov | devrait être une dépendance et splitée en trois. Une liste pour SFR, une pour Btv et une pour molotov. qui serait installée avec le pack de donnée correspondant |
| `tv-freebox` | Freebox TV | À installer | Pack de données | Données seules, Réseau local ⚠ | plugin `mire.tv.freebox` (mire-addons, `data`, pack `tvService`, dépend de `mire.tv.m3u`) ; cœur : packs lus par src/main/plugins/tv-services.ts |  |
| `tv-orange` | Orange TV | À installer | Pack de données | Données seules, Réseau local ⚠ | plugin `mire.tv.orange` (mire-addons, `data`, pack `tvService`, dépend de `mire.tv.m3u`) |  |
| `tv-sfr` | SFR TV | À installer | Pack de données | Données seules, Vue web ⚠, Réseau local ⚠ | plugin `mire.tv.sfr` (mire-addons, `data`, pack `tvService`, dépend de `mire.tv.web`) |  |
| `tv-btv` | B.tv (Bouygues) | À installer | Pack de données | Données seules, Vue web ⚠ | plugin `mire.tv.btv` (mire-addons, `data`, pack `tvService` `bouygues`, dépend de `mire.tv.web`) |  |
| `tv-molotov` | Molotov | À installer | Pack de données | Données seules, Vue web ⚠ | plugin `mire.tv.molotov` (mire-addons, `data`, pack `tvService`, dépend de `mire.tv.web`) |  |
| `tv-detect` | Détection de la box | Retiré | Fonction | Réseau local ⚠ | retirée (P5-06) ; le premier pack de box installé devient le service choisi | utilité? probablement à retirer — Remplacé par le choix de la box (premier lancement ou Centre). |

## Services de streaming

Les sites proposés dans Streaming : adresse, couleur, recherche, alias pour « Où regarder ». Chacun deviendrait une app.

| ID | Élément | Décision | Nature | Accès | Code actuel | Note du tri |
| --- | --- | --- | --- | --- | --- | --- |
| `svc-netflix` | Netflix | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.netflix` (P5-05) |  |
| `svc-prime` | Prime Video | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.prime` (P5-05) |  |
| `svc-disney` | Disney+ | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.disney` (P5-05) |  |
| `svc-canal` | Canal+ | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.canal` (P5-05) |  |
| `svc-hbomax` | HBO Max | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.hbomax` (P5-05) |  |
| `svc-appletv` | Apple TV | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.appletv` (P5-05) |  |
| `svc-paramount` | Paramount+ | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.paramount` (P5-05) |  |
| `svc-crunchyroll` | Crunchyroll | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.crunchyroll` (P5-05) |  |
| `svc-youtube` | YouTube | À installer | App (site) | Données seules, Vue web ⚠ | plugin `mire.web.youtube` (P5-05) | plugin à faire évoluer. Il faudrait pouvoir downloader les vidéos youtube pour pouvoir les auvegarder et les regarder offline. |
| `svc-francetv` | france.tv | À installer | App (site) | Données seules, Vue web ⚠ | plugin `mire.web.francetv` (P5-05) |  |
| `svc-amazonmusic` | Amazon Music | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.amazon-music` (P5-05) |  |
| `svc-spotify` | Spotify | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.spotify` (P5-05) |  |
| `svc-deezer` | Deezer | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.deezer` (P5-05) |  |
| `svc-juststream` | JustStream | Hors dépôt officiel | App (site) | Données seules, Vue web ⚠ | aucun : retiré du catalogue (P5-05) ; gardé comme site ajouté à la main | à écarter du repo officiel mais prévoir un backup sur un autre repo — Ni dans le dépôt officiel, ni dans le catalogue intégré. |
| `svc-voiranime` | Voir-Anime | Hors dépôt officiel | App (site) | Données seules, Vue web ⚠ | aucun : retiré du catalogue (P5-05) ; gardé comme site ajouté à la main | à écarter du repo officiel mais prévoir un backup sur un autre repo — Ni dans le dépôt officiel, ni dans le catalogue intégré. |
| `svc-arte` | ARTE | À installer | App (site) | Données seules, Vue web ⚠ | plugin `mire.web.arte` (mire-addons, P6-03, [mire-addons#48](https://github.com/jezoock/mire-addons/pull/48)) |  |
| `svc-tf1` | TF1+ | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.tf1` (mire-addons, P6-03, [mire-addons#48](https://github.com/jezoock/mire-addons/pull/48)) |  |
| `svc-m6` | M6+ | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.m6` (mire-addons, P6-03, [mire-addons#48](https://github.com/jezoock/mire-addons/pull/48)) |  |
| `svc-adn` | ADN (Anime Digital Network) | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.adn` (mire-addons, P6-04, [mire-addons#49](https://github.com/jezoock/mire-addons/pull/49)) |  |
| `svc-rakuten` | Rakuten TV | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.rakuten` (mire-addons, P6-04, [mire-addons#49](https://github.com/jezoock/mire-addons/pull/49)) |  |
| `svc-mubi` | MUBI | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.mubi` (mire-addons, P6-04, [mire-addons#49](https://github.com/jezoock/mire-addons/pull/49)) |  |
| `svc-pluto` | Pluto TV | À installer | App (site) | Données seules, Vue web ⚠ | plugin `mire.web.pluto` (mire-addons, P6-04, [mire-addons#49](https://github.com/jezoock/mire-addons/pull/49)) |  |
| `svc-tv5` | TV5MONDEplus | À installer | App (site) | Données seules, Vue web ⚠ | plugin `mire.web.tv5` (mire-addons, P6-03, [mire-addons#48](https://github.com/jezoock/mire-addons/pull/48)) |  |
| `svc-auvio` | Auvio (RTBF) | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.auvio` (mire-addons, P6-03, [mire-addons#48](https://github.com/jezoock/mire-addons/pull/48)) |  |
| `svc-rts` | Play RTS | À installer | App (site) | Données seules, Vue web ⚠ | plugin `mire.web.rts` (mire-addons, P6-03, [mire-addons#48](https://github.com/jezoock/mire-addons/pull/48)) |  |
| `svc-toutv` | ICI TOU.TV | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.toutv` (mire-addons, P6-03, [mire-addons#48](https://github.com/jezoock/mire-addons/pull/48)) |  |
| `svc-twitch` | Twitch | À installer | App (site) | Données seules, Vue web ⚠ | plugin `mire.web.twitch` (mire-addons, P6-04, [mire-addons#49](https://github.com/jezoock/mire-addons/pull/49)) |  |
| `svc-dailymotion` | Dailymotion | À installer | App (site) | Données seules, Vue web ⚠ | plugin `mire.web.dailymotion` (mire-addons, P6-04, [mire-addons#49](https://github.com/jezoock/mire-addons/pull/49)) |  |
| `svc-ytmusic` | YouTube Music | À installer | App (site) | Données seules, Vue web ⚠ | plugin `mire.web.youtube-music` (mire-addons, P6-05, [mire-addons#54](https://github.com/jezoock/mire-addons/pull/54)) |  |
| `svc-applemusic` | Apple Music | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.apple-music` (mire-addons, P6-05, [mire-addons#54](https://github.com/jezoock/mire-addons/pull/54)) |  |
| `svc-tidal` | Tidal | À installer | App (site) | Données seules, Vue web ⚠, Widevine | plugin `mire.web.tidal` (mire-addons, P6-05, [mire-addons#54](https://github.com/jezoock/mire-addons/pull/54)) |  |
| `svc-qobuz` | Qobuz | À installer | App (site) | Données seules, Vue web ⚠ | plugin `mire.web.qobuz` (mire-addons, P6-05, [mire-addons#54](https://github.com/jezoock/mire-addons/pull/54)) |  |
| `svc-soundcloud` | SoundCloud | À installer | App (site) | Données seules, Vue web ⚠ | plugin `mire.web.soundcloud` (mire-addons, P6-05, [mire-addons#54](https://github.com/jezoock/mire-addons/pull/54)) |  |
| `svc-radiofrance` | Radio France | À installer | App (site) | Données seules, Vue web ⚠ | plugin `mire.web.radio-france` (mire-addons, P6-05, [mire-addons#54](https://github.com/jezoock/mire-addons/pull/54)) |  |
| `svc-radios` | Radios du monde | À installer | Source | Internet | plugin `mire.radios` (mire-addons, P6-07, [mire-addons#51](https://github.com/jezoock/mire-addons/pull/51)) |  |
| `svc-podcasts` | Podcasts | À installer | Source | Internet, Fichiers | plugin `mire.podcasts` (mire-addons, P6-08, [mire-addons#62](https://github.com/jezoock/mire-addons/pull/62)) : deux sources, un flux ajouté à la bibliothèque et l'annuaire d'Apple Podcasts ; cœur : genre d'emplacement `podcast` (P6-09a) ; écoute en ligne seulement |  |
| `svc-xcloud` | Xbox Cloud Gaming | À installer | App (site) | Données seules, Vue web ⚠ | plugin `mire.web.xcloud` (mire-addons, P6-06, [mire-addons#77](https://github.com/jezoock/mire-addons/pull/77)) ; cœur : manette transmise au site (P6-06a) |  |
| `svc-gfn` | GeForce NOW | À installer | App (site) | Données seules, Vue web ⚠ | plugin `mire.web.gfn` (mire-addons, P6-06, [mire-addons#77](https://github.com/jezoock/mire-addons/pull/77)) ; cœur : manette transmise au site (P6-06a) |  |
| `svc-boosteroid` | Boosteroid | À installer | App (site) | Données seules, Vue web ⚠ | plugin `mire.web.boosteroid` (mire-addons, P6-06, [mire-addons#77](https://github.com/jezoock/mire-addons/pull/77)) ; cœur : manette transmise au site (P6-06a) |  |
| `web-perso` | Sites ajoutés par l'utilisateur | Cœur | Fonction | Vue web ⚠ | src/main/web/entries.ts |  |
| `web-learn` | Mémoriser la recherche d'un site | Cœur | Fonction | Vue web ⚠ | src/main/web/learn-search.ts |  |
| `web-bm` | Marque-pages de sites | Cœur | Fonction | Vue web ⚠ | src/main/web/entries.ts (bm:) |  |

## Infos, images et recherche en ligne

Affiches, résumés, jaquettes, et « sur quel service regarder ».

| ID | Élément | Décision | Nature | Accès | Code actuel | Note du tri |
| --- | --- | --- | --- | --- | --- | --- |
| `info-tmdb` | TMDB | À installer | Infos en ligne | Internet | plugin `mire.tmdb` (mire-addons, P5-15) |  |
| `info-mb` | MusicBrainz et Cover Art Archive | À installer | Infos en ligne | Internet | plugin `mire.musicbrainz` (mire-addons, P5-16) |  |
| `info-libretro` | libretro-thumbnails | À installer | Infos en ligne | Internet | plugin `mire.libretro` (mire-addons, P5-16) ; cœur : jeux rassemblés par les ponts (`coreGames`, données sans chemin) |  |
| `info-steam` | Steam | À installer | Infos en ligne | Internet | plugin `mire.steam` (mire-addons, P5-16) | Réglage « Langue des fiches » propre au plugin |
| `info-ouregarder` | Où regarder | À installer | Infos en ligne | Internet | plugin `mire.tmdb` (mire-addons, P5-15) ; cœur : `src/main/search/watch.ts` (rapprochement des sites) | Même plugin que TMDB (même clé, même hôte) |
| `info-moteur` | Moteur de récupération | Cœur | Socle | Fichiers | src/main/scrape/engine.ts |  |
| `info-tvmaze` | TVmaze | À installer | Infos en ligne | Internet | plugin `mire.tvmaze` (mire-addons, P6-13, [mire-addons#50](https://github.com/jezoock/mire-addons/pull/50)) |  |
| `info-tvdb` | TheTVDB | À installer | Infos en ligne | Internet | plugin `mire.tvdb` (mire-addons, P6-13, [mire-addons#50](https://github.com/jezoock/mire-addons/pull/50)) |  |
| `info-fanart` | fanart.tv | À installer | Infos en ligne | Internet | plugin `mire.fanart` (mire-addons, P6-14, [mire-addons#55](https://github.com/jezoock/mire-addons/pull/55)) |  |
| `info-omdb` | OMDb | À installer | Infos en ligne | Internet | plugin `mire.omdb` (mire-addons, P6-14, [mire-addons#55](https://github.com/jezoock/mire-addons/pull/55)) |  |
| `info-anilist` | AniList | À installer | Infos en ligne | Internet | plugin `mire.anilist` (mire-addons, P6-13, [mire-addons#50](https://github.com/jezoock/mire-addons/pull/50)) |  |
| `info-wikidata` | Wikipédia et Wikidata | À installer | Infos en ligne | Internet | plugin `mire.wikidata` (mire-addons, P6-14, [mire-addons#55](https://github.com/jezoock/mire-addons/pull/55)) |  |
| `info-trakt` | Trakt | À installer | Infos en ligne | Internet | plugin `mire.trakt` (mire-addons, P6-15, [mire-addons#64](https://github.com/jezoock/mire-addons/pull/64)) : infos et titres déjà vus sur Trakt ; n'envoie rien de ce qu'on regarde dans Mire (voir les « Pistes » du BACKLOG) |  |
| `info-opensubs` | OpenSubtitles | À installer | Infos en ligne | Internet, Fichiers | plugin `mire.opensubtitles` (mire-addons, P6-16, [mire-addons#56](https://github.com/jezoock/mire-addons/pull/56)) : contribution `subtitles` |  |
| `info-tags-audio` | Infos des fichiers audio | Plugin inclus | Tags automatiques | Fichiers | plugin `mire.tags.audio` (mire-addons, P6-01, [mire-addons#76](https://github.com/jezoock/mire-addons/pull/76) ; copie incluse dans `plugins/`) : tags ID3, Vorbis et MP4, pochette intégrée ; tag automatique qui lit les fichiers (`reads: ['audio']`) |  |
| `info-lastfm` | Last.fm | À installer | Infos en ligne | Internet | plugin `mire.lastfm` (mire-addons, P6-17, [mire-addons#57](https://github.com/jezoock/mire-addons/pull/57)) |  |
| `info-discogs` | Discogs | À installer | Infos en ligne | Internet | plugin `mire.discogs` (mire-addons, P6-17, [mire-addons#57](https://github.com/jezoock/mire-addons/pull/57)) |  |
| `info-deezerapi` | Pochettes Deezer | À installer | Infos en ligne | Internet | plugin `mire.deezer-covers` (mire-addons, P6-17, [mire-addons#57](https://github.com/jezoock/mire-addons/pull/57)) |  |
| `info-paroles` | Paroles (LRCLIB) | À installer | Infos en ligne | Internet | plugin `mire.lrclib` (mire-addons, P6-18, [mire-addons#84](https://github.com/jezoock/mire-addons/pull/84)) ; cœur : nature `track` des infos en ligne (P6-18a, src/main/catalog/lyrics.ts) |  |
| `info-screenscraper` | ScreenScraper | À installer | Infos en ligne | Internet | plugin `mire.screenscraper` (mire-addons, P6-19, [mire-addons#61](https://github.com/jezoock/mire-addons/pull/61)) |  |
| `info-igdb` | IGDB | À installer | Infos en ligne | Internet | plugin `mire.igdb` (mire-addons, P6-20, [mire-addons#58](https://github.com/jezoock/mire-addons/pull/58)) |  |
| `info-tgdb` | TheGamesDB | À installer | Infos en ligne | Internet | plugin `mire.thegamesdb` (mire-addons, P6-20, [mire-addons#58](https://github.com/jezoock/mire-addons/pull/58)) |  |
| `info-sgdb` | SteamGridDB | À installer | Infos en ligne | Internet | plugin `mire.steamgriddb` (mire-addons, P6-20, [mire-addons#58](https://github.com/jezoock/mire-addons/pull/58)) |  |
| `info-launchbox` | LaunchBox Games DB | À installer | Infos en ligne | Internet | écarté (P6-21 abandonnée) |  |
| `info-ra` | RetroAchievements | À installer | Infos en ligne | Internet | plugin `mire.retroachievements` (mire-addons, P6-22, [mire-addons#60](https://github.com/jezoock/mire-addons/pull/60)) |  |
| `info-exif` | Infos des photos | Plugin inclus | Tags automatiques | Fichiers | plugin `mire.tags.exif` (mire-addons, P6-02, [mire-addons#73](https://github.com/jezoock/mire-addons/pull/73) ; copie incluse dans `plugins/`) : date de prise de vue, appareil, position seulement avec son réglage (désactivé par défaut), page « Photos par date » ; cœur : fichiers prêtés à un tag automatique qui lit des fichiers (`reads`, src/main/plugins/taggers.ts, service.ts), lecture d'une partie d'un fichier (src/main/plugins/context.ts) |  |
| `info-lieux` | Lieux des photos | À installer | Infos en ligne | Internet | plugin `mire.places.osm` (mire-addons, P6-23, [mire-addons#83](https://github.com/jezoock/mire-addons/pull/83)) : tag automatique, réglage désactivé par défaut ; cœur : infos attendues (`needs`, P6-23a, src/main/plugins/taggers.ts) |  |
| `info-epg` | Programme TV | À installer | Infos en ligne | Internet | plugin `mire.epg.xmltv` (mire-addons, P6-24, [mire-addons#78](https://github.com/jezoock/mire-addons/pull/78)) : guide XMLTV choisi par l'utilisateur ; cœur : nature `tv` des infos en ligne (P6-24a, src/main/tv/guide.ts), réglage `url` et réponse en octets (P6-24b) ; info `tvgId` posée par `mire.tv.m3u` 1.1.0 |  |

## Vues web et extensions des sites

Ce qui s'applique à tous les sites ouverts dans Mire.

| ID | Élément | Décision | Nature | Accès | Code actuel | Note du tri |
| --- | --- | --- | --- | --- | --- | --- |
| `web-vues` | Vues web | Cœur | Socle | Vue web ⚠ | src/main/web/manager.ts, web/session.ts |  |
| `web-drm` | Widevine | Cœur | Socle | Widevine | src/main/web/drm.ts |  |
| `web-adblock` | Bloqueur de publicités | À installer | Extension des sites | Internet, Vue web ⚠ | plugin `mire.adblock` (mire-addons, à installer, P5-17b ; niveau `privileged`, permission `webViews`, hôtes des listes, réglages `allowlist` et `customLists`) ; cœur : masquage d'après la page générique (src/main/web/cosmetics.ts, src/preload/web-preload.js), repli des éléments annulés (src/main/web/collapse.ts), bouclier (`toggleSite`) | Décision du 02/12/2026 : plugin officiel à installer, de niveau `privileged` (extension des vues web) |
| `web-google` | Compatibilité connexion Google | À installer | Extension des sites | Vue web ⚠ | plugin `mire.google-signin` (mire-addons, à installer, P5-17a ; niveau `privileged`, permission `webViews`) ; cœur : point d'extension des vues web ouvert aux plugins officiels (src/main/web/plugin-extensions.ts), identité d'origine du moteur (src/main/web/user-agent.ts) | Décision du 02/12/2026 : plugin officiel à installer (et non plus inclus) |
| `web-ua` | Identité « Chrome » des sites | Cœur | Socle | Vue web ⚠ | src/main/web/user-agent.ts |  |
| `web-raccourcis` | Raccourcis dans les sites | Cœur | Socle | Vue web ⚠ | src/main/web/shortcuts.ts |  |
| `web-popups` | Fenêtres surgissantes et liens magnet | Cœur | Socle | Vue web ⚠ | src/main/web/manager.ts (windowOpenAction) |  |

## Téléchargements

Le centre de téléchargements deviendrait aussi le centre d'installation des plugins.

| ID | Élément | Décision | Nature | Accès | Code actuel | Note du tri |
| --- | --- | --- | --- | --- | --- | --- |
| `dl-centre` | Centre de téléchargements | Cœur | Socle | Fichiers, Internet | src/main/downloads/manager.ts |  |
| `dl-http` | Téléchargement HTTP | Cœur | Téléchargement | Internet, Fichiers | src/main/downloads/http.ts |  |
| `dl-torrent` | Torrents et liens magnet | À installer | Téléchargement | Internet, Fichiers | plugin `mire.torrents` (mire-addons, à installer, P5-18 ; niveau `privileged`, sans permission ; WebTorrent et parse-torrent intégrés par esbuild, modules natifs remplacés à la construction, réglage `seed`) ; cœur : relais des fournisseurs de téléchargements (src/main/downloads/providers.ts), liens torrent et logiciel du système (src/main/downloads/torrent-links.ts) | Décision du 02/12/2026 : plugin officiel à installer, de niveau `privileged` |
| `dl-archive` | Décompression .zip et .7z | Cœur | Socle | Lance des programmes ⚠, Fichiers | src/main/archive/ |  |
| `dl-fin` | Fin d'un téléchargement | Cœur | Socle | Fichiers | src/main/downloads/finish.ts | action à effectuer paramétrables |
| `dl-video` | Télécharger des vidéos de sites | Mis de côté | Téléchargement | Internet, Fichiers, Lance des programmes ⚠ | à créer | ok on met de côté — Pas planifié (conditions de YouTube). |

## Émulateurs et consoles

La boutique d'aujourd'hui. Chaque émulateur deviendrait une app installable depuis le centre.

| ID | Élément | Décision | Nature | Accès | Code actuel | Note du tri |
| --- | --- | --- | --- | --- | --- | --- |
| `store-install` | Installateurs de la boutique | Cœur | Socle | Internet, Fichiers, Lance des programmes ⚠ | src/main/store/installers/ | ok pour la fusion |
| `emu-retroarch` | RetroArch | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.retroarch` (P5-19a) |  |
| `emu-duckstation` | DuckStation | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.duckstation` (P5-19a) |  |
| `emu-pcsx2` | PCSX2 | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.pcsx2` (P5-19b) |  |
| `emu-ppsspp` | PPSSPP | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.ppsspp` (P5-19b) |  |
| `emu-dolphin` | Dolphin | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.dolphin` (P5-19b) |  |
| `emu-melonds` | melonDS | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.melonds` (P5-19b) |  |
| `emu-azahar` | Azahar | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.azahar` (P5-19b) |  |
| `emu-cemu` | Cemu | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.cemu` (P5-19b) |  |
| `emu-mesen` | Mesen | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.mesen` (mire-addons, P6-25, [mire-addons#59](https://github.com/jezoock/mire-addons/pull/59)) ; WonderSwan et WonderSwan Color ajoutées par [mire-addons#66](https://github.com/jezoock/mire-addons/pull/66) (P6-25b) |  |
| `emu-snes9x` | Snes9x | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.snes9x` (mire-addons, P6-25, [mire-addons#59](https://github.com/jezoock/mire-addons/pull/59)) |  |
| `emu-mgba` | mGBA | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.mgba` (mire-addons, P6-25, [mire-addons#59](https://github.com/jezoock/mire-addons/pull/59)) |  |
| `emu-rmg` | Rosalie's Mupen GUI | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.rmg` (mire-addons, P6-25, [mire-addons#59](https://github.com/jezoock/mire-addons/pull/59)) |  |
| `emu-ares` | ares | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.ares` (mire-addons, P6-26, [mire-addons#67](https://github.com/jezoock/mire-addons/pull/67)) ; ajoute les consoles Mega-CD et 32X |  |
| `emu-blastem` | BlastEm | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.blastem` (mire-addons, P6-26, [mire-addons#67](https://github.com/jezoock/mire-addons/pull/67)) |  |
| `emu-mednafen` | Mednafen | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.mednafen` (mire-addons, P6-26, [mire-addons#67](https://github.com/jezoock/mire-addons/pull/67)) ; ajoute les consoles Lynx et Virtual Boy |  |
| `emu-flycast` | Flycast | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.flycast` (mire-addons, P6-26, [mire-addons#67](https://github.com/jezoock/mire-addons/pull/67)) ; ajoute les consoles NAOMI et Atomiswave |  |
| `emu-mame` | MAME | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.mame` (mire-addons, P6-27, [mire-addons#68](https://github.com/jezoock/mire-addons/pull/68)) ; ajoute la console Arcade ; **pas encore installable** depuis Mire (archive `.exe` qui s'extrait elle-même, voir les « Pistes » du BACKLOG) |  |
| `emu-stella` | Stella | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.stella` (mire-addons, P6-27, [mire-addons#68](https://github.com/jezoock/mire-addons/pull/68)) |  |
| `emu-dosbox` | DOSBox Staging | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.dosbox` (mire-addons, P6-27, [mire-addons#68](https://github.com/jezoock/mire-addons/pull/68)) ; ajoute la console DOS |  |
| `emu-scummvm` | ScummVM | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.scummvm` (mire-addons, P6-27, [mire-addons#68](https://github.com/jezoock/mire-addons/pull/68)) ; ajoute la console ScummVM |  |
| `emu-rpcs3` | RPCS3 | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.rpcs3` (mire-addons, P6-28, [mire-addons#69](https://github.com/jezoock/mire-addons/pull/69)) ; ajoute la console PlayStation 3 |  |
| `emu-shadps4` | shadPS4 | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.shadps4` (mire-addons, P6-28, [mire-addons#69](https://github.com/jezoock/mire-addons/pull/69)) ; ajoute la console PlayStation 4 |  |
| `emu-vita3k` | Vita3K | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | aucun plugin : reporté (P6-28, [mire-addons#69](https://github.com/jezoock/mire-addons/pull/69)), Vita3K lance un jeu par son TITLEID et non par un fichier (voir les « Pistes » du BACKLOG) |  |
| `emu-xemu` | xemu | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.xemu` (mire-addons, P6-29, [mire-addons#71](https://github.com/jezoock/mire-addons/pull/71)) ; ajoute la console Xbox |  |
| `emu-xenia` | Xenia | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.xenia` (mire-addons, P6-29, [mire-addons#71](https://github.com/jezoock/mire-addons/pull/71)) (version Canary) ; ajoute la console Xbox 360 |  |
| `emu-switch` | Émulateur Switch | À installer | App (programme) | Internet, Fichiers, Lance des programmes ⚠ | plugin `mire.emulator.eden` (mire-addons, P6-29, [mire-addons#71](https://github.com/jezoock/mire-addons/pull/71)) : Eden, l'émulateur retenu ; ajoute la console Switch | pas grave, on propose les plus populaires. Ca reste à l'utilisateur de choisir de se mettre hors la loi en mettant les clefs et le firmware. Nous on ne fournit que l'émulateur |
| `emu-consoles-ra` | Consoles de RetroArch | À installer | Pack de données | Données seules | plugin `mire.emulator.retroarch` (P5-19a : consoles et cœurs dans ses données) |  |
| `emu-bios` | Rappels des BIOS | Avec chaque émulateur | Pack de données | Données seules, Fichiers | dossier et rappel dans les données de chaque émulateur (plugins `mire.emulator.*`, P5-19a et P5-19b) ; lecture des dossiers : src/main/store/bios.ts (cœur) | oui avec chaque émulateur — Les rappels de BIOS font partie du plugin de chaque émulateur. |

## Lecture et programmes externes

Ce qui lit les fichiers finaux ou les confie à un autre programme.

| ID | Élément | Décision | Nature | Accès | Code actuel | Note du tri |
| --- | --- | --- | --- | --- | --- | --- |
| `lec-video` | Lecteur vidéo intégré | Cœur | Lecteur | Fichiers | src/renderer/players/video.ts |  |
| `lec-audio` | Lecteur de musique | Cœur | Lecteur | Fichiers | src/renderer/players/audio.ts |  |
| `lec-images` | Visionneuse d'images | Cœur | Lecteur | Fichiers | src/renderer/players/images.ts |  |
| `lec-reprise` | Reprendre et volume | Cœur | Socle | Fichiers | src/main/usage/, src/renderer/players/volume.ts |  |
| `lec-externes` | Lecteurs externes mpv et VLC | Plugin inclus | App (programme) | Lance des programmes ⚠ | plugin `mire.players.external` (mire-addons ; copie incluse dans `plugins/`) ; lancement par le cœur (src/main/platform/players.ts, lecteur src/main/plugins/apps.ts) |  |
| `lec-perso` | Lecteur externe choisi à la main | Cœur | Fonction | Lance des programmes ⚠ | src/main/platform/players.ts |  |
| `lec-navigateur` | Navigateur du système | Cœur | Socle | Lance des programmes ⚠ | src/main/platform/players.ts |  |
| `lec-lanceur` | Lanceur de programmes | Cœur | Socle | Lance des programmes ⚠ | src/main/platform/launcher.ts |  |

## Pages, tags et regroupements

Remplace les sections fixes (Vidéos, Musique, Jeux…) : chaque élément porte des tags, et une page affiche ce qui porte les tags choisis.

| ID | Élément | Décision | Nature | Accès | Code actuel | Note du tri |
| --- | --- | --- | --- | --- | --- | --- |
| `tag-moteur` | Moteur de tags | Cœur | Socle | Fichiers | src/main/catalog/tags/ (engine.ts, registry.ts, tag-index.ts) |  |
| `tag-fichier` | Tags selon le type de fichier | Cœur | Socle | Données seules | src/main/catalog/tags/file-rules.ts, packages/shared/src/media-formats.ts (KIND, EXT) |  |
| `tag-source` | Tags selon la source | Cœur | Socle | Données seules | tags déclarés par chaque source : src/main/catalog/sync.ts (sources tirées de la configuration), src/main/plugins/bridges.ts (sources des plugins) |  |
| `tag-manuel` | Tags ajoutés à la main | Cœur | Fonction | Fichiers | src/main/catalog/overrides.ts |  |
| `tag-admin` | Administration des tags | Cœur | Fonction | Données seules | src/renderer/settings/tags.ts, tag-editor.ts ; src/main/catalog/tags/registry.ts |  |
| `pages-moteur` | Pages | Cœur | Socle | Données seules | src/main/catalog/pages/ (processus principal), src/renderer/pages/ (vue de page) |  |
| `grp-auto` | Regroupements automatiques | Cœur | Fonction | Données seules | src/main/catalog/pages/compute.ts, src/main/catalog/groups.ts |  |
| `grp-manuel` | Regroupements à la main | Cœur | Fonction | Fichiers | src/main/catalog/lists/ |  |
| `tagauto-series` | Tags auto : séries | Plugin inclus | Tags automatiques | Données seules | plugin `mire.tags.series` (mire-addons ; copie incluse dans `plugins/`) |  |
| `tagauto-films` | Tags auto : films | Plugin inclus | Tags automatiques | Données seules | plugin `mire.tags.movies` (mire-addons ; copie incluse dans `plugins/`) |  |
| `tagauto-musique` | Tags auto : musique | Plugin inclus | Tags automatiques | Fichiers | plugin `mire.tags.music` (mire-addons ; copie incluse dans `plugins/`) |  |
| `tagauto-consoles` | Tags auto : consoles | Plugin inclus | Tags automatiques | Données seules | plugin `mire.tags.consoles` (mire-addons ; copie incluse dans `plugins/`) |  |
| `tagauto-images` | Tags auto : photos | Plugin inclus | Tags automatiques | Fichiers | plugin `mire.tags.photos` (mire-addons ; copie incluse dans `plugins/`) |  |
| `tagauto-genres` | Tags auto : genres et années | Plugin inclus | Tags automatiques | Internet | src/main/scrape/ ; rien à extraire (P5-09) : l’année tirée du nom est dans `mire.tags.movies`, les genres et années en ligne viennent des plugins d’infos en ligne (P5-15, P5-16) | Pas de tag automatique : un `Tagger` est sans réseau et ne voit pas les fiches |
| `page-films` | Page Films | Plugin inclus | Page prête à l'emploi | Données seules | plugin `mire.page.movies` (mire-addons ; copie incluse dans `plugins/`) |  |
| `page-series` | Page Séries | Plugin inclus | Page prête à l'emploi | Données seules | plugin `mire.page.series` (mire-addons ; copie incluse dans `plugins/`) |  |
| `page-musique` | Page Musique | Plugin inclus | Page prête à l'emploi | Données seules | plugin `mire.page.music` (mire-addons ; copie incluse dans `plugins/`) |  |
| `page-images` | Page Images | Plugin inclus | Page prête à l'emploi | Données seules | plugin `mire.page.images` (mire-addons ; copie incluse dans `plugins/`) |  |
| `page-streaming` | Page Streaming | Plugin inclus | Page prête à l'emploi | Données seules | plugin `mire.page.streaming` (mire-addons ; copie incluse dans `plugins/`) |  |
| `page-tv` | Page Télévision | Plugin inclus | Page prête à l'emploi | Données seules | plugin `mire.page.tv` (mire-addons ; copie incluse dans `plugins/`) |  |
| `page-jeux` | Page Jeux | Plugin inclus | Page prête à l'emploi | Données seules | plugin `mire.page.games` (mire-addons ; copie incluse dans `plugins/`) |  |
| `ecran-accueil` | Accueil | Cœur | Écran | Données seules | src/renderer/home/ |  |
| `ecran-recherche` | Recherche globale | Cœur | Écran | Internet | src/renderer/search/, src/main/catalog/search/ |  |
| `ecran-centre` | Centre (téléchargements, dépôts, plugins) | Cœur | Écran | Internet | src/renderer/centre/ |  |
| `ecran-reglages` | Réglages | Cœur | Écran | Fichiers | src/renderer/settings/, packages/shared/src/settings/ |  |
| `ecran-menu` | Menu et coquille | Cœur | Socle | Données seules | src/renderer/shell/, packages/ui (`mire-app`) |  |

## Explorateur et thèmes

L'explorateur montre tout, en colonnes, sans habillage : il marche toujours. Les thèmes en sont des versions plus visuelles.

| ID | Élément | Décision | Nature | Accès | Code actuel | Note du tri |
| --- | --- | --- | --- | --- | --- | --- |
| `explo-ecran` | Explorateur | Cœur | Écran | Données seules | src/renderer/explorer/ |  |
| `explo-apercu` | Panneau d'aperçu | Cœur | Fonction | Données seules | src/renderer/explorer/ (aperçu, model.ts) |  |
| `explo-gestion` | Gérer ses fichiers | Cœur | Fonction | Fichiers, Supprime des fichiers ⚠ | src/main/files/ (politique d'accès), src/renderer/explorer/files.ts |  |
| `explo-lot` | Actions sur une sélection | Cœur | Fonction | Fichiers | src/renderer/explorer/ (sélection et barre d'actions) |  |
| `explo-secours` | Mode secours | Cœur | Socle | Données seules | src/renderer/rescue/, src/main/app/rescue.ts |  |
| `explo-sobre` | Affichage fixe de l'explorateur | Cœur | Socle | Données seules | src/renderer/explorer/ (habillage du cœur, palettes seulement) | on peut ajuster les couleurs uniquement, pas de trucs visuels spéciaux |
| `theme-moteur` | Moteur de thèmes | Cœur | Socle | Données seules | src/renderer/themes/engine.ts, src/main/plugins/themes.ts |  |
| `theme-donnees` | Thèmes sans code | Cœur | Fonction | Données seules | packages/shared/src/theme.ts (format, validation) ; thème intégré Papier (src/renderer/themes/papier/) |  |
| `theme-code` | Thèmes avec leur propre code | Cœur | Fonction | Dessine l'interface ⚠ | src/renderer/themes/code/, src/main/plugins/code-themes.ts, theme-protocol.ts (`mire-theme://`) ; API : packages/plugin-sdk/src/theme-api.ts, theme-client.ts | tu peux m'expliquer plus en détail — Tranchée : oui, avec une API large (D-23). |
| `theme-mire` | Thème Mire | Plugin inclus | Thème | Données seules | plugin `mire.theme.mire` (mire-addons ; copie incluse dans `plugins/`) |  |
| `theme-affiches` | Thème Mur d'affiches | À installer | Thème | Données seules | plugin `mire.theme.affiches` (mire-addons, P6-30, [mire-addons#65](https://github.com/jezoock/mire-addons/pull/65)) |  |
| `theme-salon` | Thème Salon | À installer | Thème | Données seules | plugin `mire.theme.salon` (mire-addons, P6-30, [mire-addons#65](https://github.com/jezoock/mire-addons/pull/65)) |  |
| `theme-compact` | Thème Liste compacte | À installer | Thème | Données seules | plugin `mire.theme.compact` (mire-addons, P6-30, [mire-addons#65](https://github.com/jezoock/mire-addons/pull/65)) |  |

## Couleurs, langues et manettes

Des données seules, sans code. Les anciens thèmes deviennent des palettes de couleurs, que les thèmes peuvent reprendre.

| ID | Élément | Décision | Nature | Accès | Code actuel | Note du tri |
| --- | --- | --- | --- | --- | --- | --- |
| `th-ecran` | Palette Écran éteint | Cœur | Palette de couleurs | Données seules | src/renderer/palettes/ecran/ |  |
| `th-jour` | Palette Plein jour | À installer | Palette de couleurs | Données seules | plugin `mire.palette.jour` (mire-addons) |  |
| `th-minuit` | Palette Minuit | À installer | Palette de couleurs | Données seules | plugin `mire.palette.minuit` (mire-addons) |  |
| `th-velours` | Palette Velours | À installer | Palette de couleurs | Données seules | plugin `mire.palette.velours` (mire-addons) |  |
| `th-contraste` | Palette Contraste élevé | Cœur | Palette de couleurs | Données seules | src/renderer/palettes/contraste/ |  |
| `lang-fr` | Français | À installer | Langue | Données seules | plugin `mire.lang.fr` (P5-08), produit de packages/shared/src/i18n/locales/fr.json par `npm run lang:pack` (plugins/mire.lang.fr/) ; installé au premier lancement (src/main/plugins/language-install.ts) |  |
| `lang-en` | Anglais | Cœur | Langue | Données seules | packages/shared/src/i18n/locales/en.json |  |
| `lang-packs` | Autres langues | À installer | Langue | Données seules | à créer ; contribution `languages` et outils `mire-plugin i18n` (P5-08) |  |
| `pad-xbox` | Manettes Xbox | Plugin inclus | Manette | Données seules | plugin `mire.gamepad.xbox` (mire-addons ; copie incluse dans `plugins/`) |  |
| `pad-ps` | Manettes PlayStation | Plugin inclus | Manette | Données seules | plugin `mire.gamepad.playstation` (mire-addons ; copie incluse dans `plugins/`) |  |
| `pad-nintendo` | Manettes Nintendo | Plugin inclus | Manette | Données seules | plugin `mire.gamepad.nintendo` (mire-addons ; copie incluse dans `plugins/`) |  |
| `police` | Police Archivo | Cœur | Socle | Données seules | src/renderer/fonts/ |  |

## Socle de l'application

Ce que je propose de garder hors plugins : sécurité, données, et la mécanique des plugins elle-même.

| ID | Élément | Décision | Nature | Accès | Code actuel | Note du tri |
| --- | --- | --- | --- | --- | --- | --- |
| `s-fenetre` | Fenêtre principale et ses protections | Cœur | Socle | Données seules | src/main/window/main-window.ts |  |
| `s-acces` | Politique d'accès et media:// | Cœur | Socle | Fichiers | src/main/security/, media-protocol/ |  |
| `s-config` | Configuration | Cœur | Socle | Fichiers | src/main/config/ |  |
| `s-stockage` | Dossier de données | Cœur | Socle | Fichiers | src/main/storage/ |  |
| `s-ipc` | Contrat entre l'interface et le processus principal | Cœur | Socle | Données seules | packages/shared/src/ipc.ts |  |
| `s-http` | Client HTTP | Cœur | Socle | Internet | src/main/net/http.ts |  |
| `s-i18n` | Moteur de traduction | Cœur | Socle | Données seules | src/main/i18n/, packages/shared/src/i18n/ |  |
| `s-nav` | Navigation clavier, télécommande et manette | Cœur | Socle | Données seules | src/renderer/nav/ |  |
| `s-cycle` | Cycle de vie | Cœur | Socle | Données seules | src/main/app/lifecycle.ts |  |
| `s-hote` | Hôte de plugins | Cœur | Socle | Lance des programmes ⚠ | src/main/plugins/ (service.ts, host/, host-pool.ts, in-process.ts, permissions.ts) |  |
| `s-depots` | Gestion des dépôts | Cœur | Socle | Internet | src/main/repos/ (client.ts, installer.ts, repositories.ts) |  |
| `s-signature` | Signatures et confiance | Cœur | Socle | Données seules | src/main/repos/index-file.ts (signature ed25519), official.ts (clé officielle), trust.ts |  |
| `s-dependances` | Dépendances entre plugins | Cœur | Socle | Données seules | src/main/plugins/dependencies.ts |  |
