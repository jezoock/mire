/**
 * Anciennes sources d'éléments de la bibliothèque. Le cœur n'en a plus aucune : les dossiers de cet ordinateur
 * (`src-local`) et les partages réseau (`src-smb`) sont lus par les plugins inclus `mire.source.local` (P5-11c) et
 * `mire.source.network` (P5-11d), les serveurs web (`src-http`) et les listes M3U (`src-m3u`) par les plugins à
 * installer `mire.source.http` et `mire.source.m3u` (P5-12). Les éléments que le cœur avait rangés sous ces sources
 * quittent le catalogue à la première analyse (`isLibrarySource`), les plugins les y remettent sous les mêmes clés.
 */
import { normalizePath, normalizeUrl } from '../catalog/keys.ts';
import type { SourceTarget } from './types.ts';

/**
 * Tags de chaque source du cœur d'avant P5-11c, P5-11d et P5-12 : gardées pour retirer leurs éléments du catalogue.
 */
export const LIBRARY_SOURCE_TAGS = {
  'src-local': ['local'],
  'src-smb': ['network'],
  'src-http': ['remote'],
  'src-m3u': ['remote'],
} as const;

export type LibrarySourceId = keyof typeof LIBRARY_SOURCE_TAGS;

/** Instance d'un emplacement (chemin ou adresse normalisés) : la même pour le cœur et pour un plugin qui le lit. */
export const locationInstance = ({ resolved }: SourceTarget, platform: NodeJS.Platform = process.platform): string =>
  resolved.type === 'url' ? normalizeUrl(resolved.url) : normalizePath(resolved.path, platform);

/** Vrai si la source d'un élément est une source de la bibliothèque. */
export const isLibrarySource = (plugin: string): plugin is LibrarySourceId => Object.hasOwn(LIBRARY_SOURCE_TAGS, plugin);
