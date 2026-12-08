/** Types de la bibliothèque : éléments, emplacements, état des sources. */
import type { MediaKind } from '@mire/shared';
import type { ResolvedLocation } from './location.ts';

/** Élément de la bibliothèque, tel que l'interface le reçoit. */
export interface LibraryItem {
  path: string;
  name: string;
  ext: string;
  kind: MediaKind;
  folder: string;
  dir: string;
  native: boolean;
  cover: string | null;
  fanart?: string | null;
  remote?: boolean;
  seriesTitle?: string;
  season?: number | null;
  episode?: number | null;
  bookmark?: boolean;
  bookmarkId?: string;
  series?: boolean;
  bookmarkType?: string;
}

/** Sous-titre trouvé à côté d'une vidéo en ligne : `base` est le nom de la vidéo, en minuscules. */
export interface RemoteSubtitle {
  url: string;
  name: string;
  base: string;
}

/** Table vidéo en ligne → sous-titres trouvés à côté, produite par l'analyse. */
export type RemoteSubtitles = Map<string, RemoteSubtitle[]>;

/** Emplacement d'une source : tel que saisi, et résolu. */
export interface SourceTarget {
  location: string;
  resolved: ResolvedLocation;
}

/** État d'une source après l'analyse. */
export interface SourceStatus {
  ok: boolean;
  error: string | null;
  count: number;
  /** Ce qui explique un emplacement vide sans erreur (aucun plugin actif ne le lit). */
  note?: string;
}

export interface ScanResult {
  items: LibraryItem[];
  status: Record<string, SourceStatus>;
}
