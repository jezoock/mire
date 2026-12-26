/** Outils communs aux installateurs : téléchargement, recherche du programme, contexte d'installation. */
import fsp from 'node:fs/promises';
import path from 'node:path';
import * as http from '../../net/http.ts';
import type { InstallPlatform, StoreEmulator, StoreSystem } from '../catalog/index.ts';
import { appExecutable, extractMacArchive, findApp, quarantineApp, type RunTool } from './macos.ts';
import { t } from '../../i18n/current.ts';

/** Fichier à télécharger pour installer un émulateur. */
export interface ResolvedSource {
  url: string;
  name: string;
  version: string;
}

/** Ce que la boutique fournit à un installateur. */
export interface InstallContext {
  platform: InstallPlatform;
  /** Dossier des émulateurs installés par la boutique. */
  emuRoot: string;
  /** Dossier des fichiers téléchargés avant extraction. */
  tmpRoot: string;
  /** Émulateurs installés (version, programme), enregistrés par la boutique après l'installation. */
  meta: Record<string, any>;
  extract(archive: string, dest: string): Promise<void>;
  /** macOS : outils du système (`ditto`, `tar`, `hdiutil`, `plutil`, `xattr`) ; faux dans les tests. */
  run?: RunTool;
  /** Architecture du processeur (cœurs RetroArch sous macOS) ; par défaut celle de Mire. */
  arch?: string;
  progress(id: string, phase: string, extra?: Record<string, unknown>): void;
  registerConsoles(emu: StoreEmulator, systems: readonly StoreSystem[], exePath: string, argsFor: (sys: StoreSystem) => string[]): void;
}

// Gros fichier (émulateur, cœur, jeu) : jusqu'à 30 minutes.
export function download(url: string, dest: string, onProgress?: (received: number, total: number) => void): Promise<string> {
  return http.downloadToFile(url, dest, { onProgress, timeout: 30 * 60 * 1000 });
}

/** Fichier dont le nom correspond, jusqu'à 5 niveaux de dossiers, sans entrer dans les dossiers `.home` et `.config`. */
export async function findFile(dir: string, pattern: RegExp, depth = 0): Promise<string | null> {
  if (depth > 4) return null;
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const e of entries) if (e.isFile() && pattern.test(e.name)) return path.join(dir, e.name);
  for (const e of entries) {
    if (!e.isDirectory() || e.name.endsWith('.home') || e.name.endsWith('.config')) continue;
    const r = await findFile(path.join(dir, e.name), pattern, depth + 1);
    if (r) return r;
  }
  return null;
}

/** Sort le programme de son archive : avec 7za, ou avec les outils de macOS (`.zip`, `.tar.gz`, `.dmg`). */
export async function unpack(ctx: InstallContext, emu: StoreEmulator, file: string, dir: string): Promise<void> {
  const pattern = emu.exe[ctx.platform];
  if (ctx.platform !== 'darwin' || !pattern) return ctx.extract(file, dir);
  return extractMacArchive(file, dir, { pattern, tmpRoot: ctx.tmpRoot, run: ctx.run });
}

/**
 * Programme qui vient d'être extrait dans `dir`, rendu exécutable ; `null` s'il n'y est pas. Sous macOS : l'exécutable
 * du `.app`, mis en quarantaine avant d'être enregistré. Sans marque, pas d'installation : le `.app` est retiré.
 */
export async function prepareProgram(ctx: InstallContext, emu: StoreEmulator, dir: string): Promise<string | null> {
  const pattern = emu.exe[ctx.platform];
  if (!pattern) return null;
  const app = ctx.platform === 'darwin' ? await findApp(dir, pattern) : null;
  let exe: string | null;
  if (ctx.platform !== 'darwin') exe = await findFile(dir, pattern);
  else exe = app ? await appExecutable(app, { tmpRoot: ctx.tmpRoot, run: ctx.run }) : null;
  if (!exe) return null;
  if (ctx.platform !== 'win32') await fsp.chmod(exe, 0o755);
  if (app) {
    try {
      await quarantineApp(app, ctx.run);
    } catch (err) {
      console.error('Quarantaine non posée :', app, (err as Error).message);
      await fsp.rm(app, { recursive: true, force: true });
      throw new Error(t('store.errors.quarantineFailed', { name: emu.name }));
    }
  }
  return exe;
}
