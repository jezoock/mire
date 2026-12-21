/**
 * API des thèmes avec leur propre code (P4-27, D-23) : messages échangés entre un thème, chargé dans un cadre isolé
 * (`mire-theme://<id>/…`), et l'interface de Mire, par un `MessagePort`. Publiée dans `@mire/plugin-sdk` avec son
 * client (`theme-client.ts`) ; l'interface de Mire en lit les mêmes constantes.
 *
 * Poignée de main :
 * 1. le thème envoie `{ "mire-theme": "ready" }` à `window.parent` ;
 * 2. Mire répond par `{ "mire-theme": "port" }` avec un port (`MessageChannel`), au seul cadre du thème ;
 * 3. sur ce port, le thème annonce les versions qu'il sait parler (`hello`) ; Mire répond par la version servie
 *    (`welcome`) ou un refus (`refused`), puis le thème appelle des méthodes (`call` → `result`) et reçoit des
 *    événements (`event`).
 *
 * Les éléments et les regroupements sont désignés par des identifiants opaques, valables le temps de la page du
 * thème : aucun chemin de fichier n'est montré au thème.
 *
 * Version 2 (P4-27b), qui contient la version 1 : actions (ouvrir, lire ou lancer un élément, l'éditeur de ses infos,
 * les écrans du cœur, la lecture et son état) et entrées (la manette, et les touches reçues par Mire quand le thème est
 * affiché). Une action n'est permise que si le thème est l'écran affiché (sinon : `inactive`) ; ouvrir un élément, son
 * éditeur ou un écran demande en plus une entrée récente de l'utilisateur (sinon : `no-input`). Ressources : images des
 * éléments par des adresses du cœur, stockage propre au thème (borné : `quota`), réglages déclarés dans le manifeste.
 */
import type { InfoValue, OpenKind } from './element.ts';

/** Version de l'API servie par ce SDK. */
export const THEME_API_VERSION = 2;
/** Versions que Mire sait servir (la plus haute commune est choisie). */
export const THEME_API_VERSIONS: readonly number[] = [1, 2];
/** Clé des messages de la poignée de main échangés par `postMessage` entre le cadre et Mire. */
export const THEME_HANDSHAKE_KEY = 'mire-theme';

/** Méthodes de la version 1, en lecture seule. */
export const THEME_METHODS_V1 = ['app.info', 'pages.list', 'pages.level', 'elements.get', 'tags.list', 'lists.list', 'search'] as const;
/** Méthodes de la version 2 : celles de la version 1, et les actions. */
export const THEME_METHODS_V2 = [
  ...THEME_METHODS_V1,
  'elements.open',
  'elements.edit',
  'screens.open',
  'playback.state',
  'playback.control',
  'storage.get',
  'storage.set',
  'storage.remove',
  'storage.keys',
  'settings.get',
] as const;
export type ThemeMethod = (typeof THEME_METHODS_V2)[number];
/** Événements de la version 1 : un contenu a pu changer, à redemander. */
export const THEME_EVENTS_V1 = ['pages.changed', 'lists.changed', 'language.changed'] as const;
/**
 * Événements de la version 2 : la lecture a changé (à redemander), le thème est affiché ou caché (`{ visible }`), une
 * entrée (`ThemeInput`).
 */
export const THEME_EVENTS_V2 = [...THEME_EVENTS_V1, 'playback.changed', 'view.changed', 'input'] as const;
export type ThemeEvent = (typeof THEME_EVENTS_V2)[number];

/** Méthodes servies dans une version. */
export function themeMethods(version: number): readonly ThemeMethod[] {
  return version >= 2 ? THEME_METHODS_V2 : THEME_METHODS_V1;
}

/** Événements envoyés dans une version. */
export function themeEvents(version: number): readonly ThemeEvent[] {
  return version >= 2 ? THEME_EVENTS_V2 : THEME_EVENTS_V1;
}

/** Écrans du cœur qu'un thème peut ouvrir ; ils s'affichent à la place du thème, le retour y ramène. */
export const THEME_SCREENS = ['settings', 'centre', 'search', 'explorer'] as const;
export type ThemeScreen = (typeof THEME_SCREENS)[number];

/**
 * Commandes de la lecture en cours (la vidéo ouverte, sinon la musique) : `seek` avance ou recule de `value` secondes,
 * `volume` règle le volume (de 0 à 1) ; `stop` ferme le lecteur.
 */
export const THEME_PLAYBACK_COMMANDS = ['pause', 'resume', 'toggle', 'seek', 'volume', 'next', 'previous', 'stop'] as const;
export type ThemePlaybackCommand = (typeof THEME_PLAYBACK_COMMANDS)[number];

/**
 * Boutons de la manette transmis au thème. Restent au cœur, et ne sont jamais transmis : Affichage (`select`) et le
 * bouton central (`home`), qui ouvrent les Réglages de Mire, et la combinaison du mode secours (Affichage + Menu).
 */
