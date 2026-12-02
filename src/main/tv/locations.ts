/**
 * Service de télévision choisi tel que les sources des plugins le reçoivent (P5-06, extension du socle de P5-11a) :
 * un emplacement de type `tv`, avec l'adresse de sa liste ou de son portail (`url`), ou le chemin d'une liste de cet
 * ordinateur (`path`). Seul le service choisi est proposé, comme dans l'interface historique : ses chaînes entrent au
 * catalogue, celles d'un service qui n'est plus choisi en sortent. L'adresse est accordée au plugin qui la prend tant
 * qu'elle reste configurée (`assignedUrls`, P5-12), le dossier d'une liste de cet ordinateur de même (`folders`).
 * Une liste est lue par le plugin `mire.tv.m3u`, un portail web (`tv.portal`, adresse `https:`) par `mire.tv.web`.
 */
import path from 'node:path';
import type { TvService, TvSettings } from '@mire/shared';
import type { KeyedLocation } from '../library/locations.ts';

/** Clé de l'emplacement d'un service (instance de la source qui le lit). */
export const tvLocationKey = (id: string): string => `tv:${id}`;

/** Service choisi et utilisable (pack actif, ou service de l'utilisateur), s'il y en a un. */
export function activeTvService(tv: TvSettings): TvService | null {
  return tv.services.find((s) => s.id === tv.active && s.inactive !== true) ?? null;
}

const isWebUrl = (s: string): boolean => /^https?:\/\//i.test(s);

/** Absolu sous Windows ou sous un système de type Unix (un chemin saisi peut venir d'une autre machine). */
const isAbsolute = (p: string, platform: NodeJS.Platform): boolean => (platform === 'win32' ? path.win32 : path.posix).isAbsolute(p);

export function tvLocations(tv: TvSettings, platform: NodeJS.Platform = process.platform): KeyedLocation[] {
  const svc = activeTvService(tv);
  const where = String(svc?.url ?? '').trim();
  if (!svc || !where) return [];
  const portal = svc.kind === 'web';
  // Un portail s'ouvre dans la vue web : en ligne seulement, en `https:`.
  const at = portal
    ? /^https:\/\//i.test(where)
      ? { url: where }
      : null
    : isWebUrl(where)
      ? { url: where }
      : isAbsolute(where, platform)
        ? { path: where }
        : null;
  if (!at) return [];
  const location = { location: where, ...at, network: false, kinds: ['tv' as const], tv: { id: svc.id, name: String(svc.name || svc.id), portal } };
  return [{ key: tvLocationKey(svc.id), location }];
}
