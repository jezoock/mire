/**
 * RetroArch : le programme vient du buildbot de libretro (version de la dernière publication GitHub), puis un
 * cœur par console choisie (dernière compilation nocturne). Le programme déjà installé est réutilisé. Les consoles
 * et leurs cœurs viennent des données de l'émulateur (plugin `mire.emulator.retroarch`) ; les adresses, du cœur.
 * Sous macOS, le programme est une image disque universelle (Intel et Apple Silicon), et les cœurs sont propres à
 * l'architecture.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { InstallPlatform, StoreEmulator } from '../catalog/index.ts';
import { download, findProgram, unpack, type InstallContext } from './files.ts';
import { githubLatest } from './github-release.ts';
import { t } from '../../i18n/current.ts';

const BUILDBOT = 'https://buildbot.libretro.com';

/** Dossier du buildbot pour la plateforme (l'architecture ne compte que sous macOS). */
function buildbotDir(platform: InstallPlatform, arch: string): string {
  if (platform === 'darwin') return `apple/osx/${arch === 'arm64' ? 'arm64' : 'x86_64'}`;
  return platform === 'win32' ? 'windows/x86_64' : 'linux/x86_64';
}

/** Extension des cœurs pour la plateforme. */
export const coreExt = (platform: InstallPlatform) => ({ win32: 'dll', darwin: 'dylib', linux: 'so' })[platform];

/** Nom du fichier publié : image disque sous macOS, archive 7z ailleurs. */
const programFile = (platform: InstallPlatform) => (platform === 'darwin' ? 'RetroArch_Metal.dmg' : 'RetroArch.7z');

export function retroarchUrl(version: string, platform: InstallPlatform): string {
  const dir = platform === 'darwin' ? 'apple/osx/universal' : buildbotDir(platform, '');
  return `${BUILDBOT}/stable/${version}/${dir}/${programFile(platform)}`;
}

export const coreUrl = (core: string, platform: InstallPlatform, arch: string = process.arch) =>
  `${BUILDBOT}/nightly/${buildbotDir(platform, arch)}/latest/${core}_libretro.${coreExt(platform)}.zip`;

async function installProgram(ctx: InstallContext, emu: StoreEmulator, dir: string): Promise<string> {
  const { tag } = await githubLatest('libretro/RetroArch');
  const version = tag.replace(/^v/, '');
  const file = path.join(ctx.tmpRoot, `RetroArch-${version}${path.extname(programFile(ctx.platform))}`);
  const step = { step: 'program', name: emu.name, version };
  ctx.progress(emu.id, 'download', step);
  await download(retroarchUrl(version, ctx.platform), file, (received, total) => ctx.progress(emu.id, 'download', { ...step, received, total }));
  ctx.progress(emu.id, 'extract', { step: 'extracting', name: emu.name });
  await unpack(ctx, emu, file, dir);
  await fsp.unlink(file).catch(() => {});
  const exe = await findProgram(ctx, emu, dir);
  if (!exe) throw new Error(t('store.errors.retroarchNotFound'));
  if (ctx.platform !== 'win32') await fsp.chmod(exe, 0o755);
  ctx.meta[emu.id] = { version, exe, systems: [], at: Date.now() };
  return exe;
}

export async function installRetroArch(ctx: InstallContext, emu: StoreEmulator, systemIds: string[]): Promise<void> {
  // Données sans ce système : ne rien télécharger.
  if (!emu.exe[ctx.platform]) throw new Error(t('store.errors.notForThisSystem', { name: emu.name }));
  const dir = path.join(ctx.emuRoot, emu.id);
  const known = ctx.meta[emu.id]?.exe;
  const exe = known && fs.existsSync(known) ? known : await installProgram(ctx, emu, dir);
  const coresDir = path.join(dir, 'cores');
  const ext = coreExt(ctx.platform);
  const systems = emu.systems.filter((s) => systemIds.includes(s.id));
  for (const core of [...new Set(systems.map((s) => s.core))]) {
    const coreFile = path.join(coresDir, `${core}_libretro.${ext}`);
    if (fs.existsSync(coreFile)) continue;
    const zip = path.join(ctx.tmpRoot, `${core}.zip`);
    const step = { step: 'core', core: String(core) };
    ctx.progress(emu.id, 'download', step);
    await download(coreUrl(String(core), ctx.platform, ctx.arch), zip, (received, total) => ctx.progress(emu.id, 'download', { ...step, received, total }));
    await ctx.extract(zip, coresDir);
    await fsp.unlink(zip).catch(() => {});
  }
  ctx.registerConsoles(emu, systems, exe, (sys) => ['-f', '-L', path.join(coresDir, `${sys.core}_libretro.${ext}`), '{rom}']);
  ctx.meta[emu.id].systems = [...new Set([...(ctx.meta[emu.id].systems || []), ...systemIds])];
}
