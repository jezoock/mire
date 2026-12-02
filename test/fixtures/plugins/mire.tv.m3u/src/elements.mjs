/**
 * Éléments des chaînes d'un service de télévision (reprise de `channelElements` du cœur de Mire,
 * `src/main/tv/element-sources.ts`, avant P5-06).
 *
 * Clés : celle que donnait le cœur, `tv:<service>|<numéro>`, ou sans numéro `tv:<service>|<adresse>` (la plus petite
 * adresse normalisée de ses flux) ; `src/main/catalog/keys.ts`, `tvChannelKey`. Mire la garde quand elle désigne la
 * chaîne rendue (favoris, historique et fiches retrouvés). Toutes les variantes sont rendues, avec un libellé (le
 * nom de la chaîne s'il n'y en a pas) : Mire ne garde que les variantes nommées, et calcule la clé sur leurs adresses.
 */
import { pickVariant } from './channels.mjs';

/** Flux que Mire accepte d'une chaîne : en ligne, ou du réseau de la box (lus par le lecteur externe). */
export const isStreamUrl = (s) => /^(https?|rtsp|rtp|udp):\/\/\S/i.test(String(s || ''));
const isWebUrl = (s) => /^https?:\/\//i.test(String(s || ''));

/** Adresse sous sa forme de clé (comme `normalizeUrl` du cœur) : forme canonique de `URL`, sans fragment. */
export function normalizeUrl(u) {
  try {
    const url = new URL(u);
    url.hash = '';
    return url.href;
  } catch {
    return u;
  }
}

const escapePart = (s) => s.replace(/%/g, '%25').replace(/\|/g, '%7C');

/** Clé d'une chaîne (`tvChannelKey` du cœur). */
export function channelKey(service, number, urls) {
  const s = escapePart(String(service).trim());
  if (number != null && Number.isFinite(number)) return `tv:${s}|${number}`;
  return `tv:${s}|${urls.map(normalizeUrl).sort()[0]}`;
}

/** Élément d'une chaîne, ou `null` si elle n'a aucun flux lisible. */
export function channelElement(service, ch) {
  const variants = ch.variants.filter((v) => isStreamUrl(v.url));
  const main = pickVariant(variants);
  if (!main) return null;
  return {
    key: channelKey(
      service,
      ch.number,
      variants.map((v) => v.url),
    ),
    name: ch.name,
    open: { kind: 'stream', url: main.url, variants: variants.map((v) => ({ label: v.label || ch.name, url: v.url })) },
    tags: ['tv'],
    // Numéro de la chaîne : tri de la page Télévision.
    infos: ch.number === null ? {} : { channel: ch.number },
    images: isWebUrl(ch.logo) ? { logo: ch.logo } : {},
  };
}

/** Éléments des chaînes ; deux chaînes de même clé n'en font qu'une (la première), `max` au plus. */
export function channelElements(service, channels, max) {
  const out = new Map();
  for (const ch of channels) {
    if (out.size >= max) break;
    const e = channelElement(service, ch);
    if (e && !out.has(e.key)) out.set(e.key, e);
  }
  return [...out.values()];
}
