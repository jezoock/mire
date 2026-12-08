/**
 * Fournisseurs de téléchargements des plugins (contribution `downloaders`, niveau `privileged`, P5-18) : le contrat est
 * tenu ici, dans le processus principal.
 * - Le cœur garde les fiches : le fournisseur ne reçoit qu'une demande (`DownloadJob`) et un hôte (`DownloadProviderHost`)
 *   qui n'agit que sur ses propres fiches. Ni fiche d'un autre moteur, ni configuration, ni fenêtre ou session
 *   d'Electron.
 * - Les chemins sont désignés par le cœur : le dossier où écrire (`job.dir` : dossier des téléchargements ou d'une
 *   console) ; un fichier demandé (`.torrent`) est lu par le cœur et donné par son contenu, jamais par son chemin. Les
 *   fichiers annoncés à la fin doivent être dans ce dossier, sur le chemin réel (liens symboliques refusés).
 * - Ce que le fournisseur rend est vérifié champ par champ (nombres finis et positifs, nom de fichier sans chemin,
 *   message borné, données de reprise de 16 Mio au plus) ; le reste est ignoré. Ses erreurs ne remontent jamais.
 * - Un fournisseur ne prend que les schémas et les types de fichiers déclarés par sa contribution, jamais `http:` ni
 *   `https:` (téléchargements du cœur).
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { newId } from '@mire/shared';
import type { DownloadJob, DownloadProgress, DownloadProvider, DownloadProviderHost } from '@mire/plugin-sdk';
import { DOWNLOAD_RESERVED_SCHEMES } from '../../../packages/plugin-sdk/src/manifest.ts';
import { isInside } from '../lib/paths.ts';
import { t } from '../i18n/current.ts';
import type { AddResult, DownloadContext, DownloadKind, Downloader, DownloaderHost, DownloadRecord } from './types.ts';

/** Contribution d'un plugin actif, telle que la rend le service des plugins (`local('downloaders')`). */
export interface ProviderEntry {
  pluginId: string;
  id: string;
  instance: object;
  /** Entrée du manifeste (schémas et types de fichiers déclarés). */
  entry?: Readonly<Record<string, unknown>>;
}

/** Données de reprise et fichier demandé, en octets (un .torrent dépasse rarement quelques Mio). */
export const PROVIDER_FILE_MAX = 16 * 1024 * 1024;
const NAME_MAX = 255;
const MESSAGE_MAX = 500;
const PROGRESS_FIELDS = ['received', 'total', 'speed', 'peers', 'eta', 'files'] as const;
/** États où le fournisseur peut encore faire avancer une fiche. */
const RUNNING = new Set(['waiting', 'downloading']);

const SCHEME_RE = /^[a-z][a-z0-9+.-]{1,31}$/;
const FILE_TYPE_RE = /^\.[a-z0-9]{1,16}$/;

/** Ce qu'une contribution prend, d'après son manifeste ; les schémas que Mire garde sont écartés. */
export function declaredTargets(entry: Readonly<Record<string, unknown>> | undefined): { schemes: string[]; fileTypes: string[] } {
  const list = (v: unknown, re: RegExp) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && re.test(x)) : []);
  const reserved: readonly string[] = DOWNLOAD_RESERVED_SCHEMES;
  return {
    schemes: list(entry?.schemes, SCHEME_RE).filter((s) => !reserved.includes(s)),
    fileTypes: list(entry?.fileTypes, FILE_TYPE_RE),
  };
}

/** Schéma d'un lien (`magnet`), en minuscules ; '' pour un chemin. */
export const schemeOf = (source: string): string => (isLocalPath(source) ? '' : (/^([a-z][a-z0-9+.-]+):/i.exec(source)?.[1]?.toLowerCase() ?? ''));

/** Chemin absolu de fichier (Windows compris), pas une adresse. */
export const isLocalPath = (source: string): boolean => path.isAbsolute(source) || path.win32.isAbsolute(source);

