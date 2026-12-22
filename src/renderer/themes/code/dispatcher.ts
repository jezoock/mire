/**
 * Aiguilleur de l'API des thèmes avec code (P4-27a), côté interface de Mire : reçoit les messages du port d'un thème,
 * négocie la version, puis répond aux appels d'une liste fermée de méthodes. Chaque méthode vérifie ses arguments
 * (types, bornes, tailles) et n'appelle que des méthodes existantes de l'API de l'interface (`api/`) ou, pour les
 * actions de la version 2 (P4-27b), les contrôleurs de l'interface (`ThemeActionsSource`) : aucune nouvelle méthode
 * IPC, aucun accès aux fichiers, aux réglages de Mire ou des plugins, ni aux secrets. Un message mal formé est ignoré
 * (ou refusé, pour un appel) et signalé une fois dans la console.
 *
 * Ce que le thème reçoit est filtré : un élément est désigné par un identifiant opaque (sa clé contient souvent un
 * chemin), sans `open` (chemin ou adresse), sans source, sans images (P4-27b : adresses délivrées par le cœur) et sans
 * les infos qui révèlent un dossier, un serveur ou une adresse. Un regroupement est désigné par un identifiant opaque
 * plutôt que par ses valeurs.
 */
import type { Element, InfoValue, ListSummary, PageDefinition, PagePath, PageLevel, SearchResult, TagSummary } from '@mire/shared';
import type { MireApi } from '../../api/index.ts';
import {
  THEME_API_VERSIONS,
  THEME_IMAGE_FIELDS,
  THEME_LIMITS,
  THEME_PAD_BUTTONS,
  THEME_PLAYBACK_COMMANDS,
  THEME_SCREENS,
  themeEvents,
  themeMethods,
} from '../../../../packages/plugin-sdk/src/theme-api.ts';
import type {
  CoreToTheme,
  ThemeImageField,
  ThemeInput,
  ThemePlaybackCommand,
  ThemeSettings,
  ThemeStorageValue,
  ThemePlaybackState,
  ThemeScreen,
  ThemeElement,
  ThemeErrorCode,
  ThemeEvent,
  ThemeGroup,
  ThemeList,
  ThemeMethod,
  ThemePage,
  ThemePageLevel,
  ThemeSearchResult,
  ThemeTag,
} from '../../../../packages/plugin-sdk/src/theme-api.ts';

/** Méthodes de l'API de l'interface (`api/`) dont l'aiguilleur a besoin, et rien d'autre. */
export type ThemeApiSource = Pick<
  MireApi,
  'pagesList' | 'catalogPage' | 'catalogElement' | 'tagsList' | 'listsList' | 'catalogSearch' | 'onPagesChange' | 'onListsChange' | 'onLanguageChange'
>;

/**
 * Actions de la version 2, faites par les contrôleurs de l'interface (P4-27b) ; les éléments y sont désignés par leur
 * clé du catalogue, que le thème ne voit jamais.
 */
export interface ThemeActionsSource {
  /** Le thème est-il l'écran affiché ? Sinon, ses actions sont refusées (`inactive`). */
  active(): boolean;
  /**
   * L'utilisateur vient-il d'agir sur la fenêtre (clic ou touche, dans le cadre compris : activation par l'utilisateur
   * du navigateur) ? Avec les entrées transmises par Mire, c'est ce qui permet au thème d'ouvrir quelque chose.
   */
  userActive(): boolean;
  /** Ouvre, lit ou lance un élément ; faux s'il est introuvable. */
  open(key: string): Promise<boolean>;
  /** Ouvre l'éditeur des infos d'un élément ; faux s'il est introuvable. */
  edit(key: string): Promise<boolean>;
  screen(name: ThemeScreen): void;
  playback(): ThemePlaybackState;
  /** Commande de la lecture en cours ; faux si rien n'est lu. */
  control(command: ThemePlaybackCommand, value: number | null): boolean;
  /** Abonnement : la lecture a changé ; rend la fonction de désabonnement. */
  onPlaybackChange(listener: () => void): () => void;
}

