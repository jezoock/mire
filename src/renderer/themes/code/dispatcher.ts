/**
 * Aiguilleur de l'API des thèmes avec code (P4-27a), côté interface de Mire : reçoit les messages du port d'un thème,
 * négocie la version, puis répond aux appels d'une liste fermée de méthodes en lecture. Chaque méthode vérifie ses
 * arguments (types, bornes, tailles) et n'appelle que des méthodes existantes de l'API de l'interface (`api/`) :
 * aucune nouvelle méthode IPC, aucun accès aux fichiers, aux réglages de Mire ou des plugins, ni aux secrets.
 *
 * Ce que le thème reçoit est filtré : un élément est désigné par un identifiant opaque (sa clé contient souvent un
 * chemin), sans `open` (chemin ou adresse), sans source, sans images (P4-27b : adresses délivrées par le cœur) et sans
 * les infos qui révèlent un dossier, un serveur ou une adresse. Un regroupement est désigné par un identifiant opaque
 * plutôt que par ses valeurs.
 */
import type { Element, InfoValue, ListSummary, PageDefinition, PagePath, PageLevel, SearchResult, TagSummary } from '@mire/shared';
import type { MireApi } from '../../api/index.ts';
import { THEME_API_VERSIONS, THEME_EVENTS_V1, THEME_LIMITS, THEME_METHODS_V1 } from '../../../../packages/plugin-sdk/src/theme-api.ts';
import type {
  CoreToTheme,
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

export interface DispatcherDeps {
  api: ThemeApiSource;
  /** Texte d'un nom (texte tel quel, ou clé des catalogues). */
  text(name: string | { key: string }): string;
  language(): string;
  /** Identifiant opaque (par défaut, 128 bits aléatoires). */
  randomId?(): string;
  /** Fin de la poignée de main : version servie, ou `null` (refus). */
  onHandshake?(version: number | null): void;
}

/** Ce que l'aiguilleur utilise d'un `MessagePort`. */
export interface PortLike {
  postMessage(message: unknown): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  close(): void;
}

/** Infos jamais montrées à un thème : elles révèlent un dossier, un serveur, une liste ou des fichiers. */
export const HIDDEN_INFOS: ReadonlySet<string> = new Set(['folder', 'server', 'playlist', 'subtitles']);
// Une valeur qui ressemble à un chemin ou à une adresse est retirée, quelle que soit l'info (plugins compris).
const PATH_LIKE = /^(?:[A-Za-z]:[\\/]|\\\\|\/|~\/|[a-z][a-z0-9+.-]*:\/\/|file:|smb:)/i;
/** Identifiants opaques gardés, au plus (au-delà, les plus anciens ne répondent plus : `null`). */
const MAX_HANDLES = 100_000;

class ArgsError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isFailure = (v: unknown): boolean => isObj(v) && v.ok === false;

function str(v: unknown, max: number, { empty = false } = {}): string {
  if (typeof v !== 'string' || v.length > max || (!empty && !v.length)) throw new ArgsError();
  return v;
}
const optStr = (v: unknown, max: number): string | null => (v === undefined || v === null ? null : str(v, max));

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
  close(): void;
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

  const send = (m: CoreToTheme) => {
    if (!closed) port.postMessage(m);
  };

  const element = (e: Element & { unavailable?: true }): ThemeElement => {
    const out: ThemeElement = { id: elements.of(e.key), name: e.name, kind: e.open.kind, tags: [...e.tags], infos: safeInfos(e.infos), added: e.added };
    if (e.unavailable) out.unavailable = true;
    return out;
  };

  const level = (l: PageLevel): ThemePageLevel => {
    const base = { page: l.page, total: l.total, next: l.next };
    if (l.kind === 'elements') return { ...base, kind: 'elements', elements: l.elements.map(element) };
    const groupsOut: ThemeGroup[] = l.groups.map((g) => ({ ref: groups.of({ page: l.page, path: [...l.path, g.value] }), name: g.name, count: g.count }));
    return { ...base, kind: 'groups', groups: groupsOut };
  };

  const search = (r: SearchResult): ThemeSearchResult => ({
    query: r.query,
    total: r.total,
    groups: r.groups.map((g) => ({ page: g.page, name: g.name, total: g.total, elements: g.elements.map(element) })),
  });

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
      return l ? level(l) : null;
    },
    'elements.get': async ([idArg]) => {
      const key = elements.get(str(idArg, THEME_LIMITS.id));
      if (!key) return null;
      const e = await call<Element | null>(deps.api.catalogElement(key));
      return e ? element(e) : null;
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
      return search(await call<SearchResult>(deps.api.catalogSearch(query, limit === undefined ? {} : { limit })));
    },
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
  };

  function refuse(code: 'version' | 'protocol') {
    send({ type: 'refused', code });
    close();
    deps.onHandshake?.(null);
  }

  function hello(m: Record<string, unknown>) {
    const versions = m.versions;
    if (!Array.isArray(versions) || versions.length > 16 || !versions.every((v) => Number.isInteger(v))) return refuse('protocol');
    const common = THEME_API_VERSIONS.filter((v) => versions.includes(v));
    if (!common.length) return refuse('version');
    version = Math.max(...common);
    send({ type: 'welcome', version, methods: [...THEME_METHODS_V1], events: [...THEME_EVENTS_V1] });
    const event = (name: ThemeEvent) => () => send({ type: 'event', name });
    unsubscribe.push(
      deps.api.onPagesChange(event('pages.changed')),
      deps.api.onListsChange(event('lists.changed')),
      deps.api.onLanguageChange(event('language.changed')),
    );
    deps.onHandshake?.(version);
  }

  async function invoke(m: Record<string, unknown>) {
    const id = m.id;
    if (!Number.isSafeInteger(id) || (id as number) < 1) return;
    const fail = (error: ThemeErrorCode) => send({ type: 'result', id: id as number, ok: false, error });
    const method = m.method;
    if (typeof method !== 'string' || !Object.hasOwn(methods, method)) return fail('unknown-method');
    const args = m.args;
    if (!Array.isArray(args) || args.length > ARITY[method as ThemeMethod]) return fail('invalid-args');
    if (pending >= THEME_LIMITS.pending) return fail('busy');
    pending++;
    try {
      const value = await methods[method as ThemeMethod](args);
      send({ type: 'result', id: id as number, ok: true, value });
    } catch (err) {
      fail(err instanceof ArgsError ? 'invalid-args' : 'failed');
    } finally {
      pending--;
    }
  }

  function onMessage(data: unknown) {
    if (closed || !isObj(data)) return;
    let size: number;
    try {
      size = JSON.stringify(data).length;
    } catch {
      return;
    }
    if (size > THEME_LIMITS.message) {
      if (version !== null && data.type === 'call' && Number.isSafeInteger(data.id))
        send({ type: 'result', id: data.id as number, ok: false, error: 'too-large' });
      return;
    }
    if (version === null) {
      if (data.type === 'hello') hello(data);
      else refuse('protocol');
      return;
    }
    if (data.type === 'call') void invoke(data);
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
    close,
  };
}
