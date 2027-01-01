/**
 * État des plugins, mémorisé dans `userData/plugins/state.json` : activé ou non, et la dernière erreur qui a fait
 * désactiver un plugin (gardée pour le futur Centre, P4-18), et les dossiers que l'utilisateur lui a accordés
 * (`ctx.files`, P3-04 : mémorisés ici, hors de portée du plugin), sa réponse pour la fin des lectures (P7-07), et les
 * hôtes acceptés pour télécharger ses éléments (P7-08b). Un fichier de données versionné, comme ceux du
 * catalogue : lecture tolérante (un fichier illisible est mis de côté), écriture atomique. Les réglages des plugins
 * iront, eux, dans la configuration sous `plugins.<id>` (P3-04).
 *
 * Un plugin absent de l'état est activé : le poser dans `userData/plugins` (ou l'installer, P3-07) vaut accord.
 */
import path from 'node:path';
import { createJsonStore } from '../storage/json-store.ts';
import { isConsentHost } from './permissions.ts';

export const PLUGIN_STATE_VERSION = 1;

/** Hôtes acceptés au plus par plugin (P7-08b) ; au-delà, le plus ancien accord est oublié. */
export const DOWNLOAD_HOSTS_MAX = 200;

/** Panne : exception du plugin, délai dépassé (requête ou chien de garde), hôte planté, chargement impossible. */
export type FaultCode = 'exception' | 'timeout' | 'crashed' | 'load';

/** Erreur qui a fait désactiver un plugin : code stable, message affiché (langue du moment), date. */
export interface PluginFault {
  code: FaultCode;
  message: string;
  at: number;
}

export interface PluginStateEntry {
  enabled: boolean;
  fault?: PluginFault;
  /** Dossiers accordés par l'utilisateur (chemins absolus). */
  folders?: string[];
  /** Plugin inclus : version installée à son premier lancement (P3-05). */
  bundled?: string;
  /** Réponse de l'utilisateur à « savoir ce que vous regardez » (P7-07) ; absente tant qu'il n'a pas répondu. */
  playback?: boolean;
  /** Hôtes acceptés par l'utilisateur pour copier les éléments de ce plugin (P7-08b), du plus ancien au plus récent. */
  downloadHosts?: string[];
}

export interface PluginStateFile {
  version: number;
  plugins: Record<string, PluginStateEntry>;
}

const FAULT_CODES = new Set<FaultCode>(['exception', 'timeout', 'crashed', 'load']);

/** Ne garde que des entrées bien formées (fichier modifié à la main, version future). */
export function normalizeState(raw: unknown): PluginStateFile {
  const out: PluginStateFile = { version: PLUGIN_STATE_VERSION, plugins: {} };
  const plugins = (raw as { plugins?: unknown })?.plugins;
  if (!plugins || typeof plugins !== 'object' || Array.isArray(plugins)) return out;
  for (const [id, v] of Object.entries(plugins as Record<string, unknown>)) {
    if (!v || typeof v !== 'object' || typeof (v as PluginStateEntry).enabled !== 'boolean') continue;
    const entry: PluginStateEntry = { enabled: (v as PluginStateEntry).enabled };
    const f = (v as PluginStateEntry).fault;
    if (f && FAULT_CODES.has(f.code) && typeof f.message === 'string' && Number.isFinite(f.at)) entry.fault = { code: f.code, message: f.message, at: f.at };
    const bundled = (v as PluginStateEntry).bundled;
    if (typeof bundled === 'string' && bundled) entry.bundled = bundled;
    const playback = (v as PluginStateEntry).playback;
    if (typeof playback === 'boolean') entry.playback = playback;
    const hosts = (v as PluginStateEntry).downloadHosts;
    if (Array.isArray(hosts)) {
      const kept = [...new Set(hosts.filter(isConsentHost))].slice(-DOWNLOAD_HOSTS_MAX);
      if (kept.length) entry.downloadHosts = kept;
    }
    const folders = (v as PluginStateEntry).folders;
    if (Array.isArray(folders)) {
      const kept = folders.filter((d): d is string => typeof d === 'string' && path.isAbsolute(d));
      if (kept.length) entry.folders = [...new Set(kept)];
    }
    out.plugins[id] = entry;
  }
  return out;
}

