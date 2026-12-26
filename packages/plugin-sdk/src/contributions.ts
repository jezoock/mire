/**
 * Interfaces des contributions de code (architecture cible, « Contributions ») : ce qu'un plugin `code` ou
 * `privileged` fournit pour chaque nature déclarée dans `contributes`. Elles reprennent les interfaces internes de
 * Mire (phases 1 et 2), qui les importent désormais d'ici.
 *
 * Quand une interface interne a besoin d'un contexte plus riche que celui d'un plugin (configuration, dossier de
 * cache…), le type est générique : le cœur l'instancie avec son contexte, un plugin avec `PluginContext` (le défaut).
 */
import type { Element, InfoType, InfoValue } from './element.ts';
import type { PluginContext } from './context.ts';
import type { TvGuideProvider } from './tv-guide.ts';

// ---------------------------------------------------------------------------------------------------------------
// Sources d'éléments (`sources`)

/** Élément tel qu'une source le donne : le catalogue y ajoute sa source et sa date d'ajout. */
export type ElementInput = Omit<Element, 'source' | 'added'> & { added?: number };

/**
 * Type de fichiers cherchés dans un emplacement : vidéos, musique et images pour un emplacement de la bibliothèque ;
 * `game` pour un dossier de jeux PC (P5-13), `rom` pour un dossier de jeux d'une console (P5-14), `tv` pour le service
 * de télévision choisi (P5-06), proposés de la même façon. Une source ne prend que les emplacements dont elle sait
 * lire le type.
 */
export type SourceMediaKind = 'video' | 'audio' | 'image' | 'game' | 'rom' | 'tv';

/**
 * Service de télévision (`SourceLocation.tv`, type `tv`), tel que configuré dans Mire : décrit par un pack de box ou
 * saisi par l'utilisateur. Son adresse est l'`url` (ou le `path`) de l'emplacement.
 */
export interface SourceTvService {
  /** Identifiant du service : celui des clés de ses chaînes (`tv:<service>|<numéro>`). */
  id: string;
  /** Nom affiché (texte brut). */
  name: string;
  /** Vrai pour un portail web (ouvert dans la vue web de Mire), faux pour une liste de chaînes M3U. */
  portal: boolean;
}

/** Console d'un dossier de jeux de console (`SourceLocation.console`), telle que configurée dans Mire. */
export interface SourceConsole {
  /** Identifiant de la console : celui d'un élément `open: { kind: 'game', console }`. */
  id: string;
  /** Système (cœur libretro) de la console, s'il est connu (info `system`). */
  system?: string;
  /** Extensions des fichiers de jeux, en minuscules et avec le point (`.cue`) ; vide : tous les fichiers. */
  extensions: string[];
  /** Dossier des jaquettes de la console (chemin absolu), accordé lui aussi tant qu'il reste configuré. */
  images?: string;
  /**
   * Jeux rangés en dossier (P7-10) : repères de la console (`folderGame.markers` de sa contribution `systems`), à
   * passer à `ctx.files.walk` (`folderMarkers`). Absent : la console ne liste que des fichiers.
   */
  folderMarkers?: string[];
}

/**
 * Emplacement de la bibliothèque ou dossier de jeux PC, tel que le cœur le passe à une source de plugin (`handles`,
 * `scan`) : un dossier ou un partage réseau (`path`), ou une adresse (`url`). Les emplacements restent dans la
 * configuration de Mire ; un dossier n'est passé qu'à une source qui l'a accepté (`handles`), et lui est alors accordé
 * (`ctx.files`) tant qu'il reste dans la bibliothèque ou dans les dossiers de jeux.
 */
