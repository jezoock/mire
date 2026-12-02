/**
 * Portail web du service de télévision choisi (`tv-web`) : un seul élément, ouvert comme un site, avec le tag `tv`.
 * Seconde partie de P5-06 à venir : il deviendra la source d'un plugin, comme les chaînes des listes M3U, que la
 * source du plugin `mire.tv.m3u` met au catalogue depuis P5-06 (`locations.ts`).
 *
 * `tv-m3u` est la source des chaînes du cœur d'avant P5-06 : ses éléments enregistrés quittent le catalogue.
 */
import type { Config, TvService } from '@mire/shared';
import { tvChannelKey } from '../catalog/keys.ts';
import type { ConfigFeed } from '../catalog/sync.ts';
import type { ElementInput, ElementSource } from '../catalog/types.ts';
import { activeTvService } from './locations.ts';

/** Tags de chaque source du cœur (`tv-m3u` : ancienne source, plus aucun élément). */
export const TV_SOURCE_TAGS = {
  'tv-m3u': ['tv'],
  'tv-web': ['tv'],
} as const;

/** Portail web d'un service de télévision. */
export function portalElement(svc: TvService): ElementInput {
  return {
    key: tvChannelKey(svc.id, { number: null, urls: [svc.url] }),
    name: String(svc.name || svc.id),
    // `site` : la vue web du portail (`tv:<service>`, entrée de `web/entries.ts`).
    open: { kind: 'site', url: svc.url, site: `tv:${svc.id}` },
    tags: [...TV_SOURCE_TAGS['tv-web']],
    infos: {},
    images: {},
  };
}

/** Portail web d'un service : un emplacement par service. */
export const tvWebSource: ElementSource<TvService> = {
  id: 'tv-web',
  tags: TV_SOURCE_TAGS['tv-web'],
  handles: (svc) => svc.kind === 'web' && !!svc.url,
  instance: (svc) => svc.id,
  scan: async (svc) => [portalElement(svc)],
};

/** Ce que la configuration donne au catalogue : le portail du service choisi s'il est web ; rien d'autre. */
export function tvConfigFeed(config: Config): ConfigFeed {
  const active = activeTvService(config.tv);
  const web = active && tvWebSource.handles(active) ? active : undefined;
  return {
    owns: (plugin) => Object.hasOwn(TV_SOURCE_TAGS, plugin),
    sets: web ? [{ source: { plugin: 'tv-web', instance: tvWebSource.instance(web) }, elements: [portalElement(web)] }] : [],
    keeps: () => false,
  };
}
