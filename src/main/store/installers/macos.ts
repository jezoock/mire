/**
 * macOS (P7-12) : le fichier téléchargé est un `.zip`, un `.tar.gz` ou un `.dmg` qui contient un `.app`. Il est
 * ouvert avec les outils du système (`ditto`, `tar`, `hdiutil`), et rien de ce qu'il contient n'est exécuté ici.
 * Le `.app` installé est mis en quarantaine, comme un fichier téléchargé par un navigateur : c'est macOS qui juge
 * l'application à son premier lancement. La marque n'est jamais retirée (ni `xattr -d`, ni `spctl`), et la
 * signature n'est pas touchée (aucune écriture dans le contenu du `.app`).
 */
import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { t } from '../../i18n/current.ts';

/** Lance un outil du système ; échoue s'il ne sort pas avec le code 0. Remplacé par un faux dans les tests. */
export type RunTool = (tool: string, args: string[]) => Promise<void>;

/** Chemins complets : jamais un programme de même nom trouvé ailleurs. */
export const TOOLS = {
  ditto: '/usr/bin/ditto',
  tar: '/usr/bin/tar',
  hdiutil: '/usr/bin/hdiutil',
  plutil: '/usr/bin/plutil',
  xattr: '/usr/bin/xattr',
} as const;

// Une image disque qui attend une réponse (licence à accepter) ne doit pas bloquer l'installation sans fin.
const TOOL_TIMEOUT = 10 * 60 * 1000;
const MAX_PLIST = 1024 * 1024;
const MAX_DEPTH = 4;

export const runTool: RunTool = (tool, args) =>
  new Promise((resolve, reject) => {
    // Entrée fermée : `hdiutil` ne peut pas accepter une licence à la place de l'utilisateur.
    const child = spawn(tool, args, { stdio: 'ignore', timeout: TOOL_TIMEOUT });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(t('archive.errors.extractFailed', { code: String(code) })))));
  });

/** Dossier `.app` dont le nom correspond (les liens ne sont pas suivis, les autres `.app` pas visités). */
export async function findApp(dir: string, pattern: RegExp, depth = 0): Promise<string | null> {
  if (depth > MAX_DEPTH) return null;
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const dirs = entries.filter((e) => e.isDirectory()).sort((a, b) => (a.name < b.name ? -1 : 1));
  const found = dirs.find((e) => e.name.endsWith('.app') && pattern.test(e.name));
  if (found) return path.join(dir, found.name);
  for (const e of dirs.filter((d) => !d.name.endsWith('.app'))) {
    const app = await findApp(path.join(dir, e.name), pattern, depth + 1);
    if (app) return app;
  }
  return null;
}

async function detach(mount: string, run: RunTool, attached: boolean): Promise<void> {
  try {
    await run(TOOLS.hdiutil, ['detach', mount]).catch(() => run(TOOLS.hdiutil, ['detach', '-force', mount]));
  } catch (err) {
    if (attached) console.error('Image disque non démontée :', mount, (err as Error).message);
  }
}