export interface SourceLocation {
  /** Emplacement tel que l'utilisateur l'a saisi (`D:\\Films`, `smb://nas/films`, `https://…/films/`). */
  location: string;
  /** Dossier à lire (chemin absolu), pour un dossier ou un partage réseau. */
  path?: string;
  /** Adresse, pour un serveur web ou une liste de lecture. */
  url?: string;
  /**
   * Genre de l'adresse choisi par l'utilisateur (P6-12a, P6-09a) : `webdav` (stockage WebDAV, Nextcloud…), `jellyfin`
   * (serveur Jellyfin ou Emby), `plex` (serveur Plex), `podcast` (flux de podcast). Une source de pages d'index
   * (`src-http`) laisse un emplacement qui a un genre à la source de ce genre ; absent, l'adresse est un serveur web ou
   * une liste de lecture, comme avant. Ce que l'utilisateur a saisi pour y accéder, la source ne le reçoit jamais : le
   * cœur l'ajoute lui-même aux requêtes `ctx.http` sous cette adresse et aux lectures du lecteur — identifiant et mot
   * de passe en `Authorization: Basic` (`GET`, `HEAD`, `PROPFIND`), jeton de `jellyfin` en `X-Emby-Token` et de `plex`
   * en `X-Plex-Token` (`GET`, `HEAD`).
   */
  protocol?: 'webdav' | 'jellyfin' | 'plex' | 'podcast';
  /** Vrai pour un partage réseau (`\\NAS\\Films`, `smb://…`), lu comme un dossier monté par le système. */
  network: boolean;
  /** Types de fichiers demandés à cet emplacement. */
  kinds: SourceMediaKind[];
  /** Console d'un dossier de jeux de console (type `rom`). */
  console?: SourceConsole;
  /** Service de télévision choisi (type `tv`). */
  tv?: SourceTvService;
}

/**
 * Source d'éléments (contribution `sources`) : trouve des éléments dans des emplacements configurés (dossier,
 * serveur, liste…) et les donne au catalogue. Elle réunit les sources de la bibliothèque, des jeux et de la
 * télévision.
 *
 * `Location` est l'emplacement tel que la source le reçoit. Pour un plugin, c'est un emplacement de la bibliothèque
 * (`SourceLocation`) : le cœur demande `handles` à chaque source, puis appelle `scan` pour chaque emplacement accepté
 * (le cœur fixe alors l'instance) ; une source qui n'accepte aucun emplacement reçoit `scan(null)`, une fois, sous
 * l'identifiant de sa contribution. Seuls les plugins inclus ou du dépôt officiel reçoivent les emplacements de la
 * bibliothèque, et un dossier seulement s'ils déclarent la permission `folders`.
 */
export interface ElementSource<Location = unknown> {
  /** Identifiant de la source : celui de la contribution (`src-local`, `src-http`…). */
  readonly id: string;
  /** Tags de source : posés sur tous les éléments de la source (`remote` pour un serveur web…). */
  readonly tags: readonly string[];
  /** Vrai si la source sait analyser cet emplacement (emplacements gérés). */
  handles(location: Location): boolean;
  /**
   * Identifiant stable de l'emplacement : l'`instance` de la source des éléments. Pour un emplacement de la
   * bibliothèque passé à un plugin, le cœur fixe lui-même l'instance (chemin ou adresse normalisés) : un plugin peut
   * rendre `location.path ?? location.url`.
   */
  instance(location: Location): string;
  /**
   * Analyse d'un emplacement : la liste complète de ses éléments. Lève une erreur au message affichable si
   * l'emplacement est inaccessible (le catalogue garde alors les éléments de l'analyse précédente).
   *
   * Un fichier local garde la clé que lui donne le cœur (`local:<chemin>`, chemin normalisé) si son `open.path` est
   * ce même chemin, dans un dossier accordé ; ses images peuvent être des fichiers de ces dossiers. De même, un jeu
   * de console (`open: { kind: 'game' }`, fichier local d'un dossier accordé) garde la clé `rom:<console>|<chemin>`
   * si elle vaut celle de son `open`. Une chaîne d'un service de télévision (`open: { kind: 'stream' }`, emplacement
   * `tv`) garde la clé `tv:<service>|<numéro>` (numéro : info `channel`), ou `tv:<service>|<adresse>` sans numéro (la
   * plus petite adresse normalisée de ses flux) ; ses flux peuvent aussi être en `rtsp:`, `rtp:` ou `udp:` (lecteur
   * externe).
   */
  scan(location: Location): Promise<ElementInput[]>;
}

