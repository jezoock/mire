/**
 * Contexte d'un plugin, côté processus principal (P3-04) : ce que son runtime relaie par **son** port (cible `ctx`).
 * Le plugin est celui auquel le port a été attribué (`forPlugin`), jamais celui qu'un message prétendrait être ; ses
 * permissions s'appliquent ici, aucune n'est laissée à l'hôte (ADR 0002, « Pour P3-04 »).
 *
 * - `http.*` : client HTTP du cœur (`net/http.ts`) ; tout hôte absent de `permissions.hosts` est refusé, à chaque
 *   redirection comme à la première adresse ; le réseau local et les adresses IP demandent `localNetwork`. Sauf
 *   les adresses accordées par la configuration : un serveur web ou une liste en ligne de la bibliothèque pris par ce
 *   plugin (`origins`, P5-12), ou l'adresse saisie dans l'un de ses réglages `url` (`entered`, P6-24b), sa seule origine et sous son chemin (`urlGranted`), réseau local compris ; une
 *   redirection n'est suivie que vers une adresse accordée ou permise par le manifeste. `PROPFIND` (WebDAV, P6-12a)
 *   suit les mêmes règles. Identifiants d'un emplacement (P6-12a, P6-09a) : le cœur ajoute lui-même leur en-tête
 *   (`Authorization`, `X-Emby-Token` ou `X-Plex-Token`) pour une adresse de l'emplacement que ce plugin lit, en lecture
 *   seulement, à chaque saut ; ces en-têtes posés par le plugin y sont ignorés.
 * - `files.*` : dossiers accordés par l'utilisateur à ce plugin seulement (`requestFolder`), vérifiés par la
 *   politique d'accès (`security/access-policy.ts`, une instance par plugin : celle de l'interface n'est jamais
 *   élargie), puis une seconde fois sur le chemin réel (liens symboliques). `walk` parcourt ici, sans suivre les liens.
 * - `storage.*` : `userData/plugin-data/<id>/storage.json` (`plugin-storage.ts`).
 *
 * Bornes (ADR 0002) : `LIMITS`. Les erreurs rendues au plugin sont des diagnostics techniques en anglais, comme ceux du
 * canal ; aucune ne reprend un en-tête, un corps ou un réglage (rien de secret n'en sort).
 */
import dns from 'node:dns';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { FileEntry, FilePath, HttpBytesResponse, HttpRequestOptions, HttpResponse, WalkOptions } from '@mire/plugin-sdk';
import { HttpError, request, type FetchLike } from '../net/http.ts';
import { createAccessPolicy } from '../security/access-policy.ts';
import { CHANNEL_ERRORS, ChannelError } from './channel.ts';
import { grantedPermissions, isLocalHost, urlGranted, urlRefusal, type Granted } from './permissions.ts';
import type { PluginStorage } from './plugin-storage.ts';
import { CREDENTIAL_HEADERS, type CredentialHeader } from '../library/credentials.ts';
import { findFolderMarker, folderMarkersOf } from '../games/folder-games.ts';

/** Bornes du contexte, par plugin. */
export const LIMITS = Object.freeze({
  /** Taille d'une requête du plugin (arguments en JSON) : 1 Mio. */
  message: 1024 * 1024,
  /** Corps d'une réponse HTTP ou fichier lu, relayés au plugin : 8 Mio par défaut. */
  response: 8 * 1024 * 1024,
  /**
   * Plafond de l'option `maxBytes` (P5-06, grandes listes de chaînes) : 64 Mio. Au-delà de `response`, une seule
   * lecture à la fois par plugin (mémoire : le corps est copié vers l'hôte isolé).
   */
  responseMax: 64 * 1024 * 1024,
  /** Requêtes du contexte en cours en même temps ; les suivantes attendent leur tour. */
  running: 8,
  /** Requêtes en attente au-delà desquelles le contexte refuse (`busy`). */
  waiting: 64,
  /** Délai d'une requête HTTP : 15 s par défaut, 60 s au plus. */
  httpTimeout: 15000,
  httpTimeoutMax: 60000,
  redirects: 5,
  headers: 64,
  /** Fichiers rendus par `walk` : 10 000 par défaut, 150 000 au plus (le nombre maximal d'éléments de la bibliothèque). */
  walkDefault: 10000,
  walkMax: 150000,
  /** Fichiers d'un dossier lus en même temps par `walk` (taille, date). */
  walkStats: 64,
  /** Texte du motif d'une demande de dossier. */
  purpose: 200,
});

