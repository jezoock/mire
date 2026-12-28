/**
 * Source `consoles` : les jeux des dossiers et des sources en ligne de chaque console de Mire (reprise de
 * `src/main/games/roms/list.ts` du cœur : dossiers locaux et partages réseau avant P5-14a, sources en ligne avant
 * P5-14b).
 *
 * Contrat du cœur (`src/main/plugins/bridges.ts`) : Mire propose chaque dossier d'une console comme un emplacement de
 * type `rom`, avec sa console (`location.console` : identifiant, système, extensions, dossier des jaquettes), et accorde
 * au plugin ce dossier et celui des jaquettes tant qu'ils restent dans ses réglages. Les fichiers sont lus par
 * `ctx.files` (parcours fait par le cœur, sans suivre les liens), puis le cœur revérifie chaque jeu et chaque jaquette
 * sur son chemin réel. Le plugin ne lance rien : Mire lance l'émulateur de la console par la clé de l'élément.
 *
 * Source en ligne d'une console (P5-14b) : Mire la propose de la même façon, avec son adresse (`location.url`), et
 * accorde au plugin cette adresse (`ctx.http` : origine exacte, sous son chemin, réseau local compris) tant qu'elle
 * reste dans ses réglages ; le plugin ne déclare donc ni hôte ni réseau local. Les pages d'index sont parcourues comme
 * le faisait le cœur ; un serveur injoignable lève une erreur au message affichable (Mire le montre, garde l'analyse
 * précédente et laisse le plugin actif). Mire n'accepte un jeu en ligne que sous l'adresse analysée.
 */
import { crawl, safeDecode } from './crawl.mjs';
import { citedByPlaylists, citedOnline, urlCompareKey } from './playlists.mjs';
import { cleanRomName, isWindowsPath, lastSep, nameOf, pathKey, romKey } from './names.mjs';
import { translator } from './texts.mjs';

/** Profondeur des sous-dossiers parcourus sous le dossier d'une console (comme le cœur avant P5-14a). */
export const MAX_DEPTH = 4;
/** Fichiers rendus au plus par un parcours (borne de Mire). */
export const WALK_LIMIT = 150000;

/** Extensions des jaquettes (images reconnues par Mire). */
export const IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif', 'svg', 'ico', 'tif', 'tiff', 'heic'];

const isConsoleLocation = (location) =>
  !!location && Array.isArray(location.kinds) && location.kinds.includes('rom') && typeof location.console?.id === 'string' && location.console.id !== '';

const isConsoleFolder = (location) => isConsoleLocation(location) && typeof location.path === 'string' && location.path !== '';

const isConsoleAddress = (location) => isConsoleLocation(location) && typeof location.url === 'string' && /^https?:\/\//i.test(location.url);

/** Extensions demandées à `walk` (sans le point) ; `undefined` : tous les fichiers. */
function walkExtensions(machine) {
  const list = Array.isArray(machine.extensions) ? machine.extensions.map((e) => String(e).toLowerCase().replace(/^\./, '')).filter(Boolean) : [];
  return list.length ? [...new Set(list)] : undefined;
}

/** Jaquettes du dossier d'images de la console : nom sans extension (minuscules) → chemin. */
async function coversOf(files, dir) {
  const covers = new Map();
  if (typeof dir !== 'string' || !dir) return covers;
  try {
    for (const f of await files.walk(dir, { extensions: IMAGE_EXTS, depth: 0, skipHidden: true, limit: WALK_LIMIT })) {
      covers.set(nameOf(f.path).toLowerCase(), f.path);
    }
  } catch {
    /* pas de jaquettes */
  }
  return covers;
}

/** Élément d'un jeu, avec la clé que lui donnait le cœur (`rom:<console>|<chemin>`) : favoris et fiches le retrouvent. */
export function romElement(machine, file, cover, name = nameOf(file)) {
  return {
    key: romKey(machine.id, file, isWindowsPath(file)),
    name: cleanRomName(name),
    open: { kind: 'game', console: machine.id, path: file },
    tags: ['game'],
    infos: machine.system ? { system: machine.system } : {},
    images: cover ? { poster: cover } : {},
  };
}

/**
 * Jeux d'un dossier de console : disques cités par une liste .m3u écartés, jaquettes, ordre alphabétique. Une console
 * qui a des repères de jeux rangés en dossier (`folderMarkers`, P7-10 de Mire) reçoit ses jeux en dossier en un seul
 * élément, au nom du dossier entier (il n'a pas d'extension).
 */
export async function scanConsoleFolder(files, location) {
  const machine = location.console;
  const { folderMarkers } = machine;
  const options = { extensions: walkExtensions(machine), depth: MAX_DEPTH, skipHidden: true, limit: WALK_LIMIT };
  const found = await files.walk(location.path, folderMarkers?.length ? { ...options, folderMarkers } : options);
  const folders = new Set(found.filter((f) => f.folder === true).map((f) => f.path));
  const paths = found.map((f) => f.path);
  const hidden = await citedByPlaylists(files, paths);
  const covers = await coversOf(files, machine.images);
  return paths
    .filter((p) => !hidden.has(pathKey(p)))
    .map((p) => {
      const folder = folders.has(p);
      const name = folder ? p.slice(lastSep(p) + 1) : nameOf(p);
      const element = romElement(machine, p, covers.get(name.toLowerCase()) || covers.get(cleanRomName(name).toLowerCase()), name);
      if (folder) element.open.folder = true;
      return element;
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true, sensitivity: 'base' }));
}

/** Extensions de la console (minuscules, avec le point) ; vide : tous les fichiers. */
function extensionSet(machine) {
  const list = walkExtensions(machine);
  return new Set((list ?? []).map((e) => `.${e}`));
}

/** Extension d'un nom de fichier (minuscules, avec le point), ou rien. */
const extOf = (name) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : '';
};

/**
 * Jeux d'une source en ligne : fichiers des pages d'index aux extensions de la console, disques cités par une liste
 * `.m3u` en ligne écartés, jaquettes du dossier d'images de la console, ordre alphabétique.
 */
export async function scanConsoleAddress(ctx, location, t = translator(ctx.locale)) {
  const machine = location.console;
  const exts = extensionSet(machine);
  const found = [];
  await crawl(
    ctx.http,
    location.url,
    (_dirUrl, _dirName, files) => {
      for (const u of files) {
        const fileName = safeDecode(u.pathname.split('/').pop() || '');
        if (!exts.size || exts.has(extOf(fileName))) found.push(u);
      }
    },
    { t },
  );
  const hidden = await citedOnline(ctx.http, found);
  const covers = ctx.files ? await coversOf(ctx.files, machine.images) : new Map();
  const seen = new Set();
  return found
    .filter((u) => !hidden.has(urlCompareKey(u)) && !seen.has(u.href) && seen.add(u.href))
    .map((u) => {
      const name = nameOf(safeDecode(u.pathname.split('/').pop() || ''));
      return romElement(machine, u.href, covers.get(name.toLowerCase()) || covers.get(cleanRomName(name).toLowerCase()), name);
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true, sensitivity: 'base' }));
}

export default function createSource(ctx) {
  const t = translator(ctx.locale);
  return {
    id: 'consoles',
    tags: ['game'],
    handles: (location) => isConsoleFolder(location) || isConsoleAddress(location),
    instance: (location) => location.path ?? location.url,
    async scan(location) {
      if (isConsoleFolder(location)) return scanConsoleFolder(ctx.files, location);
      if (isConsoleAddress(location)) return scanConsoleAddress(ctx, location, t);
      return [];
    },
  };
}
