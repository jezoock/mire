/**
 * Extensions des vues web des plugins (contribution `webExtensions`, niveau `privileged`, permission `webViews` ;
 * P5-17) : le contrat est tenu ici, dans le processus principal.
 * - Un plugin ne reçoit jamais la session d'Electron : `attach` lui donne `ExtensionSession` (adresse d'une page d'une
 *   vue web de Mire, identité d'origine du moteur), rien d'autre. Pas de script de préchargement à lui, pas de fenêtre
 *   de Mire : il n'agit que par les crochets de l'hôte, qui n'est branché que sur la session des vues web.
 * - Les détails d'une requête lui sont copiés champ par champ (ni la page ni le cadre d'Electron) ; ce qu'il rend est
 *   vérifié (redirection `http:`, `https:` ou `data:` seulement, en-têtes faits de textes, script d'avant-page borné) :
 *   le reste est ignoré.
 * - Chaque contribution a un relais, branché une fois pour toutes sur l'hôte des extensions (qui ne sait pas en
 *   retirer) ; `sync` lui donne l'instance du plugin actif, ou aucune : un plugin désactivé n'est plus appelé, un
 *   plugin installé ou réactivé l'est aussitôt, sans redémarrer Mire.
 * - Masquage d'après la page (`cosmetics`, P5-17b) : le relevé de la page lui est copié, le CSS rendu est borné ; le
 *   cœur l'insère lui-même (cosmetics.ts).
 */
import type { ExtensionSession, RequestDetails, RequestResponse, WebExtension as PluginWebExtension, WebRequestEvent } from '@mire/plugin-sdk';
import { cosmeticCss } from './cosmetics.ts';
import { WEB_REQUEST_EVENTS, type WebExtension } from './extensions.ts';

/** Contribution d'un plugin actif, telle que la rend le service des plugins (`local('webExtensions')`). */
export interface PluginExtensionEntry {
  pluginId: string;
  id: string;
  instance: object;
}

