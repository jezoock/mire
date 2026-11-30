/**
 * « Télécharger sur cet ordinateur » : copie locale d'un jeu en ligne dans le dossier principal de la console.
 *
 * L'adresse vient de l'interface : elle n'est acceptée que sous une source en ligne de cette console (même accord que
 * celui du plugin qui la lit, `urlGranted` : origine exacte, chemin de départ ou en dessous), et pour un jeu sur disque,
 * seuls les fichiers cités sous la même source sont téléchargés (P5-14b).
 */
import fs from 'node:fs';
import path from 'node:path';
import { safeFileName } from '@mire/shared';
import type { Emulator } from '@mire/shared';
import { findConsole } from '../../config/index.ts';
import { urlGranted } from '../../plugins/permissions.ts';
import * as disc from '../disc/index.ts';
import type { GamesDeps } from '../types.ts';
import { t } from '../../i18n/current.ts';
import { consoleLocations, romAddress } from './locations.ts';

/** Source en ligne de la console sous laquelle se trouve cette adresse, ou `null`. */
export function romSourceOf(emu: Emulator, url: unknown): string | null {
  let u: URL;
  try {
    u = new URL(String(url ?? ''));
  } catch {
    return null;
  }
  const sources = consoleLocations(emu).flatMap((p) => (p.remote ? [romAddress(p.location)].filter((a): a is string => !!a) : []));
  return sources.find((s) => urlGranted(u, [s])) ?? null;
}

const under = (source: string) => (url: string) => {
  try {
    return urlGranted(new URL(url), [source]);
  } catch {
    return false;
  }
};

export async function downloadGame(deps: Pick<GamesDeps, 'config' | 'downloads'>, consoleId: string, url: string) {
  const emu = findConsole(deps.config.get(), consoleId);
  if (!emu) return { ok: false as const, error: t('games.errors.consoleGone') };
  if (!emu.romsDir) return { ok: false as const, error: t('games.errors.setMainFolderFirst', { console: String(emu.name) }) };
  const source = romSourceOf(emu, url);
  if (!source) return { ok: false as const, error: t('games.errors.notFromRomSource', { console: String(emu.name) }) };
  const downloads = deps.downloads();
  const u = new URL(String(url)).href;
  if (!disc.isDescriptor(u)) return { ...downloads.addUrl(u, { console: consoleId }), count: 1 };
  // Jeu sur disque : l'index et tous les fichiers qu'il cite sous la même source, dans un dossier au nom du jeu.
  let files: disc.RemoteFile[];
  try {
    files = (await disc.resolveRemote(u, (x) => downloads.fetchText(x))).filter((f) => under(source)(f.url));
  } catch (err) {
    return { ok: false as const, error: t('games.errors.indexUnreadable', { reason: (err as Error).message }) };
  }
  const base = safeFileName(path.basename(files[0].rel, path.extname(files[0].rel)), { max: Infinity, fallback: '' });
  const folder = path.join(emu.romsDir, base);
  const todo = files.filter((f) => !fs.existsSync(path.join(folder, ...f.rel.split('/'))));
  for (const f of todo) downloads.addUrl(f.url, { console: consoleId, saveAs: path.join(folder, ...f.rel.split('/')), group: base, companionsQueued: true });
  return { ok: true as const, count: todo.length, total: files.length };
}
