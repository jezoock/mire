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
 */
import type { InfoValue, OpenKind } from './element.ts';

/** Version de l'API servie par ce SDK. */
export const THEME_API_VERSION = 1;
/** Versions que Mire sait servir (la plus haute commune est choisie). */
export const THEME_API_VERSIONS: readonly number[] = [1];
/** Clé des messages de la poignée de main échangés par `postMessage` entre le cadre et Mire. */
export const THEME_HANDSHAKE_KEY = 'mire-theme';

/** Méthodes de la version 1, en lecture seule. */
export const THEME_METHODS_V1 = ['app.info', 'pages.list', 'pages.level', 'elements.get', 'tags.list', 'lists.list', 'search'] as const;
export type ThemeMethod = (typeof THEME_METHODS_V1)[number];
/** Événements de la version 1 : un contenu a pu changer, à redemander. */
export const THEME_EVENTS_V1 = ['pages.changed', 'lists.changed', 'language.changed'] as const;
export type ThemeEvent = (typeof THEME_EVENTS_V1)[number];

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
} as const;

/** Raisons d'un refus d'appel. */
export type ThemeErrorCode = 'unknown-method' | 'invalid-args' | 'too-large' | 'busy' | 'not-found' | 'failed';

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

/** Messages du thème vers Mire, sur le port. */
export type ThemeToCore = { type: 'hello'; versions: number[] } | { type: 'call'; id: number; method: string; args: unknown[] };

/** Messages de Mire vers le thème, sur le port. */
export type CoreToTheme =
  | { type: 'welcome'; version: number; methods: string[]; events: string[] }
  | { type: 'refused'; code: 'version' | 'protocol' }
  | { type: 'result'; id: number; ok: true; value: unknown }
  | { type: 'result'; id: number; ok: false; error: ThemeErrorCode }
  | { type: 'event'; name: ThemeEvent };
