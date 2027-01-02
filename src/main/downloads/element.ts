/**
 * Moteur des copies d'éléments distants (P7-08) : un fichier en ligne qu'une source propose de télécharger est copié
 * dans la bibliothèque. Contrairement au moteur HTTP (`http.ts`, session des pages web), la requête est faite au nom du
 * plugin de la source : mêmes hôtes, vérifiés à chaque redirection, mêmes identifiants d'emplacement
 * (`plugins/guarded-fetch.ts`).
 *
 * - Le fichier est écrit sous un nom provisoire (`.mire-<fiche>.part`), qu'aucune analyse ne prend pour un média, et ne
 *   prend son nom qu'une fois complet ; il est alors relié à son élément (`copies/links.ts`).
 * - Pause, coupure, fermeture de Mire : la partie reçue attend la reprise (`Range`, seulement si le serveur a donné de
 *   quoi vérifier que le fichier n'a pas changé ; sinon tout est repris). Annulation ou refus : elle est effacée.
 * - Bornes : `ELEMENT_LIMITS`, et la place libre du disque.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { newId, type ElementKey, type MediaKind } from '@mire/shared';
import { copyExtension, copyFileName, kindOfExtension } from '../copies/naming.ts';
import { copyFolder, firstFolder, staysInside } from '../copies/place.ts';
import { RefusedAddress } from '../plugins/guarded-fetch.ts';
import { t } from '../i18n/current.ts';
import type { AddResult, Downloader, DownloaderHost, DownloadRecord } from './types.ts';

export const ELEMENT_LIMITS = Object.freeze({
  /** Copies en même temps ; les suivantes attendent. */
  running: 2,
  /** Copies en attente ou en cours, en tout. */
  queued: 100,
  /** Taille d'une copie : 64 Gio. */
  bytes: 64 * 1024 ** 3,
  /** Place laissée libre sur le disque. */
  reserve: 512 * 1024 ** 2,
  /** Silence du serveur (ms) au bout duquel la copie est coupée. */
  silence: 60_000,
});

/** Élément à copier, relu dans le catalogue à chaque départ (il a pu changer ou disparaître). */
export interface ElementToCopy {
  key: ElementKey;
  name: string;
  url: string;
  plugin: string;
  /** Série ou album : le sous-dossier de la copie ; vide sinon. */
  group: string;
}

export interface ElementDownloaderDeps {
  /** Élément que sa source propose de télécharger et que son plugin a le droit de lire ; `null` sinon. */
  describe(key: ElementKey): ElementToCopy | null;
  /** Requête au nom du plugin (`guarded-fetch.ts`). */
  open(plugin: string, url: string, init: { headers: Record<string, string>; signal: AbortSignal }): Promise<{ res: Response; url: string }>;
  /** Dossiers de la bibliothèque où ranger ce type de fichier, par ordre de préférence. */
  roots(kind: MediaKind): string[];
  /** Copie complète, à sa place. */
  onCopied(copy: { key: ElementKey; url: string; file: string; root: string }): void;
  /** Place libre d'un dossier, en octets ; `null` si elle est inconnue. */
  freeSpace?(dir: string): Promise<number | null>;
  limits?: Partial<Record<keyof typeof ELEMENT_LIMITS, number>>;
}

export interface ElementDownloader extends Downloader {
  /** Copie d'un élément du catalogue, désigné par sa clé. */
  addElement(key: ElementKey): AddResult;
  /** Copie en cours, en pause ou en attente de cet élément. */
  activeOf(key: ElementKey): DownloadRecord | null;
  /** Hôte d'une redirection que l'utilisateur doit accepter pour finir cette copie (P7-08b) ; `null` sinon. */
  askOf(key: ElementKey): string | null;
  /** Fiche retirée de la liste : ce qui a été reçu sans être terminé est effacé. */
  forget(it: DownloadRecord): Promise<void>;
}

/** Échec au message affichable ; `keep` : la partie reçue peut servir à un nouvel essai. */
class CopyError extends Error {
  readonly keep: boolean;
  constructor(message: string, keep = false) {
    super(message);
    this.keep = keep;
  }
}

type Stop = 'pause' | 'cancel' | 'quit' | 'silence';
const ACTIVE = new Set(['waiting', 'downloading', 'paused']);

async function diskFree(dir: string): Promise<number | null> {
  try {
    const s = await fsp.statfs(dir);
    return s.bavail * s.bsize;
  } catch {
    return null;
  }
}