// ---------------------------------------------------------------------------------------------------------------
// Tags automatiques (`taggers`) et déclaration des infos

/**
 * Image rendue par un tag automatique qui lit les fichiers (`reads`, P6-01) : la pochette intégrée à un fichier
 * audio. `id` la désigne pour ce plugin (empreinte de son contenu : lettres, chiffres, `-` et `_`, 64 au plus) ; les
 * octets (`data` : JPEG, PNG, WebP ou GIF, 4 Mio au plus) ne sont utiles que la première fois : Mire range l'image
 * dans ses données et la retrouve ensuite par `id`. Sans `data`, une image que Mire n'a pas n'est pas posée.
 */
export interface TaggerImage {
  id: string;
  data?: Uint8Array;
}

/** Ce qu'un tag automatique pose sur un élément. */
export interface TaggerResult {
  tags?: string[];
  infos?: Record<string, InfoValue>;
  /** Pochette (`poster`), seulement d'un tag automatique qui lit les fichiers (`reads`). */
  images?: { poster?: TaggerImage };
}

/**
 * Tag automatique (contribution `taggers`) : reçoit un élément (avec les tags du type de fichier et de la source) et
 * rend des tags et des infos, ou `null`. Rapide et sans réseau (sauf avec `needs`) : il est appelé pour chaque élément
 * nouveau ou changé, et de nouveau quand un réglage du plugin change.
 *
 * Un tag automatique qui lit le contenu des fichiers (`reads` dans le manifeste, P6-02) peut rendre une promesse : le
 * fichier local de chaque élément du lot qui porte l'un des types déclarés lui est prêté le temps du lot (lu par
 * `ctx.files`, de préférence seulement en partie : `ReadOptions.length`). Les lots sont alors plus petits et leur délai
 * plus long ; une erreur rendue (fichier absent, malformé) désactive le plugin : à rattraper et rendre `null`.
 *
 * Un tag automatique qui attend des infos (`needs` dans le manifeste, P6-23) passe après les autres : il n'est appelé
 * que pour un élément qui a toutes ces infos (posées par la source, un autre tag automatique, des infos en ligne ou à
 * la main), ajoutées à `element.infos`. Il peut alors rendre une promesse et utiliser le réseau (`ctx.http`). Les lots
 * sont petits et leur délai long (120 s pour 16 éléments, calculés 4 à la fois) : borner chaque requête, rattraper
 * toutes les erreurs et arrêter de demander quand le service ne répond pas. Ses résultats ne sont gardés qu'en
 * mémoire : ce qui vient du réseau se garde dans `ctx.storage`. Plugin inclus ou du dépôt officiel seulement ;
 * ailleurs, `needs` est ignoré et les infos attendues ne sont jamais données.
 * Ses infos l'emportent sur celles des tags automatiques qui ne lisent pas les fichiers (P6-01), et il peut rendre une
 * pochette (`TaggerResult.images`).
 */
export interface Tagger {
  id: string;
  compute(element: Readonly<Element>): TaggerResult | null | Promise<TaggerResult | null>;
}

/**
 * Déclaration d'une info : son type de valeur et, pour un texte ou une liste, si la recherche la lit (vrai par
 * défaut). Le cœur déclare ainsi les siennes ; un plugin déclare les siennes dans son manifeste (`infos` d'une
 * contribution), leur nom affiché venant de ses textes (`infos.<id>`).
 */
export interface InfoDeclaration {
  type: InfoType;
  /** Faux pour une info technique qui n'a pas de sens dans une recherche (extension, sous-titres…). */
  searchable?: boolean;
}