// PROPFIND (P6-12a) : lister un dossier WebDAV ; mêmes règles d'hôtes que les autres verbes.
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'PROPFIND']);
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export interface ContextDeps {
  /** fetch utilisé par le client HTTP (tests) ; par défaut le fetch global. */
  fetch?: FetchLike;
  /** Résolution d'un nom (tests) ; par défaut `dns.lookup(host, { all: true })`. */
  lookup?: (host: string) => Promise<{ address: string }[]>;
  /** Demande un dossier à l'utilisateur pour ce plugin ; `null` s'il refuse. */
  pickFolder(pluginId: string, purpose: string): Promise<string | null>;
  /** Dossiers accordés à chaque plugin, mémorisés. */
  folders: { list(pluginId: string): string[]; add(pluginId: string, dir: string): void };
  /**
   * Adresses accordées à chaque plugin d'après la configuration (P5-12) : celles des emplacements de la bibliothèque
   * qu'il lit, tant qu'ils y restent. Rien n'est mémorisé.
   */
  origins?: { list(pluginId: string): string[] };
  /**
   * Adresses saisies par l'utilisateur dans les réglages `url` de chaque plugin (P6-24b), accordées selon la même règle.
   * À part d'`origins` : elles ne donnent jamais droit aux identifiants d'un emplacement de la bibliothèque.
   */
  entered?: { list(pluginId: string): string[] };
  /**
   * Identifiants des emplacements de la bibliothèque (P6-12a, P6-09a), gardés par le cœur : l'en-tête à ajouter pour une
   * adresse sous l'un des emplacements donnés, avec les verbes qui le reçoivent (`null` sinon), et si une adresse est
   * sous un emplacement qui en a (les en-têtes d'identifiants du plugin y sont alors ignorés). Le plugin ne les reçoit
   * jamais.
   */
  credentials?: { header(url: URL, within: readonly string[]): CredentialHeader | null; covers(url: URL): boolean };
  storage(pluginId: string): PluginStorage;
  platform?: NodeJS.Platform;
}

export interface PluginIdentity {
  id: string;
  manifest: Parameters<typeof grantedPermissions>[0];
}

const refused = (message: string) => new ChannelError(CHANNEL_ERRORS.refused, message);
const tooLarge = (what: string, max: number) => new ChannelError(CHANNEL_ERRORS.tooLarge, `${what} is larger than ${max} bytes.`);

/** Taille d'une requête du plugin, en JSON ; ce qui ne s'écrit pas en JSON est refusé. */
function sizeOf(args: unknown[]): number {
  try {
    return Buffer.byteLength(JSON.stringify(args) ?? '');
  } catch {
    throw new ChannelError(CHANNEL_ERRORS.plugin, 'Arguments must be plain data.');
  }
}

/** File d'attente par plugin : `LIMITS.running` en cours, `LIMITS.waiting` en attente, au-delà `busy`. */
function createLimiter(running: number = LIMITS.running, waiting: number = LIMITS.waiting) {
  let active = 0;
  const queue: Array<() => void> = [];
  return async function run<T>(task: () => Promise<T>, signal: AbortSignal): Promise<T> {
    if (active >= running) {
      if (queue.length >= waiting) throw new ChannelError(CHANNEL_ERRORS.busy, `Too many context requests (${running} running, ${waiting} waiting).`);
      await new Promise<void>((resolve) => queue.push(resolve));
    }
    active++;
    try {
      if (signal.aborted) throw new ChannelError(CHANNEL_ERRORS.cancelled, 'Request cancelled.');
      return await task();
    } finally {
      active--;
      queue.shift()?.();
    }
  };
}

