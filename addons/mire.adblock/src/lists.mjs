/**
 * Listes de filtres du bloqueur : téléchargées par le contexte du plugin (`ctx.http`, hôtes déclarés dans le
 * manifeste), compilées en un moteur, et ce moteur gardé en cache dans le stockage du plugin (`ctx.storage`).
 *
 * Listes : celles d'Adblock Plus (EasyList, EasyPrivacy, Liste FR) et celles d'uBlock Origin, dont les règles contre
 * les fenêtres surgissantes et les redirections publicitaires, plus les listes ajoutées par l'utilisateur (réglage
 * `customLists`) quand leur hôte est l'un de ceux du manifeste. Une liste indisponible n'empêche pas les autres.
 *
 * Cache : le moteur compilé (5 Mo environ) est compressé (gzip), écrit en base 64 par morceaux (un message du
 * contexte fait 1 Mio au plus, le stockage 8 Mio en tout) ; trop gros, il n'est pas gardé et sera reconstruit au
 * lancement suivant. Un cache d'une autre version du plugin ou du moteur est ignoré.
 */
import { Buffer } from 'node:buffer';
import { gunzipSync, gzipSync } from 'node:zlib';
import { ENGINE_VERSION, FiltersEngine, adsAndTrackingLists } from '@ghostery/adblocker';

/** Liste FR : la liste qu'Adblock Plus ajoute à EasyList pour les sites français. */
export const EXTRA_LISTS = ['https://easylist-downloads.adblockplus.org/liste_fr.txt'];
/** Ressources d'uBlock Origin (scripts correcteurs, ressources neutres des redirections). */
export const RESOURCES_URL = 'https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets/ublock-origin/resources.json';
/** Hôtes permis pour une liste (les mêmes que `permissions.hosts` du manifeste). */
export const LIST_HOSTS = [
  'raw.githubusercontent.com',
  'easylist-downloads.adblockplus.org',
  'easylist.to',
  'secure.fanboy.co.nz',
  'filters.adtidy.org',
  'ublockorigin.github.io',
  'pgl.yoyo.org',
];
/** Les listes sont rafraîchies tous les quatre jours. */
export const REFRESH_MS = 4 * 24 * 3600 * 1000;
/** Morceaux du cache (caractères en base 64) et taille maximale du cache. */
export const CHUNK = 900 * 1024;
export const CACHE_MAX = 7 * 1024 * 1024;

const PARSE_OPTIONS = { loadNetworkFilters: true, loadCosmeticFilters: true, enableCompression: true };

/** Une liste ajoutée par l'utilisateur est-elle sur un hôte permis ? */
export function listAllowed(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && LIST_HOSTS.includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function createLists(ctx, now = Date.now) {
  const cacheKey = `${ctx.version}/${ENGINE_VERSION}`;
  let info = { updated: 0, loaded: [], failed: [] };

  /** Adresses des listes : celles d'office, puis celles de l'utilisateur sur un hôte permis. */
  function urls() {
    const custom = [...new Set((ctx.settings.get('customLists') ?? []).filter((u) => typeof u === 'string' && u.trim()).map((u) => u.trim()))];
    for (const u of custom.filter((x) => !listAllowed(x))) ctx.log.warn(`Liste ignorée (hôte non permis) : ${u}`);
    return [...adsAndTrackingLists, ...EXTRA_LISTS, ...custom.filter(listAllowed)];
  }

  /** Télécharge et compile les listes ; lève une erreur si aucune n'a pu être lue. */
  async function build() {
    const list = urls();
    const results = await Promise.allSettled(list.map((u) => ctx.http.getText(u, { timeout: 30000 })));
    const texts = [];
    const loaded = [];
    const failed = [];
    results.forEach((r, i) => {
      if (r.status === 'fulfilled' && typeof r.value === 'string') {
        texts.push(r.value);
        loaded.push(list[i]);
      } else failed.push(list[i]);
    });
    if (!texts.length) throw new Error('No filter list could be downloaded.');
    const engine = FiltersEngine.parse(texts.join('\n'), PARSE_OPTIONS);
    try {
      const resources = await ctx.http.getText(RESOURCES_URL, { timeout: 30000 });
      if (resources) engine.updateResources(resources, String(resources.length));
    } catch {
      // Sans les scripts correcteurs d'uBlock.
    }
    info = { updated: now(), loaded, failed };
    if (failed.length) ctx.log.warn(`Listes indisponibles : ${failed.join(', ')}`);
    await save(engine).catch((err) => ctx.log.warn(`Cache du moteur non écrit : ${err?.message ?? err}`));
    return engine;
  }

  async function save(engine) {
    const data = gzipSync(engine.serialize()).toString('base64');
    const old = await ctx.storage.get('cache');
    const chunks = data.length > CACHE_MAX ? 0 : Math.ceil(data.length / CHUNK);
    for (let i = 0; i < chunks; i++) await ctx.storage.set(`cache/${i}`, data.slice(i * CHUNK, (i + 1) * CHUNK));
    for (let i = chunks; i < (old?.chunks ?? 0); i++) await ctx.storage.delete(`cache/${i}`);
    await ctx.storage.set('cache', { key: cacheKey, chunks, ...info });
    if (!chunks) ctx.log.warn('Moteur trop gros pour le cache : il sera reconstruit au prochain lancement.');
  }

  /** Moteur en cache (`null` : absent, illisible ou d'une autre version), et s'il est à rafraîchir. */
  async function load() {
    try {
      const meta = await ctx.storage.get('cache');
      if (!meta || meta.key !== cacheKey || !meta.chunks) return { engine: null, stale: true };
      const parts = [];
      for (let i = 0; i < meta.chunks; i++) parts.push(await ctx.storage.get(`cache/${i}`));
      if (!parts.every((p) => typeof p === 'string')) return { engine: null, stale: true };
      const engine = FiltersEngine.deserialize(new Uint8Array(gunzipSync(Buffer.from(parts.join(''), 'base64'))));
      info = { updated: meta.updated ?? 0, loaded: meta.loaded ?? [], failed: meta.failed ?? [] };
      return { engine, stale: now() - info.updated > REFRESH_MS };
    } catch (err) {
      ctx.log.warn(`Cache du moteur illisible : ${err?.message ?? err}`);
      return { engine: null, stale: true };
    }
  }

  return { build, load, urls, info: () => info };
}
