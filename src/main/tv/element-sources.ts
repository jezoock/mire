/**
 * Anciennes sources de la télévision du cœur (avant P5-06) : `tv-m3u` (chaînes d'une liste) et `tv-web` (portail d'un
 * service). Leurs éléments enregistrés quittent le catalogue : chaînes et portails viennent désormais des sources des
 * plugins `mire.tv.m3u` et `mire.tv.web`, avec les mêmes clés (`locations.ts`).
 */
import type { ConfigFeed } from '../catalog/sync.ts';

const LEGACY = new Set(['tv-m3u', 'tv-web']);

export function tvConfigFeed(): ConfigFeed {
  return { owns: (plugin) => LEGACY.has(plugin), sets: [], keeps: () => false };
}
