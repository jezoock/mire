/**
 * Client JavaScript de l'API des thèmes (P4-27), sans dépendance : à embarquer dans la page d'un thème avec son propre
 * code. Il fait la poignée de main avec Mire (voir `theme-api.ts`), puis relaie les appels et les événements.
 *
 * ```js
 * import { connect } from '@mire/plugin-sdk/theme';
 * const mire = await connect();
 * const pages = await mire.pages.list();
 * mire.on('pages.changed', redraw);
 * // Version 2 : actions et entrées.
 * await mire.elements.open(pages[0].id);
 * mire.on('input', (input) => input.device === 'pad' && move(input.button));
 * ```
 *
 * Les types du DOM ne sont pas supposés (le SDK se vérifie sans eux) : le client ne lit que ce qu'il décrit ici.
 */
import { THEME_API_VERSIONS, THEME_HANDSHAKE_KEY } from './theme-api.ts';
import type {
  CoreToTheme,
  ThemeAppInfo,
  ThemeElement,
  ThemeErrorCode,
  ThemeEvent,
  ThemeList,
  ThemeInput,
  ThemeMethod,
  ThemePage,
  ThemePlaybackCommand,
  ThemePlaybackState,
  ThemeScreen,
  ThemeSettings,
  ThemeStorageValue,
  ThemeView,
  ThemePageLevel,
  ThemeSearchResult,
  ThemeTag,
} from './theme-api.ts';

export * from './theme-api.ts';

/** Ce que le client utilise d'un `MessagePort`. */
export interface ThemePortLike {
  postMessage(message: unknown): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  close(): void;
}

/** Ce que le client utilise de `window`. */
export interface ThemeWindowLike {
  parent: { postMessage(message: unknown, targetOrigin: string): void };
  addEventListener(type: 'message', listener: (event: { source: unknown; data: unknown; ports: readonly ThemePortLike[] }) => void): void;
  removeEventListener(type: 'message', listener: (event: { source: unknown; data: unknown; ports: readonly ThemePortLike[] }) => void): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

/** Erreur d'un appel ou de la poignée de main ; `code` est stable. */
export class ThemeApiError extends Error {
  readonly code: ThemeErrorCode | 'version' | 'protocol' | 'timeout' | 'closed';
  constructor(code: ThemeApiError['code']) {
    super(`mire-theme: ${code}`);
    this.code = code;
  }
}

export interface ConnectOptions {
  /** Versions de l'API que le thème sait parler (par défaut, celles de ce SDK). */
  versions?: readonly number[];
  /** Délai de la poignée de main, en millisecondes (10 s par défaut). */
  timeout?: number;
  /** Fenêtre du thème (par défaut, `globalThis`). */
  window?: ThemeWindowLike;
}

export interface ThemeClient {
  /** Version de l'API servie par Mire. */
  readonly version: number;
  /** Méthodes et événements servis. */
  readonly methods: readonly string[];
  readonly events: readonly string[];
  call<T = unknown>(method: ThemeMethod, ...args: unknown[]): Promise<T>;
  /** Abonnement à un événement ; rend la fonction de désabonnement. */
  on(event: 'input', listener: (input: ThemeInput) => void): () => void;
  on(event: 'view.changed', listener: (view: ThemeView) => void): () => void;
  on(event: ThemeEvent, listener: () => void): () => void;
  app: { info(): Promise<ThemeAppInfo> };
  pages: {
    list(): Promise<ThemePage[]>;
    /** Un niveau d'une page : `group` est le `ref` d'un regroupement, `cursor` le `next` de la tranche précédente. */
    level(page: string, group?: string | null, cursor?: string | null): Promise<ThemePageLevel | null>;
  };
  elements: {
    get(id: string): Promise<ThemeElement | null>;
    /** v2 : ouvre, lit ou lance l'élément, comme un choix dans Mire ; faux s'il est introuvable. */
    open(id: string): Promise<boolean>;
    /** v2 : ouvre l'éditeur de ses infos (par-dessus le thème) ; faux s'il est introuvable. */
    edit(id: string): Promise<boolean>;
  };
  /** v2 : écrans du cœur, affichés à la place du thème. */
  screens: { open(screen: ThemeScreen): Promise<boolean> };
  /** v2 : la lecture en cours (vidéo ouverte, sinon musique). */
  playback: {
    state(): Promise<ThemePlaybackState>;
    /** Commande ; faux si rien n'est lu. */
    control(command: ThemePlaybackCommand, value?: number): Promise<boolean>;
    pause(): Promise<boolean>;
    resume(): Promise<boolean>;
    /** Avance (secondes positives) ou recule. */
    seek(seconds: number): Promise<boolean>;
    /** Volume, de 0 à 1. */
    volume(level: number): Promise<boolean>;
  };
  /** v2 : stockage propre au thème, gardé par Mire (JSON, borné : `quota`). */
  storage: {
    get<T extends ThemeStorageValue = ThemeStorageValue>(key: string): Promise<T | null>;
    set(key: string, value: ThemeStorageValue): Promise<boolean>;
    /** Faux si la clé n'existait pas. */
    remove(key: string): Promise<boolean>;
    keys(): Promise<string[]>;
  };
  /** v2 : réglages déclarés par le plugin du thème (sans secrets, chemins ni adresses), modifiés dans les Réglages de Mire. */
  settings: { get(): Promise<ThemeSettings> };
  tags: { list(): Promise<ThemeTag[]> };
  lists: { list(): Promise<ThemeList[]> };
  search(query: string, options?: { limit?: number }): Promise<ThemeSearchResult>;
  /** Ferme le port (les appels en cours échouent). */
  close(): void;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Reçoit le port de Mire : seul un message du parent, marqué, avec un port, est pris. */
function receivePort(win: ThemeWindowLike, timeout: number): Promise<ThemePortLike> {
  return new Promise((resolve, reject) => {
    const listener: Parameters<ThemeWindowLike['addEventListener']>[1] = (e) => {
      if (e.source !== win.parent || !isObj(e.data) || e.data[THEME_HANDSHAKE_KEY] !== 'port' || !e.ports?.[0]) return;
      win.removeEventListener('message', listener);
      win.clearTimeout(timer);
      resolve(e.ports[0]);
    };
    const timer = win.setTimeout(() => {
      win.removeEventListener('message', listener);
      reject(new ThemeApiError('timeout'));
    }, timeout);
    win.addEventListener('message', listener);
    win.parent.postMessage({ [THEME_HANDSHAKE_KEY]: 'ready' }, '*');
  });
}

/** Se connecte à Mire : poignée de main, puis le client de la version servie. */
export async function connect(options: ConnectOptions = {}): Promise<ThemeClient> {
  const win = options.window ?? (globalThis as unknown as ThemeWindowLike);
  const timeout = options.timeout ?? 10000;
  const port = await receivePort(win, timeout);
  const pending = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();
  const listeners = new Map<string, Set<(data?: unknown) => void>>();
  let next = 1;
  let closed = false;

  const welcome = await new Promise<Extract<CoreToTheme, { type: 'welcome' }>>((resolve, reject) => {
    const timer = win.setTimeout(() => reject(new ThemeApiError('timeout')), timeout);
    port.onmessage = (e) => {
      const m = e.data as CoreToTheme;
      if (!isObj(m)) return;
      if (m.type === 'welcome') {
        win.clearTimeout(timer);
        resolve(m);
      } else if (m.type === 'refused') {
        win.clearTimeout(timer);
        port.close();
        reject(new ThemeApiError(m.code));
      }
    };
    port.postMessage({ type: 'hello', versions: [...(options.versions ?? THEME_API_VERSIONS)] });
  });

  port.onmessage = (e) => {
    const m = e.data as CoreToTheme;
    if (!isObj(m)) return;
    if (m.type === 'result') {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.ok) p.resolve(m.value);
      else p.reject(new ThemeApiError(m.error));
    } else if (m.type === 'event') {
      for (const l of listeners.get(m.name) ?? []) l(m.data);
    }
  };

