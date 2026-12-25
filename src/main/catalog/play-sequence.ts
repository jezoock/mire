/**
 * Suite de lecture d'un fichier du catalogue (P7-06) : les épisodes de sa saison (`series` et `season`), les morceaux
 * de son album (`artist` et `album`), sinon, pour un fichier d'un serveur, ceux du niveau de page d'où il est ouvert.
 * Les adresses d'un serveur Plex ou Jellyfin mettent chaque fichier dans un dossier à lui : le dossier n'y dit rien.
 * Sans rien de tout cela, `null` : l'interface lit le fichier avec ceux de son dossier.
 */
import path from 'node:path';
import { fold, isHttpUrl, type Element, type ElementKey, type InfoValue } from '@mire/shared';
import type { PlayEntry } from '@mire/shared/ipc';
import { usageKey } from '../usage/rules.ts';
import type { Effective } from './tags/merge.ts';

export interface PlaySequenceSources {
  keys(): readonly ElementKey[];
  get(key: ElementKey): Readonly<Element> | undefined;
  /** Tags et infos effectifs. */
  peek(key: ElementKey): Readonly<Effective> | undefined;
  withInfo(id: string, value: string): ElementKey[];
}

type Media = 'video' | 'audio';

/** Dossier d'un disque d'un album : « CD2 », « Disc 1 », « Disque 3 ». */
const DISC_DIR = /^(?:disc|disque|cd)\s*(\d+)/i;

