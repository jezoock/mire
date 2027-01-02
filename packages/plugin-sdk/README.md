# @mire/plugin-sdk

Contrat public des plugins de Mire : types des contributions et du contexte d'un plugin, types des éléments et des
cibles, schéma JSON du manifeste `mire-plugin.json` et outil de validation. Le paquet ne dépend de rien.

## Installation

Le paquet n'est pas publié sur un registre : il s'installe depuis l'archive attachée à une release de Mire, comme
dot-stash (D-13).

```sh
npm install --save-dev https://github.com/jezoock/mire/releases/download/<version>/mire-plugin-sdk-<version>.tgz
```

## Contenu

| Import | Contenu |
| --- | --- |
| `@mire/plugin-sdk` | Types : `Element`, `OpenSpec`, `InfoValue`… ; contributions de code (`ElementSource`, `Tagger`, `InfoDeclaration`, `MetadataProvider`, `SearchProvider`, `SubtitleProvider`, `WebExtension`, `DownloadProvider`) ; contexte d'un plugin (`PluginContext` : `http`, `files`, `storage`, `settings`, `log`, `events`) ; manifeste (`PluginManifest`). Fonctions : cibles (`parseTarget`, `formatTarget`, `CORE_SCREENS`), `validateManifest`, packs de langue (`readLanguageCatalog`, `emptyLanguageCatalog`), consoles (`readSystemData`), programme de la télévision (`TvGuideProvider`, `readTvGuide`, `matchTvChannels`, `xmltvTime`), paroles (`cleanLyrics`, `parseLyrics`, `lyricLineAt`, `LYRICS_LIMITS`). |
| `@mire/plugin-sdk/validate` | `validatePluginDir(dossier, { official })` (Node). |
| `@mire/plugin-sdk/mire-plugin.schema.json` | Schéma JSON du manifeste, pour les éditeurs (`"$schema"`). |
| `@mire/plugin-sdk/theme` | Client de l'API des thèmes avec code (`connect`, sans dépendance), version de l'API (`THEME_API_VERSION`) et types de ce que voit un thème. |

## Contexte et sources : points à connaître

- **Taille des réponses** : `ctx.http.*` et `ctx.files.readText` / `readBytes` rendent au plus 8 Mio par défaut. Une
  grande liste (de chaînes, par exemple) demande plus avec l'option `maxBytes`, 64 Mio au plus (une valeur plus grande
  est ramenée à 64 Mio) ; Mire ne fait qu'une telle lecture à la fois par plugin.
- **Réponse en octets** (P6-24b) : `ctx.http.request(url, { responseType: 'bytes' })` rend `bytes` (`Uint8Array`) à la
  place de `text`, avec les mêmes bornes. Pour un fichier compressé servi tel quel (`.xml.gz` sans `Content-Encoding`) :
  `new Blob([r.bytes]).stream().pipeThrough(new DecompressionStream('gzip'))` ; borner aussi la taille décompressée.
  `getText` et `getJson` rendent toujours du texte.
- **Adresse saisie par l'utilisateur** (P6-24b) : un réglage de type `url` (`{ "key": "guide", "type": "url" }`, sans
  valeur par défaut) affiche un champ d'adresse dans les Réglages. Une fois remplie, `ctx.http` peut lire cette adresse
  et ce qui se trouve en dessous (même origine, chemin égal ou en dessous), sans `permissions.hosts` ni `localNetwork` ;
  une redirection vers une autre origine est refusée, sauf vers un hôte déclaré. Mire accepte `https:`, ou `http:` vers
  le réseau local, sans nom d'utilisateur ni mot de passe. `ctx.settings.get('guide')` la rend (`undefined` tant
  qu'elle est vide) et `onChange` prévient ; `ctx.settings.set` est refusé (`refused`), même pour la vider. Elle porte
  souvent une clé personnelle : ne pas l'écrire dans le journal ni dans un message d'erreur. Un thème avec code ne la
  voit pas. Une version de Mire qui ne connaît pas ce type refuse le manifeste.
- **Lire une partie d'un fichier** (P6-02) : `readText` et `readBytes` acceptent `offset` et `length` : `length`
  octets au plus à partir de `offset` (moins à la fin du fichier), sans limite sur la taille du fichier.
