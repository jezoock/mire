/**
 * Contexte fourni à un plugin de code (architecture cible, « Niveaux de sécurité et exécution ») : tout ce qu'il peut
 * faire passe par lui. Chaque appel est relayé au processus principal, qui applique les permissions du manifeste.
 * Types seulement : l'implémentation et l'application des permissions viennent avec l'hôte de plugins (P3-03, P3-04).
 */

/**
 * Options d'une requête HTTP. `PROPFIND` (P6-12a) liste un dossier WebDAV : corps XML en texte, profondeur par l'en-tête
 * `Depth` (`0` ou `1`) ; la réponse attendue est `207` (Multi-Status), rendue comme toute réponse 2xx.
 */
export interface HttpRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'PROPFIND';
  headers?: Record<string, string>;
  /** Corps de la requête : texte, ou objet envoyé en JSON. */
  body?: string | Record<string, unknown> | unknown[];
  /** Délai en millisecondes avant abandon. */
  timeout?: number;
  /**
   * Taille maximale du corps de la réponse, en octets : 8 Mio par défaut, 64 Mio au plus (une grande liste de
   * chaînes, par exemple). Au-delà de 8 Mio, Mire ne fait qu'une telle lecture à la fois par plugin.
   */
  maxBytes?: number;
  /**
   * Forme du corps de la réponse, pour `request` seulement (P6-24b) : `text` (par défaut), ou `bytes` pour un fichier
   * compressé ou binaire (`HttpBytesResponse`), avec les mêmes bornes (`maxBytes`, délai).
   */
  responseType?: 'text' | 'bytes';
}

/**
 * Options de lecture d'un fichier. Avec `length` (P6-02), seule une partie du fichier est lue : `length` octets au plus
 * à partir de `offset` (moins à la fin du fichier, rien au-delà) ; la taille du fichier n'est alors pas limitée.
 */
export interface ReadOptions {
  /** Taille maximale du fichier, en octets : 8 Mio par défaut, 64 Mio au plus (comme `HttpRequestOptions.maxBytes`). */
  maxBytes?: number;
  /** Début de la partie lue, en octets (0 par défaut) ; seulement avec `length`. */
  offset?: number;
  /** Nombre d'octets lus au plus, `maxBytes` au plus. */
  length?: number;
}

/** Réponse d'une requête HTTP. */
export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  /** Corps de la réponse, en texte. */
  text: string;
}

/** Réponse d'une requête HTTP demandée en octets (`responseType: 'bytes'`, P6-24b). */
export interface HttpBytesResponse {
  status: number;
  headers: Record<string, string>;
  /** Corps de la réponse, tel que le serveur le donne (une fois son `Content-Encoding` éventuel décodé). */
  bytes: Uint8Array;
}

/**
 * Client HTTP : refuse tout hôte absent de `permissions.hosts`, sauf les adresses que l'utilisateur a données (un
 * emplacement de la bibliothèque lu par le plugin, un réglage `url`) : même origine, même chemin ou en dessous. `getJson` et `getText` lèvent une erreur pour un
 * code autre que 2xx, sauf 404 qui rend `null`.
 */
export interface PluginHttp {
  request(url: string, options: HttpRequestOptions & { responseType: 'bytes' }): Promise<HttpBytesResponse>;
  request(url: string, options?: HttpRequestOptions & { responseType?: 'text' }): Promise<HttpResponse>;
  getJson<T = unknown>(url: string, options?: HttpRequestOptions): Promise<T | null>;
  getText(url: string, options?: HttpRequestOptions): Promise<string | null>;
}

/** Entrée d'un dossier parcouru. */
export interface FileEntry {
  /** Chemin complet. */
  path: string;
  /** Taille en octets. */
  size: number;
  /** Date de dernière modification (millisecondes depuis 1970). */
  modified: number;
  /** Vrai : `path` est le dossier d'un jeu (`folderMarkers`), pas un fichier. */
  folder?: boolean;
}

/** Fichier trouvé par un parcours sans détails (`details: false`) : son chemin seulement. */
export interface FilePath {
  /** Chemin complet. */
  path: string;
  /** Vrai : `path` est le dossier d'un jeu (`folderMarkers`), pas un fichier. */
  folder?: boolean;
}

/** Options d'un parcours de dossier. */
export interface WalkOptions {
  /** Extensions gardées, sans le point (`mkv`, `mp3`) ; toutes si absent. */
  extensions?: string[];
  /** Profondeur maximale (illimitée si absent). */
  depth?: number;
  /** Nombre maximal de fichiers rendus (150 000 au plus). */
  limit?: number;
  /** Ignore les dossiers dont le nom commence par `.` ou `$` (cachés, système) et les fichiers commençant par `.`. */
  skipHidden?: boolean;
  /**
   * Taille et date de chaque fichier (vrai par défaut). `false` : chemins seuls, parcours bien plus rapide sur un
   * grand dossier (Mire ne lit plus chaque fichier).
   */
  details?: boolean;
  /**
   * Repères d'un jeu rangé en dossier (P7-10), forme de `SourceConsole.folderMarkers` (8 au plus) : un sous-dossier qui
   * en contient un est rendu lui-même (`folder: true`, taille 0), à la place de tout ce qu'il contient ; `extensions`
   * ne s'applique pas à lui. Le dossier de départ n'est jamais un jeu.
   */
  folderMarkers?: string[];
}