interface Candidate {
  key: ElementKey;
  path: string;
  name: string;
  infos: Readonly<Record<string, InfoValue>>;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const textOf = (v: InfoValue | undefined): string | undefined => (typeof v === 'string' && v ? v : undefined);
const numberOf = (v: InfoValue | undefined): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Dossier d'un fichier : d'une adresse, sans son dernier segment ; d'un chemin, son dossier. */
function folderOf(file: string): string {
  if (!isHttpUrl(file)) return path.dirname(file);
  try {
    return new URL('./', file).href;
  } catch {
    return file;
  }
}

/** Numéro de disque : l'info `disc` ; à défaut, le dossier « CD2 » ou « Disque 2 » d'un fichier local ; sinon 1. */
function discOf(c: Candidate): number {
  const disc = numberOf(c.infos.disc);
  if (disc !== undefined) return disc;
  if (isHttpUrl(c.path)) return 1;
  const n = DISC_DIR.exec(path.basename(path.dirname(c.path)))?.[1];
  return n ? Number(n) : 1;
}

/** Ordre de deux numéros ; celui qui manque va après. */
const byNumber = (a: number | undefined, b: number | undefined): number => (a ?? Infinity) - (b ?? Infinity) || 0;

const byName = (a: Candidate, b: Candidate): number => collator.compare(a.name, b.name) || collator.compare(a.path, b.path);

/**
 * Un même épisode (ou morceau) rangé à deux endroits (deux copies, deux sources) n'est lu qu'une fois : la copie du
 * dossier du fichier ouvert, sinon la première. Les fichiers d'un même dossier sont tous gardés (épisode en deux
 * parties) ; `idOf` rend `null` pour un fichier sans numéro, toujours gardé.
 */
function withoutCopies(list: Candidate[], current: Candidate, idOf: (c: Candidate) => string | null): Candidate[] {
  const home = folderOf(current.path);
  const chosen = new Map<string, string>();
  for (const c of list) {
    const id = idOf(c);
    if (id !== null && (!chosen.has(id) || folderOf(c.path) === home)) chosen.set(id, folderOf(c.path));
  }
  return list.filter((c) => {
    const id = idOf(c);
    return id === null || chosen.get(id) === folderOf(c.path);
  });
}

export function createPlaySequence(src: PlaySequenceSources, platform: NodeJS.Platform = process.platform) {
  const mediaOf = (tags: readonly string[]): Media | null => (tags.includes('video') ? 'video' : tags.includes('audio') ? 'audio' : null);

  /** Élément lu comme un fichier (ni site, ni jeu, ni flux), du genre demandé ; `null` sinon. */
  function candidate(key: ElementKey, media: Media): Candidate | null {
    const e = src.get(key);
    const eff = src.peek(key);
    if (e?.open.kind !== 'file' || !eff || !eff.tags.includes(media)) return null;
    return { key, path: e.open.path, name: textOf(eff.infos.title) ?? e.name, infos: eff.infos };
  }

  const pathOf = (key: ElementKey): string | null => {
    const open = src.get(key)?.open;
    return open?.kind === 'file' ? open.path : null;
  };

  /** Élément d'un chemin : par sa clé habituelle, sinon (clé propre à un plugin) par son adresse. */
  function keyOf(file: string): ElementKey | null {
    const usual = usageKey(file, platform);
    if (usual && pathOf(usual) !== null) return usual;
    return src.keys().find((key) => pathOf(key) === file) ?? null;
  }

  const candidates = (keys: readonly ElementKey[], media: Media): Candidate[] => keys.flatMap((key) => candidate(key, media) ?? []);

  /** Chaque fichier une fois (deux éléments peuvent désigner le même), celui ouvert en priorité. */
  function unique(current: Candidate, others: Candidate[]): Candidate[] {
    const seen = new Set([current.path]);
    return [current, ...others.filter((c) => !seen.has(c.path) && !!seen.add(c.path))];
  }

  /** Épisodes de la même série et de la même saison, dans l'ordre. */
  function episodes(current: Candidate): Candidate[] {
    const series = textOf(current.infos.series);
    if (!series) return [];
    const season = numberOf(current.infos.season);
    const list = unique(
      current,
      candidates(src.withInfo('series', series), 'video').filter((c) => numberOf(c.infos.season) === season),
    );
    list.sort((a, b) => byNumber(numberOf(a.infos.episode), numberOf(b.infos.episode)) || byName(a, b));
    return withoutCopies(list, current, (c) => numberOf(c.infos.episode)?.toString() ?? null);
  }

  /** Morceaux du même album, par disque puis par piste. */
  function albumTracks(current: Candidate): Candidate[] {
    const album = textOf(current.infos.album);
    if (!album) return [];
    const artist = textOf(current.infos.artist);
    const home = folderOf(current.path);
    // Même dossier : un artiste différent d'un morceau à l'autre (compilation sans artiste d'album) reste dans l'album.
    const sameAlbum = (c: Candidate) => textOf(c.infos.artist) === artist || folderOf(c.path) === home;
    const list = unique(current, candidates(src.withInfo('album', album), 'audio').filter(sameAlbum));
    list.sort((a, b) => discOf(a) - discOf(b) || byNumber(numberOf(a.infos.track), numberOf(b.infos.track)) || byName(a, b));
    return withoutCopies(list, current, (c) => {
      const track = numberOf(c.infos.track);
      return track === undefined ? null : `${discOf(c)}|${track}|${fold(c.name)}`;
    });
  }

  /** Fichiers du niveau de page ouvert, dans son ordre ; rien pour un fichier de cet ordinateur ou du réseau local. */
  function pageLevel(current: Candidate, media: Media, level: unknown): Candidate[] {
    if (!isHttpUrl(current.path) || !Array.isArray(level) || !level.includes(current.key)) return [];
    const seen = new Set<string>();
    return candidates(level.map(String), media).filter((c) => !seen.has(c.path) && !!seen.add(c.path));
  }

  /**
   * Suite à lire avec le fichier `file` (chemin ou adresse), `level` : clés des éléments du niveau de page d'où il est
   * ouvert. `null` s'il n'y a que lui : l'interface garde alors le dossier.
   */
  return function playSequence(file: unknown, level?: unknown): PlayEntry[] | null {
    if (typeof file !== 'string' || !file) return null;
    const key = keyOf(file);
    const media = key && mediaOf(src.peek(key)?.tags ?? []);
    const current = key && media ? candidate(key, media) : null;
    if (!current || !media) return null;
    let list = media === 'video' ? episodes(current) : albumTracks(current);
    if (list.length < 2) list = pageLevel(current, media, level);
    // Le fichier ouvert est rendu sous le chemin demandé : l'interface le retrouve dans la suite.
    return list.length < 2 ? null : list.map((c) => ({ path: c.key === current.key ? file : c.path, name: c.name }));
  };
}
