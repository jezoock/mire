/**
 * Chaînes de télévision d'une liste M3U (contribution `sources`, id `tv-m3u`) : reprise du fournisseur « playlist » du
 * cœur de Mire (avant P5-06). Les packs de box (Freebox, Orange…) décrivent le service et dépendent de ce plugin.
 *
 * Contrat du cœur (`src/main/plugins/bridges.ts`, P5-06) : le service de télévision choisi est proposé comme emplacement
 * de type `tv` (`location.tv` : identifiant, nom, portail ou non), avec l'adresse de sa liste (`url`) ou son chemin
 * (`path`, liste de cet ordinateur). L'adresse acceptée est accordée au plugin tant qu'elle reste configurée (son
 * origine exacte et sous son chemin, réseau de la box compris) : le plugin ne déclare ni hôte ni réseau local. Une liste
 * de cet ordinateur est accordée de la même façon avec son dossier (permission `folders`).
 */
import { channelElements } from './elements.mjs';
import { groupChannels } from './channels.mjs';
import { parseM3U } from './parse.mjs';
import { translator } from './texts.mjs';

/** Nombre maximal de chaînes d'une analyse (borne du cœur). */
export const MAX_ITEMS = 150000;
/** Délai de lecture d'une liste en ligne (celui du cœur avant P5-06 était de 8 s ; une grande liste en demande plus). */
export const LIST_TIMEOUT = 30000;
/** Taille maximale d'une liste : 64 Mio (option `maxBytes` du contexte, P5-06), pour les grandes listes de chaînes. */
export const MAX_BYTES = 64 * 1024 * 1024;

const isWebUrl = (s) => /^https?:\/\//i.test(String(s || ''));

function isList(location) {
  if (!location || !Array.isArray(location.kinds) || !location.kinds.includes('tv')) return false;
  const tv = location.tv;
  if (!tv || typeof tv.id !== 'string' || !tv.id || tv.portal !== false) return false;
  return isWebUrl(location.url) || (typeof location.path === 'string' && location.path !== '' && location.network !== true);
}

export default function createSource(ctx) {
  const t = translator(ctx.locale);

  async function read(location) {
    const service = location.tv.name || location.tv.id;
    try {
      const text = isWebUrl(location.url)
        ? await ctx.http.getText(location.url, { timeout: LIST_TIMEOUT, maxBytes: MAX_BYTES })
        : await ctx.files.readText(location.path, { maxBytes: MAX_BYTES });
      if (typeof text !== 'string') throw new Error('absent');
      return text;
    } catch {
      throw new Error(t('unavailable', { service }));
    }
  }

  return {
    id: 'tv-m3u',
    tags: ['tv'],
    handles: (location) => isList(location),
    instance: (location) => location.url ?? location.path,
    async scan(location) {
      if (!isList(location)) return [];
      const elements = channelElements(location.tv.id, groupChannels(parseM3U(await read(location))), MAX_ITEMS);
      if (!elements.length) throw new Error(t('noChannels', { service: location.tv.name || location.tv.id }));
      return elements;
    },
  };
}
