# Phase 5 — Extraction en plugins

But : tout ce que `docs/plan/inventaire-plugins.md` classe « Plugin inclus » ou « À installer » quitte le cœur pour
devenir un plugin publié dans `jezoock/mire-addons`. À la fin, le cœur ne contient plus que les éléments classés
« Cœur » (D-14).

Prérequis : phase 3 terminée (point **G4**) ; pour chaque tâche, les tâches de la phase 2 ou 4 citées dans
« Dépend de ».

Règles communes à chaque extraction :

- le code ou les données quittent `src/main/`, `src/renderer/` ou `packages/shared` et deviennent un plugin de
  `mire-addons` (un dossier, un manifeste, ses tests, ses textes en français et en anglais) ;
- le niveau du plugin (données seules, code limité, code sensible) est le plus bas possible ; la PR le justifie ;
- un **plugin inclus** est ajouté à `resources/plugins/` (P3-05) ; un plugin **à installer** est seulement publié ;
- **continuité** : la tâche ajoute sa règle à P5-01, pour qu'une installation existante active ou installe le
  plugin et retrouve ses réglages ; aucune fonctionnalité perdue sans le dire à l'utilisateur ;
- les tests qui couvraient le code déplacé partent avec lui ; le cœur garde des tests avec un plugin factice ;
- l'inventaire est mis à jour (colonne « Code actuel » : le plugin) ;
- une PR dans `mire-addons` et une PR dans Mire si le cœur change ; le titre des deux commence par l'identifiant.

À la fin de la phase, point d'étape **G7** : bilan du cœur (P5-21).

---

## P5-01 — Continuité pour les installations existantes

- **Dépend de** : P3-07, P2-11 · **Taille** : M
- **Objectif** : une installation existante retrouve tout, même quand ses fonctions deviennent des plugins.
- **À faire** : table de règles « ce que contient la configuration → plugins à activer ou installer, réglages à
  déplacer sous `plugins.<id>` » (migration de configuration v10) ; plugins inclus activés tout de suite, plugins à
  installer mis en attente et installés dès que la connexion le permet ; récapitulatif à l'utilisateur (installé,
  en attente, impossible) ; chaque tâche de la phase ajoute sa règle et son test.
- **Critères d'acceptation** : tests avec `test/fixtures/config-v*.json` ; installation hors ligne puis en ligne.
- **Fait** : table `CONTINUITY_RULES` (`src/main/config/migrations/continuity.ts`, migration v10) et service de
  continuité (`src/main/plugins/continuity.ts`). **Ajouter sa règle (chaque tâche P5-xx)** : une entrée dans la table
  (`id` = la tâche, `plugin` du dépôt officiel, `mode` `bundled` ou `install`, `applies(config)`, `settings` à déplacer
  sous `plugins.<id>`), suivant le mode d'emploi en tête du fichier, et son test dans `test/config/continuity.test.ts`.

---

## P5-05 — Services de streaming

- **Dépend de** : P5-01 · **Taille** : M · 🧑
- **À faire** : un plugin de données par service (`webApps`) pour les 13 services du catalogue actuel
  (`src/main/config/catalogs/web.ts`) : adresse, couleur, recherche, alias pour « Où regarder », lecture en fond,
  catégorie ; JustStream et Voir-Anime sortent du catalogue intégré et ne sont pas publiés (D-21) : un utilisateur
  qui les avait configurés les garde comme sites ajoutés à la main, avec un message.
- **Critères d'acceptation** : 🧑 Netflix et Spotify ouverts depuis un plugin installé, lecture protégée comprise.

---

## P5-06 — Télévision

- **Dépend de** : P5-01, P3-05 · **Taille** : M · 🧑
- **À faire** : deux plugins qui servent de dépendances, « télévision par liste M3U » et « télévision par portail
  web » (`TvProvider`) ; un pack de données par box (Freebox et Orange avec la liste M3U ; SFR, B.tv et Molotov avec
  le portail web), chacun avec sa dépendance (D-19) ; retrait de la détection automatique de la box
  (`src/main/tv/detect.ts`) ; la box d'une installation existante est reprise par P5-01.
