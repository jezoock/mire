/**
 * Protocole `mire-theme://<id du thème>/<chemin>` (P4-27, D-23) : sert, en lecture seule, les fichiers d'un thème avec
 * son propre code au cadre isolé qui l'affiche dans la fenêtre principale.
 *
 * - seulement `GET`, seulement les thèmes actifs qui ont une page d'entrée (thème inconnu ou désactivé : 404) ;
 * - fichiers sous le dossier du plugin seulement : chemin décodé refusé s'il contient `..`, `\` ou un octet nul ; tout
 *   lien symbolique est refusé (le chemin réel doit être exactement le chemin demandé) ;
 * - type MIME d'après l'extension, sur une liste fermée (autre extension : 403) ; taille bornée (`THEME_FILE_MAX`) ;
 * - chaque réponse porte la CSP du cadre (`themeFrameCsp`) : rien par défaut, scripts, styles, polices, images et
 *   médias du seul `mire-theme://<id>`, `connect-src` limité aux hôtes déclarés (https seulement) ;
 * - `/_core/…` est réservé au cœur (P4-27b) : images des éléments par jeton (`theme-images.ts`), jamais un fichier du
 *   thème.
 *
 * Installé seulement sur la session de la fenêtre principale (celle par défaut), jamais sur `persist:web`.
 */
import fs from 'node:fs';
import path from 'node:path';

export const THEME_SCHEME = 'mire-theme';

/**
 * Privilèges, enregistrés avant `ready` : origine standard (adresses relatives) et sûre ; `fetch` et CORS pour les
 * modules du thème, chargés depuis un cadre d'origine opaque. Ni `bypassCSP`, ni `stream`, ni service workers.
 */
export const THEME_SCHEME_PRIVILEGES = { scheme: THEME_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } };

/** Taille maximale d'un fichier servi (32 Mio). */
export const THEME_FILE_MAX = 32 * 1024 * 1024;

/** Types servis, liste fermée. */
export const THEME_MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

/** Thème avec code servi par le protocole. */
export interface CodeTheme {
  /** Identifiant du thème (contribution `themes`) : le nom d'hôte de ses adresses. */
  id: string;
  /** Plugin qui l'apporte. */
  plugin: string;
  /** Dossier réel du plugin (liens résolus). */
  root: string;
  /** Page d'entrée, relative au dossier du plugin. */
  entry: string;
  /** Hôtes Internet déclarés (`permissions.hosts`). */
  hosts: readonly string[];
}

const THEME_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
// Hôte exact ou `*.domaine` : rien qui puisse fermer une directive de la CSP.
const HOST_RE = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Adresse de la page d'entrée d'un thème. */
export function themeEntryUrl(theme: Pick<CodeTheme, 'id' | 'entry'>): string {
  return `${THEME_SCHEME}://${theme.id}/${theme.entry.split('/').map(encodeURIComponent).join('/')}`;
}

