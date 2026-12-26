/** Émulateur autonome : dernière version (GitHub ou page de téléchargement), extraction, consoles. */
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { InstallPlatform, StoreEmulator } from '../catalog/index.ts';
import { resolveFromPage } from './download-page.ts';
import { download, findProgram, unpack, type InstallContext, type ResolvedSource } from './files.ts';
import { githubLatest } from './github-release.ts';
import { t } from '../../i18n/current.ts';

export async function resolveSource(emu: StoreEmulator, platform: InstallPlatform): Promise<ResolvedSource> {
  const src = emu.source;
  const pattern = src?.[platform];
  if (!src || !pattern || !emu.exe[platform]) throw new Error(t('store.errors.notForThisSystem', { name: emu.name }));
  if ('github' in src) {
    const { tag, assets } = await githubLatest(src.github);
    const asset = assets.find((a) => pattern.test(a.name));
    if (!asset) throw new Error(t('store.errors.assetNotFound', { name: emu.name, version: tag }));
    return { url: asset.url, name: asset.name, version: tag };
  }
  if ('page' in src) return resolveFromPage(src.page, pattern, emu.name, emu.site);
  throw new Error(t('store.errors.unknownSource'));
}

/** Le fichier téléchargé est-il une archive ? Un `.exe` seulement si les données de l'émulateur le déclarent. */
function isArchive(emu: StoreEmulator, name: string): boolean {
  return /\.(zip|7z)$/i.test(name) || (!!emu.selfExtracting && /\.exe$/i.test(name));
}

export async function installStandalone(ctx: InstallContext, emu: StoreEmulator): Promise<void> {
  const dir = path.join(ctx.emuRoot, emu.id);
  ctx.progress(emu.id, 'resolve', { step: 'latestVersion' });
  const src = await resolveSource(emu, ctx.platform);
  const file = path.join(ctx.tmpRoot, src.name);
  const step = { step: 'program', name: emu.name, version: src.version };
  ctx.progress(emu.id, 'download', step);
  await download(src.url, file, (received, total) => ctx.progress(emu.id, 'download', { ...step, received, total }));
  await fsp.rm(dir, { recursive: true, force: true });
  await fsp.mkdir(dir, { recursive: true });
  // Sous macOS, le téléchargement est toujours une archive (le programme est un `.app`, un dossier).
  if (ctx.platform === 'darwin' || isArchive(emu, src.name)) {
    ctx.progress(emu.id, 'extract', { step: 'extracting', name: emu.name });
    await unpack(ctx, emu, file, dir);
    await fsp.unlink(file).catch(() => {});
  } else {
    await fsp.rename(file, path.join(dir, src.name)).catch(async () => {
      await fsp.copyFile(file, path.join(dir, src.name));
      await fsp.unlink(file);
    });
  }
  const exe = await findProgram(ctx, emu, dir);
  if (!exe) throw new Error(t('store.errors.programNotFound', { name: emu.name }));
  if (ctx.platform !== 'win32') await fsp.chmod(exe, 0o755);
  ctx.registerConsoles(emu, emu.systems, exe, (sys) => sys.args || emu.args || []);
  ctx.meta[emu.id] = { version: src.version, exe, at: Date.now() };
}