  const call = <T>(method: ThemeMethod, ...args: unknown[]): Promise<T> => {
    if (closed) return Promise.reject(new ThemeApiError('closed'));
    const id = next++;
    return new Promise<T>((resolve, reject) => {
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      port.postMessage({ type: 'call', id, method, args });
    });
  };

  return {
    version: welcome.version,
    methods: welcome.methods,
    events: welcome.events,
    call,
    on(event: ThemeEvent, listener: (data: never) => void) {
      let set = listeners.get(event);
      if (!set) listeners.set(event, (set = new Set()));
      const l = listener as (data?: unknown) => void;
      set.add(l);
      return () => void set.delete(l);
    },
    app: { info: () => call('app.info') },
    pages: { list: () => call('pages.list'), level: (page, group = null, cursor = null) => call('pages.level', page, group, cursor) },
    elements: { get: (id) => call('elements.get', id), open: (id) => call('elements.open', id), edit: (id) => call('elements.edit', id) },
    screens: { open: (screen) => call('screens.open', screen) },
    playback: {
      state: () => call('playback.state'),
      control: (command, value) => (value === undefined ? call('playback.control', command) : call('playback.control', command, value)),
      pause: () => call('playback.control', 'pause'),
      resume: () => call('playback.control', 'resume'),
      seek: (seconds) => call('playback.control', 'seek', seconds),
      volume: (level) => call('playback.control', 'volume', level),
    },
    storage: {
      get: (key) => call('storage.get', key),
      set: (key, value) => call('storage.set', key, value),
      remove: (key) => call('storage.remove', key),
      keys: () => call('storage.keys'),
    },
    settings: { get: () => call('settings.get') },
    tags: { list: () => call('tags.list') },
    lists: { list: () => call('lists.list') },
    search: (query, opts = {}) => call('search', query, opts),
    close() {
      closed = true;
      port.close();
      for (const p of pending.values()) p.reject(new ThemeApiError('closed'));
      pending.clear();
    },
  };
}
