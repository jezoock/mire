/**
 * Fin de lecture pour les plugins (P7-07, événement `playback.ended`) : ce que l'utilisateur regarde est une donnée
 * personnelle. Le lecteur donne un chemin, une position et une durée ; l'événement est composé ici, d'après l'élément
 * du catalogue, avec les seuls champs de `PlaybackEnded` du SDK, bornés (`BRIDGE_LIMITS`). Ce qui n'est pas dans la
 * bibliothèque (fichier ouvert à la main) n'est jamais annoncé. Qui le reçoit : `mayReceive` du service des plugins
 * (permission `playback` du manifeste **et** accord de l'utilisateur). Rien n'est gardé ni écrit dans un journal.
 */
import path from 'node:path';
import type { PlaybackEnded, PlaybackKind } from '@mire/plugin-sdk';
import { KIND, type Element, type ElementKey, type OpenKind } from '@mire/shared';
import { usageKey } from '../usage/rules.ts';
import { BRIDGE_LIMITS } from './bridges.ts';

export const PLAYBACK_ENDED = 'playback.ended';

/** Infos d'où viennent les identifiants connus. */
const ID_INFOS = { imdb: 'imdbId', tmdb: 'tmdbId', tvdb: 'tvdbId' } as const;

export interface PlaybackDeps {
  /** Élément du catalogue, avec ses tags et ses infos effectifs. */
  element(key: ElementKey): Readonly<Element> | null;
  /** Clé de l'élément ouvert par un chemin ou une adresse, quand elle n'en découle pas (élément d'un plugin, liste M3U). */
  find(target: string, kinds: readonly OpenKind[]): ElementKey | null;
  listens(event: string): boolean;
  emit(event: string, payload: PlaybackEnded): void;
  platform?: NodeJS.Platform;
}

function kindOf(tags: readonly string[]): PlaybackKind {
  if (tags.includes('audio')) return 'audio';
  if (tags.includes('series')) return 'episode';
  return tags.includes('movie') ? 'movie' : 'video';
}

/** Nom sans extension, si c'est celle d'un fichier lu par Mire (« Vol. 2 » est gardé). */
function bareName(name: string): string {
  const ext = path.extname(name);
  return KIND[ext.toLowerCase()] ? name.slice(0, -ext.length) || name : name;
}

/** Secondes entières, ou `null` : valeur absente, infinie (direct), nulle, négative ou hors des bornes. */
const seconds = (v: unknown): number | null => {
  const s = typeof v === 'number' ? Math.round(v) : 0;
  return s > 0 && s <= BRIDGE_LIMITS.playbackSeconds ? s : null;
};

/** Événement d'un élément lu jusqu'à `position` ; `null` si rien n'a été lu ou si sa clé est trop longue. */
export function playbackPayload(el: Readonly<Element>, position: unknown, duration: unknown): PlaybackEnded | null {
  const at = seconds(position);
  if (at === null || el.key.length > BRIDGE_LIMITS.text) return null;
  const text = (id: string, max: number): string | undefined => {
    const v = el.infos[id];
    return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;
  };
  const number = (id: string): number | undefined => {
    const v = el.infos[id];
    return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= BRIDGE_LIMITS.playbackNumber ? v : undefined;
  };
  // Un identifiant coupé en désignerait un autre : trop long, il est laissé de côté.
  const identifier = (id: string): string | undefined => {
    const v = el.infos[id];
    const s = typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' ? v.trim() : '';
    return s && s.length <= BRIDGE_LIMITS.playbackId ? s : undefined;
  };
  const total = seconds(duration);
  const out: PlaybackEnded = {
    key: el.key,
    kind: kindOf(el.tags),
    title: text('title', BRIDGE_LIMITS.playbackText) ?? bareName(el.name).slice(0, BRIDGE_LIMITS.playbackText),
    position: total === null ? at : Math.min(at, total),
    duration: total,
  };
  const series = text('series', BRIDGE_LIMITS.playbackText);
  const season = number('season');
  const episode = number('episode');
  if (series !== undefined) out.series = series;
  if (season !== undefined) out.season = season;
  if (episode !== undefined) out.episode = episode;
  const ids: NonNullable<PlaybackEnded['ids']> = {};
  for (const [name, info] of Object.entries(ID_INFOS) as [keyof typeof ID_INFOS, string][]) {
    const id = identifier(info);
    if (id !== undefined) ids[name] = id;
  }
  if (Object.keys(ids).length) out.ids = ids;
  return out;
}

/** Annonce la fin de lecture de ce chemin ou de cette adresse ; vrai si au moins un plugin l'a reçue. */
export function createPlaybackEnds({ element, find, listens, emit, platform = process.platform }: PlaybackDeps) {
  return function playbackEnded(target: unknown, position: unknown, duration: unknown): boolean {
    if (typeof target !== 'string' || !target || target.length > BRIDGE_LIMITS.text || !listens(PLAYBACK_ENDED)) return false;
    const key = usageKey(target, platform);
    const other = () => find(target, ['file', 'stream']);
    const el = (key && element(key)) || element(other() ?? '');
    const payload = el && playbackPayload(el, position, duration);
    if (!payload) return false;
    emit(PLAYBACK_ENDED, payload);
    return true;
  };
}