/** De quoi vérifier, à la reprise, que le fichier n'a pas changé (`If-Range` : jamais une empreinte faible). */
function validatorOf(res: Response): string {
  const etag = res.headers.get('etag') ?? '';
  return etag && !etag.startsWith('W/') ? etag : (res.headers.get('last-modified') ?? '');
}

/** Premier octet d'une réponse partielle, et taille du fichier entier (0 : inconnue). */
function partialOf(res: Response): { start: number; total: number } | null {
  const m = /^bytes (\d+)-\d+\/(\d+|\*)$/.exec(res.headers.get('content-range') ?? '');
  return m ? { start: Number(m[1]), total: m[2] === '*' ? 0 : Number(m[2]) } : null;
}

export function createElementDownloader(host: DownloaderHost, deps: ElementDownloaderDeps): ElementDownloader {
  const { items, update } = host;
  const limits = { ...ELEMENT_LIMITS, ...deps.limits };
  const freeSpace = deps.freeSpace ?? diskFree;
  const live = new Map<string, { abort(why: Stop): void; done: Promise<void> }>();
  let queue: string[] = [];

  /* ---------- Fichier provisoire ---------- */

  const partName = (it: DownloadRecord) => `.mire-${it.id}.part`;
  /** Fichier provisoire de la fiche : seulement un chemin de la forme que ce moteur écrit. */
  const partOf = (it: DownloadRecord): string | null =>
    typeof it.part === 'string' && path.isAbsolute(it.part) && path.basename(it.part) === partName(it) ? it.part : null;

  async function dropPart(it: DownloadRecord): Promise<void> {
    const part = partOf(it);
    if (part) await fsp.rm(part, { force: true }).catch(() => {});
    Object.assign(it, { part: '', validator: '' });
  }

  /** Partie déjà reçue et encore bonne à compléter : sa taille, 0 sinon (elle est alors effacée). */
  async function received(it: DownloadRecord, url: string): Promise<number> {
    const part = partOf(it);
    const root = String(it.root ?? '');
    // Le dossier a pu quitter la bibliothèque depuis.
    const known = typeof it.ext === 'string' && deps.roots(kindOfExtension(it.ext)).includes(root);
    if (part && known && it.validator && it.source === url && (await staysInside(path.dirname(part), root))) {
      const st = await fsp.lstat(part).catch(() => null);
      if (st?.isFile() && st.size > 0) return st.size;
    }
    await dropPart(it);
    return 0;
  }

  /* ---------- Transfert ---------- */

  /** Réponse utilisable et point de départ ; une reprise refusée par le serveur repart du début. */
  async function request(it: DownloadRecord, target: ElementToCopy, signal: AbortSignal): Promise<{ res: Response; url: string; offset: number }> {
    for (;;) {
      const have = await received(it, target.url);
      const range: Record<string, string> = have ? { range: `bytes=${have}-`, 'if-range': String(it.validator) } : {};
      // Sans compression : la taille annoncée est celle du fichier, et une reprise compte les mêmes octets.
      const { res, url } = await deps.open(target.plugin, target.url, { headers: { 'accept-encoding': 'identity', ...range }, signal });
      if (have && (res.status === 416 || (res.status === 206 && partialOf(res)?.start !== have))) {
        await res.body?.cancel().catch(() => {});
        await dropPart(it);
        continue;
      }
      if (res.ok && (res.status !== 206 || have) && res.body) return { res, url, offset: res.status === 206 ? have : 0 };
      await res.body?.cancel().catch(() => {});
      throw new CopyError(t('copies.errors.status', { status: String(res.status) }), true);
    }
  }

  /** Taille du fichier entier d'après la réponse, 0 si elle est inconnue. */
  function totalOf(res: Response, offset: number): number {
    if (res.headers.get('content-encoding') && res.headers.get('content-encoding') !== 'identity') return 0;
    const length = Number(res.headers.get('content-length')) || 0;
    return partialOf(res)?.total || (length ? offset + length : 0);
  }

  async function openPart(it: DownloadRecord, offset: number, res: Response, url: string): Promise<fsp.FileHandle> {
    if (offset) {
      // Un lien mis à la place du fichier n'est pas suivi (sans effet sous Windows, où la vérification ci-dessus suffit).
      return fsp.open(partOf(it) as string, fs.constants.O_WRONLY | (fs.constants.O_NOFOLLOW ?? 0));
    }
    await dropPart(it);
    const target = deps.describe(it.elementKey as string);
    const ext = copyExtension(res.headers.get('content-type'), [url, it.source]);
    if (!ext || !target) throw new CopyError(t('copies.errors.notMedia'));
    const root = await firstFolder(deps.roots(kindOfExtension(ext)));
    if (!root) throw new CopyError(t('copies.errors.noFolder'));
    const dir = await copyFolder(root, target.group).catch(() => {
      throw new CopyError(t('copies.errors.folder'));
    });
    Object.assign(it, { root, dir, ext, part: path.join(dir, partName(it)), validator: validatorOf(res) });
    // `wx` : jamais par-dessus un fichier, ni à travers un lien.
    return fsp.open(it.part as string, 'wx');
  }

  async function checkRoom(it: DownloadRecord, left: number): Promise<void> {
    const free = await freeSpace(it.dir);
    if (free !== null && free < left + limits.reserve) throw new CopyError(t('copies.errors.noSpace'), true);
  }

  /** Copie le corps de la réponse à la suite du fichier provisoire ; rend le nombre d'octets du fichier. */
  async function write(it: DownloadRecord, res: Response, file: fsp.FileHandle, offset: number, total: number, alive: () => void): Promise<number> {
    let size = offset;
    let sent = { at: Date.now(), size };
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return size;
        alive();
        size += value.byteLength;
        if (size > limits.bytes) throw new CopyError(t('copies.errors.tooBig'));
        if (total && size > total) throw new CopyError(t('downloads.errors.interrupted'));
        let at = 0;
        while (at < value.byteLength) at += (await file.write(value, at, value.byteLength - at, size - value.byteLength + at)).bytesWritten;
        const now = Date.now();
        if (now - sent.at < 500) continue;
        const speed = ((size - sent.size) * 1000) / (now - sent.at);
        sent = { at: now, size };
        // Taille inconnue : la place est surveillée au fil de la copie.
        if (!total) await checkRoom(it, 0);
        update(it, { state: 'downloading', received: size, total, speed });
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  }

  /** Donne son nom à la copie complète, sans jamais remplacer un fichier. */
  async function settle(it: DownloadRecord, target: ElementToCopy): Promise<string> {
    if (!(await staysInside(it.dir, it.root as string))) throw new CopyError(t('copies.errors.folder'));
    for (let n = 1; ; n++) {
      const file = path.join(it.dir, copyFileName(target.name, it.ext as string, n));
      if (await fsp.lstat(file).catch(() => null)) continue;
      await fsp.rename(partOf(it) as string, file);
      return file;
    }
  }

  async function transfer(it: DownloadRecord, signal: AbortSignal, alive: () => void): Promise<void> {
    const target = deps.describe(it.elementKey as string);
    if (!target) throw new CopyError(t('copies.errors.notOffered'));
    // Aucun dossier où ranger la copie, quel que soit son type : rien n'est demandé au serveur.
    if (!(await firstFolder(deps.roots('video')))) throw new CopyError(t('copies.errors.noFolder'));
    alive();
    const { res, url, offset } = await request(it, target, signal);
    it.source = target.url;
    const total = totalOf(res, offset);
    let size: number;
    try {
      if (total > limits.bytes) throw new CopyError(t('copies.errors.tooBig'));
      const file = await openPart(it, offset, res, url);
      try {
        await checkRoom(it, total ? total - offset : 0);
        update(it, { state: 'downloading', received: offset, total, speed: 0, error: '' });
        size = await write(it, res, file, offset, total, alive);
        await file.sync();
      } finally {
        await file.close();
      }
    } catch (err) {
      await res.body?.cancel().catch(() => {});
      throw err;
    }
    if (!size || (total && size !== total)) throw new CopyError(t('downloads.errors.interrupted'), true);
    signal.throwIfAborted();
    const file = await settle(it, target);
    Object.assign(it, { part: '', validator: '', name: path.basename(file), file, received: size, total: size });
    deps.onCopied({ key: target.key, url: target.url, file, root: it.root as string });
    await host.finish(it, [file]);
  }

  /** Message d'un échec ; jamais l'erreur brute d'une requête (elle peut citer l'adresse). */
  function messageOf(err: unknown): string {
    if (err instanceof CopyError) return err.message;
    if (err instanceof RefusedAddress) return t(err.ask ? 'copies.errors.ask' : 'copies.errors.host', { host: err.host });
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOSPC') return t('copies.errors.noSpace');
    if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return t('copies.errors.folder');
    return t('downloads.errors.interrupted');
  }

  async function run(it: DownloadRecord, signal: AbortSignal, alive: () => void, why: () => Stop | null): Promise<void> {
    try {
      await transfer(it, signal, alive);
    } catch (err) {
      const stop = why();
      if (stop === 'cancel') return dropPart(it);
      if (stop === 'pause') return update(it, { state: 'paused', speed: 0 });
      if (stop === 'quit') return update(it, { state: 'interrupted', speed: 0 });
      // Redirection vers un hôte à accepter (P7-08b) : l'interface le demande (`askHost`), puis la copie repart.
      const ask = err instanceof RefusedAddress && err.ask ? err.host : '';
      const keep = err instanceof RefusedAddress ? !!ask : !(err instanceof CopyError) || err.keep;
      if (!keep) await dropPart(it);
      update(it, { state: 'error', speed: 0, error: messageOf(err), askHost: ask });
    }
  }

  function start(it: DownloadRecord): void {
    const ctl = new AbortController();
    let why: Stop | null = null;
    const abort = (reason: Stop) => {
      why ??= reason;
      ctl.abort();
    };
    let timer: NodeJS.Timeout | undefined;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => abort('silence'), limits.silence);
    };
    const done = run(it, ctl.signal, alive, () => why).finally(() => {
      clearTimeout(timer);
      live.delete(it.id);
      pump();
    });
    live.set(it.id, { abort, done });
  }

  /* ---------- File ---------- */

  function pump(): void {
    while (live.size < limits.running && queue.length) {
      const it = items.get(queue.shift() as string);
      if (it) start(it);
    }
  }

  function enqueue(it: DownloadRecord): void {
    if (live.has(it.id) || queue.includes(it.id)) return;
    queue.push(it.id);
    update(it, { state: 'waiting', speed: 0, error: '', askHost: '' });
    pump();
  }

  const ofElement = (key: ElementKey) => [...items.values()].filter((it) => it.kind === 'element' && it.elementKey === key);
  const askOf = (key: ElementKey) =>
    ofElement(key)
      .map((it) => (it.state === 'error' && typeof it.askHost === 'string' ? it.askHost : ''))
      .find(Boolean) ?? null;
  const activeOf = (key: ElementKey) => ofElement(key).find((it) => ACTIVE.has(it.state)) ?? null;

  function addElement(key: ElementKey): AddResult {
    const target = deps.describe(key);
    if (!target) return { ok: false, error: t('copies.errors.notOffered') };
    const active = activeOf(key);
    if (active) {
      if (active.state === 'paused') enqueue(active);
      return { ok: true, id: active.id, duplicate: true };
    }
    if (live.size + queue.length >= limits.queued) return { ok: false, error: t('copies.errors.tooMany') };
    // Un essai arrêté est repris, avec ce qu'il a déjà reçu.
    const stopped = ofElement(key).find((it) => ['error', 'interrupted', 'cancelled'].includes(it.state));
    const it: DownloadRecord = stopped ?? {
      id: newId(6),
      kind: 'element',
      createdAt: Date.now(),
      name: target.name,
      source: target.url,
      dir: '',
      console: null,
      consoleName: '',
      state: 'waiting',
      received: 0,
      total: 0,
      speed: 0,
      error: '',
      installers: [],
      elementKey: key,
    };
    items.set(it.id, it);
    enqueue(it);
    return { ok: true, id: it.id };
  }

  return {
    id: 'element',
    // Jamais choisi d'après une adresse : seulement d'après un élément (`addElement`).
    canHandle: () => false,
    add(_source, _ctx, it) {
      if (!it) return { ok: false, error: t('copies.errors.notOffered') };
      enqueue(it);
      return { ok: true, id: it.id };
    },
    addElement,
    activeOf,
    askOf,
    isLive: (id) => live.has(id) || queue.includes(id),
    pause(it) {
      if (queue.includes(it.id)) {
        queue = queue.filter((id) => id !== it.id);
        update(it, { state: 'paused', speed: 0 });
      }
      live.get(it.id)?.abort('pause');
    },
    resume(it) {
      if (['paused', 'error', 'interrupted', 'cancelled'].includes(it.state)) enqueue(it);
    },
    async cancel(it) {
      queue = queue.filter((id) => id !== it.id);
      const current = live.get(it.id);
      current?.abort('cancel');
      await current?.done;
      await dropPart(it);
    },
    async forget(it) {
      await dropPart(it);
    },
    async stop() {
      queue = [];
      for (const d of live.values()) d.abort('quit');
      await Promise.all([...live.values()].map((d) => d.done));
    },
  };
}