// ---------------------------------------------------------------------------------------------------------------
// Infos en ligne (`metadata`)

/**
 * Nature d'un élément à décrire : vidéo, album (dossier de morceaux), jeu de console, jeu PC, morceau (`track`,
 * P6-18a : un fichier audio, décrit pendant sa lecture ; voir `MetadataTrack`), ou `tv` : programme des chaînes
 * (P6-24a, `TvGuideProvider`), pas une fiche.
 */
export type MetadataKind = 'video' | 'album' | 'rom' | 'pc' | 'tv' | 'track';

/**
 * Ce qu'un fournisseur de nature `track` reçoit d'un morceau (P6-18a), tiré des infos de son élément : jamais son
 * chemin ni son adresse. Il n'est interrogé que pendant la lecture du morceau, pas par une récupération groupée.
 */
export interface MetadataTrack {
  /** Nom du fichier, sans dossier. */
  name: string;
  /** Titre du morceau (info `title`, sinon le nom du fichier sans numéro ni extension). */
  title: string;
  /** Artiste de l'album (à défaut de tag d'album, celui du morceau) : info `artist`. */
  artist?: string;
  /**
   * Artiste du morceau (info `trackArtist`), seulement quand il diffère de `artist` : compilation « Various Artists »,
   * invité. Pour chercher ce morceau, le préférer à `artist` quand il est là.
   */
  trackArtist?: string;
  album?: string;
  /** Durée en secondes, quand le lecteur la connaît. */
  duration?: number;
}

/** Famille de la récupération groupée : chaque fournisseur appartient à l'une d'elles. */
export type MetadataGroup = 'videos' | 'music' | 'games';

/** Fiche produite par un fournisseur. Les champs absents ne sont pas écrits. */
export interface MetadataFacts {
  title: string;
  year?: string;
  overview?: string;
  genre?: string;
  artist?: string;
  /**
   * Image (affiche) : un plugin rend son adresse `https:`, sur un hôte de ses `permissions.hosts` ; Mire la copie dans
   * son dossier d'images et enregistre le chemin de la copie.
   */
  image: string | null;
  /** Image de fond, comme `image`. */
  backdrop?: string | null;
  series?: boolean;
  /**
   * Paroles d'un morceau (nature `track`, P6-18a) : texte LRC (`[mm:ss.xx]` en tête de chaque ligne : synchronisées) ou
   * texte simple (non synchronisées). Du texte, jamais du HTML ; vérifié par `cleanLyrics` (au plus
   * `LYRICS_LIMITS.chars` caractères et `LYRICS_LIMITS.lines` lignes, sinon écarté). Devient l'info `lyrics`.
   */
  lyrics?: string;
  source: string;
  /** Fiche choisie par l'utilisateur dans la liste des candidats. */
  picked?: boolean;
}

/** Fiche choisie par l'utilisateur (un des candidats). */
export interface MetadataPick {
  id: string;
  title?: string;
  sub?: string;
  year?: string;
}

/** Correction de l'utilisateur : autre titre (et type, année, artiste) ou fiche choisie. */
export interface MetadataOverride {
  type?: string;
  title?: string;
  year?: string;
  artist?: string;
  pick?: MetadataPick;
}

/** Fiche proposée au choix de l'utilisateur. */
export interface MetadataCandidate {
  id: string;
  title: string;
  year: string;
  sub: string;
  image: string | null;
  fallback?: string | null;
}

/** Recherche de fiches à proposer. */
export interface MetadataQuery<Item = Element> {
  item?: Item;
  query: string;
  year?: string | number;
  artist?: string;
}

/**
 * Résultat d'une récupération : une fiche (enregistrée), `null` (rien trouvé : échec noté, nouvel essai plus tard) ou
 * `undefined` (rien d'enregistré : annulation, fiche choisie introuvable).
 */
export type MetadataOutcome = MetadataFacts | null | undefined;