/**
 * Fichiers : ne lit que les dossiers accordés par l'utilisateur, en passant par la politique d'accès de Mire.
 * `walk` parcourt les dossiers dans le processus principal, pour ne pas faire transiter chaque fichier.
 */
export interface PluginFiles {
  /** Demande à l'utilisateur l'accès à un dossier ; le chemin accordé, ou `null` s'il refuse. */
  requestFolder(purpose: string): Promise<string | null>;
  readText(path: string, options?: ReadOptions): Promise<string>;
  readBytes(path: string, options?: ReadOptions): Promise<Uint8Array>;
  exists(path: string): Promise<boolean>;
  /** Taille et date d'un fichier (P6-01) ; `null` s'il n'existe pas ou n'est pas un fichier. */
  stat(path: string): Promise<FileEntry | null>;
  walk(root: string, options: WalkOptions & { details: false }): Promise<FilePath[]>;
  walk(root: string, options?: WalkOptions): Promise<FileEntry[]>;
}

/** Stockage du plugin (`userData/plugin-data/<id>/`) : des valeurs JSON rangées par clé. */
export interface PluginStorage {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

/** Valeur d'un réglage du plugin. */
export type SettingValue = string | number | boolean | string[];

/** Réglages du plugin (`settings` du manifeste), rangés sous `plugins.<id>` dans la configuration. */
export interface PluginSettings {
  /** Valeur d'un réglage ; celle par défaut du manifeste s'il n'a pas été changé. */
  get<T extends SettingValue = SettingValue>(key: string): T | undefined;
  /**
   * Change un réglage déclaré par le manifeste du plugin (`null` : valeur par défaut). Mire vérifie la valeur d'après
   * le type déclaré (erreur sinon) et l'enregistre sous `plugins.<id>` ; `get` la rend une fois la promesse tenue, et
   * `onChange` est appelé comme pour un changement fait dans les Réglages. Un réglage `url` est refusé, même pour le
   * vider : seul l'utilisateur le change (P6-24b).
   */
  set(key: string, value: SettingValue | null): Promise<void>;
  /** Prévient quand un réglage change ; rend de quoi arrêter d'écouter. */
  onChange(listener: (key: string) => void): () => void;
}

/** Journal du plugin, préfixé de son identifiant. */
export interface PluginLog {
  info(message: string, ...details: unknown[]): void;
  warn(message: string, ...details: unknown[]): void;
  error(message: string, ...details: unknown[]): void;
}

/** Nature de ce qui a été lu : film, épisode de série, autre vidéo, ou son (morceau, radio, podcast). */
export type PlaybackKind = 'movie' | 'episode' | 'video' | 'audio';

/**
 * Fin de lecture d'un élément de la bibliothèque dans un lecteur de Mire (événement `playback.ended`, P7-07) : lu
 * jusqu'au bout, arrêté, ou remplacé par un autre. Rien d'autre que ces champs ; ceux que Mire ne connaît pas sont
 * absents.
 */
export interface PlaybackEnded {
  /** Clé de l'élément dans le catalogue. Elle contient souvent le chemin ou l'adresse du fichier : ne pas l'envoyer. */
  key: string;
  kind: PlaybackKind;
  /** Titre de l'élément, à défaut son nom sans extension. */
  title: string;
  series?: string;
  season?: number;
  episode?: number;
  /** Identifiants connus, tirés des infos `imdbId`, `tmdbId` et `tvdbId` de l'élément quand un plugin les donne. */
  ids?: { imdb?: string; tmdb?: string; tvdb?: string };
  /** Où la lecture s'est arrêtée, en secondes ; égale à `duration` quand tout a été lu. */
  position: number;
  /** Durée, en secondes ; `null` si elle n'est pas connue (radio, direct). */
  duration: number | null;
}

/**
 * Événements de Mire qu'un plugin peut écouter : `language` (`{ language }`, langue de l'interface changée) ;
 * `systems` (`{ systems: [{ id, extensions }] }`, consoles ajoutées par les plugins actifs, P6-25a), envoyé au
 * démarrage du plugin quand il y en a, puis à chaque changement ; `playback.ended` (`PlaybackEnded`, P7-07), seulement
 * pour un plugin qui déclare la permission `playback` et que l'utilisateur a accepté : sans cela, l'abonnement est
 * permis mais rien n'arrive.
 */
export interface PluginEvents {
  /** Abonnement à un événement ; rend de quoi se désabonner. */
  on(event: 'playback.ended', listener: (payload: PlaybackEnded) => void): () => void;
  on(event: string, listener: (payload: unknown) => void): () => void;
}

/** Contexte d'un plugin de code. */
export interface PluginContext {
  /** Identifiant du plugin. */
  readonly id: string;
  /** Version du plugin. */
  readonly version: string;
  /** Langue de l'interface (code BCP 47). */
  readonly locale: string;
  readonly http: PluginHttp;
  readonly files: PluginFiles;
  readonly storage: PluginStorage;
  readonly settings: PluginSettings;
  readonly log: PluginLog;
  readonly events: PluginEvents;
}