export interface PluginExtensionsDeps {
  /** Adresse de la page d'une vue web de Mire ('' : pas une vue web de Mire, ou fermée). */
  pageUrl(webContentsId: number): string;
  /** Identité d'origine du moteur (sans le nom de Mire). */
  nativeUserAgent: string;
  log?: (message: string) => void;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const NUMBER_FIELDS = ['id', 'timestamp', 'webContentsId', 'frameId', 'statusCode'] as const;
const TEXT_FIELDS = ['method', 'resourceType', 'referrer', 'statusLine'] as const;
const REDIRECT_RE = /^(?:https?|data):/i;
/** Script d'avant-page d'un plugin, en caractères (les scripts correcteurs de YouTube en font environ 250 000). */
export const BEFORE_PAGE_MAX = 1024 * 1024;

/** En-têtes d'une requête : chaque valeur est un texte, sinon rien. */
function requestHeaders(v: unknown): Record<string, string> | undefined {
  if (!isObj(v) || !Object.values(v).every((x) => typeof x === 'string')) return undefined;
  return { ...(v as Record<string, string>) };
}

/** En-têtes d'une réponse : chaque valeur est une liste de textes, sinon rien. */
function responseHeaders(v: unknown): Record<string, string[]> | undefined {
  if (!isObj(v)) return undefined;
  const out: Record<string, string[]> = {};
  for (const [k, x] of Object.entries(v)) {
    if (!Array.isArray(x) || !x.every((s) => typeof s === 'string')) return undefined;
    out[k] = [...x];
  }
  return out;
}

/** Copie des détails d'une requête d'Electron : seulement les champs du SDK, jamais d'objet d'Electron. */
export function pluginRequestDetails(d: Obj): RequestDetails {
  const out: Obj = { url: typeof d.url === 'string' ? d.url : '' };
  for (const k of NUMBER_FIELDS) if (typeof d[k] === 'number' && Number.isFinite(d[k])) out[k] = d[k];
  for (const k of TEXT_FIELDS) if (typeof d[k] === 'string') out[k] = d[k];
  const rq = requestHeaders(d.requestHeaders);
  if (rq) out.requestHeaders = rq;
  const rs = responseHeaders(d.responseHeaders);
  if (rs) out.responseHeaders = rs;
  return out as unknown as RequestDetails;
}

/** Réponse d'un plugin, vérifiée : `undefined` si elle ne demande rien de valide. */
export function pluginResponse(r: unknown): RequestResponse | undefined {
  if (!isObj(r)) return undefined;
  if (r.cancel === true) return { cancel: true };
  if (typeof r.redirectURL === 'string' && REDIRECT_RE.test(r.redirectURL)) return { redirectURL: r.redirectURL };
  const out: RequestResponse = {};
  const rq = requestHeaders(r.requestHeaders);
  if (rq) out.requestHeaders = rq;
  const rs = responseHeaders(r.responseHeaders);
  if (rs) out.responseHeaders = rs;
  if (typeof r.statusLine === 'string') out.statusLine = r.statusLine;
  return Object.keys(out).length ? out : undefined;
}

const isExtension = (v: unknown): v is PluginWebExtension => isObj(v) && typeof v.attach === 'function' && typeof v.detach === 'function';

interface Relay {
  key: string;
  ext: WebExtension;
  /** Instance du plugin actif (branchée si `live`), ou aucune. */
  current: PluginWebExtension | null;
  /** Le relais est branché sur la session des vues web. */
  live: boolean;
}

export function createPluginExtensions(deps: PluginExtensionsDeps) {
  const log = deps.log ?? ((message: string) => console.error(message));
  const session: ExtensionSession = Object.freeze({
    pageUrl: (id: number) => {
      try {
        return typeof id === 'number' ? deps.pageUrl(id) || '' : '';
      } catch {
        return '';
      }
    },
    nativeUserAgent: deps.nativeUserAgent,
  });
  const relays = new Map<string, Relay>();

  // Un plugin en erreur ne doit jamais casser une page ni une navigation : erreur notée, valeur neutre.
  function safely<T>(r: Relay, what: string, f: () => T, fallback: T): T {
    try {
      return f();
    } catch (err) {
      log(`Extension web ${r.key} (${what}) : ${(err as Error)?.message ?? err}`);
      return fallback;
    }
  }

  function setInstance(r: Relay, next: PluginWebExtension | null) {
    if (r.current === next) return;
    const old = r.current;
    r.current = null;
    if (old && r.live) safely(r, 'detach', () => old.detach(), undefined);
    if (next && r.live && !safely(r, 'attach', () => (next.attach(session), true), false)) return;
    r.current = next;
  }

  function relay(key: string): Relay {
    const r: Relay = { key, ext: null as unknown as WebExtension, current: null, live: false };
    const handler = (event: WebRequestEvent) => async (details: RequestDetails) => {
      const inst = r.current;
      const h = inst?.webRequest?.[event];
      if (typeof h !== 'function') return undefined;
      return pluginResponse(await h.call(inst!.webRequest, pluginRequestDetails(details as unknown as Obj)));
    };
    const call = <T>(what: string, f: (inst: PluginWebExtension) => unknown, ok: (v: unknown) => v is T, fallback: T): T => {
      const inst = r.current;
      if (!inst) return fallback;
      const v = safely(r, what, () => f(inst), fallback);
      return ok(v) ? v : fallback;
    };
    // Au-delà de la borne, rien n'est exécuté (journal) : un script coupé casserait la page.
    const isScript = (v: unknown): v is string => {
      if (typeof v !== 'string') return false;
      if (v.length <= BEFORE_PAGE_MAX) return true;
      log(`Extension web ${r.key} (beforePageScript) : script de plus de ${BEFORE_PAGE_MAX} caractères ignoré.`);
      return false;
    };
    const isTrue = (v: unknown): v is boolean => v === true;
    const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
    r.ext = {
      id: key,
      attach() {
        if (r.live) return;
        r.live = true;
        const next = r.current;
        r.current = null;
        setInstance(r, next);
      },
      detach() {
        const inst = r.current;
        if (r.live && inst) safely(r, 'detach', () => inst.detach(), undefined);
        r.live = false;
      },
      webRequest: Object.fromEntries(WEB_REQUEST_EVENTS.map((e) => [e, handler(e)])),
      beforePageScript: (url, topUrl) => call('beforePageScript', (i) => i.beforePageScript?.(url, topUrl), isScript, ''),
      guardNavigation: (url, from) => call('guardNavigation', (i) => i.guardNavigation?.(url, from), isTrue, false),
      blockedCount: (id) => Math.floor(call('blockedCount', (i) => i.blockedCount?.(id), isCount, 0)),
      resetPage(id) {
        const inst = r.current;
        if (inst) safely(r, 'resetPage', () => void inst.resetPage?.(id), undefined);
      },
      activeOn: (url) => call('activeOn', (i) => i.activeOn?.(url), isTrue, false),
      wantsCosmetics: () => typeof r.current?.cosmetics === 'function',
      togglesSite: () => typeof r.current?.toggleSite === 'function',
      async toggleSite(url) {
        const inst = r.current;
        if (typeof inst?.toggleSite !== 'function') return false;
        try {
          return (await inst.toggleSite(url)) === true;
        } catch (err) {
          log(`Extension web ${r.key} (toggleSite) : ${(err as Error)?.message ?? err}`);
          return false;
        }
      },
      async cosmetics(page) {
        const inst = r.current;
        if (typeof inst?.cosmetics !== 'function') return undefined;
        try {
          return { css: cosmeticCss(await inst.cosmetics(page)) };
        } catch (err) {
          log(`Extension web ${r.key} (cosmetics) : ${(err as Error)?.message ?? err}`);
          return undefined;
        }
      },
    };
    return r;
  }

  /**
   * Met les relais en accord avec les contributions des plugins actifs ; rend les relais nouveaux, à ajouter à l'hôte
   * des extensions. Une contribution qui n'est pas une extension (sans `attach` ni `detach`) est ignorée.
   */
  function sync(list: readonly PluginExtensionEntry[]): WebExtension[] {
    const added: WebExtension[] = [];
    const seen = new Set<string>();
    for (const c of list) {
      const key = `${c.pluginId}/${c.id}`;
      if (!isExtension(c.instance)) {
        log(`Extension web ${key} : attach() et detach() sont attendus.`);
        continue;
      }
      seen.add(key);
      let r = relays.get(key);
      if (!r) {
        r = relay(key);
        relays.set(key, r);
        added.push(r.ext);
      }
      setInstance(r, c.instance);
    }
    for (const [key, r] of relays) if (!seen.has(key)) setInstance(r, null);
    return added;
  }

  return { sync, session };
}

export type PluginExtensions = ReturnType<typeof createPluginExtensions>;
