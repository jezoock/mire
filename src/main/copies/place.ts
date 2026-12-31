/**
 * Où ranger une copie (P7-08) : `<dossier de la bibliothèque>/Mire/<série ou album>/`. Le dossier de la bibliothèque
 * peut être un lien (l'utilisateur l'a choisi) ; en dessous, aucun lien n'est suivi, et le dossier obtenu est vérifié une
 * seconde fois sur son chemin réel.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Config, MediaKind } from '@mire/shared';
import { isInside } from '../lib/paths.ts';
import { resolveLocation } from '../library/location.ts';
import { cleanName, COPIES_FOLDER } from './naming.ts';

/**
 * Dossiers de cet ordinateur dans la bibliothèque, ceux de ce type d'abord. Ni partage réseau (Mire n'y efface rien :
 * `files/roots.ts`), ni liste de lecture.
 */
export function copyRoots(cfg: Pick<Config, 'library'>, kind: MediaKind, platform: NodeJS.Platform = process.platform): string[] {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const local = cfg.library.sources.flatMap((s) => {
    const r = resolveLocation(s.location, { platform });
    return r.type === 'path' && !r.network && p.isAbsolute(r.path) && !/\.m3u8?$/i.test(r.path) ? [{ kind: s.kind, path: r.path }] : [];
  });
  const mine = local.filter((l) => l.kind === kind);
  return [...new Set([...mine, ...local].map((l) => l.path))];
}

/** Premier de ces dossiers qui est là (un disque débranché est passé) ; `null` s'il n'y en a pas. */
export async function firstFolder(roots: readonly string[]): Promise<string | null> {
  for (const r of roots) if ((await fsp.stat(r).catch(() => null))?.isDirectory()) return r;
  return null;
}

/** Vrai dossier, pas un lien ; créé s'il n'existe pas (un seul niveau : `recursive` suivrait un lien). */
async function ownFolder(dir: string): Promise<void> {
  await fsp.mkdir(dir).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== 'EEXIST') throw err;
  });
  if (!(await fsp.lstat(dir)).isDirectory()) throw new Error(`${path.basename(dir)}: not a folder`);
}

/** Le chemin réel de `dir` est-il bien sous celui de `root` ? */
export async function staysInside(dir: string, root: string): Promise<boolean> {
  try {
    const [real, realRoot] = await Promise.all([fsp.realpath(dir), fsp.realpath(root)]);
    return isInside(real, [realRoot]);
  } catch {
    return false;
  }
}

/** Dossier de la copie, créé et vérifié ; `group` : série ou album, venu de la source. */
export async function copyFolder(root: string, group: string): Promise<string> {
  let dir = root;
  for (const name of [COPIES_FOLDER, cleanName(group)].filter(Boolean)) {
    dir = path.join(dir, name);
    await ownFolder(dir);
  }
  if (!(await staysInside(dir, root))) throw new Error('the folder leads outside the library');
  return dir;
}