- **Critères d'acceptation** : installer le pack Freebox installe la liste M3U ; 🧑 chaînes d'une box réelle.
- **Découpage** (accepté par la session de pilotage, 02/12/2026) :
  - **P5-06a — Liste M3U, Freebox, Orange** (fait, PR #138) : plugin à installer `mire.tv.m3u` (`code` + `folders`) et
    packs `data` `mire.tv.freebox`, `mire.tv.orange` (dépendance `mire.tv.m3u`). Socle : packs `kind: "tvService"` des
    plugins inclus ou du dépôt officiel seulement, lus et validés (`src/main/plugins/tv-services.ts` : nom en texte brut,
    type `playlist` ou `web`, `https:` seulement, `http:` pour une liste déclarée sur le réseau de la box,
    `localNetwork: true`, qui n'accorde que l'adresse de ce service) et synchronisés dans `tv.services` comme les
    services de streaming (pack absent : service masqué ; adresse changée par l'utilisateur gardée ; premier pack
    installé = service choisi). Le service choisi (une liste) est proposé aux sources des plugins comme emplacement de
    type `tv` (SDK : `SourceMediaKind` `tv`, `SourceLocation.tv`), son adresse accordée par l'accord de P5-12 ; le pont
    garde les clés `tv:<service>|…` et accepte pour lui des flux `rtsp:`, `rtp:`, `udp:` sur l'hôte de l'adresse
    accordée, sans identifiants (lecteur externe, comme avant). `tvChannels` et `tvWatch` relisent le catalogue. Option
    `maxBytes` du contexte (8 Mio par défaut, 64 Mio au plus, décision de l'utilisateur du 02/12/2026). Détection de la
    box retirée (`tvDetect`, `tv-detected`, bouton des Réglages). Continuité : `P5-06-m3u`, `P5-06-freebox`,
    `P5-06-orange`, d'après le service choisi.
  - **P5-06b — Portail web, SFR, B.tv, Molotov** (fait) : plugin à installer `mire.tv.web` (`code`, aucune permission :
    il rend l'élément du portail, `open: { kind: 'site', site: 'tv:<service>' }`, et Mire ouvre lui-même la vue web
    d'après sa configuration), packs `data` `mire.tv.sfr`, `mire.tv.btv` (service `bouygues`, l'identifiant d'avant) et
    `mire.tv.molotov` (dépendance `mire.tv.web`). Socle : le service choisi est proposé aux sources aussi quand c'est un
    portail (`tv.portal`, adresse `https:` seulement) ; le pont garde la clé `tv:<service>|<adresse>` du portail et ne
    laisse un site désigner `tv:<service>` que pour le service analysé. `DEFAULT_TV` et la source `tv-web` du cœur sont
    retirés (les éléments des anciennes sources `tv-m3u` et `tv-web` quittent le catalogue) ; une nouvelle installation
    n'a plus aucun service d'office. Sans plugin qui le lit, un portail choisi donne le message d'installation du pack.
    Continuité : `P5-06-web`, `P5-06-sfr`, `P5-06-bouygues`, `P5-06-molotov`, d'après le service choisi.

---

## P5-08 — Langue française et packs de langue

- **Dépend de** : P5-01, P4-26 · **Taille** : M
- **Objectif** : l'anglais au cœur, le français et les autres langues en packs (D-20).
- **À faire**
  - contribution `languages` : catalogue au format de P1-28 et métadonnées (code BCP 47, nom dans la langue,
    version de Mire visée, couverture) ; langue de repli : l'anglais ;
  - le catalogue français reste dans `packages/shared/src/i18n/locales/fr.json` (règle D-11 inchangée) ; la
    publication de Mire produit le pack et le publie dans le dépôt officiel ;
  - au premier lancement, installation d'office du pack de la langue du système ; sans connexion, démarrage en
    anglais puis installation dès que possible ;
  - outils du SDK : `mire-plugin i18n init <code>` (pack vide tiré du catalogue anglais) et
    `mire-plugin i18n check` (couverture, variables) ; la CI de `mire-addons` valide chaque pack.
- **Critères d'acceptation** : un système en français démarre en français après installation du pack ; désinstaller
  le pack ramène à l'anglais ; un pack incomplet affiche en anglais les textes manquants.
- **Découpage** (proposé par la PR #131, 01/12/2026) :
  - **P5-08a — Contribution, lecture, repli, outils, pack** (fait) : contribution `languages` (niveau `data` seulement,
    catalogue JSON, identifiant = code BCP 47 en minuscules) lue par le SDK et le cœur avec les mêmes règles
    (`packages/plugin-sdk/src/languages.ts`) : métadonnées vérifiées, textes retenus seulement si la clé existe en
    anglais avec la même forme et les mêmes variables, jamais de balise ni de caractère de contrôle. Le service de
    langue ajoute les langues des packs actifs à celles du cœur (une langue du cœur n'est pas remplacée), repli anglais
    clé par clé, retour à l'anglais quand le pack part. Outils `mire-plugin i18n init <code>` et `i18n check` (référence :
    `reference/en.json` de l'archive du SDK). `npm run lang:pack` produit `plugins/mire.lang.fr/` à partir de `fr.json`
    (non inclus dans l'installateur) ; un test vérifie qu'ils ne divergent pas. Le français reste au cœur.
  - **P5-08b — Installation au premier lancement** (fait, voir `docs/i18n.md`) : si la langue du système n'est pas disponible et qu'un pack officiel
    existe (`mire.lang.<code>` dans l'index du dépôt officiel), installation d'office depuis le dépôt officiel seulement,
    par le chemin d'installation existant (signature vérifiée), sans bloquer le démarrage ; sans connexion, démarrage
    en anglais et nouvel essai au lancement suivant (pas de nouvelle méthode IPC nécessaire). Décisions de la session
    de pilotage : langue des réglages si elle a été choisie, puis première langue du système ; code exact puis langue
    de base ; seuls les `mire.lang.*` de niveau `data` ; un essai par lancement, échec silencieux (journal) ; un pack
    désinstallé ou désactivé par l'utilisateur n'est jamais réinstallé d'office (`userData/plugins/language-install.json`).
  - **P5-08c — Retrait du français du cœur** (fait, voir `docs/i18n.md`) : `BUILTIN_CATALOGS` réduit à l'anglais, `REFERENCE_LANGUAGE`
    et repli (`DEFAULT_FALLBACK`) à `en`, traducteur par défaut du processus principal en anglais
    (`src/main/i18n/current.ts`) ; `npm run i18n:check` continue d'exiger `fr.json` (comparé à l'anglais) ; règle de
    continuité (P5-01) qui installe `mire.lang.fr` pour une installation existante en français (migration v7 : `ui.language`
    = `fr`) ; textes propres des plugins lus aussi pour les langues des packs (aujourd'hui : langues du cœur seulement) ;
    tests et test de fumée qui supposent le français par défaut (le test de fumée installe alors le pack dans son dossier
    de données ou passe en anglais, captures à refaire).

---

## P5-18 — Torrents

- **Dépend de** : P5-01 · **Taille** : L · 🧑
- **À faire** : le moteur WebTorrent (`Downloader`) devient un plugin de code sensible ; `parse-torrent`, le dossier
  `vendor/` et la section `overrides` de `package.json` quittent l'application pour le plugin (lire la section
  correspondante du README avant d'y toucher) ; les liens magnet et les `.torrent` sont proposés au plugin s'il est
  installé, sinon le Centre propose de l'installer.
- **Critères d'acceptation** : 🧑 téléchargement réel d'un torrent légal ; l'application se construit sans
  `vendor/`.
- **Fait** (PR #143) : plugin à installer `mire.torrents` (`privileged`, sans permission : sockets TCP et UDP, DHT ;
  WebTorrent 3.0.21 et parse-torrent 11.0.24 intégrés par esbuild ; les remplacements de `vendor/` deviennent des
  alias de construction vers `src/shims/` du plugin, et la construction échoue si un paquet remplacé entre dans la
  sortie ; signalement `npm audit` de `ip` (GHSA-2p57-rm9w-gvfp) attendu dans mire-addons, sans effet sur le code
  livré). Socle générique : contribution `downloaders` revue (manifeste : `schemes`, `fileTypes` ; SDK :
  `DownloadProvider`, `DownloadProviderHost`, `DownloadJob`), relais `src/main/downloads/providers.ts` (chemins
  désignés par le cœur, `.torrent` donné par son contenu, fichiers de fin vérifiés dans le dossier, données de reprise
  gardées par le cœur), branchement à chaud. Le cœur garde la file, l'affichage, HTTP et le logiciel de torrent du
  système ; sans plugin, un lien magnet ou un `.torrent` propose de l'installer depuis le Centre. `webtorrent`,
  `vendor/` et `overrides` (avec les entrées `@ghostery/*` et `tldts-experimental` restées après P5-17b) quittent
  l'application. Le partage après téléchargement devient le réglage `seed` du plugin. Continuité `P5-18-torrents`
  (client intégré choisi, ou partage activé ; les fiches torrent d'avant sont reprises par le plugin).

---

## P5-19 — Émulateurs existants

- **Dépend de** : P5-01, P4-17 · **Taille** : L · 🧑
- **À faire** : un plugin par émulateur du catalogue actuel (`src/main/store/catalog/emulators.ts`) : RetroArch
  (avec le choix de ses consoles, `emu-consoles-ra`), DuckStation, PCSX2, PPSSPP, Dolphin, melonDS, Azahar, Cemu ;
  chacun décrit installation, exécutable, arguments par console, consoles gérées et **rappels de BIOS** (D-21 : Mire
  ne fournit jamais de BIOS, de firmware ni de clés) ; les installateurs génériques restent au cœur ; un émulateur
  déjà installé est reconnu et son plugin installé par P5-01.
- **Critères d'acceptation** : 🧑 installation réelle de deux émulateurs depuis le Centre et lancement d'un jeu
  libre avec chacun.
- **Découpage** (décision de la session de pilotage, 25/11/2026) :
  - **P5-19a — Socle, RetroArch, DuckStation** (fait) : le cœur lit les contributions `apps` de genre `emulator`
    (`src/main/store/catalog/read.ts`, `src/main/plugins/emulators.ts`) des seuls plugins inclus ou du dépôt officiel :
    site, source (dernière version d'un dépôt GitHub et nom du fichier, lien d'une page de téléchargement, ou
    installateur RetroArch du cœur), programme, arguments (`{rom}` seulement), consoles, dossier des BIOS ; noms de
    fichiers et de liens en motifs simples (`*`, `?`), jamais en expression régulière. Le cœur garde les
    installateurs, la ligne de commande et la lecture des BIOS. Plugins à installer `mire.emulator.retroarch` (avec
    ses consoles, `emu-consoles-ra`) et `mire.emulator.duckstation`, de niveau `data`. Une console installée garde son
    programme et ses arguments dans la configuration et se lance sans le plugin. Continuité : `P5-19-retroarch`,
    `P5-19-duckstation` (mode `install`, si une console a été installée avec l'émulateur).
  - **P5-19b — PCSX2, PPSSPP, Dolphin, melonDS, Azahar, Cemu** (fait) : même modèle, sans changement du socle ni
    du SDK. Six plugins à installer de niveau `data` (`mire.emulator.pcsx2`, `.ppsspp`, `.dolphin`, `.melonds`,
    `.azahar`, `.cemu`) : données reprises telles quelles de l'ancien `BUILTIN_EMULATOR_DATA`, textes des anciens
    `store.emulators.<id>` et `store.bios.<id>`. Le cœur n'a plus aucun émulateur : `src/main/store/catalog/emulators.ts`
    et ces textes sont retirés ; sans plugin d'émulateur, la boutique n'en propose aucun. Continuité : une règle par
    émulateur (`P5-19-pcsx2`… `P5-19-cemu`, mode `install`).

---

## Les autres extractions

| Tâche | Plugin(s) | Éléments de l'inventaire | Décision | Dépend de | Taille | 🧑 |
| --- | --- | --- | --- | --- | --- | --- |
| P5-02 | Palettes Plein jour, Minuit, Velours | `th-jour`, `th-minuit`, `th-velours` | à installer | P5-01, P4-02 | S | |
| P5-03 | Pages prêtes à l'emploi | `page-films` à `page-jeux` | inclus | P5-01, P2-07 | S | |
| P5-04 | Profils de manettes Xbox, PlayStation, Nintendo | `pad-xbox`, `pad-ps`, `pad-nintendo` | inclus | P5-01, P4-03 | S | |
| P5-07 | Sites de jeux légaux, jeux libres | `jeux-sites`, `jeux-libres` | à installer | P5-01 | S | |
| P5-09 | Tags automatiques : séries, films, musique, consoles, photos, genres et années | `tagauto-*` | inclus | P5-01, P2-05, P2-06 | M | |
| P5-10 | Thème Mire | `theme-mire` | inclus | P4-11, P4-24a2 | S | |
| P5-11a | Socle des sources de fichiers (voir plus bas) | — | cœur | P5-01, P3-04 | M | |
| P5-11b | Sous-titres | `src-subs` | inclus | P5-11a | S | |
| P5-11c | Dossier local | `src-local` | inclus | P5-11a | M | |
| P5-11d | Partage réseau | `src-smb` | inclus | P5-11a, P5-11c | S | 🧑 |
| P5-12 | Serveur web, liste M3U | `src-http`, `src-m3u` | à installer | P5-11a | M | |
| P5-13a | Jeux PC : dossiers de jeux (voir plus bas) | `jeux-pc` | inclus | P5-01, P5-11a | M | 🧑 |
| P5-13b | Jeux PC : jeu ajouté à la main (voir plus bas) | `jeux-pc-manuel` | cœur | P5-13a | M | 🧑 |
| P5-14a | Jeux de console : dossiers d'une console (voir plus bas) | `jeux-roms` | inclus | P5-01, P5-11a | M | |
| P5-14b | Jeux de console : sources en ligne (voir plus bas) | `jeux-roms` | inclus | P5-14a, P5-12 | S | |
| P5-14c | Marque-pages de jeux (voir plus bas) | `jeux-marque` | cœur | P5-14a, P5-18 | S | |
| P5-15 | Infos en ligne TMDB et « Où regarder » | `info-tmdb`, `info-ouregarder` | à installer | P5-01, P2-06 | M | |
| P5-16 | Infos en ligne MusicBrainz, libretro, Steam | `info-mb`, `info-libretro`, `info-steam` | à installer | P5-01, P2-06 | M | |
| P5-17 | Bloqueur de publicités, connexion Google (voir plus bas) | `web-adblock`, `web-google` | à installer | P5-01 | M | 🧑 |
| P5-20 | Lecteurs externes mpv et VLC | `lec-externes` | inclus | P5-01 | S | |
| P5-21 | Bilan du cœur | — | — | P5-02 à P5-20 | S | |
| P5-22 | Retrait des anciennes sources de la bibliothèque | — | — | P5-21 | S | |

- **P5-10** (fait) : plugin inclus `mire.theme.mire`, niveau `data`, aucune permission (son `theme.json`, repris tel
  quel de `src/renderer/themes/mire/`, ne contient que des données). Socle (décision de la session de pilotage) : le
  cœur lit la contribution `themes` des plugins actifs comme `palettes` (`src/main/plugins/themes.ts`, `validateTheme`,
  thème invalide ignoré avec une entrée de journal) et la transmet par le même canal (`palettesList`, champ `themes`) ;
  aucune nouvelle méthode IPC, SDK inchangé. Papier ne se remplace pas ; `mire` ne vient que de `mire.theme.mire`. Les
  fichiers d'un thème de plugin (polices, images, sons) ne sont pas encore servis : champs retirés, avec un journal.
  L'interface garde un repli minimal du thème Mire (plugin désactivé ou invalide), sans mode secours. Continuité :
  `P5-10` (mode `bundled`, toute installation).
- **P5-12** (fait) : plugins à installer `mire.source.http` (pages d'index d'un serveur web) et `mire.source.m3u`
  (liste M3U en ligne, ou de cet ordinateur), niveau `code`, sans hôte ni réseau local (`folders` pour une liste
  locale). Socle (décision de la session de pilotage) : une adresse de `library.sources` prise par un plugin inclus ou
  officiel lui est accordée tant qu'elle reste configurée (`assignedUrls`, contexte `http`, `urlGranted`) : origine
  exacte (schéma, hôte, port), chemin de départ ou en dessous, réseau local et adresse IP permis pour elle seule,
  redirection suivie seulement vers une adresse accordée ou un hôte du manifeste ; ni identifiants dans l'adresse, ni
  séparateur encodé. Un emplacement qui désigne un fichier (liste locale) accorde aussi son dossier. Clés gardées :
  `remote:<adresse>` (fichier sous l'adresse de l'emplacement) et `m3u:<liste>|<flux>` (liste analysée). Le cœur ne
  lit plus aucun emplacement (`DEFAULT_PROVIDERS` vide) ; un emplacement qu'aucun plugin actif ne lit le dit dans son
  état (`note`, sans erreur) ; `crawlHttp` est resté au cœur (`net/crawl.ts`) jusqu'à P5-14b, qui l'a retiré en
  reprenant le même accord. `mire.source.local` 1.0.2 laisse les listes `.m3u` à `mire.source.m3u`.
  Emplacement injoignable (décision de la session de pilotage : pas de changement du SDK, le cœur respecte le contrat
  de `scan`) : l'exception levée par la source à l'analyse d'un emplacement ne désactive plus le plugin
  (`keepOnPluginError` ; délai dépassé, hôte disparu ou réponse trop grosse restent des pannes), le catalogue garde
  l'analyse précédente et l'état de la source montre « Emplacement inaccessible : <message du plugin> » (texte brut,
  500 caractères) jusqu'à la prochaine analyse réussie ; vaut aussi pour `mire.source.local` et `mire.source.network`.
- **P5-13** (découpée, décision de la session de pilotage, 24/11/2026) :
  - **P5-13a — Dossiers de jeux** (fait) : plugin inclus `mire.games.pc` (`privileged`, `folders` + `launch` : le pont
    des sources n'accepte un élément « programme » que de ce niveau). Socle : chaque dossier de `config.gameSources`
    est proposé aux sources des plugins avec le type `game` (`SourceMediaKind`), sous l'instance `game:<chemin>` ;
    mêmes règles que P5-11a. Les clés des jeux ne changent pas (`pc:<chemin>`). Le cœur lance un programme par la clé
    de son élément (`gameLaunch`) : jeu ajouté à la main avec ses arguments, sinon seulement un programme d'un dossier
    de jeux (chemin écrit puis réel), sans les arguments du plugin.
  - **P5-13b — Jeu ajouté à la main** (faite, décision de l'utilisateur, 02/12/2026) : les jeux PC ajoutés à la main
    **restent dans le cœur** (`jeux-pc-manuel` reclassé « Cœur »). Raison : programme choisi par l'utilisateur, liste
    `config.games` éditée par les Réglages, aucun gain à l'isoler. Ni plugin, ni changement du SDK, ni règle de
    continuité. Le cœur lance ce jeu par la clé de son élément (`gameLaunch`), avec ses arguments (P5-13a).
- **P5-14** (découpée, décision de la session de pilotage, 24/11/2026) :
  - **P5-14a — Dossiers d'une console** (fait) : plugin inclus `mire.games.roms` (`code`, `folders` : il liste des
    fichiers, le cœur lance l'émulateur par la clé de l'élément, `gameLaunch`). Socle : chaque dossier local d'une
    console est proposé aux sources des plugins avec le type `rom` (`SourceMediaKind`) et sa console
    (`SourceLocation.console` : identifiant, système, extensions, dossier d'images, accordé lui aussi), sous l'instance
    `rom:<console>|<chemin>`. Un plugin `code` peut rendre un élément `game` d'une console connue, sur un fichier local
    de ses dossiers accordés (vérifié aussi sur le chemin réel) ; sa clé `rom:<console>|<chemin>` n'est gardée que si
    elle vaut celle de son `open`. Le pont vérifie aussi la permission `launch` d'un élément `program`.
  - **P5-14b — Sources en ligne d'une console** (fait) : `mire.games.roms` 1.1.0 (toujours `code` + `folders`, sans
    `hosts` ni `localNetwork`) lit les pages d'index par `ctx.http` et cache les disques cités par une liste `.m3u` en
    ligne. Socle : chaque adresse d'une console est proposée comme emplacement `rom` avec son `url` et sa console, sous
    l'instance `rom:<console>|<adresse>`, et accordée au plugin qui la prend par l'accord de P5-12 (`assignedUrls`,
    `urlGranted`) tant qu'elle reste configurée. Le pont n'accepte un `game` en ligne d'un plugin de code que pour la
    console de la source analysée et sous son adresse ; sa clé `rom:<console>|<adresse>` (celle du cœur avant) n'est
    gardée que si elle vaut celle de son `open`. Le cœur ne lit plus aucune source en ligne (`collect`, `listIn`,
    `net/crawl.ts` et le flux `jeux-roms` retirés) ; `listRoms` lit le catalogue et montre « Emplacement inaccessible :
    <message du plugin> » pour une source injoignable. Continuité : la règle `P5-14a` (plugin inclus) suffit, les clés
    ne changent pas. `romDownload` n'accepte plus qu'une adresse sous une source en ligne de la console (`urlGranted`),
    et pour un jeu sur disque, que les fichiers cités sous la même source.
  - **P5-14c — Marque-pages de jeux** (faite, décision de l'utilisateur, 08/12/2026) : les marque-pages de jeux
    **restent dans le cœur** (`jeux-marque` reclassé « Cœur »), comme les jeux ajoutés à la main (P5-13b). Raison : ils
    tiennent au gestionnaire de téléchargements (fiche en attente, fin commune `onFinished`), à la recherche d'infos du
    cœur (fiche reportée sur le jeu téléchargé) et à `config.gameBookmarks` édité par l'interface ; les isoler
    demanderait trois extensions du SDK (`ctx.downloads`, fin d'un téléchargement transmise aux plugins, action de
    l'interface vers un plugin) pour cette seule fonction. Ni plugin, ni changement du SDK, ni règle de continuité ;
    aucune fonctionnalité perdue.
  - **Jeux sur disque** (`jeux-disque`) : reclassés « Cœur » (formats lus par les téléchargements, la copie locale et
    le cache des jeux en ligne du cœur) ; le plugin des consoles garde sa copie de la lecture des listes `.m3u` et
    `.cue` pour cacher les disques cités.
- **P5-15** : la clé TMDB d'une installation existante devient le réglage `secret` du plugin.
- **P5-17** : les dépendances `@ghostery/*` quittent l'application ; 🧑 YouTube sans publicité. Décision de
  l'utilisateur (02/12/2026) : le bloqueur et la connexion Google sont des plugins officiels **à installer**, de niveau
  `privileged`. **Découpage** (PR #139) :
  - **P5-17a — Point d'extension, connexion Google** (fait) : les extensions des vues web (`webExtensions`) des plugins
    `privileged` inclus ou du dépôt officiel, avec la permission `webViews` (exigée par le SDK), passent par un relais
    du cœur (`src/main/web/plugin-extensions.ts`) : le plugin ne reçoit qu'`ExtensionSession` (adresse d'une vue web de
    Mire, identité d'origine du moteur), jamais la session d'Electron ni la fenêtre de Mire, ni préchargement à lui ;
    détails de requête copiés champ par champ ; réponses vérifiées (redirection `http:`, `https:` ou `data:`) ; plugin
    désactivé plus appelé, plugin installé ou réactivé branché aussitôt (sans redémarrage). Plugin à installer
    `mire.google-signin` ; continuité `P5-17-google` (toute installation existante).
  - **P5-17b — Bloqueur** (fait, PR #142) : plugin à installer `mire.adblock` (`privileged`, `webViews`, hôtes des
    listes ; dépendances `@ghostery/adblocker` 2.20.1 et ses compagnons, `tldts-experimental`, intégrées par esbuild) ;
    `@ghostery/*` quittent l'application. Masquage d'après la page (décision de l'utilisateur, 07/12/2026, option 1) :
    canal générique du préchargement des vues web du cœur (`web-preload.js` relève classes, identifiants et liens et
    les envoie par `mire:cosmetics` ; `src/main/web/cosmetics.ts` vérifie l'émetteur, le relevé et le débit, et insère
    le CSS rendu par le crochet `cosmetics` du SDK dans le cadre qui l'a demandé). Scriptlets par le crochet existant
    `beforePageScript` (décision de la session de pilotage), borné à 1 Mio. SDK (décisions de la session de pilotage) :
    `WebExtension.toggleSite` (bouclier de la barre du site, IPC `webToggleSite`) et `ctx.settings.set` (réglage
    déclaré du plugin lui-même, valeur vérifiée). Cœur, générique : compteur du bouclier et repli des éléments dont la
    requête est annulée (`collapse.ts`). Retirés (fonctions perdues, dites à l'utilisateur) : état des listes et bouton
    « Mettre à jour les listes » des Réglages ; listes ajoutées hors des hôtes déclarés. Le réglage « bloqueur »
    devient l'activation du plugin. Continuité : `P5-17-adblock` (bloqueur actif ; sites et listes → réglages).
- **P5-21** : le cœur ne contient plus que les éléments « Cœur » de l'inventaire (vérification dans la PR) ;
  `docs/architecture.md` reprend `docs/architecture-cible.md`, qui devient historique ; mesures (démarrage, mémoire)
  comparées à celles de la fin de la phase 4.
- **P5-22** (proposée par P5-21, acceptée le 08/12/2026) : retrait du mécanisme des anciens fournisseurs de la
  bibliothèque, que seuls les tests utilisaient depuis P5-12 (`SourceProvider`, `DEFAULT_PROVIDERS`, boucle des
  fournisseurs de `scanLibrary`, `onScanned`, `librarySource`, `librarySources()`, `fileElement`). Sans changement de
  comportement : `isLibrarySource` reste, pour retirer du catalogue les éléments des anciennes sources (`src-local`…).
  Les tests qui s'en servaient comme source factice passent par le plugin des dossiers branché comme dans Mire, ou par
  `pluginItems`.

---

## P5-11 — Dossier local, partage réseau, sous-titres (découpée)

L'extraction demandait d'abord des changements du socle des plugins de code ; elle est découpée en quatre tâches
(décision de la session de pilotage, 23/11/2026).

- **P5-11a — Socle des sources de fichiers** (fait) :
  - les emplacements restent dans `config.library.sources` (`src/main/library/locations.ts`) ; le pont des sources
    (`src/main/plugins/bridges.ts`) demande `handles(location)` à chaque source active, et la première qui accepte
    reçoit `scan(location)`, une instance par emplacement (chemin ou adresse normalisés) ;
  - seuls les plugins inclus ou du dépôt officiel reçoivent ces emplacements, et un dossier seulement s'ils déclarent
    `folders` ; un dossier pris est accordé au plugin tant qu'il reste dans la bibliothèque (accord dérivé de la
    configuration : les dossiers d'une installation existante sont repris sans champ de plus dans les règles de
    continuité) ; la bibliothèque du cœur laisse au plugin l'emplacement qu'il a pris (`claimed`) ;
  - clé `local:<chemin>` gardée pour un plugin `code` si elle vaut celle de son `open.path`, dans ses dossiers
    accordés ; images locales acceptées dans ces dossiers ; les deux sont vérifiées une seconde fois sur le chemin
    réel (`keepReal`, liens symboliques refusés) ; `media://` et la politique d'accès de l'interface ne changent pas ;
  - bornes : 150 000 éléments par analyse, 10 minutes par emplacement, 150 000 fichiers pour `walk` ; option
    `skipHidden` de `walk` (SDK) ; type `SourceLocation` (SDK).
- **P5-11b — Sous-titres** : nature `subtitles` dans le SDK (`find(videoPath)`, le cœur ne transmet qu'un chemin déjà
  autorisé par sa politique d'accès ; P6-16 OpenSubtitles s'en servira), son pont, plugin inclus `mire.subtitles`
  (`code`, `folders`), règle de continuité.
- **P5-11c — Dossier local** (fait) : plugin inclus `mire.source.local` (`code`, `folders`) qui lit les dossiers de
  la bibliothèque par `ctx.files.walk` ; le cœur ne parcourt plus lui-même que les partages réseau (`networkProvider`,
  jusqu'à P5-11d) ; règle de continuité `P5-11c` (mode `bundled`, mêmes clés `local:<chemin>`) ; plugin désactivé :
  ses éléments disparaissent et reviennent à la réactivation. L'interface historique (jusqu'à P4-24) reçoit les
  fichiers d'un emplacement lu par un plugin depuis le catalogue (`library/from-element.ts`), après les analyses des
  plugins ; l'état des sources (dossier introuvable) reste calculé par le cœur. Socle : `files.walk` rend les fichiers
  sous la racine telle que donnée (un dossier atteint par un lien symbolique garde ses clés), `rescan` attend une
  analyse identique déjà en cours au lieu d'en lancer une deuxième.
- **P5-11d — Partage réseau** (fait) : plugin inclus `mire.source.network` (`code`, `folders` : un partage est lu
  comme un dossier monté par le système, `smb://…` traduit en chemin par le cœur, sans « Réseau local ») ; le cœur
  ne parcourt plus aucun dossier (`providers/local.ts` retiré ; ses tests utilisent une source factice) ; il garde le
  message d'un partage absent, vérifié pendant les analyses des plugins (une seule attente) ; règle de continuité
  `P5-11d` (mode `bundled`, mêmes clés `local:<chemin>`). Vitesse : option `details` de `walk` (SDK, `false` : chemins
  seuls, sans taille ni date), prise par les deux plugins (`mire.source.local` 1.0.1) ; `keepReal` lit les dossiers
  d'abord puis vérifie les fichiers sans attente, et ne lit les dossiers accordés sans rapport avec les fichiers que
  si l'un d'eux mène ailleurs. 🧑 Vérification sur un vrai NAS.

