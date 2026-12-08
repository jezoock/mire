/**
 * Analyse de toutes les sources de la bibliothèque : le cœur ne lit aucun emplacement, il reprend les fichiers que
 * les plugins ont mis au catalogue (`pluginItems`). Un même emplacement déclaré pour plusieurs types n'est regroupé
 * qu'une fois ; l'état de chaque source (nombre d'éléments, erreur) est rendu avec les éléments. Les marque-pages de
 * streaming s'ajoutent comme des vidéos.
 */
import type { Bookmark, LibrarySource, MediaKind } from '@mire/shared';
import fsp from 'node:fs/promises';
import { pathKey } from '../fs/walk.ts';
import { locationError, resolveLocation } from './location.ts';
import type { LibraryItem, ScanResult, SourceStatus, SourceTarget } from './types.ts';
import { t } from '../i18n/current.ts';

/** Nombre maximal d'éléments d'une analyse. */
export const MAX_ITEMS = 150000;

export interface ScanOptions {
  sources: readonly LibrarySource[];
  bookmarks?: readonly Bookmark[];
  maxItems?: number;
  platform?: NodeJS.Platform;
  /**
   * Fichiers d'un emplacement lu par un plugin (dossiers et partages : P5-11c, P5-11d ; serveurs web et listes M3U :
   * P5-12), ou `null` si aucun plugin ne le lit : le cœur ne le parcourt pas, il vérifie seulement qu'il est
   * accessible (état de la source).
   */
  pluginItems?: (target: SourceTarget, kinds: ReadonlySet<MediaKind>) => LibraryItem[] | null;
  /** État d'un emplacement lu par un plugin, s'il a déjà été vérifié (par défaut : `unreachable`). */
  unreachable?: (target: SourceTarget) => Promise<string | null>;
}

/** Message d'un dossier ou d'un partage inaccessible ; `null` s'il est là (ou pour une adresse). */
export async function unreachable(target: SourceTarget): Promise<string | null> {
  if (target.resolved.type !== 'path') return null;
  try {
    await fsp.access(target.resolved.path);
    return null;
  } catch {
    return locationError(target.location, target.resolved);
  }
}

interface SourceGroup {
  target: SourceTarget;
  kinds: Set<MediaKind>;
  sources: LibrarySource[];
}

// Regroupe les sources qui désignent le même emplacement.
function groupSources(sources: readonly LibrarySource[], platform?: NodeJS.Platform): SourceGroup[] {
  const groups = new Map<string, SourceGroup>();
  for (const src of sources) {
    const resolved = resolveLocation(src.location, platform ? { platform } : {});
    const k = resolved.type === 'url' ? resolved.url : pathKey(resolved.path, platform);
    if (!groups.has(k)) groups.set(k, { target: { location: src.location, resolved }, kinds: new Set(), sources: [] });
    const g = groups.get(k) as SourceGroup;
    g.kinds.add(src.kind);
    g.sources.push(src);
  }
  return [...groups.values()];
}

/** Marque-page de streaming présenté comme une vidéo qui rouvre la page du site. */
export function bookmarkItem(b: Bookmark): LibraryItem {
  const tv = b.type === 'tv';
  return {
    path: b.url,
    name: b.title || b.url,
    ext: '',
    kind: 'video',
    folder: b.site || t('library.streamingFolder'),
    dir: b.site || t('library.streamingFolder'),
    native: false,
    cover: null,
    fanart: null,
    bookmark: true,
    bookmarkId: b.id,
    series: tv,
    seriesTitle: tv ? b.title || '' : undefined,
    season: tv ? b.season || null : null,
    episode: tv ? b.episode || null : null,
    bookmarkType: b.type,
  };
}

export async function scanLibrary(opts: ScanOptions): Promise<ScanResult> {
  const { sources, bookmarks = [], maxItems = MAX_ITEMS, platform, pluginItems } = opts;
  const stateOf = opts.unreachable ?? unreachable;
  const items: LibraryItem[] = [];
  const status: Record<string, SourceStatus> = {};
  for (const g of groupSources(sources, platform)) {
    const start = items.length;
    let error: string | null = null;
    let note: string | null = null;
    try {
      const taken = pluginItems?.(g.target, g.kinds);
      if (taken) {
        error = await stateOf(g.target);
        items.push(...taken.slice(0, Math.max(0, maxItems - items.length)));
      } else {
        // Aucun plugin actif ne lit cet emplacement (absent ou désactivé) : rien à montrer, et l'état le dit.
        note = t('library.noReader');
      }
    } catch (err) {
      error = (err as Error).message;
    }
    for (const src of g.sources) {
      const count = items.slice(start).filter((it) => it.kind === src.kind).length;
      status[src.id] = { ok: !error, error, count, ...(note && !error ? { note } : {}) };
    }
  }
  for (const b of bookmarks) items.push(bookmarkItem(b));
  return { items, status };
}