/** Ce qui manque pour interroger la source (une clé d'API, par exemple). */
export interface MissingRequirement {
  /** Ligne du bilan d'une récupération groupée. */
  skipped: string;
  /** Message d'erreur d'une recherche de fiches. */
  error: string;
}

/**
 * Source d'infos en ligne (contribution `metadata`) : TMDB, MusicBrainz… `Item` est l'élément à décrire, `Ctx` le
 * contexte prêté par Mire, `JobCtx` celui d'une récupération (avec la clé de la fiche), `Options` les options d'une
 * récupération groupée.
 */
export interface MetadataProvider<Item = Element, Ctx = PluginContext, JobCtx extends Ctx = Ctx, Options = unknown> {
  id: string;
  /** Natures d'éléments décrites. */
  kinds: MetadataKind[];
  /** Famille de la récupération groupée. */
  group: MetadataGroup;
  /** Récupérations simultanées au plus pendant une récupération groupée. */
  concurrency: number;
  /** Ce qui manque pour interroger la source (clé…), ou `null`. */
  requires?(ctx: Ctx): MissingRequirement | null;
  /** Clé de la fiche d'un élément. */
  key(item: Item): string;
  /** Éléments à décrire pour une récupération groupée. */
  collect(opts: Options, ctx: Ctx): Item[] | Promise<Item[]>;
  /** Cherche la fiche d'un élément (d'après son nom, ou la correction `override`). */
  scrape(item: Item, override: MetadataOverride | undefined, ctx: JobCtx): Promise<MetadataOutcome>;
  /** Fiches correspondant à une recherche, pour laisser choisir la bonne. */
  candidates(query: MetadataQuery<Item>, ctx: Ctx): Promise<MetadataCandidate[]>;
  /** Récupère la fiche choisie par l'utilisateur. */
  byId(pick: MetadataPick, item: Item, ctx: JobCtx): Promise<MetadataOutcome>;
  /**
   * Oublie ce que la source garde en mémoire (listes, fiches déjà lues…) : « Effacer les infos » vient de vider les
   * fiches et les images. Facultative.
   */
  reset?(): void | Promise<void>;
}

// ---------------------------------------------------------------------------------------------------------------
// Recherche (`search`)

/** Fournisseur de recherche (contribution `search`) : interroge un catalogue et rend ses résultats. */
export interface SearchProvider<Result = unknown, Ctx = PluginContext> {
  id: string;
  search(query: string, ctx: Ctx): Promise<Result>;
}

// ---------------------------------------------------------------------------------------------------------------
// Sous-titres (`subtitles`)

/**
 * Sous-titre trouvé pour une vidéo : un fichier local (`path`) ou une adresse `https:` (`url`), au format SubRip
 * (`.srt`) ou WebVTT (`.vtt`). Mire le lit lui-même, le convertit en WebVTT et l'affiche comme du texte, jamais comme
 * du HTML.
 */
export interface SubtitleFound {
  /** Fichier `.srt` ou `.vtt` (chemin absolu), dans un dossier accordé au plugin. */
  path?: string;
  /** Adresse `https:` du fichier, sur un hôte déclaré dans `permissions.hosts`. */
  url?: string;
  /** Langue (code ISO 639 : `fr`, `en`, `pt-BR`), ou vide si elle n'est pas connue. */
  lang?: string;
  /** Nom montré dans le choix des sous-titres (`fr`, `forced.fr`…) ; à défaut, Mire écrit « Sous-titres ». */
  label?: string;
}

/**
 * Fournisseur de sous-titres (contribution `subtitles`) : à l'ouverture d'une vidéo, Mire demande ses sous-titres à
 * chaque fournisseur actif et réunit les résultats.
 *
 * `videoPath` est le chemin absolu d'une vidéo locale que Mire a déjà le droit de lire. Pendant l'appel, le dossier
 * de cette vidéo est accordé au plugin (`ctx.files`) s'il déclare la permission `folders`. Seuls les plugins inclus
 * ou du dépôt officiel sont interrogés. Rendre `[]` quand rien n'est trouvé ; une erreur levée compte comme une panne
 * du plugin.
 */
