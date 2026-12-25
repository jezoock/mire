/**
 * Racine de composition, logique sans DOM ni état : listes de « Reprendre » et des recherches, données d'usage d'une
 * version précédente, bibliothèque rangée, sources ajoutées ou retirées, travaux d'une récupération d'infos, réglage
 * enregistré, liste à lire, état de la télévision, titre d'un marque-page. Les modules de la racine lui passent les
 * données de `S` ; elle se teste sans Electron.
 */
import { fold, type LocationProtocol } from '@mire/shared';
import type { LegacyUsage, MediaItem, MireConfig, PlayEntry, RecentEntry } from '@mire/shared/ipc';
import { collator } from '../domain/index.ts';
import type { Data } from '../controllers/types.ts';

type Translate = (key: string, vars?: Record<string, string | number>) => string;
/** Genre d'une source : `video`, `audio`, `image` ou `game` (jeux PC). */
type Kind = string;

/* ---------- Données d'usage ---------- */

/** Champs d'un élément gardés dans « Reprendre ». */
const RECENT_FIELDS = ['path', 'name', 'kind', 'ext', 'cover', 'fanart', 'native', 'folder', 'dir', 'remote'] as const;
/** Longueur de « Reprendre » et des recherches récentes. */
const MAX_RECENT = 18;
const MAX_QUERIES = 10;

/** Entrée de « Reprendre » pour un élément lu (champs absents à `null`). */
export const recentEntry = (it: Data): RecentEntry => Object.fromEntries(RECENT_FIELDS.map((k) => [k, it[k] ?? null])) as RecentEntry;

/** « Reprendre » avec cette entrée en tête (une seule fois par chemin). */
export const withRecent = (list: RecentEntry[], entry: RecentEntry): RecentEntry[] =>
  [entry, ...list.filter((x) => x.path !== entry.path)].slice(0, MAX_RECENT);

/** Recherches récentes avec celle-ci en tête (sans doublon, casse et accents ignorés). */
export const withQuery = (list: string[], q: string): string[] => [q, ...list.filter((x) => fold(x) !== fold(q))].slice(0, MAX_QUERIES);

/** Clé du localStorage laissée par une version précédente (données d'usage à migrer). */
export const isLegacyUsageKey = (k: string): boolean => ['recent', 'queries', 'volume'].includes(k) || k.startsWith('resume:');

/** Données d'usage d'une version précédente lues dans le stockage ; `null` s'il n'y en a pas. */
export function legacyUsageOf(storage: Pick<Storage, 'getItem'>, keys: string[]): LegacyUsage | null {
  if (!keys.some(isLegacyUsageKey)) return null;
  const json = (k: string) => {
    try {
      return JSON.parse(storage.getItem(k) || 'null');
    } catch {
      return null;
    }
  };
  const resume = Object.fromEntries(keys.filter((k) => k.startsWith('resume:')).map((k) => [k.slice(7), storage.getItem(k)]));
  return { recent: json('recent'), queries: json('queries'), volume: storage.getItem('volume'), resume } as LegacyUsage;
}

/* ---------- Bibliothèque et sources ---------- */

/** Fichiers de la bibliothèque rangés par genre, chacun par dossier puis par nom. */
export function splitLibrary(items: MediaItem[]): { videos: MediaItem[]; tracks: MediaItem[]; images: MediaItem[] } {
  const byDirName = (a: Data, b: Data) => collator.compare(a.dir, b.dir) || collator.compare(a.name, b.name);
  const of = (kind: string) => items.filter((x) => x.kind === kind).sort(byDirName);
  return { videos: of('video'), tracks: of('audio'), images: of('image') };
}

/**
 * Configuration avec une source de plus ; `null` si elle y est déjà. `protocol` : genre d'une adresse web de la
 * bibliothèque (`webdav`, P6-12a).
 */
export function withSource(config: MireConfig, kind: Kind, location: string, protocol?: LocationProtocol): MireConfig | null {
  const next = structuredClone(config);
  const list: { location: string }[] = kind === 'game' ? next.gameSources : next.library.sources.filter((x) => x.kind === kind);
  if (list.some((x) => x.location === location)) return null;
  if (kind === 'game') next.gameSources.push({ location } as MireConfig['gameSources'][number]);
  else next.library.sources.push({ kind, location, ...(protocol ? { protocol } : {}) } as MireConfig['library']['sources'][number]);
  return next;
}

/** Configuration sans la source désignée par son identifiant. */
export function withoutSource(config: MireConfig, kind: Kind, id: string): MireConfig {
  const next = structuredClone(config);
  if (kind === 'game') next.gameSources = next.gameSources.filter((x) => x.id !== id);
  else next.library.sources = next.library.sources.filter((x) => x.id !== id);
  return next;
}

