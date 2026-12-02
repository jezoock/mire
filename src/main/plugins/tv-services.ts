/**
 * Services de télévision des packs de box (contribution de données `packs`, `kind: "tvService"`, P5-06). Un pack décrit
 * le service d'une box ; un plugin de code le lit (liste de chaînes M3U, portail web), dont le pack dépend (D-19).
 * Fichier du pack (un service par fichier ; son identifiant est celui de la contribution) :
 *
 *   { "kind": "tvService", "name": "Freebox TV", "type": "playlist",
 *     "url": "http://mafreebox.freebox.fr/freeboxtv/playlist.m3u", "localNetwork": true }
 *
 * - `name` : nom affiché (texte brut, jamais interprété comme du HTML) ;
 * - `type` : `playlist` (liste de chaînes M3U) ou `web` (portail ouvert dans la vue web) ;
 * - `url` : adresse `https:` sans identifiants ; `http:` seulement pour une liste sur le réseau de la box, que le pack
 *   déclare (`localNetwork: true`). Un portail est toujours en `https:`.
 * Un pack mal formé ne donne aucun service.
 *
 * `syncTvServices` met les services de la configuration (`config.tv.services`) d'accord avec les packs actifs, comme
 * `syncWebApps` pour les sites (P5-05) : un service d'un pack est ajouté ou mis à jour (nom, type ; l'adresse aussi,
 * sauf si l'utilisateur l'a changée dans les Réglages) ; celui dont le pack est désactivé ou absent est marqué
 * `inactive` (il quitte la liste sans rien effacer). Un service sans pack est repris par le pack officiel de même
 * identifiant (continuité : service configuré avant l'extraction) ; sinon il reste à l'utilisateur. Sans service
 * choisi, le premier service ajouté par un pack devient le service choisi (il remplace la détection de la box).
 */
import type { Config, TvService } from '@mire/shared';
import { OFFICIAL_PREFIX } from '../../../packages/plugin-sdk/src/validate.ts';
import type { ContributionEntry } from './registry.ts';
import { checkHttpsUrl, checkText, MAX_URL_LENGTH } from './packs.ts';

const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** Service lu d'un pack `tvService`. */
export interface TvPackService {
  /** Identifiant du service (celui de la contribution). */
  id: string;
  plugin: string;
  name: string;
  kind: 'playlist' | 'web';
  url: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Adresse `http:` sans identifiants (liste sur le réseau de la box), ou `null`. */
function checkHttpUrl(v: unknown): string | null {
  // eslint-disable-next-line no-control-regex
  if (typeof v !== 'string' || !v || v.length > MAX_URL_LENGTH || /[\s\u0000-\u001f]/.test(v)) return null;
  try {
    const u = new URL(v);
    return u.protocol === 'http:' && u.hostname && !u.username && !u.password ? v : null;
  } catch {
    return null;
  }
}

/** Service d'un pack `tvService`, ou `null` s'il ne convient pas. */
export function readTvServicePack(entry: ContributionEntry): TvPackService | null {
  const d = entry.data;
  if (entry.kind !== 'packs' || !ID_RE.test(entry.id) || !isRecord(d) || d.kind !== 'tvService') return null;
  const name = checkText(d.name);
  if (!name || (d.type !== 'playlist' && d.type !== 'web')) return null;
  const local = d.type === 'playlist' && d.localNetwork === true;
  const url = checkHttpsUrl(d.url) ?? (local ? checkHttpUrl(d.url) : null);
  return url ? { id: entry.id, plugin: entry.pluginId, name, kind: d.type, url } : null;
}

/** Services des packs actifs ; à identifiant égal, le premier plugin activé l'emporte. */
export function tvServicesOf(entries: readonly ContributionEntry[]): TvPackService[] {
  const seen = new Set<string>();
  const out: TvPackService[] = [];
  for (const e of entries) {
    const s = readTvServicePack(e);
    if (!s || seen.has(s.id)) continue;
    seen.add(s.id);
    out.push(s);
  }
  return out;
}

/** Service de la configuration repris par un pack ; l'adresse changée par l'utilisateur reste la sienne. */
function serviceOfPack(pack: TvPackService, prev: TvService | undefined): TvService {
  // Adresse de l'utilisateur : différente de celle que le pack avait donnée (ou d'avant l'extraction, sans `packUrl`).
  const own = !!prev?.url && prev.url !== prev.packUrl;
  const out: TvService = {
    ...(prev ?? {}),
    id: pack.id,
    name: pack.name,
    kind: pack.kind,
    url: own ? prev.url : pack.url,
    plugin: pack.plugin,
    packUrl: pack.url,
  };
  delete out.inactive;
  return out;
}

/** Services de la configuration d'après les packs actifs (voir l'en-tête), et le service choisi. */
export function syncTvServices(tv: Config['tv'], packs: readonly TvPackService[]): Config['tv'] {
  const byId = new Map(packs.map((p) => [p.id, p]));
  const services: TvService[] = [];
  const used = new Set<string>();
  for (const svc of tv.services) {
    const pack = byId.get(svc.id);
    const owner = typeof svc.plugin === 'string' ? svc.plugin : null;
    const adopt = pack && (owner ? owner === pack.plugin : pack.plugin.startsWith(OFFICIAL_PREFIX));
    if (pack && adopt) {
      used.add(pack.id);
      services.push(serviceOfPack(pack, svc));
    } else if (owner) services.push({ ...svc, inactive: true });
    else services.push(svc);
  }
  const ids = new Set(tv.services.map((s) => s.id));
  const added = packs.filter((p) => !used.has(p.id) && !ids.has(p.id));
  services.push(...added.map((p) => serviceOfPack(p, undefined)));
  const usable = (id: string) => services.some((s) => s.id === id && s.inactive !== true);
  const active = tv.active && usable(tv.active) ? tv.active : (added[0]?.id ?? tv.active);
  return { ...tv, services, active };
}

/** Configuration d'après les packs actifs ; la même configuration si rien ne change (pas d'écriture inutile). */
export function withTvServices(config: Config, packs: readonly TvPackService[]): Config {
  const tv = syncTvServices(config.tv, packs);
  return JSON.stringify(tv) === JSON.stringify(config.tv) ? config : { ...config, tv };
}
