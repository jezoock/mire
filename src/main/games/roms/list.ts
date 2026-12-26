/**
 * Liste des jeux d'une console : dossier principal et sources supplémentaires (dossiers, partages réseau, pages web
 * qui listent des fichiers). Un jeu à plusieurs disques est représenté par sa liste .m3u ; ses disques ne sont pas
 * listés à part. Les jaquettes locales sont prises dans le dossier d'images de la console.
 *
 * Les dossiers locaux et les partages (P5-14a), puis les sources en ligne (P5-14b), sont lus par la source d'un plugin
 * (`locations.ts`) : leurs jeux viennent du catalogue, sous l'instance `rom:<console>|<chemin ou adresse>`. Un
 * emplacement qu'aucun plugin actif ne lit n'a pas de jeux ; une source en ligne injoignable donne le message du
 * plugin, et ses jeux ne sont pas listés (le catalogue garde ceux de la dernière analyse réussie).
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { cleanRomName, isHttpUrl, safeDecode } from '@mire/shared';
import type { Config, ElementSourceRef, Emulator, OpenSpec } from '@mire/shared';
import { findConsole } from '../../config/index.ts';
import { locationError } from '../../library/location.ts';
import type { Rom } from '../types.ts';
import { t } from '../../i18n/current.ts';
import { consoleLocations, romAddress, romFolder, romLocationKey } from './locations.ts';

export { consoleLocations } from './locations.ts';

/** Ce que la lecture des dossiers d'une console demande au pont des sources et au catalogue (P5-14a). */
export interface RomFolderDeps {
  /** Fin du démarrage des plugins et des attributions d'emplacements en cours (avant, aucun dossier n'est pris). */
  ready?(): Promise<void>;
  /** Analyse de nouveau ces emplacements (clés) avec la source du plugin qui les lit. */
  rescan(keys: string[]): Promise<void>;
  /** Vrai si la source d'un plugin actif lit cet emplacement. */
  claimed(key: string): boolean;
  /** Message de la dernière analyse en échec de cet emplacement (`null` si elle a réussi) : source en ligne injoignable. */
  failure?(key: string): string | null;
  catalog: {
    sources(): ElementSourceRef[];
    keysOf(source: ElementSourceRef): string[];
    get(key: string): { name: string; open: OpenSpec; images?: { poster?: string } } | undefined;
  };
}

export interface ListOptions {
  /** Inclure les sources distantes. */
  online?: boolean;
  /** N'analyser qu'un emplacement précis. */
  only?: string;
}

export type ListResult = { ok: true; roms: Rom[]; errors: string[]; noLocal?: boolean } | { ok: false; error: string };

export interface ListDeps {
  config: { get(): Config };
  /** Dossiers et sources en ligne d'une console, lus par les sources des plugins (P5-14a, P5-14b). */
  romFolders?: RomFolderDeps;
  platform?: NodeJS.Platform;
}

const byName = (a: Rom, b: Rom) => a.displayName.localeCompare(b.displayName, 'fr', { numeric: true, sensitivity: 'base' });

/** Instance d'un emplacement d'une console à lire, ou l'erreur qui l'empêche (introuvable, aucun plugin ne le lit). */
async function placeKey(
  deps: RomFolderDeps | undefined,
  emu: Emulator,
  location: string,
  platform: NodeJS.Platform,
): Promise<{ key: string } | { error: string }> {
  const url = romAddress(location);
  if (url) {
    const key = romLocationKey(emu.id, url, platform);
    return deps?.claimed(key) ? { key } : { error: t('games.errors.romNoPluginOnline', { location }) };
  }
  const folder = romFolder(location, platform);
  if (!folder) return { error: locationError(location, {}) };
  const key = romLocationKey(emu.id, folder.path, platform);
  if (!deps?.claimed(key)) return { error: t('games.errors.romNoPlugin', { location }) };
  try {
    await fsp.access(folder.path);
  } catch {
    return { error: locationError(location, folder) };
  }
  return { key };
}

/** Jeu de l'interface historique d'après l'élément du catalogue (fichier local ou adresse). */
function romOf(el: { name: string; open: { path: string; folder?: boolean }; images?: { poster?: string } }): Rom {
  const file = el.open.path;
  const remote = isHttpUrl(file);
  const base = remote ? safeDecode(new URL(file).pathname.split('/').pop() || '') : path.basename(file);
  // Un dossier n'a pas d'extension : « Dr. Mario » garde son nom entier (P7-10).
  const name = el.open.folder ? base : path.basename(base, path.extname(base));
  const dir = remote ? new URL('.', file).href : path.dirname(file);
  return { path: file, name, displayName: el.name || cleanRomName(name), dir, image: el.images?.poster ?? null, remote };
}

/**
 * Jeux des emplacements d'une console (dossiers locaux, partages, sources en ligne), lus par les sources des plugins :
 * chaque emplacement pris par un plugin actif est analysé de nouveau, puis ses jeux sont lus dans le catalogue. Un
 * dossier introuvable, un emplacement qu'aucun plugin ne lit ou une source en ligne injoignable donne une erreur.
 */
export async function pluginRoms(
  deps: RomFolderDeps | undefined,
  emu: Emulator,
  locations: string[],
  platform: NodeJS.Platform = process.platform,
): Promise<{ roms: Rom[]; errors: string[] }> {
  const errors: string[] = [];
  const keys: string[] = [];
  if (locations.length) await deps?.ready?.();
  for (const location of locations) {
    const r = await placeKey(deps, emu, location, platform);
    if ('error' in r) errors.push(r.error);
    else keys.push(r.key);
  }
  if (!deps || !keys.length) return { roms: [], errors };
  await deps.rescan(keys);
  const wanted = new Set<string>();
  for (const key of keys) {
    const failure = deps.failure?.(key) ?? null;
    if (failure === null) wanted.add(key);
    else errors.push(failure ? t('library.errors.sourceFailed', { details: failure }) : t('library.errors.sourceFailedPlain'));
  }
  const seen = new Set<string>();
  const roms: Rom[] = [];
  for (const ref of deps.catalog.sources().filter((r) => wanted.has(r.instance))) {
    for (const k of deps.catalog.keysOf(ref)) {
      const el = deps.catalog.get(k);
      if (!el || el.open.kind !== 'game' || el.open.console !== emu.id || seen.has(el.open.path)) continue;
      seen.add(el.open.path);
      roms.push(romOf(el as { name: string; open: { path: string; folder?: boolean }; images?: { poster?: string } }));
    }
  }
  return { roms: roms.sort(byName), errors };
}

export async function listRoms(deps: ListDeps, consoleId: unknown, opts: ListOptions = {}): Promise<ListResult> {
  const emu = findConsole(deps.config.get(), consoleId);
  if (!emu) return { ok: false, error: t('games.errors.consoleGone') };
  let places = consoleLocations(emu);
  if (opts.only) places = places.filter((p) => p.location === opts.only);
  else if (!opts.online) places = places.filter((p) => !p.remote);
  const locations = places.map((p) => p.location);
  if (!locations.length) {
    if (!opts.online && consoleLocations(emu).some((p) => p.remote)) return { ok: true, roms: [], errors: [], noLocal: true };
    return { ok: false, error: t('games.errors.noRomFolder', { console: String(emu.name) }) };
  }
  const { roms, errors } = await pluginRoms(deps.romFolders, emu, locations, deps.platform);
  if (!roms.length && errors.length === locations.length) return { ok: false, error: errors.join(' ') };
  return { ok: true, roms, errors };
}
