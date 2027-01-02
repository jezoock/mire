/**
 * Permissions d'un plugin (architecture cible, « Sécurité ») : ce que son manifeste déclare, appliqué dans le
 * processus principal d'après le plugin auquel le port est attribué (ADR 0002). Rien n'est supposé : une permission
 * sensible (réseau local, programmes, vues web, suppression) n'est accordée qu'au niveau `privileged`, même si le
 * manifeste a échappé à la vérification.
 *
 * Hôtes : `api.exemple.org` désigne cet hôte seul ; `*.exemple.org` ses sous-domaines (`a.exemple.org`,
 * `b.a.exemple.org`), pas `exemple.org` lui-même, qu'il faut déclarer à part (règle confirmée de P3-01).
 */
import net from 'node:net';
import type { PermissionName, PluginLevel, PluginManifest } from '@mire/plugin-sdk';
import { PRIVILEGED_PERMISSIONS } from '../../../packages/plugin-sdk/src/manifest.ts';
import { HOST_RE } from '../../../packages/plugin-sdk/src/validate.ts';

/** Permissions effectives d'un plugin. */
export interface Granted {
  level: PluginLevel;
  hosts: readonly string[];
  folders: boolean;
  /** Fin des lectures (P7-07) : ce que le manifeste demande ; l'accord de l'utilisateur est vérifié en plus (`service.ts`). */
  playback: boolean;
  /** Copie d'un élément sur un hôte non déclaré (P7-08b) : le plugin peut faire demander l'accord, hôte par hôte. */
  downloadHosts: boolean;
  localNetwork: boolean;
  launch: boolean;
  webViews: boolean;
  deleteFiles: boolean;
}

const isSensitive = (name: PermissionName) => (PRIVILEGED_PERMISSIONS as readonly string[]).includes(name);

/** Ce qu'un plugin a vraiment : rien pour `data`, pas de permission sensible hors `privileged`. */
export function grantedPermissions(m: Pick<PluginManifest, 'level' | 'permissions'>): Granted {
  const p = (m.level === 'data' ? {} : (m.permissions ?? {})) as Record<string, unknown>;
  const flag = (name: PermissionName) => p[name] === true && (!isSensitive(name) || m.level === 'privileged');
  const hosts = Array.isArray(p.hosts) ? p.hosts.filter((h): h is string => typeof h === 'string').map((h) => h.toLowerCase()) : [];
  return {
    level: m.level,
    hosts: Object.freeze(hosts),
    folders: flag('folders'),
    playback: flag('playback'),
    downloadHosts: flag('downloadHosts'),
    localNetwork: flag('localNetwork'),
    launch: flag('launch'),
    webViews: flag('webViews'),
    deleteFiles: flag('deleteFiles'),
  };
}

/** Vrai si `hostname` est déclaré dans `hosts` (exact, ou sous-domaine d'une entrée `*.`). */
export function hostDeclared(hosts: readonly string[], hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  return hosts.some((d) => (d.startsWith('*.') ? h.endsWith(d.slice(1)) && h.length > d.length - 1 : h === d));
}

/** Nom d'hôte Internet qu'un accord peut porter (P7-08b) : un seul hôte, jamais un joker, une adresse IP ou un nom local. */
export const isConsentHost = (v: unknown): v is string => typeof v === 'string' && v.length <= 253 && !v.startsWith('*') && HOST_RE.test(v) && !isLocalHost(v);

/**
 * Hôte pour lequel l'accord de l'utilisateur peut être demandé (P7-08b), ou `null` : `https:` seulement, sans
 * identifiants dans l'adresse.
 */
export function consentHost(url: URL): string | null {
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  return isConsentHost(host) ? host : null;
}

const PRIVATE_V4 = [
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^0\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^(22[4-9]|2[3-5]\d)\./,
];

/** Vrai si l'hôte désigne la machine ou le réseau local : nom local, adresse privée, de bouclage ou de lien. */
export function isLocalHost(hostname: string): boolean {
  const h = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.lan') || h.endsWith('.home.arpa') || !h.includes('.')) {
    return !net.isIPv6(h) || isLocalV6(h);
  }
  if (net.isIPv4(h)) return PRIVATE_V4.some((r) => r.test(h));
  if (net.isIPv6(h)) return isLocalV6(h);
  return false;
}

function isLocalV6(h: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(h);
  if (mapped) return isLocalHost(mapped[1]);
  return h === '::1' || h === '::' || /^f[cd]/.test(h) || /^fe[89ab]/.test(h);
}

/**
 * Peut-on joindre cette adresse ? `null` si oui, sinon la raison (diagnostic technique, en anglais comme ceux du
 * canal). Seuls `http:` et `https:` ; une adresse IP ou un nom local demande `localNetwork` (code sensible) ; tout
 * autre hôte doit être déclaré.
 */
export function urlRefusal(g: Granted, url: URL): string | null {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return `Only http and https addresses are allowed (${url.protocol}).`;
  if (url.username || url.password) return 'Addresses with a user name or password are not allowed.';
  const host = url.hostname;
  if (isLocalHost(host)) return g.localNetwork ? null : `${host}: the local network needs the "localNetwork" permission (privileged plugins only).`;
  if (net.isIP(host.replace(/^\[|\]$/g, ''))) return `${host}: IP addresses are not allowed, declare a host name.`;
  return hostDeclared(g.hosts, host) ? null : `${host} is not declared in permissions.hosts.`;
}

/**
 * Adresse saisie par l'utilisateur, d'un transport permis : `https:`, ou `http:` vers le réseau local seulement (sur
 * Internet, tout passerait en clair) ; sans identifiants dedans.
 */
export function transportAllowed(url: URL): boolean {
  if (url.username || url.password) return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && isLocalHost(url.hostname);
}

/** Barre oblique ou contre-oblique encodée : un serveur pourrait la décoder et sortir du chemin accordé. */
const ENCODED_SEPARATOR = /%2f|%5c/i;

/** Adresse qu'un réglage `url` peut garder (P6-24b) : complète, d'un transport permis, et que `urlGranted` accordera. */
export function isGrantableUrl(text: string): boolean {
  if (!/^https?:\/\//i.test(text)) return false;
  try {
    const url = new URL(text);
    return transportAllowed(url) && urlGranted(url, [text]);
  } catch {
    return false;
  }
}

/**
 * Adresse accordée par la configuration (P5-12) : un serveur web ou une liste en ligne de la bibliothèque, saisis par
 * l'utilisateur et pris par ce plugin, ou l'adresse saisie dans l'un de ses réglages `url` (P6-24b). Accord étroit : même origine exacte (schéma, hôte, port, `http:` compris) que
 * l'une des adresses accordées, et chemin égal au sien ou en dessous (`/films` accorde `/films` et `/films/…`, pas
 * `/films-2`). Ni identifiants dans l'adresse, ni séparateur encodé. Le réseau local et les adresses IP sont permis
 * pour cette origine seule (l'utilisateur l'a saisie lui-même).
 */
export function urlGranted(url: URL, grants: readonly string[]): boolean {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  if (url.username || url.password || ENCODED_SEPARATOR.test(url.pathname)) return false;
  return grants.some((g) => {
    let base: URL;
    try {
      base = new URL(g);
    } catch {
      return false;
    }
    if (base.origin !== url.origin || base.username || base.password) return false;
    const p = base.pathname;
    return url.pathname === p || url.pathname.startsWith(p.endsWith('/') ? p : `${p}/`);
  });
}