export function createPluginState(file: string) {
  const store = createJsonStore<PluginStateFile>(file, {
    defaults: { version: PLUGIN_STATE_VERSION, plugins: {} },
    setAside: true,
    space: 2,
    onCorrupt: (err, f, kept) => console.error(`Plugins : ${f} illisible (${err.message})${kept ? `, mis de côté dans ${kept}` : ''}.`),
  });
  let state: PluginStateFile = store.get();
  // Ce qui suit un plugin quel que soit son état : dossiers accordés, version incluse installée, accords sur la lecture et
  // sur les hôtes des copies.
  const kept = (id: string) => ({
    ...(state.plugins[id]?.folders?.length ? { folders: [...state.plugins[id].folders!] } : {}),
    ...(state.plugins[id]?.bundled ? { bundled: state.plugins[id].bundled } : {}),
    ...(state.plugins[id]?.playback !== undefined ? { playback: state.plugins[id].playback } : {}),
    ...(state.plugins[id]?.downloadHosts?.length ? { downloadHosts: [...state.plugins[id].downloadHosts!] } : {}),
  });

  return {
    load(): void {
      state = normalizeState(store.load());
    },
    get: (id: string): PluginStateEntry => state.plugins[id] ?? { enabled: true },
    /** Active ou désactive à la demande : l'erreur éventuelle est oubliée. */
    setEnabled(id: string, enabled: boolean): void {
      state.plugins[id] = { enabled, ...kept(id) };
      store.set(state);
    },
    /** Désactivé par une erreur : gardée avec lui. */
    setFault(id: string, fault: PluginFault): void {
      state.plugins[id] = { enabled: false, fault, ...kept(id) };
      store.set(state);
    },
    /** Dossiers accordés à un plugin. */
    folders: (id: string): string[] => [...(state.plugins[id]?.folders ?? [])],
    /** Accorde un dossier à un plugin (mémorisé). */
    addFolder(id: string, dir: string): void {
      if (!path.isAbsolute(dir)) return;
      const entry = state.plugins[id] ?? { enabled: true };
      const list = entry.folders ?? [];
      if (list.includes(dir)) return;
      state.plugins[id] = { ...entry, folders: [...list, dir] };
      store.set(state);
    },
    /** Retire l'accord d'un dossier. */
    removeFolder(id: string, dir: string): void {
      const entry = state.plugins[id];
      if (!entry?.folders?.includes(dir)) return;
      const { folders, ...rest } = entry;
      const list = folders.filter((d) => d !== dir);
      state.plugins[id] = list.length ? { ...rest, folders: list } : rest;
      store.set(state);
    },
    /** L'utilisateur accepte-t-il que ce plugin sache ce qu'il regarde (P7-07) ? `null` : pas encore répondu. */
    playback: (id: string): boolean | null => state.plugins[id]?.playback ?? null,
    /** Note la réponse de l'utilisateur ; `null` l'oublie. */
    setPlayback(id: string, allowed: boolean | null): void {
      const { playback: _old, ...entry } = state.plugins[id] ?? { enabled: true };
      state.plugins[id] = allowed === null ? entry : { ...entry, playback: allowed };
      store.set(state);
    },
    /** Hôtes acceptés pour copier les éléments de ce plugin (P7-08b). */
    downloadHosts: (id: string): string[] => [...(state.plugins[id]?.downloadHosts ?? [])],
    /** Remplace ces hôtes ; une liste vide les oublie tous. */
    setDownloadHosts(id: string, hosts: readonly string[]): void {
      const { downloadHosts: _old, ...entry } = state.plugins[id] ?? { enabled: true };
      const kept = [...new Set(hosts.filter(isConsentHost))].slice(-DOWNLOAD_HOSTS_MAX);
      state.plugins[id] = kept.length ? { ...entry, downloadHosts: kept } : entry;
      store.set(state);
    },
    /** Le plugin a-t-il une entrée (activé, désactivé, inclus déjà installé…) ? */
    has: (id: string): boolean => Object.hasOwn(state.plugins, id),
    /**
     * Plugin inclus installé (premier lancement, ou nouvelle version livrée avec Mire) : actif, sauf si l'utilisateur
     * l'avait désactivé ; son état et ses dossiers sont gardés.
     */
    installBundled(id: string, version: string): void {
      state.plugins[id] = { ...(state.plugins[id] ?? { enabled: true }), bundled: version };
      store.set(state);
    },
    /** Plugin désinstallé : son entrée est oubliée (état, erreur, dossiers accordés). */
    forget(id: string): void {
      if (!Object.hasOwn(state.plugins, id)) return;
      delete state.plugins[id];
      store.set(state);
    },
    flush: () => store.flush(),
  };
}

export type PluginState = ReturnType<typeof createPluginState>;
