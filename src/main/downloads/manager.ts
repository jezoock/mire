/**
 * Gestionnaire de téléchargements : fiches (persistance atomique), commandes, liste, réglages et événements.
 * Le transfert lui-même est confié à des moteurs interchangeables (`Downloader`) : HTTP (http.ts), et les fournisseurs
 * des plugins (providers.ts, P5-18 : liens magnet et fichiers .torrent avec le plugin des torrents), et les copies
 * d'éléments distants (element.ts, P7-08). Un lien torrent
 * peut aussi être confié au logiciel de torrent du système (torrent-links.ts). Le post-traitement (décompression,
 * programme d'installation, fichiers compagnons) est dans finish.ts.
 *
 * Pour une console, les fichiers vont dans son dossier principal ; une archive que son émulateur ne sait pas lire
 * est décompressée. Un programme d'installation trouvé dans un téléchargement terminé est signalé.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isHttpUrl, newId, type ElementKey } from '@mire/shared';
import { findConsole } from '../config/index.ts';
import { consoleIdAt } from '../config/migrations/v6.ts';
import { createJsonStore } from '../storage/json-store.ts';
import { dataPaths } from '../storage/paths.ts';
import { finishDownload } from './finish.ts';
import { createElementDownloader, type ElementDownloaderDeps } from './element.ts';
import { createHttpDownloader, type DownloadItemLike, type SessionLike } from './http.ts';
import { createProviderEngine, isLocalPath, PROVIDER_FILE_MAX, safeEntryName, schemeOf, type ProviderEngine, type ProviderEntry } from './providers.ts';
import { isTorrentLink, openWithSystem, torrentLabel, type ShellLike } from './torrent-links.ts';
import { isInside } from '../lib/paths.ts';
import type {
  AddResult,
  CacheOptions,
  CacheResult,
  Destination,
  DownloadContext,
  DownloadKind,
  Downloader,
  DownloaderHost,
  DownloadRecord,
  DownloadSettings,
} from './types.ts';
import { t } from '../i18n/current.ts';

const ACTIVE = new Set(['waiting', 'downloading', 'extracting']);
const PENDING = 'pending'; // marque-page de téléchargement : en attente, ne démarre qu'à la demande
const FINISHED = ['done', 'cancelled', 'error', 'external', 'interrupted'];

interface ConsoleLike {
  id?: unknown;
  name?: string;
  romsDir?: string;
  extensions?: string[];
}

export interface DownloadsOptions {
  dataDir: string;
  getConfig: () => { emulators: ConsoleLike[]; downloads?: Partial<DownloadSettings> };
  getSession: () => SessionLike;
  /** Service d'archives (src/main/archive). */
  extract(archive: string, dest: string): Promise<void>;
  shell: ShellLike & { showItemInFolder(file: string): void };
  defaultDir: string;
  onChange(it: DownloadRecord | { id: string; removed: true }): void;
  onFinished(it: DownloadRecord): void;
  /** Ajout fait sans personne pour lire son résultat (fichier .torrent reçu, marque-page, reprise) et qui n'a pas abouti. */
  onAddFailed?(result: AddResult): void;
  /** Copies d'éléments distants (P7-08) ; absent : aucune (tests). */
  elements?: ElementDownloaderDeps;
}