/** CSP du cadre d'un thème. Un hôte mal formé est écarté (il ne doit jamais pouvoir ouvrir une autre directive). */
export function themeFrameCsp(id: string, hosts: readonly string[]): string {
  const self = `${THEME_SCHEME}://${id}`;
  const connect = hosts.filter((h) => HOST_RE.test(h)).map((h) => `https://${h}`);
  return [
    "default-src 'none'",
    `script-src ${self}`,
    `style-src ${self}`,
    `font-src ${self}`,
    `img-src ${self}`,
    `media-src ${self}`,
    `connect-src ${connect.length ? connect.join(' ') : "'none'"}`,
    "object-src 'none'",
    "frame-src 'none'",
    "worker-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');
}

export type ThemeRequestResult = { ok: true; file: string; size: number; headers: Record<string, string> } | { ok: false; status: number };

/** Ressource du cœur (`/_core/<genre>/<jeton>`) pour un thème : le fichier vérifié, ou `null`. */
export type ThemeCoreLookup = (theme: string, kind: string, token: string) => { file: string; size: number; type: string } | null;

/** Préfixe des adresses réservées au cœur. */
export const THEME_CORE_PREFIX = '/_core/';

function headersFor(theme: CodeTheme, type: string): Record<string, string> {
  return {
    'content-type': type,
    'content-security-policy': themeFrameCsp(theme.id, theme.hosts),
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
    // Modules chargés depuis le cadre, d'origine opaque : des fichiers publics du thème, sans secret.
    'access-control-allow-origin': '*',
  };
}

/**
 * Fichier à servir pour une requête, ou le statut du refus. `lookup` : thème avec code actif, ou `null` ; `core` :
 * ressources du cœur (sans elle, `/_core/` répond 404).
 */
export function resolveThemeRequest(method: string, url: string, lookup: (id: string) => CodeTheme | null, core?: ThemeCoreLookup): ThemeRequestResult {
  if (method !== 'GET') return { ok: false, status: 405 };
  let u: URL;
  let rel: string;
  try {
    u = new URL(url);
    rel = decodeURIComponent(u.pathname);
  } catch {
    return { ok: false, status: 400 };
  }
  if (u.protocol !== `${THEME_SCHEME}:` || u.username || u.password || u.port) return { ok: false, status: 400 };
  if (rel.includes('\0') || rel.includes('\\') || rel.split('/').includes('..')) return { ok: false, status: 403 };
  const theme = THEME_ID_RE.test(u.hostname) ? lookup(u.hostname) : null;
  if (!theme) return { ok: false, status: 404 };
  if (rel.startsWith(THEME_CORE_PREFIX)) {
    const [kind = '', token = '', ...rest] = rel.slice(THEME_CORE_PREFIX.length).split('/');
    const found = !rest.length && core ? core(theme.id, kind, token) : null;
    return found ? { ok: true, file: found.file, size: found.size, headers: headersFor(theme, found.type) } : { ok: false, status: 404 };
  }
  const type = THEME_MIME[path.extname(rel).toLowerCase()];
  if (!type) return { ok: false, status: 403 };
  const wanted = path.join(theme.root, rel);
  let file: string;
  let size: number;
  try {
    file = fs.realpathSync(wanted);
    const stat = fs.statSync(file);
    if (!stat.isFile()) return { ok: false, status: 404 };
    size = stat.size;
  } catch {
    return { ok: false, status: 404 };
  }
  // Aucun lien : le chemin réel est le chemin demandé, sous le dossier du plugin.
  if (file !== wanted || !file.startsWith(theme.root + path.sep)) return { ok: false, status: 403 };
  if (size > THEME_FILE_MAX) return { ok: false, status: 413 };
  return { ok: true, file, size, headers: headersFor(theme, type) };
}

/** Gestionnaire pour `protocol.handle` de la session de la fenêtre principale. */
export function themeProtocolHandler(lookup: (id: string) => CodeTheme | null, core?: ThemeCoreLookup) {
  return async (req: { method: string; url: string }): Promise<Response> => {
    const r = resolveThemeRequest(req.method, req.url, lookup, core);
    if (!r.ok) return new Response(null, { status: r.status });
    const body = await fs.promises.readFile(r.file).catch(() => null);
    return body && body.length <= THEME_FILE_MAX ? new Response(body, { headers: r.headers }) : new Response(null, { status: 404 });
  };
}

/**
 * Navigation d'un cadre de la fenêtre principale (`will-frame-navigate`) : un cadre ne va que vers `mire-theme://` ;
 * déjà sur un thème, il reste sur le sien. Le cadre principal n'est pas concerné (il ne navigue jamais).
 */
export function frameNavigationAllowed(from: string, to: string): boolean {
  let target: URL;
  try {
    target = new URL(to);
  } catch {
    return false;
  }
  if (target.protocol !== `${THEME_SCHEME}:` || !THEME_ID_RE.test(target.hostname)) return false;
  let current: URL | null = null;
  try {
    current = from ? new URL(from) : null;
  } catch {
    return false;
  }
  if (!current || current.protocol !== `${THEME_SCHEME}:`) return true;
  return current.hostname === target.hostname;
}