/** Ressources propres au thème servi (P4-27b) : son stockage, ses réglages, les adresses des images des éléments. */
export interface ThemeResourcesSource {
  /** Stockage du thème : le texte JSON gardé, ou `null` ; `write` le remplace. */
  storage: { read(): string | null; write(text: string): void };
  /** Réglages déclarés par le plugin du thème, sans les secrets ni les chemins. */
  settings(): Promise<ThemeSettings>;
  /** Adresses `mire-theme://<thème>/_core/image/…` d'images d'éléments (même ordre ; `null` : pas d'image servie). */
  images(refs: { key: string; field: ThemeImageField }[]): Promise<(string | null)[]>;
}

export interface DispatcherDeps {
  api: ThemeApiSource;
  actions: ThemeActionsSource;
  resources: ThemeResourcesSource;
  /** Texte d'un nom (texte tel quel, ou clé des catalogues). */
  text(name: string | { key: string }): string;
  language(): string;
  /** Identifiant opaque (par défaut, 128 bits aléatoires). */
  randomId?(): string;
  /** Fin de la poignée de main : version servie, ou `null` (refus). */
  onHandshake?(version: number | null): void;
  /** Message mal formé (une fois par raison) ; par défaut, un avertissement dans la console. */
  log?(reason: string): void;
  /** Horloge, en millisecondes (par défaut, `Date.now`). */
  now?(): number;
}

/** Ce que l'aiguilleur utilise d'un `MessagePort`. */
export interface PortLike {
  postMessage(message: unknown): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  close(): void;
}

/**
 * Infos jamais montrées à un thème : elles révèlent un dossier, un serveur, une liste ou des fichiers ; les paroles
 * (P6-18a), longues, ne servent qu'au lecteur de musique.
 */
export const HIDDEN_INFOS: ReadonlySet<string> = new Set(['folder', 'server', 'playlist', 'subtitles', 'lyrics']);
// Une valeur qui ressemble à un chemin ou à une adresse est retirée, quelle que soit l'info (plugins compris).
const PATH_LIKE = /^(?:[A-Za-z]:[\\/]|\\\\|\/|~\/|[a-z][a-z0-9+.-]*:\/\/|file:|smb:)/i;
/** Identifiants opaques gardés, au plus (au-delà, les plus anciens ne répondent plus : `null`). */
const MAX_HANDLES = 100_000;

class ArgsError extends Error {}
class InactiveError extends Error {}
class NoInputError extends Error {}
class QuotaError extends Error {}

/** Une valeur est-elle du JSON simple (objets ordinaires, nombres finis), de profondeur bornée ? */
function isJsonValue(v: unknown, depth = 0): v is ThemeStorageValue {
  if (depth > THEME_LIMITS.storageDepth) return false;
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (Array.isArray(v)) return v.every((x) => isJsonValue(x, depth + 1));
  if (typeof v !== 'object' || Object.getPrototypeOf(v) !== Object.prototype) return false;
  return Object.values(v as Record<string, unknown>).every((x) => isJsonValue(x, depth + 1));
}