export const THEME_PAD_BUTTONS = ['up', 'down', 'left', 'right', 'a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'start'] as const;
export type ThemePadButton = (typeof THEME_PAD_BUTTONS)[number];

/** Bornes vérifiées par Mire (au-delà : `too-large`, `busy` ou `invalid-args`). */
export const THEME_LIMITS = {
  /** Taille d'un message du thème, en JSON. */
  message: 64 * 1024,
  /** Appels en cours à la fois. */
  pending: 16,
  /** Longueur d'un identifiant (page, élément, regroupement, curseur). */
  id: 256,
  /** Longueur d'une recherche. */
  query: 200,
  /** Résultats d'une recherche, au plus. */
  searchLimit: 200,
  /** Avance ou recul d'une commande `seek`, en secondes, au plus. */
  seek: 24 * 3600,
  /**
   * Délai, en millisecondes, après une entrée de l'utilisateur pendant lequel un thème peut ouvrir un élément, son
   * éditeur ou un écran du cœur (au-delà : `no-input`).
   */
  inputWindow: 2000,
  /** Stockage propre à un thème : taille totale (en JSON), nombre de clés, longueur d'une clé, profondeur d'une valeur. */
  storage: 512 * 1024,
  storageKeys: 1000,
  storageKey: 128,
  storageDepth: 32,
} as const;

/** Raisons d'un refus d'appel. */
/**
 * Raisons d'un refus d'appel. `inactive` : le thème n'est pas affiché ; `no-input` : ouvrir un élément, son éditeur ou
 * un écran du cœur demande une entrée récente de l'utilisateur (`THEME_LIMITS.inputWindow`).
 */
export type ThemeErrorCode = 'unknown-method' | 'invalid-args' | 'too-large' | 'busy' | 'not-found' | 'failed' | 'inactive' | 'no-input' | 'quota';

/** Valeur gardée par le stockage d'un thème : du JSON. */
export type ThemeStorageValue = null | boolean | number | string | ThemeStorageValue[] | { [key: string]: ThemeStorageValue };

/**
 * Réglages d'un thème, déclarés dans le manifeste de son plugin (`settings`) et modifiés dans les Réglages de Mire :
 * leurs valeurs, sans les secrets, les chemins ni les adresses. Les relire quand le thème redevient visible (`view.changed`).
 */
export type ThemeSettings = Record<string, string | number | boolean | string[]>;

/** Champs d'image d'un élément servis à un thème. */
export const THEME_IMAGE_FIELDS = ['poster', 'background', 'logo'] as const;
export type ThemeImageField = (typeof THEME_IMAGE_FIELDS)[number];

/** Élément vu par un thème : ni chemin, ni adresse, ni source. */
export interface ThemeElement {
  /** Identifiant opaque, valable le temps de la page du thème. */
  id: string;
  name: string;
  /** Genre de l'élément : fichier, site, jeu, programme ou flux. */
  kind: OpenKind;
  tags: string[];
  infos: Record<string, InfoValue>;
  /** Date d'ajout (millisecondes). */
  added: number;
  /**
   * Version 2 : images de l'élément (fichiers locaux seulement), par des adresses `mire-theme://<thème>/_core/image/…`
   * délivrées par Mire, à utiliser telles quelles (`<img src>`, CSS) ; valables le temps de la session de Mire.
   */
  images?: Partial<Record<ThemeImageField, string>>;
  /** L'élément n'est plus disponible (source absente). */
  unavailable?: true;
}

export interface ThemePage {
  id: string;
  /** Nom dans la langue de l'interface. */
  name: string;
  icon?: string;
  /** Page épinglée au menu, et son rang. */
  pinned: boolean;
  order?: number;
}

export interface ThemeGroup {
  /** Identifiant opaque du regroupement, à repasser à `pages.level`. */
  ref: string;
  name: string;
  count: number;
}

export type ThemePageLevel = {
  page: string;
  total: number;
  /** Curseur de la tranche suivante, ou `null`. */
  next: string | null;
} & ({ kind: 'groups'; groups: ThemeGroup[] } | { kind: 'elements'; elements: ThemeElement[] });

export interface ThemeTag {
  id: string;
  name: string;
  count: number;
}

export interface ThemeList {
  /** Identifiant de la liste ; ses éléments : `pages.level('list:<id>')`. */
  id: string;
  name: string;
  count: number;
}

export interface ThemeSearchResult {
  query: string;
  total: number;
  groups: { page: string | null; name: string; total: number; elements: ThemeElement[] }[];
}

export interface ThemeAppInfo {
  apiVersion: number;
  /** Langue de l'interface (`fr`, `en`…). */
  language: string;
}

/** État de la lecture en cours : la vidéo ouverte, sinon la musique (`kind: null` : rien). */
export interface ThemePlaybackState {
  kind: 'video' | 'music' | null;
  playing: boolean;
  /** Position et durée, en secondes (durée `null` si elle n'est pas connue). */
  position: number;
  duration: number | null;
  /** Volume, de 0 à 1. */
  volume: number;
  /** Nom de ce qui est lu, sans chemin. */
  title: string | null;
}

/**
 * Entrée transmise au thème (événement `input`) : un bouton de la manette (`repeat` : bouton maintenu), ou une touche
 * reçue par Mire alors que le thème est affiché (Mire donne ensuite le clavier au cadre). La souris et les touches
 * reçues par le cadre lui-même sont celles de son document.
 */
export type ThemeInput = { device: 'pad'; button: ThemePadButton; repeat: boolean } | { device: 'key'; key: string };

/** Données de l'événement `view.changed`. */
export interface ThemeView {
  visible: boolean;
}

/** Messages du thème vers Mire, sur le port. */
export type ThemeToCore = { type: 'hello'; versions: number[] } | { type: 'call'; id: number; method: string; args: unknown[] };

/** Messages de Mire vers le thème, sur le port. */
export type CoreToTheme =
  | { type: 'welcome'; version: number; methods: string[]; events: string[] }
  | { type: 'refused'; code: 'version' | 'protocol' }
  | { type: 'result'; id: number; ok: true; value: unknown }
  | { type: 'result'; id: number; ok: false; error: ThemeErrorCode }
  | { type: 'event'; name: ThemeEvent; data?: ThemeInput | ThemeView };