export interface SubtitleProvider {
  /** Identifiant : celui de la contribution. */
  id: string;
  find(videoPath: string): Promise<SubtitleFound[]>;
}

// ---------------------------------------------------------------------------------------------------------------
// Extensions des vues web (`webExtensions`, niveau `privileged`)

/** En-têtes d'une requête. */
export type RequestHeaders = Record<string, string>;
/** En-têtes d'une réponse (plusieurs valeurs possibles). */
export type ResponseHeaders = Record<string, string[]>;

/**
 * Détails d'une requête d'une vue web, copiés par Mire depuis ceux d'Electron : seulement ces champs (jamais la page
 * ni le cadre eux-mêmes). `webContentsId` désigne la vue web ; `ExtensionSession.pageUrl` en donne l'adresse.
 */
export interface RequestDetails {
  id?: number;
  url: string;
  method?: string;
  resourceType?: string;
  referrer?: string;
  timestamp?: number;
  webContentsId?: number;
  frameId?: number;
  statusCode?: number;
  statusLine?: string;
  requestHeaders?: RequestHeaders;
  responseHeaders?: ResponseHeaders;
}

/** Réponse d'une extension pour une requête (la même forme que les réponses de `webRequest`). */
export interface RequestResponse {
  cancel?: boolean;
  redirectURL?: string;
  requestHeaders?: RequestHeaders;
  responseHeaders?: ResponseHeaders;
  statusLine?: string;
}

export type WebRequestHandler = (details: RequestDetails) => RequestResponse | void | Promise<RequestResponse | void>;

export interface WebRequestHandlers {
  onBeforeRequest?: WebRequestHandler;
  onBeforeSendHeaders?: WebRequestHandler;
  onHeadersReceived?: WebRequestHandler;
}

export type WebRequestEvent = keyof WebRequestHandlers;

/**
 * Ce que Mire donne à une extension quand il la branche sur les vues web (`attach`). Rien d'autre : ni la session
 * d'Electron, ni la fenêtre de Mire, ni ses pages ; pas de script de préchargement à soi (le script d'avant-page passe
 * par `beforePageScript`).
 */
export interface ExtensionSession {
  /** Adresse de la page d'une vue web de Mire ('' : ce n'est pas une vue web de Mire, ou elle est fermée). */
  pageUrl(webContentsId: number): string;
  /** Identité d'origine du moteur (Electron, sans le nom de Mire) ; les vues web, elles, s'annoncent comme Chrome. */
  readonly nativeUserAgent: string;
}

/**
 * Ce qu'une page montre à une extension pour le masquage (`cosmetics`), relevé par le préchargement des vues web de
 * Mire. `url` est l'adresse du cadre qui demande, lue par Mire (pas par la page). Le premier relevé d'une page
 * (`first`), avant son contenu, n'a ni classe, ni identifiant, ni lien ; les suivants ne portent que ce qui est apparu
 * depuis le précédent. Listes bornées par Mire (1 000 textes au plus chacune).
 */
export interface CosmeticPage {
  url: string;
  first: boolean;
  /** Classes des éléments (`class`). */
  classes: string[];
  /** Identifiants des éléments (`id`). */
  ids: string[];
  /** Liens des éléments (`href`), tels qu'écrits dans la page. */
  hrefs: string[];
}

/** Masquage rendu par une extension : du CSS, que Mire insère dans le cadre qui a envoyé le relevé (256 Kio au plus). */
export interface CosmeticResult {
  css?: string;
}

/**
 * Extension des vues web (contribution `webExtensions`, niveau `privileged`, permission `webViews`) : agit sur les
 * requêtes réseau des sites ouverts dans Mire, fournit un script exécuté avant le code des pages, annule une
 * navigation et compte ce qu'elle bloque. Mire vérifie ce qu'elle rend (une réponse mal formée est ignorée) et ne
 * l'appelle plus dès que le plugin est désactivé.
 */
