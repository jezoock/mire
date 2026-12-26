/**
 * Jeux rangés en dossier (P7-10) : un dossier qui contient un fichier repère de sa console est un seul jeu. La même
 * recherche sert au parcours d'une source (`ctx.files.walk`, `folderMarkers`), au lancement et aux téléchargements.
 *
 * Un repère est un nom de fichier (`eboot.bin`), une extension (`.scummvm`) ou un chemin sous le dossier du jeu
 * (`PS3_GAME/USRDIR/EBOOT.BIN`), comparé sans casse. Les liens symboliques ne sont pas suivis.
 */
import type { Dirent } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { isFolderMarker, MAX_FOLDER_MARKERS } from '../../../packages/plugin-sdk/src/systems.ts';

export type ReadDir = (dir: string) => Promise<Dirent[]>;

const EXTENSION_RE = /^\.[a-z0-9]{1,8}$/i;

const readDir: ReadDir = (dir) => fsp.readdir(dir, { withFileTypes: true });

/** Repères reçus d'un plugin : ceux qui sont bien formés, dans la limite du cœur. */
export const folderMarkersOf = (v: unknown): string[] => (Array.isArray(v) ? v.slice(0, MAX_FOLDER_MARKERS).filter(isFolderMarker) : []);

/** Fichier de ces entrées désigné par un nom ou une extension ; le premier par ordre de nom. */
function fileOf(entries: readonly Dirent[], wanted: string): string | null {
  const lower = wanted.toLowerCase();
  const matches = EXTENSION_RE.test(wanted)
    ? (name: string) => !name.startsWith('.') && name.toLowerCase().endsWith(lower)
    : (name: string) => name.toLowerCase() === lower;
  const found = entries.filter((e) => e.isFile() && matches(e.name)).map((e) => e.name);
  return found.sort()[0] ?? null;
}

/**
 * Fichier repère du dossier `dir`, dont `entries` sont les entrées déjà lues : son chemin complet, ou `null`. Les
 * repères sont essayés dans l'ordre ; un sous-dossier n'est lu que si un repère le traverse.
 */
export async function findFolderMarker(dir: string, entries: readonly Dirent[], markers: readonly string[], read: ReadDir = readDir): Promise<string | null> {
  for (const marker of markers) {
    const parts = marker.split('/');
    const last = parts.pop()!;
    let here = dir;
    let list: readonly Dirent[] = entries;
    let reached = true;
    for (const part of parts) {
      const sub = list.find((e) => e.isDirectory() && e.name.toLowerCase() === part.toLowerCase());
      if (!sub) {
        reached = false;
        break;
      }
      here = path.join(here, sub.name);
      list = await read(here).catch(() => []);
    }
    const name = reached ? fileOf(list, last) : null;
    if (name) return path.join(here, name);
  }
  return null;
}

/** Fichier repère d'un dossier à lire ; `null` s'il n'en a pas ou n'est pas lisible. */
export async function folderMarkerIn(dir: string, markers: readonly string[], read: ReadDir = readDir): Promise<string | null> {
  if (!markers.length) return null;
  const entries = await read(dir).catch(() => null);
  return entries ? findFolderMarker(dir, entries, markers, read) : null;
}