const str = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || !v) throw new ChannelError(CHANNEL_ERRORS.plugin, `${what}: a non-empty string is expected.`);
  return v;
};

/** Lit un corps de réponse sans dépasser `max` octets. */
async function readLimited(res: Response, max: number): Promise<Buffer> {
  const declared = Number(res.headers.get('content-length'));
  if (declared > max) {
    await res.body?.cancel().catch(() => {});
    throw tooLarge('Response body', max);
  }
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      throw tooLarge('Response body', max);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Forme demandée du corps d'une réponse (`responseType`, P6-24b). */
function wantsBytes(raw: unknown): boolean {
  const type = raw && typeof raw === 'object' ? (raw as { responseType?: unknown }).responseType : undefined;
  if (type !== undefined && type !== 'text' && type !== 'bytes') throw new ChannelError(CHANNEL_ERRORS.plugin, 'responseType: "text" or "bytes" is expected.');
  return type === 'bytes';
}

function httpOptions(raw: unknown): { method: string; headers: Record<string, string>; body?: string; timeout: number } {
  const o = (raw && typeof raw === 'object' ? raw : {}) as HttpRequestOptions;
  const method = String(o.method ?? 'GET').toUpperCase();
  if (!METHODS.has(method)) throw new ChannelError(CHANNEL_ERRORS.plugin, `Unknown HTTP method: ${method}.`);
  const headers: Record<string, string> = {};
  const given = o.headers && typeof o.headers === 'object' ? Object.entries(o.headers) : [];
  if (given.length > LIMITS.headers) throw new ChannelError(CHANNEL_ERRORS.plugin, `At most ${LIMITS.headers} headers.`);
  for (const [k, v] of given) if (typeof v === 'string') headers[k.toLowerCase()] = v;
  // L'identité de Mire est celle du client du cœur ; ni cookies, ni hôte forcé.
  for (const k of ['host', 'cookie', 'user-agent']) delete headers[k];
  let body: string | undefined;
  if (o.body !== undefined && o.body !== null) {
    if (typeof o.body === 'string') body = o.body;
    else {
      body = JSON.stringify(o.body);
      headers['content-type'] ??= 'application/json';
    }
  }
  const t = Number(o.timeout);
  const timeout = Number.isFinite(t) && t > 0 ? Math.min(t, LIMITS.httpTimeoutMax) : LIMITS.httpTimeout;
  return { method, headers, body, timeout };
}

/** Taille permise d'une réponse ou d'un fichier : `maxBytes` des options, borné par `LIMITS.responseMax`. */
/**
 * Partie d'un fichier à lire (`offset`, `length` de `ReadOptions`, P6-02) : `null` sans `length` (fichier entier).
 * Entiers positifs ; `length` ne dépasse pas `max` (`maxBytes`).
 */
export function rangeOf(raw: unknown, max: number): { offset: number; length: number } | null {
  if (!raw || typeof raw !== 'object') return null;
  const { offset = 0, length } = raw as { offset?: unknown; length?: unknown };
  if (length === undefined) {
    if (offset !== 0) throw new ChannelError(CHANNEL_ERRORS.plugin, 'offset: only with length.');
    return null;
  }
  if (!Number.isSafeInteger(offset) || (offset as number) < 0) throw new ChannelError(CHANNEL_ERRORS.plugin, 'offset: a positive integer is expected.');
  if (!Number.isSafeInteger(length) || (length as number) <= 0) throw new ChannelError(CHANNEL_ERRORS.plugin, 'length: a positive integer is expected.');
  if ((length as number) > max) throw tooLarge('Requested part', max);
  return { offset: offset as number, length: length as number };
}

/** Lit `length` octets au plus à partir de `offset` (moins à la fin du fichier). */
async function readRange(file: string, { offset, length }: { offset: number; length: number }): Promise<Buffer> {
  const handle = await fsp.open(file, 'r');
  try {
    const buf = Buffer.alloc(length);
    let read = 0;
    while (read < length) {
      const { bytesRead } = await handle.read(buf, read, length - read, offset + read);
      if (!bytesRead) break;
      read += bytesRead;
    }
    return read < length ? buf.subarray(0, read) : buf;
  } finally {
    await handle.close();
  }
}

export function maxBytesOf(raw: unknown): number {
  const n = raw && typeof raw === 'object' ? Number((raw as { maxBytes?: unknown }).maxBytes) : NaN;
  return Number.isInteger(n) && n > 0 ? Math.min(n, LIMITS.responseMax) : LIMITS.response;
}

const responseHeaders = (res: Response): Record<string, string> => {
  const out: Record<string, string> = {};
  res.headers.forEach((v, k) => {
    if (k !== 'set-cookie') out[k] = v;
  });
  return out;
};

const httpFailure = (err: unknown): unknown =>
  err instanceof HttpError
    ? new ChannelError(CHANNEL_ERRORS.http, err.message)
    : err instanceof ChannelError
      ? err
      : new ChannelError(CHANNEL_ERRORS.http, 'HTTP request failed.');

/** Contexte d'un plugin : permissions, dossiers, stockage et file d'attente à lui. */
export function createContextHandler(deps: ContextDeps) {
  const platform = deps.platform ?? process.platform;

  return function forPlugin(plugin: PluginIdentity) {
    const id = plugin.id;
    const granted: Granted = grantedPermissions(plugin.manifest);
    const limit = createLimiter();
    // Lectures au-delà de `LIMITS.response` (option `maxBytes`) : une à la fois.
    const large = createLimiter(1, LIMITS.waiting);
    const sized = <T>(max: number, task: () => Promise<T>, signal: AbortSignal): Promise<T> => (max > LIMITS.response ? large(task, signal) : task());
    // Politique d'accès propre au plugin : ses dossiers accordés, rien d'autre.
    const policy = createAccessPolicy({ roots: () => deps.folders.list(id), platform });
    const grants = () => deps.folders.list(id);

    // -----------------------------------------------------------------------------------------------------------
    // http

    /**
     * Un hôte déclaré ne doit pas mener au réseau local : son nom est résolu et la requête refusée si l'une des
     * adresses est locale (un nom public peut pointer vers 192.168.1.1 ou 127.0.0.1). Reste un changement d'adresse
     * entre cette résolution et la connexion (TTL nul) : le fermer demanderait de fixer l'adresse résolue (P3-08).
     */
    async function checkResolved(host: string): Promise<void> {
      let addresses: { address: string }[];
      try {
        addresses = await (deps.lookup ?? ((h: string) => dns.promises.lookup(h, { all: true })))(host);
      } catch {
        throw new ChannelError(CHANNEL_ERRORS.http, `${host} could not be resolved.`);
      }
      if (addresses.some((a) => isLocalHost(a.address)))
        throw refused(`${host} leads to the local network: the "localNetwork" permission is needed (privileged plugins only).`);
    }

    /**
     * En-têtes d'un saut (P6-12a, P6-09a) : sous un emplacement qui a des identifiants, ceux du plugin (`Authorization`,
     * `X-Emby-Token`, `X-Plex-Token`) sont ignorés ; celui du cœur est ajouté pour une adresse d'un emplacement que ce
     * plugin lit, pour les verbes de sa forme (lire seulement). Recalculé à chaque redirection : jamais envoyé à une
     * autre origine ni au-dessus du chemin de l'emplacement.
     */
    function withCredentials(given: Record<string, string>, target: URL, assigned: readonly string[], method: string): Record<string, string> {
      const c = deps.credentials;
      if (!c?.covers(target)) return given;
      const headers = Object.fromEntries(Object.entries(given).filter(([k]) => !CREDENTIAL_HEADERS.includes(k)));
      const own = assigned.length ? c.header(target, assigned) : null;
      return own?.methods.includes(method) ? { ...headers, [own.name.toLowerCase()]: own.value } : headers;
    }

    async function fetchChecked(url: string, raw: unknown, signal: AbortSignal): Promise<{ res: Response; url: string }> {
      let target: URL;
      try {
        target = new URL(str(url, 'url'));
      } catch (err) {
        throw err instanceof ChannelError ? err : new ChannelError(CHANNEL_ERRORS.plugin, 'Invalid address.');
      }
      const o = httpOptions(raw);
      let { method, body } = o;
      for (let hop = 0; ; hop++) {
        // Adresse saisie par l'utilisateur et prise par ce plugin : ni hôte du manifeste, ni `localNetwork` demandés.
        const assigned = deps.origins?.list(id) ?? [];
        const own = urlGranted(target, assigned);
        if (!own && !urlGranted(target, deps.entered?.list(id) ?? [])) {
          const why = urlRefusal(granted, target);
          if (why) throw refused(why);
          if (!granted.localNetwork) await checkResolved(target.hostname);
        }
        const headers = withCredentials(o.headers, target, own ? assigned : [], method);
        const res = await request(target.href, { method, headers, body, timeout: o.timeout, signal, redirect: 'manual', fetch: deps.fetch }).catch((err) => {
          throw httpFailure(err);
        });
        const location = res.headers.get('location');
        if (!REDIRECTS.has(res.status) || !location) return { res, url: target.href };
        await res.body?.cancel().catch(() => {});
        if (hop >= LIMITS.redirects) throw new ChannelError(CHANNEL_ERRORS.http, `More than ${LIMITS.redirects} redirects.`);
        target = new URL(location, target);
        if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
          method = 'GET';
          body = undefined;
        }
      }
    }

    function fetchBody(url: string, raw: unknown, signal: AbortSignal): Promise<{ status: number; headers: Record<string, string>; body: Buffer }> {
      const max = maxBytesOf(raw);
      return sized(
        max,
        async () => {
          const { res } = await fetchChecked(url, raw, signal);
          const body = await readLimited(res, max).catch((e) => Promise.reject(httpFailure(e)));
          return { status: res.status, headers: responseHeaders(res), body };
        },
        signal,
      );
    }

    async function httpRequest(url: string, raw: unknown, signal: AbortSignal): Promise<HttpResponse | HttpBytesResponse> {
      const bytes = wantsBytes(raw);
      const { body, ...head } = await fetchBody(url, raw, signal);
      return bytes ? { ...head, bytes: new Uint8Array(body) } : { ...head, text: body.toString('utf8') };
    }

    async function httpBody(url: string, raw: unknown, signal: AbortSignal): Promise<string | null> {
      const r = await fetchBody(url, raw, signal);
      if (r.status === 404) return null;
      if (r.status < 200 || r.status > 299) throw new ChannelError(CHANNEL_ERRORS.http, `${new URL(url).hostname} answered with status ${r.status}.`);
      return r.body.toString('utf8');
    }

    // -----------------------------------------------------------------------------------------------------------
    // files

    function needFolders(): void {
      if (!granted.folders) throw refused('The "folders" permission is not declared.');
    }

    /** Chemin sous un dossier accordé, vérifié aussi une fois les liens résolus ; `null` s'il n'existe pas. */
    async function checkedPath(p: unknown): Promise<string | null> {
      needFolders();
      const file = str(p, 'path');
      if (!path.isAbsolute(file)) throw refused(`${file}: an absolute path is expected.`);
      const roots = grants();
      const under = (f: string, list: string[]) => list.some((r) => policy.isInside(f, [r]) || path.resolve(f) === path.resolve(r));
      if (!under(file, roots)) throw refused('This folder has not been granted to the plugin.');
      let real: string;
      try {
        real = await fsp.realpath(file);
      } catch {
        return null;
      }
      // D'abord les dossiers accordés qui contiennent le chemin, puis les autres seulement s'il le faut : un partage
      // réseau absent, parmi les dossiers du plugin, ne fait pas attendre la lecture des autres.
      const realOf = (list: string[]) => Promise.all(list.map((r) => fsp.realpath(r).catch(() => r)));
      const mine = roots.filter((r) => under(file, [r]));
      if (under(real, await realOf(mine))) return real;
      const others = await realOf(roots.filter((r) => !mine.includes(r)));
      if (!under(real, others)) throw refused('This path leads outside the granted folders.');
      return real;
    }

    async function readFile(p: unknown, raw: unknown, signal: AbortSignal): Promise<Buffer> {
      const max = maxBytesOf(raw);
      const range = rangeOf(raw, max);
      const real = await checkedPath(p);
      if (!real) throw new ChannelError(CHANNEL_ERRORS.io, 'File not found.');
      const st = await fsp.stat(real);
      if (!st.isFile()) throw new ChannelError(CHANNEL_ERRORS.io, 'Not a file.');
      if (range) return sized(range.length, () => readRange(real, range), signal);
      if (st.size > max) throw tooLarge('File', max);
      return sized(max, () => fsp.readFile(real), signal);
    }

    async function statFile(p: unknown): Promise<FileEntry | null> {
      const real = await checkedPath(p);
      if (!real) return null;
      const st = await fsp.stat(real).catch(() => null);
      return st?.isFile() ? { path: String(p), size: st.size, modified: st.mtimeMs } : null;
    }

    async function walk(rootArg: unknown, raw: unknown, signal: AbortSignal): Promise<FileEntry[] | FilePath[]> {
      if (!(await checkedPath(rootArg))) throw new ChannelError(CHANNEL_ERRORS.io, 'Folder not found.');
      // Chemins rendus sous la racine telle que donnée (vérifiée ci-dessus, chemin réel compris) : un dossier de la
      // bibliothèque atteint par un lien symbolique garde les chemins, donc les clés, qu'il a dans la configuration.
      const root = path.resolve(String(rootArg));
      const o = (raw && typeof raw === 'object' ? raw : {}) as WalkOptions;
      const exts = Array.isArray(o.extensions) ? new Set(o.extensions.map((e) => `.${String(e).toLowerCase().replace(/^\./, '')}`)) : null;
      const depth = Number.isInteger(o.depth) && o.depth! >= 0 ? o.depth! : Infinity;
      const max = Number.isInteger(o.limit) && o.limit! > 0 ? Math.min(o.limit!, LIMITS.walkMax) : LIMITS.walkDefault;
      // Même règle que l'ancienne bibliothèque du cœur (`walkLibrary`) : dossiers cachés et système, fichiers cachés.
      const hidden = o.skipHidden === true;
      // Sans détails, aucun fichier n'est lu : chemins seuls (une grande bibliothèque passait l'essentiel du parcours
      // à lire taille et date).
      const details = o.details !== false;
      // Jeux rangés en dossier (P7-10) : un sous-dossier qui a un repère est rendu à la place de son contenu, dans le
      // même parcours.
      const markers = folderMarkersOf(o.folderMarkers);
      const out: Array<FileEntry | FilePath> = [];
      const stack: Array<{ dir: string; level: number }> = [{ dir: root, level: 0 }];
      while (stack.length && out.length < max) {
        if (signal.aborted) throw new ChannelError(CHANNEL_ERRORS.cancelled, 'Walk cancelled.');
        const { dir, level } = stack.pop()!;
        let entries: fs.Dirent[];
        try {
          entries = await fsp.readdir(dir, { withFileTypes: true });
        } catch {
          continue;
        }
        if (level > 0 && markers.length && (await findFolderMarker(dir, entries, markers))) {
          if (!details) out.push({ path: dir, folder: true });
          else {
            const st = await fsp.stat(dir).catch(() => null);
            if (st) out.push({ path: dir, size: 0, modified: st.mtimeMs, folder: true });
          }
          continue;
        }
        const files: string[] = [];
        for (const d of entries) {
          const full = path.join(dir, d.name);
          // Les liens ne sont pas suivis : ils pourraient mener hors des dossiers accordés.
          if (d.isDirectory()) {
            if (level < depth && !(hidden && (d.name.startsWith('.') || d.name.startsWith('$')))) stack.push({ dir: full, level: level + 1 });
          } else if (d.isFile() && !(hidden && d.name.startsWith('.')) && (!exts || exts.has(path.extname(d.name).toLowerCase()))) {
            files.push(full);
          }
        }
        if (!details) {
          for (const f of files) {
            if (out.length >= max) break;
            out.push({ path: f });
          }
          continue;
        }
        // Taille et date des fichiers du dossier, par lots lus en même temps (un à un, une grande bibliothèque attend
        // chaque lecture du disque).
        for (let i = 0; i < files.length && out.length < max; i += LIMITS.walkStats) {
          const batch = files.slice(i, Math.min(i + LIMITS.walkStats, i + max - out.length));
          const stats = await Promise.all(batch.map((f) => fsp.stat(f).catch(() => null)));
          stats.forEach((st, j) => st && out.push({ path: batch[j], size: st.size, modified: st.mtimeMs }));
        }
      }
      return out as FileEntry[] | FilePath[];
    }

    async function requestFolder(purpose: unknown): Promise<string | null> {
      needFolders();
      const text = String(purpose ?? '').slice(0, LIMITS.purpose);
      const dir = await deps.pickFolder(id, text);
      if (!dir) return null;
      deps.folders.add(id, dir);
      policy.invalidate();
      return dir;
    }

    // -----------------------------------------------------------------------------------------------------------

    const storage = () => deps.storage(id);
    const METHODS_TABLE: Record<string, (args: unknown[], signal: AbortSignal) => Promise<unknown>> = {
      'http.request': ([url, o], s) => httpRequest(url as string, o, s),
      'http.getText': ([url, o], s) => httpBody(url as string, o, s),
      'http.getJson': async ([url, o], s) => {
        const opts = { ...((o && typeof o === 'object' ? o : {}) as object) } as HttpRequestOptions;
        opts.headers = { accept: 'application/json', ...(opts.headers ?? {}) };
        const text = await httpBody(url as string, opts, s);
        if (text === null) return null;
        try {
          return JSON.parse(text);
        } catch {
          throw new ChannelError(CHANNEL_ERRORS.http, 'The answer is not valid JSON.');
        }
      },
      'files.requestFolder': ([purpose]) => requestFolder(purpose),
      'files.readText': async ([p, o], s) => (await readFile(p, o, s)).toString('utf8'),
      'files.readBytes': async ([p, o], s) => new Uint8Array(await readFile(p, o, s)),
      'files.exists': async ([p]) => (await checkedPath(p)) !== null,
      'files.stat': ([p]) => statFile(p),
      'files.walk': ([root, o], s) => walk(root, o, s),
      'storage.get': async ([key]) => storage().get(key),
      'storage.set': async ([key, value]) => storage().set(key, value),
      'storage.delete': async ([key]) => storage().delete(key),
      'storage.keys': async () => storage().keys(),
    };

    return {
      /** Requête `ctx.<méthode>` reçue sur le port de ce plugin. */
      handle(method: string, args: unknown[], signal: AbortSignal): Promise<unknown> {
        const f = Object.hasOwn(METHODS_TABLE, method) ? METHODS_TABLE[method] : null;
        if (!f) return Promise.reject(new ChannelError(CHANNEL_ERRORS.notFound, `ctx.${method}`));
        if (sizeOf(args) > LIMITS.message) return Promise.reject(tooLarge('Request', LIMITS.message));
        return limit(() => f(args, signal), signal);
      },
      granted,
    };
  };
}

export type ContextHandler = ReturnType<ReturnType<typeof createContextHandler>>;
