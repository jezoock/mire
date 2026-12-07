/**
 * Service de télévision : service choisi, chaînes du service choisi, flux d'une chaîne. Depuis P5-06, le cœur ne lit
 * plus aucune liste : le service choisi est proposé aux sources des plugins (`locations.ts`), dont les chaînes entrent
 * au catalogue ; le service les y relit (`tvChannels`) et donne au lecteur le flux d'une chaîne désignée par sa clé
 * (`tvWatch`). Rien n'y est propre à une box : les services viennent des packs de box (`plugins/tv-services.ts`).
 * Les dépendances sont injectées : le service ne connaît ni Electron ni la fenêtre.
 */
import type { Element, TvService } from '@mire/shared';
import { t } from '../i18n/current.ts';
import { activeTvService, tvLocationKey } from './locations.ts';
import type { Channel, ChannelsResult, ChannelStream, TvDeps } from './types.ts';

/** Chaîne de l'interface d'après son élément ; `null` pour un élément qui n'est pas un flux. */
function channelOf(e: Element): Channel | null {
  if (e.open.kind !== 'stream') return null;
  const number = typeof e.infos.channel === 'number' && Number.isFinite(e.infos.channel) ? e.infos.channel : null;
  return { number, name: e.name, logo: typeof e.images.logo === 'string' ? e.images.logo : '', key: e.key };
}

/** Ordre de la liste : numérotées d'abord, puis par nom. */
function byNumber(a: Channel, b: Channel): number {
  if (a.number != null && b.number != null) return a.number - b.number;
  if (a.number != null) return -1;
  if (b.number != null) return 1;
  return a.name.localeCompare(b.name);
}

export function createTv(deps: TvDeps) {
  const { catalog, readers } = deps;

  function active(): TvService | null {
    return activeTvService(deps.config.get().tv);
  }

  const nameOf = (svc: TvService) => String(svc.name || svc.id);

  /** Éléments de l'emplacement du service, tels que la source qui le lit les a mis au catalogue. */
  function elementsOf(key: string): Element[] {
    const ref = catalog.sources().find((r) => r.instance === key);
    return ref ? catalog.keysOf(ref).flatMap((k) => catalog.element(k) ?? []) : [];
  }

  /** Chaînes du service choisi : sa liste est relue par le plugin qui la lit, puis tirée du catalogue. */
  async function channels(): Promise<ChannelsResult> {
    const svc = active();
    if (!svc) return { ok: false, error: t('tv.errors.noService') };
    await readers.ready();
    const key = tvLocationKey(svc.id);
    if (!readers.claimed(key)) return { ok: false, error: t('tv.errors.noReader', { service: nameOf(svc) }) };
    // Portail du fournisseur : l'interface l'ouvre dans la vue intégrée (entrée `tv:<id>` de `web/entries.ts`).
    if (svc.kind === 'web') return { ok: true, web: { id: svc.id, url: svc.url, name: svc.name } };
    await readers.rescan([key]);
    const failure = readers.failure(key);
    if (failure !== null) return { ok: false, error: failure || t('tv.errors.playlistUnreachable', { service: nameOf(svc) }) };
    const list = elementsOf(key)
      .flatMap((e) => channelOf(e) ?? [])
      .sort(byNumber);
    return list.length ? { ok: true, channels: list } : { ok: false, error: t('tv.errors.noChannels') };
  }

  /**
   * Flux à regarder pour une chaîne du service choisi, désignée par sa clé d'élément : celui que la source du plugin a
   * choisi (`open.url`). L'interface ne donne que la clé : l'adresse vient du catalogue, jamais de l'interface.
   */
  async function watch(key: unknown): Promise<ChannelStream> {
    const svc = active();
    if (!svc) return { ok: false, error: t('tv.errors.noService') };
    const e = typeof key === 'string' ? catalog.element(key) : null;
    const ch = e && e.source.instance === tvLocationKey(svc.id) ? channelOf(e) : null;
    if (!e || !ch || e.open.kind !== 'stream') return { ok: false, error: t('tv.errors.channelGone') };
    return { ok: true, url: e.open.url, title: ch.number != null ? `${ch.number}. ${ch.name}` : ch.name };
  }

  return { active, channels, watch };
}

export type Tv = ReturnType<typeof createTv>;