/** Contenu du stockage gardé : un objet ; illisible ou corrompu, il repart vide. */
function parseStorage(text: string | null): Record<string, ThemeStorageValue> {
  try {
    const v: unknown = text ? JSON.parse(text) : {};
    return isObj(v) ? (v as Record<string, ThemeStorageValue>) : {};
  } catch {
    return {};
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isFailure = (v: unknown): boolean => isObj(v) && v.ok === false;

function str(v: unknown, max: number, { empty = false } = {}): string {
  if (typeof v !== 'string' || v.length > max || (!empty && !v.length)) throw new ArgsError();
  return v;
}
const optStr = (v: unknown, max: number): string | null => (v === undefined || v === null ? null : str(v, max));
function oneOf<T extends string>(v: unknown, list: readonly T[]): T {
  if (typeof v !== 'string' || !(list as readonly string[]).includes(v)) throw new ArgsError();
  return v as T;
}
/** Valeur d'une commande de lecture : `seek` (secondes, bornées) et `volume` (de 0 à 1) en exigent une, les autres aucune. */
function commandValue(command: ThemePlaybackCommand, v: unknown): number | null {
  if (command !== 'seek' && command !== 'volume') {
    if (v !== undefined && v !== null) throw new ArgsError();
    return null;
  }
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new ArgsError();
  if (command === 'seek' && Math.abs(v) > THEME_LIMITS.seek) throw new ArgsError();
  if (command === 'volume' && (v < 0 || v > 1)) throw new ArgsError();
  return v;
}

function defaultRandomId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Table d'identifiants opaques, dans les deux sens. */
function handles<T>(prefix: string, keyOf: (v: T) => string, randomId: () => string) {
  const byKey = new Map<string, string>();
  const byId = new Map<string, T>();
  return {
    of(v: T): string {
      const k = keyOf(v);
      let id = byKey.get(k);
      if (id) return id;
      if (byId.size >= MAX_HANDLES) {
        const [oldId] = byId.keys();
        byKey.delete(keyOf(byId.get(oldId)!));
        byId.delete(oldId);
      }
      id = `${prefix}${randomId()}`;
      byKey.set(k, id);
      byId.set(id, v);
      return id;
    },
    get: (id: string): T | undefined => byId.get(id),
  };
}

function safeInfos(infos: Record<string, InfoValue>): Record<string, InfoValue> {
  const out: Record<string, InfoValue> = {};
  for (const [id, v] of Object.entries(infos ?? {})) {
    if (HIDDEN_INFOS.has(id)) continue;
    if (typeof v === 'string') {
      if (!PATH_LIKE.test(v)) out[id] = v;
    } else if (Array.isArray(v)) out[id] = v.filter((s) => typeof s === 'string' && !PATH_LIKE.test(s));
    else if (typeof v === 'number' || typeof v === 'boolean') out[id] = v;
  }
  return out;
}

export interface ThemeConnection {
  /** Version servie, une fois la poignée de main faite (sinon `null`). */
  readonly version: number | null;
  /** Transmet une entrée au thème (version 2) ; faux si elle n'est pas transmise. */
  input(input: ThemeInput): boolean;
  /** Le thème est affiché ou caché (version 2). */
  view(visible: boolean): void;
  close(): void;
}

// Nom d'une touche (`ArrowUp`, `a`, `é`…) : court, sans caractère de contrôle.
const KEY_NAME = /^[^\p{C}]{1,32}$/u;
/** Une entrée est-elle de celles qu'un thème reçoit ? (Affichage, le bouton central et les touches modifiées : non.) */
function validInput(i: ThemeInput): boolean {
  if (i.device === 'pad') return (THEME_PAD_BUTTONS as readonly string[]).includes(i.button) && typeof i.repeat === 'boolean';
  return i.device === 'key' && typeof i.key === 'string' && KEY_NAME.test(i.key);
}

/** Branche un port de thème : poignée de main, appels, événements. */
export function serveThemePort(port: PortLike, deps: DispatcherDeps): ThemeConnection {
  const randomId = deps.randomId ?? defaultRandomId;
  const elements = handles<string>('e', (k) => k, randomId);
  const groups = handles<{ page: string; path: PagePath }>('g', (g) => JSON.stringify([g.page, g.path]), randomId);
  let version: number | null = null;
  let pending = 0;
  let closed = false;
  const unsubscribe: (() => void)[] = [];
  const now = deps.now ?? Date.now;
  let lastInput = -Infinity;
  const logged = new Set<string>();
  const log = (reason: string) => {
    if (logged.has(reason)) return;
    logged.add(reason);
    if (deps.log) deps.log(reason);
    else console.warn(`mire-theme : message ignoré (${reason})`);
  };

  const send = (m: CoreToTheme) => {
    if (!closed) port.postMessage(m);
  };

  /** Éléments vus par le thème (version 2 : avec les adresses de leurs images, demandées en une fois). */
  async function elementsOut(list: (Element & { unavailable?: true })[]): Promise<ThemeElement[]> {
    const out = list.map((e): ThemeElement => {
      const o: ThemeElement = { id: elements.of(e.key), name: e.name, kind: e.open.kind, tags: [...e.tags], infos: safeInfos(e.infos), added: e.added };
      if (e.unavailable) o.unavailable = true;
      return o;
    });
    if (version === null || version < 2) return out;
    const refs: { at: number; key: string; field: ThemeImageField }[] = [];
    list.forEach((e, at) => {
      for (const field of THEME_IMAGE_FIELDS) if (typeof e.images?.[field] === 'string' && e.images[field]) refs.push({ at, key: e.key, field });
    });
    if (!refs.length) return out;
    const urls = await deps.resources.images(refs.map(({ key, field }) => ({ key, field }))).catch(() => []);
    refs.forEach(({ at, field }, i) => {
      const url = urls[i];
      if (typeof url === 'string' && url.startsWith(`mire-theme://`)) (out[at].images ??= {})[field] = url;
    });
    return out;
  }

  const level = async (l: PageLevel): Promise<ThemePageLevel> => {
    const base = { page: l.page, total: l.total, next: l.next };
    if (l.kind === 'elements') return { ...base, kind: 'elements', elements: await elementsOut(l.elements) };
    const groupsOut: ThemeGroup[] = l.groups.map((g) => ({ ref: groups.of({ page: l.page, path: [...l.path, g.value] }), name: g.name, count: g.count }));
    return { ...base, kind: 'groups', groups: groupsOut };
  };

  const search = async (r: SearchResult): Promise<ThemeSearchResult> => ({
    query: r.query,
    total: r.total,
    groups: await Promise.all(r.groups.map(async (g) => ({ page: g.page, name: g.name, total: g.total, elements: await elementsOut(g.elements) }))),
  });

  // Stockage propre au thème : lu une fois, réécrit en entier à chaque changement (borné par THEME_LIMITS.storage).
  let stored: Record<string, ThemeStorageValue> | null = null;
  const store = () => (stored ??= parseStorage(deps.resources.storage.read()));
  const storageKey = (v: unknown) => str(v, THEME_LIMITS.storageKey);
  function saveStorage(next: Record<string, ThemeStorageValue>) {
    const text = JSON.stringify(next);
    if (text.length > THEME_LIMITS.storage || Object.keys(next).length > THEME_LIMITS.storageKeys) throw new QuotaError();
    deps.resources.storage.write(text);
    stored = next;
  }

  /** Clé d'un élément, d'après son identifiant opaque. */
  const keyOf = (idArg: unknown): string | undefined => elements.get(str(idArg, THEME_LIMITS.id));
  /** Une action n'est permise que si le thème est affiché. */
  const act = () => {
    if (!deps.actions.active()) throw new InactiveError();
  };
  /** Ouvrir quelque chose demande en plus une entrée récente de l'utilisateur : un thème ne le fait pas de lui-même. */
  const actOnInput = () => {
    act();
    if (now() - lastInput > THEME_LIMITS.inputWindow && !deps.actions.userActive()) throw new NoInputError();
  };

  /** Résultat d'une méthode de l'API de l'interface (`api/`) : une erreur du processus principal devient `failed`. */
  async function call<T>(p: Promise<unknown>): Promise<T> {
    const r = await p;
    if (isFailure(r)) throw new Error('failed');
    return r as T;
  }

  const methods: Record<ThemeMethod, (args: unknown[]) => Promise<unknown>> = {
    'app.info': async () => ({ apiVersion: version, language: deps.language() }),
    'pages.list': async () =>
      (await call<PageDefinition[]>(deps.api.pagesList())).map((p): ThemePage => ({
        id: p.id,
        name: deps.text(p.name),
        ...(p.icon ? { icon: p.icon } : {}),
        pinned: !!p.menu?.pinned,
        ...(typeof p.menu?.order === 'number' ? { order: p.menu.order } : {}),
      })),
    'pages.level': async ([pageArg, groupArg, cursorArg]) => {
      const page = str(pageArg, THEME_LIMITS.id);
      const ref = optStr(groupArg, THEME_LIMITS.id);
      const cursor = optStr(cursorArg, THEME_LIMITS.id);
      let path: PagePath = [];
      if (ref) {
        const g = groups.get(ref);
        if (!g || g.page !== page) return null;
        path = g.path;
      }
      const l = await call<PageLevel | null>(deps.api.catalogPage(page, path, cursor));
      return l ? await level(l) : null;
    },
    'elements.get': async ([idArg]) => {
      const key = elements.get(str(idArg, THEME_LIMITS.id));
      if (!key) return null;
      const e = await call<Element | null>(deps.api.catalogElement(key));
      return e ? (await elementsOut([e]))[0] : null;
    },
    'tags.list': async () => (await call<TagSummary[]>(deps.api.tagsList())).map((t): ThemeTag => ({ id: t.id, name: t.name, count: t.count })),
    'lists.list': async () =>
      (await call<ListSummary[]>(deps.api.listsList())).map((l): ThemeList => ({
        id: l.id,
        name: deps.text(l.name),
        count: l.count,
      })),
    search: async ([queryArg, optionsArg]) => {
      const query = str(queryArg, THEME_LIMITS.query, { empty: true });
      let limit: number | undefined;
      if (optionsArg !== undefined && optionsArg !== null) {
        if (!isObj(optionsArg) || Object.keys(optionsArg).some((k) => k !== 'limit')) throw new ArgsError();
        if (optionsArg.limit !== undefined) {
          const l = optionsArg.limit;
          if (!Number.isInteger(l) || (l as number) < 1 || (l as number) > THEME_LIMITS.searchLimit) throw new ArgsError();
          limit = l as number;
        }
      }
      return await search(await call<SearchResult>(deps.api.catalogSearch(query, limit === undefined ? {} : { limit })));
    },
    // Version 2 (P4-27b) : actions, par les contrôleurs de l'interface.
    'elements.open': async ([idArg]) => {
      const key = keyOf(idArg);
      actOnInput();
      return key ? deps.actions.open(key) : false;
    },
    'elements.edit': async ([idArg]) => {
      const key = keyOf(idArg);
      actOnInput();
      return key ? deps.actions.edit(key) : false;
    },
    'screens.open': async ([screenArg]) => {
      const screen = oneOf(screenArg, THEME_SCREENS);
      actOnInput();
      deps.actions.screen(screen);
      return true;
    },
    'playback.state': async () => {
      const p = deps.actions.playback();
      return { kind: p.kind, playing: p.playing, position: p.position, duration: p.duration, volume: p.volume, title: p.title };
    },
    'playback.control': async ([commandArg, valueArg]) => {
      const command = oneOf(commandArg, THEME_PLAYBACK_COMMANDS);
      const value = commandValue(command, valueArg);
      act();
      return deps.actions.control(command, value);
    },
    // Ressources (P4-27b) : stockage propre au thème, réglages déclarés par son plugin.
    'storage.get': async ([keyArg]) => {
      const key = storageKey(keyArg);
      return Object.hasOwn(store(), key) ? store()[key] : null;
    },
    'storage.set': async ([keyArg, value]) => {
      const key = storageKey(keyArg);
      if (!isJsonValue(value)) throw new ArgsError();
      saveStorage({ ...store(), [key]: value });
      return true;
    },
    'storage.remove': async ([keyArg]) => {
      const key = storageKey(keyArg);
      if (!Object.hasOwn(store(), key)) return false;
      const { [key]: _gone, ...rest } = store();
      saveStorage(rest);
      return true;
    },
    'storage.keys': async () => Object.keys(store()),
    'settings.get': async () => deps.resources.settings(),
  };
  /** Nombre d'arguments permis, par méthode. */
  const ARITY: Record<ThemeMethod, number> = {
    'app.info': 0,
    'pages.list': 0,
    'pages.level': 3,
    'elements.get': 1,
    'tags.list': 0,
    'lists.list': 0,
    search: 2,
    'elements.open': 1,
    'elements.edit': 1,
    'screens.open': 1,
    'playback.state': 0,
    'playback.control': 2,
    'storage.get': 1,
    'storage.set': 2,
    'storage.remove': 1,
    'storage.keys': 0,
    'settings.get': 0,
  };

  function refuse(code: 'version' | 'protocol') {
    send({ type: 'refused', code });
    close();
    deps.onHandshake?.(null);
  }

  function hello(m: Record<string, unknown>) {
    const versions = m.versions;
    if (!Array.isArray(versions) || versions.length > 16 || !versions.every((v) => Number.isInteger(v))) {
      log('hello');
      return refuse('protocol');
    }
    const common = THEME_API_VERSIONS.filter((v) => versions.includes(v));
    if (!common.length) return refuse('version');
    version = Math.max(...common);
    send({ type: 'welcome', version, methods: [...themeMethods(version)], events: [...themeEvents(version)] });
    const event = (name: ThemeEvent) => () => send({ type: 'event', name });
    unsubscribe.push(
      deps.api.onPagesChange(event('pages.changed')),
      deps.api.onListsChange(event('lists.changed')),
      deps.api.onLanguageChange(event('language.changed')),
    );
    if (version >= 2) unsubscribe.push(deps.actions.onPlaybackChange(event('playback.changed')));
    deps.onHandshake?.(version);
  }

  async function invoke(m: Record<string, unknown>) {
    const id = m.id;
    if (!Number.isSafeInteger(id) || (id as number) < 1) return log('call-id');
    const fail = (error: ThemeErrorCode) => {
      if (error === 'unknown-method' || error === 'invalid-args') log(`${error}:${typeof m.method === 'string' ? m.method.slice(0, 64) : '?'}`);
      send({ type: 'result', id: id as number, ok: false, error });
    };
    const method = m.method;
    if (typeof method !== 'string' || !(themeMethods(version!) as readonly string[]).includes(method)) return fail('unknown-method');
    const args = m.args;
    if (!Array.isArray(args) || args.length > ARITY[method as ThemeMethod]) return fail('invalid-args');
    if (pending >= THEME_LIMITS.pending) return fail('busy');
    pending++;
    try {
      const value = await methods[method as ThemeMethod](args);
      send({ type: 'result', id: id as number, ok: true, value });
    } catch (err) {
      fail(
        err instanceof ArgsError
          ? 'invalid-args'
          : err instanceof InactiveError
            ? 'inactive'
            : err instanceof NoInputError
              ? 'no-input'
              : err instanceof QuotaError
                ? 'quota'
                : 'failed',
      );
    } finally {
      pending--;
    }
  }

  function onMessage(data: unknown) {
    if (closed) return;
    if (!isObj(data)) return log('shape');
    let size: number;
    try {
      size = JSON.stringify(data).length;
    } catch {
      return log('json');
    }
    if (size > THEME_LIMITS.message) {
      log('too-large');
      if (version !== null && data.type === 'call' && Number.isSafeInteger(data.id))
        send({ type: 'result', id: data.id as number, ok: false, error: 'too-large' });
      return;
    }
    if (version === null) {
      if (data.type === 'hello') hello(data);
      else {
        log('before-hello');
        refuse('protocol');
      }
      return;
    }
    if (data.type === 'call') void invoke(data);
    else log(`type:${typeof data.type === 'string' ? data.type.slice(0, 32) : '?'}`);
  }

  function close() {
    if (closed) return;
    closed = true;
    for (const u of unsubscribe.splice(0)) u();
    port.onmessage = null;
    port.close();
  }

  port.onmessage = (e) => onMessage(e.data);
  return {
    get version() {
      return version;
    },
    input(i) {
      if (closed || version === null || version < 2 || !validInput(i)) return false;
      const data: ThemeInput = i.device === 'pad' ? { device: 'pad', button: i.button, repeat: i.repeat } : { device: 'key', key: i.key };
      send({ type: 'event', name: 'input', data });
      lastInput = now();
      return true;
    },
    view(visible) {
      if (version !== null && version >= 2) send({ type: 'event', name: 'view.changed', data: { visible: !!visible } });
    },
    close,
  };
}