- **Tag automatique qui lit des fichiers** (P6-02) : la contribution `taggers` déclare `reads` (`video`, `audio`,
  `image`) et la permission `folders` ; `compute` peut alors rendre une promesse. Le cœur lui prête, le temps d'un lot,
  le fichier local de chaque élément du lot qui porte l'un de ces types (plugin inclus ou du dépôt officiel seulement).
  Une erreur rendue désactive le plugin : rattraper celles d'un fichier absent ou malformé et rendre `null`. Quand un
  réglage du plugin change, ses éléments sont recalculés.
- **Taille et date d'un fichier** (P6-01) : `ctx.files.stat(chemin)` (`null` si ce n'est pas un fichier), mêmes
  règles que les lectures.
- **Pochette et priorité d'un tag automatique qui lit des fichiers** (P6-01) : ses infos l'emportent sur celles des
  tags automatiques qui ne lisent pas les fichiers. Il peut rendre une pochette, `images: { poster: { id, data } }`
  (JPEG, PNG, WebP ou GIF, 4 Mio au plus) : Mire la range dans ses données ; ensuite `{ id }` seul suffit pour la même
  image (pendant le même lancement, redonner `data` une fois pour la retrouver si Mire ne l'a plus). Exemple :
  `plugins/mire.tags.audio`.
- **Tag automatique qui attend des infos** (P6-23) : la contribution `taggers` déclare `needs` (identifiants d'infos,
  `["latitude", "longitude"]`). Elle n'est appelée que pour un élément qui les a toutes, après les autres tags
  automatiques ; `compute` peut rendre une promesse et utiliser `ctx.http`, par lots de 16 (délai 120 s). Borner chaque
  requête, rattraper les erreurs, garder les réponses dans `ctx.storage`. Plugin inclus ou du dépôt officiel seulement.
- **Infos sûres d'une source** (P7-04) : les tags automatiques devinent d'après le nom et l'emportent sur la source.
  Une source qui lit ses infos **d'un serveur qui connaît l'élément** (Plex, Jellyfin ; jamais ce qu'elle déduit
  elle-même d'un nom de fichier) le dit, élément par élément, avec `sure` :
  `{ tags: ['remote', 'series'], infos: { title, series, season: 2024, episode: 12 }, sure: { infos: ['title', 'series',
  'season', 'episode'], tags: ['series', 'movie'] } }`. Une info de `sure.infos` que la source donne passe avant celle
  d'un tag automatique ; un tag de `sure.tags` que la source ne pose pas ne peut pas être ajouté par un tag automatique
  (ici, l'épisode n'est pas aussi un film). Les infos en ligne et la saisie de l'utilisateur l'emportent toujours. Sans
  `sure`, rien ne change ; une version de Mire qui ne le connaît pas l'ignore.
- **Proposer « Télécharger »** (P7-08) : une source pose `download: true` sur un élément
  `open: { kind: 'file', path: 'https://…' }`. Mire copie alors le fichier dans la bibliothèque quand l'utilisateur le
  demande, puis lit la copie ; la clé et l'adresse de l'élément ne changent pas. Rien à déclarer dans le manifeste, mais la
  copie est faite **avec les droits du plugin**, redirections comprises : sous un emplacement qu'il lit (ses identifiants
  sont ajoutés par Mire), sous un réglage `url`, ou vers un hôte de `permissions.hosts`. Ailleurs, le téléchargement n'est
  pas proposé (première adresse) ou s'arrête avec un message (redirection). Le serveur doit répondre par un type audio,
  vidéo ou image connu ; `application/octet-stream` convient si l'adresse finit par une extension connue. Les infos
  `series`, sinon `album`, nomment le sous-dossier. Ne pas le proposer pour un flux en direct ou un fichier que le service
  interdit de garder. Une version de Mire qui ne le connaît pas l'ignore.
- **Télécharger depuis un hôte inconnu d'avance** (P7-08b) : avec `"permissions": { "downloadHosts": true }`, un élément
  `download: true` en `https:` est proposé même si son hôte n'est pas dans `permissions.hosts`. Mire demande l'accord de
  l'utilisateur pour cet hôte au moment de télécharger, et de nouveau pour chaque hôte d'une redirection ; déclarer dans
  `hosts` ceux qui sont connus évite ces questions. L'accord ne sert qu'à la copie : `ctx.http` n'y a pas droit et le
  plugin n'en sait rien. Jamais pour le réseau local ni une adresse IP. Une version de Mire qui ne connaît pas
  `downloadHosts` refuse le manifeste.
- **Emplacements proposés à une source** (`SourceLocation.kinds`) : `video`, `audio`, `image` (bibliothèque), `game`
  (dossier de jeux PC), `rom` (jeux d'une console, `console`), `tv` (service de télévision choisi, `tv` : identifiant,
  nom, `portal`). Une source ne prend que les types qu'elle sait lire. Pour un emplacement `tv`, une chaîne garde la clé
  `tv:<service>|<numéro>` (info `channel`) et peut être un flux `rtsp:`, `rtp:` ou `udp:` sur l'hôte de l'adresse
  accordée, sans identifiants (lu par le lecteur externe).
- **WebDAV** (P6-12a) : `ctx.http` accepte `PROPFIND` (corps XML en texte, en-tête `Depth`), avec les mêmes règles
  d'hôtes que les autres verbes ; la réponse `207` est rendue comme toute réponse 2xx. Un emplacement que l'utilisateur
  a déclaré WebDAV porte `SourceLocation.protocol: 'webdav'` : la source WebDAV le prend, celle des pages d'index
  (`src-http`) le laisse.
- **Emplacement protégé par un mot de passe** (P6-12a) : la source ne reçoit jamais l'identifiant ni le mot de passe.
  Le cœur ajoute lui-même `Authorization` à ses requêtes `GET`, `HEAD` et `PROPFIND` sous l'adresse de l'emplacement
  qu'elle lit (même origine, chemin égal ou en dessous, jamais après une redirection ailleurs), et aux lectures du
  lecteur ; un `Authorization` posé par le plugin sous cette adresse est ignoré. Les éléments s'ouvrent par leur
  adresse, sans identifiants dedans. Un `401` veut dire « identifiants absents ou refusés » : le dire dans l'erreur de
  `scan`.
- **Serveur Jellyfin ou Emby, serveur Plex, flux de podcast** (P6-09a) : `SourceLocation.protocol` vaut `jellyfin`,
  `plex` ou `podcast` quand l'utilisateur a choisi ce genre ; la source de ce genre le prend, `src-http` laisse tout
  emplacement qui a un genre. Le jeton du serveur (clé d'API) ne lui est jamais remis : le cœur l'ajoute lui-même à ses
  requêtes `GET` et `HEAD` sous l'adresse de l'emplacement, dans `X-Emby-Token` (Jellyfin, Emby) ou `X-Plex-Token`
  (Plex), et aux lectures du lecteur ; jamais à `POST`, `PUT` ou `DELETE`, jamais après une redirection ailleurs. Ces
  en-têtes (et `Authorization`) posés par le plugin sous cette adresse sont ignorés. Ne jamais mettre de jeton dans une
  adresse (`api_key=`, `X-Plex-Token=`) : les éléments s'ouvrent par leur adresse nue, qui finit dans le catalogue et
  « Reprendre ». Lister et lire se fait en `GET` (Jellyfin `/Items`, `/Items/{id}/PlaybackInfo`, `/Videos/{id}/stream` ;
  Plex `/library/sections/{id}/all`, `/library/parts/…`). Un `401` veut dire « clé absente ou refusée ».
- **Source d'infos et « Effacer les infos »** (P7-01) : une `MetadataProvider` qui garde quelque chose en mémoire
  (liste de genres, séries déjà lues…) déclare `reset()`, appelée quand l'utilisateur efface les infos récupérées.
  Facultative ; les images, copiées par Mire, sont redemandées sans elle. Ne pas garder en cache une liste vide reçue
  d'un service : il était peut-être injoignable.

## Thème avec son propre code

Une contribution `themes` peut désigner, en plus de son `theme.json`, la page d'entrée HTML du thème (`"entry":
"web/index.html"`, niveau `code`). La page est affichée dans un cadre isolé, servi par `mire-theme://<id>/` : ses
scripts, styles, polices et images viennent du dossier du plugin (pas de script en ligne), et Internet n'est joignable
que vers les hôtes de `permissions.hosts`, en https. Le thème ne parle à Mire que par l'API :

```js
import { connect } from '@mire/plugin-sdk/theme'; // à embarquer avec le thème (le cadre ne charge que ses fichiers)

const mire = await connect(); // poignée de main ; refus si aucune version commune
const pages = await mire.pages.list();
const level = await mire.pages.level(pages[0].id); // regroupements (ref) ou éléments (id opaques)
mire.on('pages.changed', redraw);
```

Version 1 : lecture seule (`app.info`, `pages.list`, `pages.level`, `elements.get`, `tags.list`, `lists.list`,
`search`) et événements de changement. Les actions, les entrées et les ressources viendront avec la version suivante.

## Valider un plugin

```sh
npx mire-plugin validate <dossier>             # dépôt tiers
npx mire-plugin validate <dossier> --official  # dépôt officiel : préfixe « mire. » permis, textes français obligatoires
```

L'outil vérifie le manifeste (champs, listes fermées de contributions et de permissions, versions), la cohérence entre
le niveau et les contributions (un plugin `data` n'a pas de code ; extensions des vues web, fournisseurs de
téléchargements et permissions sensibles demandent `privileged` ; une extension des vues web demande aussi la permission `webViews`),
la présence des fichiers déclarés (`main`, `file`) et des textes anglais (`plugin.name`, tags, infos et réglages
déclarés). Il rend 0 si le plugin est valide, 1 sinon.

## Extension des vues web

Une contribution `webExtensions` (niveau `privileged`, permission `webViews`, plugin inclus ou du dépôt officiel)
agit sur les sites ouverts dans Mire : requêtes réseau (`webRequest`), script exécuté avant le code des pages
(`beforePageScript`), navigation annulée (`guardNavigation`), compteurs du bouclier. À `attach`, elle ne reçoit
qu'`ExtensionSession` : `pageUrl(webContentsId)` (adresse d'une vue web de Mire, `''` sinon) et `nativeUserAgent`
(identité d'origine du moteur). Ni session d'Electron, ni fenêtre de Mire, ni préchargement à soi ; les détails d'une
requête ne contiennent que les champs de `RequestDetails`, et Mire ignore une réponse mal formée (redirection
seulement vers `http:`, `https:` ou `data:`). Désactivé, le plugin n'est plus appelé ; activé, il l'est aussitôt.

Masquage d'après la page (`cosmetics`) : quand une extension déclare ce crochet, le préchargement des vues web de Mire
relève dans chaque page les classes, identifiants et liens (`href`) de ses éléments, au début de la page puis à chaque
changement, et Mire appelle `cosmetics({ url, first, classes, ids, hrefs })` (`url` : adresse du cadre, lue par Mire ;
listes de 1 000 textes au plus, relevés limités en nombre par page). L'extension rend `{ css }` : Mire l'insère dans le
cadre qui a envoyé le relevé (256 Kio au plus, au-delà rien n'est inséré). Aucun script de plugin n'est injecté pour
cela ; sans extension qui déclare le crochet, les pages ne relèvent ni n'envoient rien.

## Fournisseur de téléchargements

Une contribution `downloaders` (niveau `privileged`, plugin inclus ou du dépôt officiel) télécharge ce que Mire ne
télécharge pas lui-même : les liens des schémas qu'elle déclare (`"schemes": ["magnet"]`) et les fichiers des types
qu'elle déclare (`"fileTypes": [".torrent"]`) ; jamais `http:` ni `https:`, qui restent à Mire. Mire garde la file des
téléchargements, leur affichage, la reprise après un redémarrage et la fin d'un téléchargement (décompression pour une
console, programme d'installation). Le fournisseur (`DownloadProvider`) reçoit à `attach` un `DownloadProviderHost` :
`progress`, `done`, `failed`, `saveResume`, pour ses seules fiches ; rien d'autre (ni fenêtre, ni session d'Electron,
ni configuration). Chaque demande (`start(job)`) donne le dossier où écrire (`job.dir`, choisi par Mire : dossier des
téléchargements ou d'une console), le lien, ou le contenu du fichier (`job.file`, lu par Mire : jamais son chemin), et
les données de reprise gardées (`job.resume`). À la fin, `done(id, fichiers)` : des chemins relatifs à `job.dir`, que
Mire vérifie (dans le dossier, sans lien symbolique) avant de les traiter. Sans fournisseur pour un lien `magnet:` ou un
fichier `.torrent`, Mire propose d'installer un plugin depuis le Centre. Branché dès que le plugin est actif, sans
redémarrer Mire ; désactivé, ses fiches attendent son retour.

## Site de streaming

Une contribution `webApps` (niveau `data`) décrit un site, un site par contribution (format dans
`src/main/plugins/web-apps.ts` de Mire : `name`, `url`, `color`, `search`, `providers`, `background`, `category`).
Champ facultatif `gamepad` (P6-06a, `readWebAppGamepad`) : `"site"` si le site se joue à la manette (jeux dans le
cloud). Quand sa vue a la main, Mire lui laisse alors la manette, que la page lit par l'API Gamepad du navigateur, au
lieu d'en traduire les boutons en touches ; F9 rend la main à Mire. `"mire"` ou absent : Mire garde la manette. Ce
n'est qu'une valeur par défaut : l'utilisateur choisit pour chaque site (bouton « Manette au site » de la barre du
site). Aucune permission n'est demandée. `mire-plugin validate` refuse une autre valeur ; Mire l'ignore.

Champ facultatif `permissions` (P7-11, `readWebAppPermissions`), **réservé aux plugins du dépôt officiel** : une liste
sans doublon parmi `"pointerLock"` (capture de la souris), `"keyboardLock"` (touches gardées par le site en plein écran)
et `"media"` (le micro ; jamais la caméra).

```json
{ "name": "Jeux", "url": "https://jeux.example/play", "color": "#107C10", "gamepad": "site", "permissions": ["pointerLock", "keyboardLock", "media"] }
```

Elles ne valent que pour l'origine exacte de `url` : si le site redirige vers une autre origine, c'est celle où le jeu
se joue qu'il faut déclarer. Le micro est en plus demandé à l'utilisateur. Échap rend toujours la souris et le clavier
(appui tenu si le site garde le clavier en plein écran). Un plugin d'une autre provenance qui déclare ce champ est
refusé, par `mire-plugin validate` (sans `--official`) comme par Mire.

## Console ajoutée par un plugin

Une contribution `systems` (niveau `data`) ajoute une console au référentiel de Mire, une console par contribution.
Son fichier JSON :

```json
{
  "libretro": "Bandai - WonderSwan",
  "name": "WonderSwan",
  "extensions": [".ws"],
  "aliases": ["wonderswan"],
  "bios": ["bios.bin"]
}
```

(Une console dont les jeux sont des dossiers ajoute `folderGame`, voir plus bas.)

- `libretro` : identifiant de la console, le nom libretro du système quand il existe (jaquettes, sites de jeux) ;
  c'est lui que désignent les consoles d'un émulateur (`consoles[].libretro` d'une contribution `apps`). Lettres,
  chiffres, espaces simples et `.,'&+()!-`, 64 caractères au plus ;
- `name` : nom court affiché, 40 caractères au plus ;
- `extensions` (facultatif) : extensions propres à la console, en minuscules avec le point, 16 au plus ;
- `aliases` (facultatif) : mots qui reconnaissent la console dans le nom d'une console ou de son programme (mots
  entiers, sans distinction de casse ; jamais une expression régulière), 8 au plus ;
- `bios` (facultatif) : noms des fichiers de BIOS ou de firmware que l'utilisateur doit fournir, 16 au plus. Mire ne
  fournit jamais de BIOS, de firmware ni de clés : une console ne porte que ces rappels et, dans les textes du plugin,
  `systems.<contribution>.bios` (d'où viennent ces fichiers, par exemple « tirés de votre propre console »). Le
  Centre les montre avec le dossier des BIOS de l'émulateur qui gère la console ;
- `folderGame` (facultatif, P7-10) : jeux rangés en dossier, voir ci-dessous.

Validation stricte (`readSystemData`, et `mire-plugin validate`) : un champ inconnu ou invalide refuse la console. Une
console de Mire ne se remplace pas ; ses expressions et ses extensions passent avant les mots et les extensions des
plugins, et une extension déjà prise est ignorée. Si deux plugins ajoutent la même console, celle d'un plugin inclus ou
du dépôt officiel l'emporte, puis celle du plugin au plus petit identifiant. Plugin désactivé ou retiré : sa console
disparaît ; les jeux restent, sans console reconnue.

### Jeux rangés en dossier (P7-10)

```json
"folderGame": { "markers": ["PS3_GAME/USRDIR/EBOOT.BIN"], "launch": "file" }
```

Un sous-dossier d'un dossier de la console qui contient un repère est un seul jeu, nommé d'après le dossier ; ses
fichiers ne sont plus listés un par un. Le dossier de la console lui-même n'est jamais un jeu.

- `markers` : 1 à 8 repères, essayés dans l'ordre, sans distinction de casse : un nom de fichier (`eboot.bin`), une
  extension (`.scummvm`, n'importe quel fichier qui la porte) ou un chemin sous le dossier du jeu, 4 noms au plus. Ni
  joker ni expression ; un fichier caché ou un lien symbolique n'est pas un repère ;
- `launch` (facultatif) : ce que l'émulateur reçoit dans `{rom}`, le dossier (`folder`, par défaut) ou le fichier
  repère trouvé (`file`). Un émulateur qui attend l'autre forme le dit dans ses données : `"folderLaunch": "folder"` ou
  `"file"` sur une entrée de `consoles` (contribution `apps`).

La source des jeux reçoit les repères dans `location.console.folderMarkers` et les passe à
`ctx.files.walk(dossier, { folderMarkers })` : le même parcours rend alors `{ path: <dossier du jeu>, folder: true }`
à la place du contenu de ce dossier. L'élément est `open: { kind: 'game', console, path: <dossier>, folder: true }`,
de clé `rom:<console>|<dossier>`. Les sources en ligne d'une console ne sont pas concernées.

Un plugin de code reçoit les consoles des plugins par l'événement `systems` (`ctx.events.on('systems', …)`,
`{ systems: [{ id, extensions }] }`), à son démarrage quand il y en a, puis à chaque changement.

## Fin des lectures

P7-07. Un plugin de code peut savoir ce que l'utilisateur a fini de regarder ou d'écouter dans Mire. C'est une **donnée
personnelle** : il faut la déclarer (`"permissions": { "playback": true }`) **et** que l'utilisateur accepte. Mire le
demande à l'activation du plugin ; c'est refusé par défaut, et l'accord se retire dans les Réglages.

```js
export default (ctx) => {
  ctx.events.on('playback.ended', (end) => {
    // end (PlaybackEnded) :
    // { key: 'local:/series/Lost/S01E02.mkv', kind: 'episode', title: 'Pilote, partie 2', series: 'Lost', season: 1,
    //   episode: 2, ids: { imdb: 'tt0636290' }, position: 2510, duration: 2520 }
    if (end.duration && end.position / end.duration > 0.8) void marquerVu(ctx, end).catch((err) => ctx.log.warn(err.message));
  });
  return { id: 'suivi' /* … */ };
};
```

- **S'abonner au chargement** (dans l'export par défaut) : rien n'est gardé pour plus tard, ni renvoyé après l'accord. Sans
  la permission ou sans l'accord, l'abonnement est permis mais rien n'arrive : le plugin doit marcher aussi dans ce cas.
- **Quand** : une fois par lecture, quand elle arrive au bout, s'arrête ou laisse la place à une autre. Une vidéo quittée
  au bout de dix secondes est annoncée aussi : c'est au plugin de décider ce qui est « vu », d'après `position` et
  `duration`. Une vidéo reprise plus tard donne une annonce de plus, avec sa position dans la vidéo (pas le temps passé).
- **Champs** : `kind` vaut `movie`, `episode`, `video` ou `audio` ; `duration` vaut `null` si elle n'est pas connue
  (radio, direct) ; `series`, `season`, `episode` et `ids` sont absents quand Mire ne les connaît pas. Une source donne
  les identifiants par les infos `imdbId`, `tmdbId` et `tvdbId` de ses éléments (à déclarer dans `infos`).
- **`key`** sert à retrouver un élément de sa propre source (`plugin:<id du plugin>|<clé>`, ou une clé de Mire). Elle
  contient souvent le chemin ou l'adresse du fichier : **ne jamais l'envoyer à un service** ni l'écrire dans le journal.
- **Pas annoncés** : un fichier ouvert hors de la bibliothèque, le lecteur externe, les sites, et ce qui joue encore
  quand Mire se ferme.
- N'envoyer au service que ce qu'il lui faut. Rattraper les erreurs de l'abonné (service injoignable) : Mire
  n'attend pas sa promesse. Une version de Mire qui ne connaît pas `playback` refuse le manifeste.

## Paroles d'un morceau

P6-18a. Un plugin d'infos en ligne fournit les paroles avec une contribution `metadata` de nature `track`, seule dans sa
contribution (`"kinds": ["track"]`). Mire appelle `scrape(track)` pendant la lecture d'un morceau qui n'a pas encore de
paroles, jamais pour toute la musique d'un coup (`collect` n'est pas appelé), et garde la fiche.

```js
export default (ctx) => ({
  id: 'paroles',
  kinds: ['track'],
  group: 'music',
  concurrency: 1,
  key: () => '', // Mire calcule la clé lui-même
  collect: () => [],
  async scrape(track) {
    // track (MetadataTrack) : { name: '01 - Aube.mp3', title: 'Aube', artist: 'Untel', album: 'Jour', duration: 201 }
    // compilation : { …, artist: 'Various Artists', trackArtist: 'Untel', album: 'Été' }
    const found = await chercher(ctx, track); // { synced: '[00:12.30]Première ligne\n…', plain: 'Première ligne\n…' }
    if (!found) return null; // rien trouvé : redemandé au bout de 14 jours
    return { title: track.title, image: null, lyrics: found.synced || found.plain };
  },
  byId: async () => undefined,
  candidates: async () => [],
});
```

- **Ce que reçoit le plugin** : `artist`, `album` et `duration` (secondes entières) seulement quand Mire les connaît ;
  jamais le chemin ni l'adresse du fichier.
- **`artist` et `trackArtist`** : `artist` est l'artiste de l'album (à défaut, celui du morceau). `trackArtist` n'est là
  que si l'artiste du morceau est différent (sans compter la casse ni les accents) : compilation « Various Artists »,
  invité. Chercher le morceau avec `track.trackArtist ?? track.artist`.
- **`lyrics` est un texte brut**, dans l'un de ces formats :
  - LRC, pour des paroles synchronisées : `[mm:ss.xx]` en tête de chaque ligne (plusieurs temps possibles), et
    éventuellement `[offset:±ms]` (positif : plus tôt). Une ligne vide avec un temps est une pause. Étiquettes (`[ar:…]`),
    lignes sans temps et temps mal formés sont ignorés ;
  - texte simple, sans aucun temps : montré tel quel, à faire défiler.
- **Bornes** (`LYRICS_LIMITS`) : 65 536 caractères et 2 000 lignes ; au-delà, les paroles sont écartées, pas coupées.
  `cleanLyrics` fait la même vérification que Mire. Un balisage HTML s'affiche comme du texte.
- **Morceau sans paroles** (instrumental) : rendre une fiche sans `lyrics`, qui n'est plus redemandée ; `null` si le
  service ne connaît pas le morceau. Une erreur levée désactive le plugin : rendre `{ failure: 'message' }` pour un service
  injoignable (nouvel essai à la prochaine lecture).
- De la fiche, Mire ne garde que les paroles : son titre et son artiste ne changent pas le rangement de la musique. Les
  paroles deviennent l'info `lyrics` du morceau ; celles que l'utilisateur aurait saisies l'emportent.

## Programme de la télévision

P6-24a. Un plugin d'infos en ligne fournit le programme des chaînes avec une contribution `metadata` de nature `tv`,
seule dans sa contribution (`"kinds": ["tv"]`). Elle n'écrit pas de fiches : son module rend un `TvGuideProvider`
avec une seule méthode, `guide(channels)`.

```js
import { matchTvChannels, xmltvTime } from '@mire/plugin-sdk';

export default (ctx) => ({
  id: 'guide',
  kinds: ['tv'],
  async guide(channels) {
    // channels : [{ ref: '0', tvgId: 'France2.fr', name: 'France 2' }, …]
    const xmltv = await lireLeGuide(ctx); // { channels: [{ id, names }], programmes: [{ channel, start, stop, title, desc }] }
    const found = matchTvChannels(channels, xmltv.channels); // ref → identifiant dans le guide
    return {
      channels: [...found].map(([ref, id]) => ({
        ref,
        programmes: xmltv.programmes
          .filter((p) => p.channel === id)
          .map((p) => ({ title: p.title, start: xmltvTime(p.start), end: xmltvTime(p.stop), description: p.desc })),
      })),
    };
  },
});
```

- **Ce que reçoit le plugin** : pour chaque chaîne affichée par la page Télévision (200 au plus par demande), un
  repère `ref` propre à la demande, son `tvgId` (info `tvgId` posée par la source des chaînes, `tvg-id` d'une liste
  M3U ; `''` s'il n'est pas connu) et son nom. Jamais sa clé, l'adresse de son flux, ni rien qui désigne l'utilisateur.
- **Ce qu'il rend** : `{ channels: [{ ref, programmes: [{ title, start, end, description? }] }] }`, dates en
  millisecondes depuis 1970 ; ou `{ failure: '<message>' }` pour un échec attendu (guide injoignable), écrit dans son
  journal. Une erreur levée le désactive, comme pour toute contribution.
- **Relecture stricte** (`readTvGuide`, `TV_GUIDE_LIMITS`) : seulement les chaînes demandées, chacune une fois ; 8
  émissions au plus par chaîne, sans chevauchement ; titre (120 caractères) et description (300) en texte brut, jamais
  interprétés comme du HTML ; émission de 24 heures au plus, pas encore finie, qui commence dans les 36 heures.
- **Aides** : `matchTvChannels` retrouve les chaînes demandées dans un guide, par `tvg-id` (exact, puis sans
  distinction de casse), puis par nom comparable (`channelNameKey` : sans accents ni mention de qualité, « France 2
  HD » = « France 2 ») ; `xmltvTime` lit une date XMLTV (`20261215203000 +0100`).
- Mire garde le programme 15 minutes en cache (2 minutes si aucun plugin n'a répondu), et ne le demande que pour les
  chaînes affichées.

## Pack de langue

Un pack de langue est un plugin de niveau `data` dont la contribution `languages` désigne le catalogue d'une langue,
au format des catalogues de Mire (`docs/i18n.md`) : `meta.code` (code BCP 47 canonique : `de`, `pt-BR`), `meta.name`
(nom de la langue dans cette langue), `meta.app` (version de Mire visée) et `messages`. L'identifiant de la
contribution est le code en minuscules (`pt-br`).

```sh
npx mire-plugin i18n init de        # crée lang-de/ : manifeste, textes du plugin, catalogue aux textes vides
npx mire-plugin i18n check lang-de  # plugin valide, mêmes variables que l'anglais, couverture
```

La référence est le catalogue anglais de la version de Mire du SDK (`reference/en.json` de l'archive ;
`--reference <fichier>` en désigne un autre). Mire ne retient d'un pack que les textes dont la clé existe en anglais,
avec la même forme (texte ou pluriel) et les mêmes variables ; un texte vide, une clé inconnue ou un texte qui contient
une balise ou un caractère de contrôle sont écartés, et l'anglais s'affiche à leur place. `check` signale comme erreurs
les textes que Mire écartera (variables, forme, texte refusé) et comme avertissements les clés inconnues ; il rend 0
si rien n'est écarté.

## Manifeste

```json
{
  "$schema": "./node_modules/@mire/plugin-sdk/schema/mire-plugin.schema.json",
  "id": "org.exemple.radios",
  "version": "1.0.0",
  "engines": { "mire": "^1.0.0" },
  "level": "code",
  "contributes": { "sources": [{ "id": "radios", "main": "dist/index.js", "tags": ["radio"] }] },
  "permissions": { "hosts": ["api.radio-browser.info"] },
  "dependencies": {},
  "settings": [{ "key": "country", "type": "text" }],
  "i18n": "i18n/"
}
```

Les textes du plugin sont dans `i18n/en.json` (obligatoire) et les autres langues, au format des catalogues de Mire
(`meta`, `messages`) : `plugin.name`, `tags.<id>`, `infos.<id>`, `settings.<key>.label`,
`settings.<key>.options.<valeur>`.