/** Travaux d'une récupération d'infos : vidéos, albums (un par dossier) et jeux PC (ajoutés à la main, puis trouvés). */
export function scrapeJobs(kinds: string[], data: { videos: Data[]; tracks: Data[]; games: Data[]; autoGames: Data[] }) {
  const albums: { dir: unknown; folder: unknown }[] = [];
  const seen = new Set<unknown>();
  for (const tr of data.tracks)
    if (!seen.has(tr.dir)) {
      seen.add(tr.dir);
      albums.push({ dir: tr.dir, folder: tr.folder });
    }
  const manual = data.games.map((g) => ({ name: g.name, path: g.path }));
  const known = new Set(manual.map((g) => g.path));
  const pcGames = [...manual, ...data.autoGames.filter((g) => !known.has(g.path)).map((g) => ({ name: g.name, path: g.path }))];
  return {
    kinds,
    videos: kinds.includes('videos') ? data.videos.map((v) => ({ path: v.path, name: v.name, dir: v.dir })) : [],
    albums: kinds.includes('music') ? albums : [],
    pcGames: kinds.includes('games') ? pcGames.sort((a, b) => collator.compare(a.name, b.name)) : [],
  };
}

/** Message de fin d'une récupération d'infos : rien à faire, ou ce qui a été trouvé ; les sources ignorées. */
export function scrapeDoneMessage(p: Data, tr: Translate, plural: (key: string, n: number) => string): string {
  const skipped = p.skipped?.length ? tr('app.scrape.skipped', { list: p.skipped.join(', ') }) : '';
  if (!p.total) return `${tr('app.scrape.upToDate')}${skipped}`;
  return `${tr('app.scrape.done', { found: plural('app.scrape.found', p.found || 0), missing: plural('app.scrape.missing', p.missing || 0) })}${skipped}`;
}

/* ---------- Réglages ---------- */

/** Copie de la configuration où le champ désigné par son chemin (`tv.playlist`) prend la valeur donnée. */
export function withSetting(config: MireConfig, pathStr: string, value: unknown): MireConfig {
  const next = structuredClone(config) as unknown as Data;
  const keys = pathStr.split('.');
  let o = next;
  for (const k of keys.slice(0, -1)) {
    o[k] = o[k] || {};
    o = o[k];
  }
  o[keys[keys.length - 1] as string] = value;
  return next as MireConfig;
}

/* ---------- Lecture ---------- */

/** Suite donnée par le catalogue (`catalogPlaySequence`) : fichiers de la bibliothèque, et ceux qu'elle n'a pas. */
function sequenceOf(item: Data, pool: Data[], sequence: PlayEntry[]): { list: Data[]; index: number } | null {
  const known = new Map(pool.map((x) => [x.path, x]));
  // La fiche de la bibliothèque d'abord, comme avec le dossier (une entrée de « Reprendre » peut dater).
  const list = sequence.map(({ path, name }) => known.get(path) ?? (path === item.path ? item : { path, name, kind: item.kind }));
  const index = list.findIndex((x) => x.path === item.path);
  return index < 0 || list.length < 2 ? null : { list, index };
}

/**
 * Liste à lire pour un fichier, et sa place : la suite du catalogue (saison, album, niveau de page, P7-06) ; à défaut,
 * les fichiers du même genre de son dossier, ou lui seul s'il n'y est pas.
 */
export function contextOf(item: Data, pool: Data[], sequence?: PlayEntry[] | null): { list: Data[]; index: number } {
  const queued = Array.isArray(sequence) ? sequenceOf(item, pool, sequence) : null;
  if (queued) return queued;
  const list = pool.filter((x) => x.dir === item.dir);
  const index = list.findIndex((x) => x.path === item.path);
  return index < 0 ? { list: [item], index: 0 } : { list, index };
}

/** Fichiers à lire d'une sélection : ceux du genre du premier ; `context` quand il n'y en a qu'un. */
export function selectionOf(items: Data[]): { list: Data[]; context: boolean } {
  const kind = items[0]?.kind;
  const list = items.filter((x) => x.kind === kind);
  return { list, context: list.length === 1 };
}

/* ---------- Télévision ---------- */

/**
 * État de la télévision après la lecture de la liste des chaînes : chaînes, portail web, ou erreur (`unknown` : le
 * message d'une erreur sans explication).
 */
export function channelsState(r: Data | null, unknown: string): { channels: Data[] | null; tvWeb: Data[] | null; tvError: string | null } {
  if (r?.ok && r.web) return { channels: null, tvWeb: r.web, tvError: null };
  if (r?.ok) return { channels: r.channels, tvWeb: null, tvError: null };
  return { channels: null, tvWeb: null, tvError: r?.error || unknown };
}

/* ---------- Marque-pages ---------- */

/** Titre proposé pour une page : son titre sans le nom du site (« Film - Site » → « Film »). */
export const titleOfPage = (title: unknown): string =>
  String(title || '')
    .replace(/\s*[-|–].*$/, '')
    .trim();

/** Adresse lisible (caractères spéciaux décodés) ; telle quelle si elle ne se décode pas. */
export function readableUrl(url: string): string {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}