export function createDownloads({ dataDir, getConfig, getSession, extract, shell, defaultDir, onChange, onFinished, onAddFailed, elements }: DownloadsOptions) {
  // `torrents` : fichiers demandés et données de reprise gardés par le cœur pour relancer une fiche (et fichiers
  // .torrent gardés par le moteur intégré d'avant P5-18, repris tels quels).
  const { downloads: listFile, torrents: keepDir } = dataPaths(dataDir);
  const listStore = createJsonStore<{ items: DownloadRecord[] }>(listFile, { defaults: { items: [] }, debounceMs: 300, space: 1 });
  const items = new Map<string, DownloadRecord>(); // id → fiche affichée (enregistrée sur le disque)
  // Commande « télécharger dans le cache puis prévenir » : id de la fiche → qui attend sa fin.
  const waiters = new Map<string, { resolve: (r: CacheResult) => void; onProgress?: (received: number, total: number) => void }>();
  // Copies dans le cache en cours, par adresse et fichier : une seconde demande se raccroche à la première.
  const inflight = new Map<string, { promise: Promise<CacheResult>; listeners: Set<(received: number, total: number) => void> }>();

  const settings = (): DownloadSettings => {
    const { dir = '', torrentClient = 'mire' } = getConfig().downloads || {};
    return { dir, torrentClient };
  };
  const baseDir = () => settings().dir || defaultDir;

  function load() {
    let migrated = false;
    try {
      for (const it of listStore.load().items || []) {
        // Après un redémarrage : les HTTP inachevés et les copies d'éléments sont à relancer ; les autres reprennent dès
        // que leur fournisseur est branché (setProviders).
        const own = it.kind === 'http' || it.kind === 'element';
        if (it.state !== PENDING && own && (ACTIVE.has(it.state) || it.state === 'paused')) Object.assign(it, { state: 'interrupted', speed: 0 });
        if (!own && it.state === 'extracting') it.state = 'done';
        if (!own && it.state === 'downloading') Object.assign(it, { state: 'waiting', speed: 0 });
        // Fiche d'avant la configuration v6 : console désignée par sa position, que la migration a conservée.
        if (typeof it.console === 'number') {
          it.console = consoleIdAt(getConfig().emulators || [], it.console) as string | null;
          migrated = true;
        }
        items.set(it.id, it);
      }
    } catch {
      /* liste illisible : on repart d'une liste vide */
    }
    if (migrated) save();
  }
  // La liste est relevée au moment de l'écriture (après le délai de regroupement), comme avant.
  const snapshot = () => ({ items: [...items.values()].map(({ installers, ...rest }) => ({ ...rest, installers: installers || [] })) });
  function save() {
    listStore.set({ toJSON: snapshot } as unknown as { items: DownloadRecord[] });
  }
  function update(it: DownloadRecord, patch: Partial<DownloadRecord> = {}) {
    Object.assign(it, patch);
    save();
    onChange(it);
    settleWaiter(it);
  }

  function settleWaiter(it: DownloadRecord) {
    const w = waiters.get(it.id);
    if (!w) return;
    if (it.state === 'downloading') w.onProgress?.(it.received, it.total);
    const result: CacheResult | null =
      it.state === 'done'
        ? { ok: true, file: it.file as string, id: it.id }
        : it.state === 'cancelled'
          ? { ok: false, cancelled: true, error: t('downloads.errors.cancelled'), id: it.id }
          : it.state === 'error'
            ? { ok: false, error: it.error, id: it.id }
            : null;
    if (!result) return;
    waiters.delete(it.id);
    w.resolve(result);
  }

  // Dossier de destination : celui de la console, sinon le dossier des téléchargements.
  function destFor(ctx?: DownloadContext): Destination {
    const emu = findConsole(getConfig(), ctx?.console);
    if (emu?.romsDir) return { dir: emu.romsDir, console: ctx!.console as string, consoleName: emu.name || '', extensions: emu.extensions || [] };
    return { dir: baseDir(), console: null, consoleName: '', extensions: [] };
  }

  const host: DownloaderHost = {
    items,
    update,
    destFor,
    settings,
    finish: (it, files) =>
      finishDownload(it, files, {
        extract,
        update,
        readableExtensions: (consoleId) => destFor({ console: consoleId }).extensions,
        addUrl: (url, ctx) => http.addUrl(url, ctx),
        onFinished,
      }),
  };
  const http = createHttpDownloader(host, {
    getSession,
    torrentInbox: path.join(keepDir, 'recus'),
    // Fichier .torrent reçu (page d'un site, lien direct, marque-page) : confié comme un fichier choisi ; une fiche
    // relancée (marque-page) le devient.
    onTorrentFile: (file, ctx) => {
      const retryOf = ctx.retryOf ? items.get(ctx.retryOf) : undefined;
      void addSource(file, ctx, retryOf ?? null).then((r) => {
        if (!r.ok) onAddFailed?.(r);
      });
    },
  });
  const copies = elements ? createElementDownloader(host, elements) : null;
  // Fournisseurs des plugins actifs (P5-18), suivis à chaque changement des plugins (setProviders).
  const providers = new Map<string, ProviderEngine>();
  // Instance du plugin derrière chaque relais : une instance nouvelle (plugin mis à jour) remplace l'ancien relais.
  const current = new Map<string, object>();
  // Fiche d'un fournisseur absent (plugin désactivé ou retiré) : rien ne se passe, la fiche attend son retour.
  const providerFor = (src: string): ProviderEngine | null => [...providers.values()].find((e) => e.canHandle(src)) ?? null;
  const engineOf = (it: DownloadRecord): Downloader | null =>
    it.kind === 'http' ? http : it.kind === 'element' ? copies : it.kind === 'torrent' ? providerFor(it.source) : (providers.get(it.kind) ?? null);
  const isLive = (id: string) => http.isLive(id) || !!copies?.isLive(id) || [...providers.values()].some((e) => e.isLive(id));

  /** Aucun fournisseur pour ce lien : pour un lien torrent, l'interface propose d'installer un plugin. */
  const missing = (src: string): AddResult =>
    isTorrentLink(src)
      ? { ok: false, missingProvider: true, error: t('downloads.errors.torrentPluginMissing') }
      : { ok: false, error: t('downloads.errors.noProvider') };

  /** Lien torrent confié au logiciel du système, sans suivi : fiche « confiée » (`existing` : celle d'un marque-page). */
  async function handToSystem(src: string, existing: DownloadRecord | null = null): Promise<AddResult> {
    const error = await openWithSystem(shell, src);
    if (error) return { ok: false, error };
    const it = (existing || { id: newId(6), createdAt: Date.now(), dir: '', console: null, consoleName: '', installers: [] }) as DownloadRecord;
    Object.assign(it, {
      kind: 'torrent',
      name: it.name || torrentLabel(src),
      source: src,
      state: 'external',
      received: 0,
      total: 0,
      speed: 0,
      peers: 0,
      error: '',
    });
    items.set(it.id, it);
    update(it);
    return { ok: true, id: it.id, external: true };
  }

  /**
   * Lien (autre que http) ou fichier d'un type pris par un fournisseur : au logiciel du système si l'utilisateur l'a
   * choisi pour les torrents, sinon au fournisseur qui le prend.
   */
  async function addSource(src: string, ctx: DownloadContext = {}, existing: DownloadRecord | null = null): Promise<AddResult> {
    if (isTorrentLink(src) && settings().torrentClient === 'system') return handToSystem(src, existing);
    const engine = providerFor(src);
    if (!engine) return missing(src);
    const name = ctx.name || (isTorrentLink(src) ? torrentLabel(src) : undefined);
    return engine.add(src, { ...ctx, ...(name ? { name } : {}) }, existing);
  }

  /** Copie gardée d'un fichier demandé (marque-page d'un .torrent), pour le relancer même s'il a disparu. */
  function keepCopy(it: DownloadRecord): void {
    if (!isLocalPath(it.source)) return;
    try {
      const st = fs.lstatSync(it.source);
      if (!st.isFile() || st.size > PROVIDER_FILE_MAX) return;
      fs.mkdirSync(keepDir, { recursive: true });
      const kept = path.join(keepDir, `${it.id}${path.extname(it.source).toLowerCase()}`);
      fs.copyFileSync(it.source, kept);
      it.sourceFile = kept;
    } catch {
      /* sans copie : le fichier demandé sera relu à son emplacement */
    }
  }

  /** Fiches qui attendent un fournisseur (après un redémarrage, ou son plugin réactivé) : relancées. */
  async function resumeWaiting(engine: ProviderEngine): Promise<void> {
    const waiting = [...items.values()].filter(
      (it) => ACTIVE.has(it.state) && it.state !== 'extracting' && (it.kind === engine.id || (it.kind === 'torrent' && engine.canHandle(it.source))),
    );
    for (const it of waiting) if (!engine.isLive(it.id)) await Promise.resolve(engine.add(it.source, {}, it)).catch(() => {});
  }

  /**
   * Fournisseurs des plugins actifs (P5-18) : un plugin installé ou réactivé est branché aussitôt, sans redémarrer
   * Mire, et ses fiches en attente reprennent ; un plugin désactivé est arrêté, ses fiches attendent son retour.
   */
  async function setProviders(list: readonly ProviderEntry[]): Promise<number> {
    const next = new Map(list.map((e) => [`plugin:${e.pluginId}/${e.id}`, e]));
    for (const [kind, engine] of providers) {
      if (next.get(kind)?.instance === current.get(kind)) continue;
      providers.delete(kind);
      current.delete(kind);
      await engine.stop();
      for (const it of items.values()) if (it.kind === kind && ACTIVE.has(it.state)) update(it, { state: 'waiting', speed: 0, peers: 0 });
    }
    for (const [kind, entry] of next) {
      if (providers.has(kind)) continue;
      const engine = createProviderEngine(entry, { host, keepDir });
      if (!engine) {
        console.error(`Téléchargements : fournisseur ${kind} écarté (forme inattendue, ou rien de déclaré).`);
        continue;
      }
      providers.set(kind, engine);
      current.set(kind, entry.instance);
      await resumeWaiting(engine);
    }
    return providers.size;
  }

  /* ---------- Commandes ---------- */

  function list() {
    return [...items.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  async function pause(id: string) {
    const it = items.get(id);
    if (it && isLive(id)) engineOf(it)?.pause(it);
    return list();
  }

  // Marque-page de téléchargement : enregistre une fiche « en attente » sans rien télécharger.
  // source : lien http direct, lien magnet, ou chemin d'un fichier .torrent.
  function addPending(source: unknown, ctx: DownloadContext = {}): AddResult {
    const src = String(source || '');
    const web = isHttpUrl(src);
    const kind: DownloadKind = web ? 'http' : (providerFor(src)?.id ?? 'torrent');
    const name = ctx.name || (!web && isTorrentLink(src) ? torrentLabel(src) : nameFromSource(src));
    const dest = destFor(ctx);
    const it: DownloadRecord = {
      id: newId(6),
      kind,
      createdAt: Date.now(),
      name,
      source: src,
      dir: dest.dir,
      console: dest.console,
      consoleName: dest.consoleName,
      state: PENDING,
      received: 0,
      total: 0,
      speed: 0,
      error: '',
      installers: [],
      gameBookmark: ctx.gameBookmark || null,
    };
    if (!web) keepCopy(it);
    items.set(it.id, it);
    update(it);
    return { ok: true, id: it.id };
  }

  /** Relance d'une fiche d'un fournisseur (ou d'un lien torrent) : sans fournisseur, l'interface est prévenue. */
  async function relaunch(it: DownloadRecord): Promise<void> {
    const engine = engineOf(it);
    if (it.kind === 'http' && engine) return void (await engine.add(it.source, { console: it.console }, it));
    const r = engine ? await engine.add(it.source, { console: it.console }, it) : await addSource(it.source, { console: it.console }, it);
    if (!r.ok) onAddFailed?.(r);
  }

  // Lance un téléchargement en attente.
  function startPending(id: string) {
    const it = items.get(id);
    if (!it || it.state !== PENDING) return list();
    relaunch(it).catch(() => {});
    return list();
  }

  async function resume(id: string) {
    const it = items.get(id);
    if (!it) return list();
    if (it.state === PENDING && !isLive(id)) return startPending(id);
    const engine = engineOf(it);
    if (it.kind === 'http' || (engine && it.kind !== 'torrent')) await engine?.resume(it);
    else if (['paused', 'error', 'waiting'].includes(it.state)) await relaunch(it);
    return list();
  }

  async function cancel(id: string, removeFiles = true) {
    const it = items.get(id);
    if (!it) return list();
    const engine = engineOf(it);
    if (engine) await engine.cancel(it, removeFiles);
    else if (removeFiles && it.state !== 'done' && it.state !== 'external') removeWritten(it);
    // Copie d'un élément finie entre-temps : elle est à sa place, reliée à son élément.
    if (it.kind === 'element' && it.state === 'done') return list();
    update(it, { state: 'cancelled', speed: 0, peers: 0 });
    return list();
  }

  /** Fiche sans fournisseur (plugin absent) : le cœur retire ce qui a été écrit à son nom dans son dossier. */
  function removeWritten(it: DownloadRecord): void {
    const name = safeEntryName(it.name);
    const target = name && it.dir ? path.join(it.dir, name) : '';
    if (target && isInside(target, [it.dir])) fs.promises.rm(target, { recursive: true, force: true }).catch(() => {});
  }

  /** Copies gardées par le cœur pour une fiche retirée de la liste. */
  function dropKept(it: DownloadRecord): void {
    if (it.kind === 'element') void copies?.forget(it);
    for (const f of [it.sourceFile, it.resumeFile]) if (typeof f === 'string' && isInside(f, [keepDir])) fs.promises.rm(f, { force: true }).catch(() => {});
  }

  function remove(id: string) {
    const it = items.get(id);
    if (!it || isLive(id)) return list();
    items.delete(id);
    dropKept(it);
    save();
    onChange({ id, removed: true });
    return list();
  }

  function clearFinished() {
    for (const [id, it] of items)
      if (!isLive(id) && FINISHED.includes(it.state)) {
        items.delete(id);
        dropKept(it);
      }
    save();
    return list();
  }

  // Ouvrir le dossier, ou lancer le programme d'installation trouvé.
  async function reveal(id: string) {
    const it = items.get(id);
    if (!it) return { ok: false };
    const file = typeof it.file === 'string' ? it.file : '';
    const target =
      (it.kind === 'http' || it.kind === 'element') && file && fs.existsSync(file) ? file : it.name && it.dir ? path.join(it.dir, it.name) : it.dir;
    if (target && fs.existsSync(target)) shell.showItemInFolder(target);
    else if (it.dir) await shell.openPath(it.dir);
    return { ok: true };
  }
  async function runInstaller(id: string, file?: string) {
    const it = items.get(id);
    if (!it || !file || !(it.installers || []).includes(file)) return { ok: false, error: t('downloads.errors.installerNotFound') };
    const err = await shell.openPath(file);
    return err ? { ok: false, error: err } : { ok: true };
  }

  /**
   * Télécharge `url` vers `file` (copie d'un jeu en ligne dans le cache) et se résout quand le fichier est là,
   * ou que le téléchargement a échoué ou été annulé. Le téléchargement est visible et annulable dans
   * Téléchargements. Un fichier déjà présent n'est pas retéléchargé ; une seconde demande pour la même copie se
   * raccroche à la première. Un téléchargement qui ne démarre pas dans le délai (`startTimeout`, 60 s par défaut)
   * est abandonné avec une erreur ; s'il démarre plus tard, il est annulé.
   */
  function fetchToCache(url: string, file: string, opts: CacheOptions = {}): Promise<CacheResult> {
    if (!isHttpUrl(url)) return Promise.resolve({ ok: false, error: t('downloads.errors.invalidUrl') });
    if (fs.existsSync(file)) return Promise.resolve({ ok: true, file, cached: true });
    const key = `${url}\n${file}`;
    const running = inflight.get(key);
    if (running) {
      if (opts.onProgress) running.listeners.add(opts.onProgress);
      return running.promise;
    }
    const listeners = new Set<(received: number, total: number) => void>(opts.onProgress ? [opts.onProgress] : []);
    const promise = new Promise<CacheResult>((resolve) => {
      let late = false;
      const timer = setTimeout(() => {
        late = true;
        resolve({ ok: false, error: t('downloads.errors.notStarted') });
      }, opts.startTimeout ?? 60_000);
      const onProgress = (received: number, total: number) => listeners.forEach((l) => l(received, total));
      http.addUrl(url, {
        saveAs: file,
        cache: true,
        onStart: (it) => {
          clearTimeout(timer);
          // Démarré après l'abandon : personne n'attend plus ce fichier.
          if (late) void cancel(it.id);
          else waiters.set(it.id, { resolve, onProgress });
        },
      });
    }).finally(() => inflight.delete(key));
    inflight.set(key, { promise, listeners });
    return promise;
  }

  // Au démarrage : la liste est relue ; les fiches des fournisseurs reprennent quand leur plugin est branché.
  async function start() {
    load();
  }

  async function stop() {
    for (const d of [http, ...(copies ? [copies] : []), ...providers.values()]) await d.stop();
  }

  /**
   * Lien collé dans l'interface : adresse http(s), ou lien d'un schéma (magnet…) pris par un fournisseur. Jamais un
   * chemin de fichier (un fichier vient de la boîte de dialogue du processus principal, `add`).
   */
  async function addLink(link: string, ctx?: DownloadContext): Promise<AddResult> {
    if (isHttpUrl(link)) return http.addUrl(link, ctx);
    if (isLocalPath(link) || !schemeOf(link)) return { ok: false, error: t('downloads.errors.invalidUrl') };
    return addSource(link, ctx);
  }

  return {
    start,
    stop,
    flush: () => listStore.flush(),
    addUrl: (url: string, ctx?: DownloadContext) => http.addUrl(url, ctx),
    /**
     * Nouveau téléchargement : adresse http(s) au moteur HTTP ; lien magnet, fichier .torrent (chemin désigné par le
     * processus principal) ou lien d'un autre schéma au fournisseur qui le prend, ou au logiciel de torrent du système.
     */
    add: async (source: string, ctx?: DownloadContext): Promise<AddResult> => (isHttpUrl(source) ? http.addUrl(source, ctx) : addSource(source, ctx)),
    addLink,
    /** Copie d'un élément distant dans la bibliothèque (P7-08), désigné par sa clé ; suivie comme un téléchargement. */
    addElement: (key: ElementKey): AddResult => copies?.addElement(key) ?? { ok: false, error: t('copies.errors.notOffered') },
    /** Copie de cet élément en cours, en pause ou en attente. */
    elementActive: (key: ElementKey): DownloadRecord | null => copies?.activeOf(key) ?? null,
    /** Hôte à accepter pour finir la copie de cet élément (P7-08b). */
    elementAsk: (key: ElementKey): string | null => copies?.askOf(key) ?? null,
    setProviders,
    addPending,
    startPending,
    fetchToCache,
    fetchText: (url: string) => http.fetchText(url),
    handleWebDownload: (dl: DownloadItemLike, ctx?: DownloadContext) => http.handleWebDownload(dl, ctx),
    pause,
    resume,
    cancel,
    remove,
    clearFinished,
    reveal,
    runInstaller,
    list,
    settings,
  };
}

export type Downloads = ReturnType<typeof createDownloads>;

function nameFromSource(src: string): string {
  try {
    return decodeURIComponent(path.basename(new URL(src).pathname)) || src;
  } catch {
    return path.basename(src) || src;
  }
}