/** Fichier local d'un des types donnés. */
export function isLocalFileOf(source: string, fileTypes: readonly string[]): boolean {
  return isLocalPath(source) && fileTypes.includes(path.extname(source).toLowerCase());
}

/** Nom de fichier ou de dossier écrit dans le dossier de la demande : un seul segment, sans chemin. */
export function safeEntryName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = v.trim();
  if (!name || name.length > NAME_MAX || name === '.' || name === '..' || /[\\/\0]/.test(name)) return null;
  return name;
}

/** Avancement vérifié : seulement les champs du SDK bien formés. */
export function cleanProgress(p: unknown): Partial<DownloadRecord> {
  if (!p || typeof p !== 'object') return {};
  const src = p as Record<string, unknown>;
  const out: Partial<DownloadRecord> = {};
  for (const k of PROGRESS_FIELDS) {
    const v = src[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = v;
  }
  const name = safeEntryName(src.name);
  if (name) out.name = name;
  return out;
}

/**
 * Fichiers annoncés par le fournisseur à la fin, en chemins absolus ; `null` si l'un sort du dossier de la demande
 * (chemin, ou chemin réel : un lien symbolique qui mène ailleurs est refusé).
 */
export async function filesInside(dir: string, files: unknown): Promise<string[] | null> {
  if (!Array.isArray(files) || files.length > 100_000) return null;
  const root = await fsp.realpath(dir).catch(() => null);
  if (!root) return null;
  const out: string[] = [];
  for (const f of files) {
    if (typeof f !== 'string' || !f || f.includes('\0') || path.isAbsolute(f) || path.win32.isAbsolute(f)) return null;
    const abs = path.resolve(dir, f);
    if (!isInside(abs, [dir])) return null;
    const st = await fsp.lstat(abs).catch(() => null);
    if (st?.isSymbolicLink()) return null;
    const real = await fsp.realpath(abs).catch(() => null);
    if (real && !isInside(real, [root])) return null;
    out.push(abs);
  }
  return out;
}

/** Contenu d'un fichier local ordinaire (pas un lien), de taille bornée ; `null` sinon. */
async function readBounded(file: string): Promise<Uint8Array | null> {
  const st = await fsp.lstat(file).catch(() => null);
  if (!st?.isFile() || st.size > PROVIDER_FILE_MAX) return null;
  return new Uint8Array(await fsp.readFile(file));
}

export interface ProviderEngineDeps {
  host: DownloaderHost;
  /** Dossier du cœur où sont gardés le fichier demandé et les données de reprise de chaque fiche. */
  keepDir: string;
  log?: (message: string) => void;
}

/** Relais d'un fournisseur de plugin, vu par le gestionnaire comme un moteur de fiches `plugin:<plugin>/<contribution>`. */
export interface ProviderEngine extends Downloader {
  readonly id: `plugin:${string}`;
  /** Ce que la contribution prend (lien d'un schéma déclaré, ou fichier local d'un type déclaré). */
  canHandle(source: string): boolean;
}

/** Branche un fournisseur : rend son relais, ou `null` s'il n'a pas la forme attendue ou refuse de se brancher. */
export function createProviderEngine(entry: ProviderEntry, deps: ProviderEngineDeps): ProviderEngine | null {
  const log = deps.log ?? ((m: string) => console.error(m));
  const provider = entry.instance as Partial<DownloadProvider>;
  const methods = ['attach', 'start', 'pause', 'cancel', 'isLive', 'stop'] as const;
  if (!provider || methods.some((m) => typeof provider[m] !== 'function')) return null;
  const p = provider as DownloadProvider;
  const kind = `plugin:${entry.pluginId}/${entry.id}` as const satisfies DownloadKind;
  const { schemes, fileTypes } = declaredTargets(entry.entry);
  if (!schemes.length && !fileTypes.length) return null;
  const { host, keepDir } = deps;
  let attached = true;

  const note = (what: string, err: unknown) => log(`Téléchargements : ${kind} (${what}) : ${(err as Error)?.message ?? err}`);
  const safe = <T>(what: string, f: () => T, fallback: T): T => {
    try {
      return f();
    } catch (err) {
      note(what, err);
      return fallback;
    }
  };
  const later = async <T>(what: string, f: () => T | Promise<T>, fallback: T): Promise<T> => {
    try {
      return await f();
    } catch (err) {
      note(what, err);
      return fallback;
    }
  };
  /** Fiche confiée à ce fournisseur (seule chose que son hôte peut toucher). */
  const mine = (id: unknown): DownloadRecord | null => {
    if (!attached || typeof id !== 'string') return null;
    const it = host.items.get(id);
    return it && it.kind === kind ? it : null;
  };
  const keepPath = (it: DownloadRecord, suffix: string) => path.join(keepDir, `${it.id}${suffix}`);
  const keptFile = (it: DownloadRecord, field: 'sourceFile' | 'resumeFile'): string | null => {
    const v = it[field];
    return typeof v === 'string' && isInside(v, [keepDir]) ? v : null;
  };

  const providerHost: DownloadProviderHost = Object.freeze({
    progress(id: string, progress: DownloadProgress) {
      const it = mine(id);
      if (!it || !RUNNING.has(it.state)) return;
      host.update(it, { ...cleanProgress(progress), state: 'downloading' });
    },
    async done(id: string, files: string[]) {
      const it = mine(id);
      if (!it || !RUNNING.has(it.state)) return;
      const out = await filesInside(it.dir, files);
      if (!out) {
        host.update(it, { state: 'error', speed: 0, error: t('downloads.errors.providerFiles') });
        return;
      }
      host.update(it, { received: it.total || it.received, speed: 0 });
      await host.finish(it, out);
    },
    failed(id: string, message: string) {
      const it = mine(id);
      if (!it || !RUNNING.has(it.state)) return;
      const reason = typeof message === 'string' && message.trim() ? message.trim().slice(0, MESSAGE_MAX) : kind;
      host.update(it, { state: 'error', speed: 0, error: t('downloads.errors.providerError', { reason }) });
    },
    saveResume(id: string, data: Uint8Array) {
      const it = mine(id);
      if (!it || !(data instanceof Uint8Array) || data.byteLength === 0 || data.byteLength > PROVIDER_FILE_MAX) return;
      const file = keepPath(it, '.resume');
      try {
        fs.mkdirSync(keepDir, { recursive: true });
        fs.writeFileSync(file, data);
        host.update(it, { resumeFile: file });
      } catch (err) {
        note('saveResume', err);
      }
    },
  });

  try {
    p.attach(providerHost);
  } catch (err) {
    note('attach', err);
    return null;
  }

  // Fichier d'un type déclaré : la copie du cœur d'abord, puis le fichier demandé s'il est encore là, puis le fichier
  // gardé par le moteur intégré d'avant P5-18 (`torrentFile`, dans le dossier du cœur).
  async function sourceBytes(it: DownloadRecord): Promise<Uint8Array | null> {
    const legacy = typeof it.torrentFile === 'string' && isInside(it.torrentFile, [keepDir]) ? it.torrentFile : null;
    const candidates = [keptFile(it, 'sourceFile'), isLocalFileOf(it.source, fileTypes) ? it.source : null, legacy];
    for (const f of candidates) {
      if (!f) continue;
      const data = await readBounded(f).catch(() => null);
      if (data) return data;
    }
    return null;
  }

  async function resumeBytes(it: DownloadRecord): Promise<Uint8Array | undefined> {
    const f = keptFile(it, 'resumeFile') ?? (typeof it.torrentFile === 'string' && isInside(it.torrentFile, [keepDir]) ? it.torrentFile : null);
    return (f && (await readBounded(f).catch(() => null))) || undefined;
  }

  const isFileSource = (source: string) => isLocalFileOf(source, fileTypes);
  const canHandle = (source: string) => isFileSource(source) || (!isLocalPath(source) && schemes.includes(schemeOf(source)));

  async function add(source: string, ctx: DownloadContext = {}, existing: DownloadRecord | null = null): Promise<AddResult> {
    if (!attached) return { ok: false, error: t('plugins.engineMissing') };
    const fileSource = isFileSource(source);
    let file: Uint8Array | undefined;
    if (fileSource) {
      file = (existing ? await sourceBytes(existing) : await readBounded(source).catch(() => null)) ?? undefined;
      if (!file) return { ok: false, error: t('downloads.errors.providerFileUnreadable') };
    }
    const shown = fileSource ? path.basename(source) : source;
    const key = await later('identify', async () => (p.identify ? await p.identify({ source: shown, file }) : null), null);
    const contentKey = typeof key === 'string' && key && key.length <= 256 ? key : null;

    // Même contenu déjà dans la liste : sa fiche, plutôt qu'une seconde.
    if (contentKey && !existing) {
      const same = [...host.items.values()].find((x) => x.kind === kind && (x.contentKey ?? x.infoHash) === contentKey && x.state !== 'cancelled');
      if (same && safe('isLive', () => p.isLive(same.id) === true, false)) return { ok: true, id: same.id, duplicate: true };
      if (same) {
        existing = same;
        const d = host.destFor(ctx);
        Object.assign(existing, { dir: d.dir, console: d.console, consoleName: d.consoleName, received: 0 });
      }
    }
    const dest = existing ? { dir: existing.dir, console: existing.console, consoleName: existing.consoleName } : host.destFor(ctx);
    fs.mkdirSync(dest.dir, { recursive: true });
    const it = (existing || { id: newId(6), kind, createdAt: Date.now() }) as DownloadRecord;
    Object.assign(it, {
      kind,
      name: it.name || ctx.name || shown,
      source,
      dir: dest.dir,
      console: dest.console,
      consoleName: dest.consoleName,
      state: 'waiting',
      speed: 0,
      error: '',
      installers: it.installers || [],
      contentKey: contentKey ?? it.contentKey ?? it.infoHash ?? null,
    });
    host.items.set(it.id, it);
    if (fileSource && file && !keptFile(it, 'sourceFile')) {
      try {
        fs.mkdirSync(keepDir, { recursive: true });
        const kept = keepPath(it, path.extname(source).toLowerCase());
        fs.writeFileSync(kept, file);
        it.sourceFile = kept;
      } catch (err) {
        note('keep', err);
      }
    }
    host.update(it);
    const job: DownloadJob = { id: it.id, source: shown, dir: dest.dir, ...(file ? { file } : {}) };
    const resume = await resumeBytes(it);
    if (resume) job.resume = resume;
    try {
      await p.start(job);
    } catch (err) {
      host.update(it, {
        state: 'error',
        speed: 0,
        error: t('downloads.errors.providerError', { reason: String((err as Error)?.message ?? err).slice(0, MESSAGE_MAX) }),
      });
      return { ok: false, error: it.error };
    }
    return { ok: true, id: it.id };
  }

  return {
    id: kind,
    canHandle,
    add,
    isLive: (id) => attached && safe('isLive', () => p.isLive(id) === true, false),
    pause(it) {
      void later('pause', () => p.pause(it.id), undefined);
      host.update(it, { state: 'paused', speed: 0, peers: 0 });
    },
    async resume(it) {
      if (['paused', 'error', 'waiting', 'downloading'].includes(it.state)) await add(it.source, {}, it);
    },
    async cancel(it, removeFiles) {
      const live = attached && safe('isLive', () => p.isLive(it.id) === true, false);
      if (attached) await later('cancel', () => p.cancel(it.id, removeFiles), undefined);
      // Fiche qui n'est plus suivie par le fournisseur (pause, redémarrage) : le cœur retire ce qui a été écrit à son nom.
      const name = safeEntryName(it.name);
      if (!live && removeFiles && it.state !== 'done' && name && it.dir) {
        const target = path.join(it.dir, name);
        if (isInside(target, [it.dir])) await fsp.rm(target, { recursive: true, force: true }).catch(() => {});
      }
    },
    async stop() {
      attached = false;
      await later('stop', () => p.stop(), undefined);
    },
  };
}