export interface WebExtension {
  id: string;
  /** Branchement sur les vues web de Mire (au démarrage, ou dès que le plugin est activé) : `session` est tout ce qu'il reçoit. */
  attach(session: ExtensionSession): void;
  detach(): void;
  webRequest?: WebRequestHandlers;
  /**
   * Script à exécuter dans la page avant son propre code ('' : rien). `url` : adresse du cadre ; `topUrl` : celle de
   * la page qui le contient (la même pour le cadre principal).
   */
  beforePageScript?(url: string, topUrl: string): string;
  /** Navigation de `from` vers `url` à annuler (true) : redirection publicitaire, par exemple. */
  guardNavigation?(url: string, from: string): boolean;
  /** Nombre d'éléments bloqués dans une page (identifiant de webContents). */
  blockedCount?(webContentsId: number): number;
  /** Nouvelle page dans la vue : le compteur repart de zéro. */
  resetPage?(webContentsId: number): void;
  /** L'extension agit-elle sur cette page (bouclier de la barre du site) ? */
  activeOn?(url: string): boolean;
  /**
   * Bouclier de la barre du site : l'utilisateur active ou désactive l'extension sur le site de cette page (la page
   * est ensuite rechargée). Rend le nouvel état (true : elle agit). Sans ce crochet, le bouclier n'est pas montré.
   */
  toggleSite?(url: string): boolean | Promise<boolean>;
  /**
   * Masquage d'après la page : CSS à insérer dans le cadre qui a envoyé le relevé (ses éléments à cacher). Sans
   * extension qui déclare ce crochet, les pages ne relèvent ni n'envoient rien. Aucun script n'est injecté pour lui.
   */
  cosmetics?(page: CosmeticPage): CosmeticResult | void | Promise<CosmeticResult | void>;
}

// ---------------------------------------------------------------------------------------------------------------
// Fournisseurs de téléchargements (`downloaders`, niveau `privileged`, P5-18)

/** Résultat d'un ajout de téléchargement (`external` : confié à un logiciel du système ; `duplicate` : déjà en cours). */
export type DownloadAddResult = { ok: true; id?: string; external?: boolean; duplicate?: boolean } | { ok: false; error: string };

/**
 * Téléchargement confié par Mire à un fournisseur (`start`). Mire garde la fiche (file des téléchargements, affichage,
 * reprise après redémarrage) ; le fournisseur ne fait que le transfert.
 */
export interface DownloadJob {
  /** Identifiant de la fiche : le même à chaque relance (pause, redémarrage de Mire). */
  id: string;
  /**
   * Ce qui est demandé : un lien d'un schéma déclaré par la contribution (`magnet:?…`), ou le nom d'un fichier d'un
   * type déclaré (`exemple.torrent`) dont `file` porte le contenu.
   */
  source: string;
  /** Contenu du fichier demandé (type déclaré), lu par Mire : le fournisseur ne reçoit jamais son chemin. */
  file?: Uint8Array;
  /**
   * Dossier où écrire, désigné par Mire (dossier des téléchargements, ou celui d'une console) : le seul où le
   * fournisseur écrit. Les fichiers annoncés à la fin (`done`) doivent s'y trouver.
   */
  dir: string;
  /** Données de reprise gardées par Mire (`saveResume`), à la relance d'une fiche qui en a. */
  resume?: Uint8Array;
}

/** Avancement d'un téléchargement : chaque champ est facultatif ; Mire ignore une valeur mal formée. */
export interface DownloadProgress {
  /** Nom affiché, et nom du fichier ou du dossier écrit dans `dir` (un nom, jamais un chemin). */
  name?: string;
  /** Octets reçus et taille totale (0 : inconnue). */
  received?: number;
  total?: number;
  /** Octets par seconde. */
  speed?: number;
  /** Nombre de pairs (torrents). */
  peers?: number;
  /** Temps restant estimé, en millisecondes. */
  eta?: number;
  /** Nombre de fichiers. */
  files?: number;
}