/** Monte l'image en lecture seule, copie son `.app` dans `dest`, puis la démonte toujours. */
async function copyFromImage(image: string, dest: string, pattern: RegExp, run: RunTool, tmpRoot: string): Promise<void> {
  await fsp.mkdir(tmpRoot, { recursive: true });
  const mount = await fsp.mkdtemp(path.join(tmpRoot, 'dmg-'));
  let attached = false;
  try {
    await run(TOOLS.hdiutil, ['attach', '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mount, image]);
    attached = true;
    const app = await findApp(mount, pattern);
    if (app) await run(TOOLS.ditto, [app, path.join(dest, path.basename(app))]);
  } finally {
    await detach(mount, run, attached);
    // Jamais de suppression récursive : le volume pourrait être encore monté.
    await fsp.rmdir(mount).catch(() => {});
  }
}

export interface MacArchiveOptions {
  /** Nom du `.app` attendu (seul copié d'une image disque). */
  pattern: RegExp;
  tmpRoot: string;
  run?: RunTool;
}

/** Sort le contenu de l'archive dans `dest`. `ditto` et `tar` gardent les liens, les droits et les attributs. */
export async function extractMacArchive(file: string, dest: string, { pattern, tmpRoot, run = runTool }: MacArchiveOptions): Promise<void> {
  await fsp.mkdir(dest, { recursive: true });
  if (/\.zip$/i.test(file)) return run(TOOLS.ditto, ['-x', '-k', file, dest]);
  if (/\.(tar\.gz|tgz)$/i.test(file)) return run(TOOLS.tar, ['-xzf', file, '-C', dest]);
  if (/\.dmg$/i.test(file)) return copyFromImage(file, dest, pattern, run, tmpRoot);
  throw new Error(t('store.errors.unsupportedArchive', { file: path.basename(file) }));
}

const unescapeXml = (s: string) => s.replace(/&(lt|gt|quot|apos|amp);/g, (_m, e: string) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e as 'lt']);

/** `CFBundleExecutable` d'un `Info.plist` (XML, ou binaire converti par `plutil`) ; `null` s'il ne se lit pas. */
async function bundleExecutable(plist: string, run: RunTool, tmpRoot: string): Promise<string | null> {
  let converted: string | null = null;
  try {
    const stat = await fsp.stat(plist);
    if (!stat.isFile() || stat.size > MAX_PLIST) return null;
    let data = await fsp.readFile(plist);
    if (data.subarray(0, 6).toString('latin1') === 'bplist') {
      await fsp.mkdir(tmpRoot, { recursive: true });
      converted = await fsp.mkdtemp(path.join(tmpRoot, 'plist-'));
      const xml = path.join(converted, 'Info.plist');
      await run(TOOLS.plutil, ['-convert', 'xml1', '-o', xml, plist]);
      data = await fsp.readFile(xml);
    }
    const m = /<key>CFBundleExecutable<\/key>\s*<string>([^<]*)<\/string>/.exec(data.toString('utf8'));
    const name = m ? unescapeXml(m[1]) : '';
    // Un nom de fichier seul : jamais un chemin qui sortirait de `Contents/MacOS`.
    return name && name !== '.' && name !== '..' && !/[/\\\0]/.test(name) ? name : null;
  } catch {
    return null;
  } finally {
    if (converted) await fsp.rm(converted, { recursive: true, force: true }).catch(() => {});
  }
}

/** Fichier ordinaire dont le chemin réel reste dans le `.app` (un lien de l'archive ne fait rien lancer ailleurs). */
async function isAppFile(app: string, file: string): Promise<boolean> {
  try {
    const [root, real] = await Promise.all([fsp.realpath(app), fsp.realpath(file)]);
    return real.startsWith(root + path.sep) && (await fsp.stat(real)).isFile();
  } catch {
    return false;
  }
}

/** Exécutable d'un `.app` : celui que désigne `Info.plist`, sinon le seul fichier de `Contents/MacOS`. */
export async function appExecutable(app: string, { tmpRoot, run = runTool }: { tmpRoot: string; run?: RunTool }): Promise<string | null> {
  const dir = path.join(app, 'Contents', 'MacOS');
  const name = await bundleExecutable(path.join(app, 'Contents', 'Info.plist'), run, tmpRoot);
  if (name && (await isAppFile(app, path.join(dir, name)))) return path.join(dir, name);
  const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
  const files = entries.filter((e) => e.isFile() && !e.name.startsWith('.'));
  if (files.length !== 1) return null;
  const only = path.join(dir, files[0].name);
  return (await isAppFile(app, only)) ? only : null;
}

/**
 * Drapeaux de quarantaine d'un téléchargement ordinaire (ceux de Safari, non documentés par Apple) : sans 0x0040,
 * « approuvé par l'utilisateur », que seul macOS pose après son contrôle.
 */
export const QUARANTINE_FLAGS = '0083';

/** `<drapeaux>;<date en secondes, hexadécimale>;<programme>;` (sans identifiant d'événement). */
export const quarantineValue = (now = Date.now()): string => `${QUARANTINE_FLAGS};${Math.floor(now / 1000).toString(16)};Mire;`;

// `xattr` ne peut pas marquer un fichier en lecture seule (les droits ne font pas partie de la signature).
async function makeWritable(target: string): Promise<void> {
  const stat = await fsp.lstat(target);
  if (stat.isSymbolicLink()) return;
  if (!(stat.mode & 0o200)) await fsp.chmod(target, (stat.mode & 0o7777) | 0o200);
  if (stat.isDirectory()) for (const name of await fsp.readdir(target)) await makeWritable(path.join(target, name));
}

/** Met tout le `.app` en quarantaine ; `-s` : un lien est marqué lui-même, jamais ce qu'il désigne. */
export async function quarantineApp(app: string, run: RunTool = runTool): Promise<void> {
  await makeWritable(app);
  await run(TOOLS.xattr, ['-w', '-r', '-s', 'com.apple.quarantine', quarantineValue(), app]);
}
