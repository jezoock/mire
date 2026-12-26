/**
 * Lancement d'un jeu de console par son émulateur. Un jeu d'une source web est d'abord copié dans le cache de Mire
 * par le gestionnaire de téléchargements (visible et annulable dans Téléchargements), une fois pour toutes. Pour un jeu
 * rangé en dossier (P7-10), l'émulateur reçoit le dossier ou son fichier repère, d'après sa console.
 */
import fs from 'node:fs';
import path from 'node:path';
import { guessSystem, isHttpUrl, safeDecode, safeFileName, slug, systemById } from '@mire/shared';
import type { Emulator } from '@mire/shared';
import { findConsole } from '../../config/index.ts';
import { romKey } from '../../catalog/keys.ts';
import { launcherOf, workingDir } from '../consoles.ts';
import { folderMarkerIn } from '../folder-games.ts';
import { substitute } from '../../lib/args.ts';
import type { LaunchResult } from '../../platform/index.ts';
import * as disc from '../disc/index.ts';
import type { GamesDeps } from '../types.ts';
import { t } from '../../i18n/current.ts';

type Deps = Pick<GamesDeps, 'config' | 'access' | 'launcher' | 'downloads' | 'romCacheDir' | 'toUi'>;

const progress = (deps: Deps, name: string) => (received: number, total: number) => deps.toUi('rom-progress', { name, phase: 'download', received, total });

/** Le jeu provient-il d'une source web de la console ? (l'interface n'est pas crue sur parole) */
export function isFromSource(emu: Emulator, url: string): boolean {
  return (emu.sources || []).some((x) => isHttpUrl(x) && url.startsWith(x.endsWith('/') ? x : `${x}/`));
}

/** Copie d'un jeu en ligne dans le cache : chemin du fichier à lancer, ou erreur. */
export async function cacheRemoteRom(deps: Deps, emu: Emulator, url: string): Promise<{ ok: true; file: string } | { ok: false; error: string }> {
  const fileName = safeFileName(safeDecode(new URL(url).pathname.split('/').pop() || ''), { max: Infinity, fallback: '' });
  const consoleDir = path.join(deps.romCacheDir(), slug(emu.name) || 'console');
  const downloads = deps.downloads();
  if (!disc.isDescriptor(fileName)) {
    const target = path.join(consoleDir, fileName);
    if (fs.existsSync(target)) return { ok: true, file: target };
    deps.toUi('rom-progress', { name: fileName, phase: 'download' });
    const r = await downloads.fetchToCache(url, target, { onProgress: progress(deps, fileName) });
    if (!r.ok) return { ok: false, error: r.error };
    deps.toUi('rom-progress', { name: fileName, phase: 'done' });
    return { ok: true, file: target };
  }
  // Jeu sur disque : l'index et ses pistes (ou ses disques) vont ensemble dans un dossier du cache.
  let files: disc.RemoteFile[];
  try {
    files = await disc.resolveRemote(url, (x) => downloads.fetchText(x));
  } catch (err) {
    return { ok: false, error: t('games.errors.indexUnreadable', { reason: (err as Error).message }) };
  }
  const folder = path.join(consoleDir, path.basename(fileName, path.extname(fileName)));
  const todo = files.filter((f) => !fs.existsSync(path.join(folder, ...f.rel.split('/'))));
  for (const [n, f] of todo.entries()) {
    const dest = path.join(folder, ...f.rel.split('/'));
    const label = todo.length > 1 ? t('games.romProgress', { name: fileName, index: String(n + 1), total: String(todo.length) }) : fileName;
    deps.toUi('rom-progress', { name: label, phase: 'download' });
    const r = await downloads.fetchToCache(f.url, dest, { onProgress: progress(deps, label) });
    if (!r.ok) return { ok: false, error: `${path.basename(dest)} : ${r.error}` };
  }
  if (todo.length) deps.toUi('rom-progress', { name: fileName, phase: 'done' });
  return { ok: true, file: path.join(folder, files[0].rel) };
}

/**
 * Ce que l'émulateur `runner` reçoit pour le jeu `file` de la console `emu` : le fichier lui-même ; pour un dossier, le
 * dossier, ou son fichier repère si l'émulateur (`folderLaunch`) ou à défaut la console le demande. `null` : repère
 * demandé et introuvable.
 */
export async function folderTarget(emu: Emulator, runner: Emulator, file: string): Promise<string | null> {
  if (!fs.statSync(file, { throwIfNoEntry: false })?.isDirectory()) return file;
  const folderGame = systemById(guessSystem(emu))?.folderGame;
  if ((runner.folderLaunch ?? folderGame?.launch) !== 'file' || !folderGame) return file;
  return folderMarkerIn(file, folderGame.markers);
}

/**
 * Lance un jeu de console. L'émulateur est celui demandé (`emulator` : identifiant d'une console du même système),
 * sinon celui choisi pour le jeu, sinon celui de la console (P4-17, D-21) ; le jeu reste celui de sa console.
 */
export async function launchRom(deps: Deps, consoleId: unknown, romPath: string, emulator?: unknown): Promise<LaunchResult> {
  const config = deps.config.get();
  const emu = findConsole(config, consoleId);
  if (!emu) return { ok: false, error: t('games.errors.consoleGone') };
  let target = romPath;
  if (isHttpUrl(romPath)) {
    if (!isFromSource(emu, romPath)) return { ok: false, error: t('games.errors.notFromSource') };
    const cached = await cacheRemoteRom(deps, emu, romPath);
    if (!cached.ok) return cached;
    target = cached.file;
  } else if (!deps.access.isAllowed(romPath)) {
    return { ok: false, error: t('games.errors.notInConsoleFolders') };
  }
  const key = typeof romPath === 'string' && romPath ? romKey(emu.id, romPath) : undefined;
  const runner = launcherOf(config.emulators, emu.id, { key, emulator }) ?? emu;
  if (!isHttpUrl(romPath)) {
    const found = await folderTarget(emu, runner, romPath);
    if (!found) return { ok: false, error: t('games.errors.folderGameFileMissing') };
    target = found;
  }
  const args = substitute(Array.isArray(runner.args) && runner.args.length ? runner.args : ['{rom}'], { rom: target });
  return deps.launcher.launchProcess(runner.path, args, { cwd: workingDir(runner.path), hideWhileRunning: true });
}