/**
 * Ce que Mire donne à un fournisseur (`attach`) : de quoi faire avancer ses fiches, et rien d'autre (ni les fiches des
 * autres, ni la configuration, ni fenêtre ou session d'Electron). Un appel pour une fiche qui n'est pas confiée à ce
 * fournisseur est ignoré.
 */
export interface DownloadProviderHost {
  /** Avancement (la fiche passe « en cours »). */
  progress(id: string, progress: DownloadProgress): void;
  /**
   * Transfert terminé : `files`, chemins relatifs au dossier `dir` de la demande. Mire vérifie qu'ils y sont (sans
   * lien symbolique), puis fait la fin d'un téléchargement (décompression pour une console, programme d'installation,
   * annonce). Rendu une fois la fin faite.
   */
  done(id: string, files: string[]): Promise<void>;
  /** Échec : `message`, montré à l'utilisateur. */
  failed(id: string, message: string): void;
  /** Données de reprise (un `.torrent` obtenu d'un lien magnet, par exemple ; 16 Mio au plus), gardées avec la fiche. */
  saveResume(id: string, data: Uint8Array): void;
}

/**
 * Fournisseur de téléchargements (contribution `downloaders`) : prend les liens des schémas (`schemes`) et les fichiers
 * des types (`fileTypes`) que sa contribution déclare dans le manifeste, jamais `http:` ni `https:` (téléchargements
 * du cœur). Code sensible : seulement d'un plugin `privileged` inclus avec Mire ou venu du dépôt officiel. Branché dès
 * que le plugin est actif, débranché quand il est désactivé (ses fiches attendent son retour).
 */
export interface DownloadProvider {
  readonly id: string;
  /** Branchement, avant toute demande. */
  attach(host: DownloadProviderHost): void;
  /**
   * Clé du contenu demandé (empreinte d'un torrent…), `null` si inconnue : Mire n'ouvre pas une seconde fiche pour un
   * contenu déjà dans la liste. Facultatif.
   */
  identify?(job: Omit<DownloadJob, 'id' | 'dir'>): string | null | Promise<string | null>;
  /** Démarre ou reprend le transfert (une erreur levée met la fiche en échec). */
  start(job: DownloadJob): void | Promise<void>;
  /** Pause : le transfert s'arrête, les fichiers restent. */
  pause(id: string): void | Promise<void>;
  /** Annulation ; `removeFiles` : supprimer ce qui a été écrit pour cette fiche (dans son `dir`). */
  cancel(id: string, removeFiles: boolean): void | Promise<void>;
  /** La fiche a-t-elle un transfert (ou un partage) en cours ? */
  isLive(id: string): boolean;
  /** Arrêt de Mire ou du plugin : tout s'arrête, sans rien supprimer. */
  stop(): void | Promise<void>;
}

// ---------------------------------------------------------------------------------------------------------------
// Module d'un plugin de code

/** Interface fournie pour chaque nature de contribution de code. */
export interface CodeContributionTypes {
  sources: ElementSource;
  /** Fiches (`MetadataProvider`) ou programme de la télévision (nature `tv`, `TvGuideProvider`). */
  metadata: MetadataProvider | TvGuideProvider;
  taggers: Tagger;
  search: SearchProvider;
  subtitles: SubtitleProvider;
  webExtensions: WebExtension;
  downloaders: DownloadProvider;
}

/**
 * Ce que le fichier `main` d'une contribution exporte par défaut : une fonction qui reçoit le contexte du plugin et
 * rend la contribution. Forme provisoire : l'hôte de plugins (P3-03) la confirme ou la précise.
 */
export type ContributionFactory<K extends keyof CodeContributionTypes> = (ctx: PluginContext) => CodeContributionTypes[K] | Promise<CodeContributionTypes[K]>;
