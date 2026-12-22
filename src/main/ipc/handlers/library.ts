/** Bibliothèque et fichiers : analyse des sources, sous-titres, fichiers ouverts, emplacements, boîtes de dialogue. */
import fsp from 'node:fs/promises';
import * as http from '../../net/http.ts';
import { resolveLocation } from '../../library/location.ts';
import type { MainContext } from '../context.ts';
import type { IpcImplementations } from '../register.ts';
import { t } from '../../i18n/current.ts';
import { TOKEN_PROTOCOLS, type LocationProtocol } from '@mire/shared';

/**
 * Requête qui vérifie une adresse selon son genre (P6-12a, P6-09a) : un stockage WebDAV est interrogé par `PROPFIND`
 * (profondeur 0) ; un serveur Jellyfin ou Emby, ou Plex, par une adresse de son API qui demande le jeton (ses infos,
 * ses bibliothèques), pour dire tout de suite s'il est refusé ; les autres par `GET` de l'adresse elle-même.
 */
function probe(url: string, protocol: LocationProtocol | undefined): { url: string; method?: string; headers?: Record<string, string> } {
  const under = (p: string) => new URL(p, url.endsWith('/') ? url : `${url}/`).href;
  if (protocol === 'webdav') return { url, method: 'PROPFIND', headers: { depth: '0' } };
  if (protocol === 'jellyfin') return { url: under('System/Info') };
  if (protocol === 'plex') return { url: under('library/sections') };
  return { url };
}

/**
 * Une adresse de la bibliothèque répond-elle ? Avec les identifiants ou le jeton de l'emplacement s'il en a, sans suivre
 * de redirection (ils n'iraient nulle part ailleurs).
 */
async function checkAddress(ctx: MainContext, url: string): Promise<{ ok: boolean; error?: string | null }> {
  const protocol = ctx.config.get().library.sources.find((s) => s.location === url && s.protocol)?.protocol;
  const p = probe(url, protocol);
  const found = ctx.credentials.header(p.url);
  const own = found?.methods.includes(p.method ?? 'GET') ? found : null;
  const token = protocol === 'jellyfin' || protocol === 'plex';
  try {
    const res = await http.request(p.url, {
      timeout: 10000,
      headers: { ...p.headers, ...(own ? { [own.name]: own.value } : {}) },
      ...(p.method ? { method: p.method } : {}),
      ...(own ? { redirect: 'manual' as const } : {}),
    });
    await res.body?.cancel().catch(() => {});
    if (res.status === 401) {
      const why = token ? (own ? 'tokenRefused' : 'tokenNeeded') : own ? 'credentialsRefused' : 'credentialsNeeded';
      return { ok: false, error: t(`library.errors.${why}`) };
    }
    const ok = res.ok || (!!own && res.status >= 300 && res.status < 400);
    return { ok, error: ok ? null : t('library.errors.serverStatus', { status: String(res.status) }) };
  } catch {
    return { ok: false, error: t('library.errors.addressUnreachable') };
  }
}

export function libraryHandlers(ctx: MainContext) {
  return {
    scanLibrary: (...args) => ctx.scanLibrary(...args),
    subtitles: (...args) => ctx.findSubtitles(...args),
    openMediaDialog: (...args) => ctx.openMediaDialog(...args),
    fromPaths: async (paths) => (await Promise.all((paths || []).map(ctx.itemFromPath))).filter(Boolean),
    takePendingFiles: async () => {
      const items = (await Promise.all(ctx.pendingFiles.map(ctx.itemFromPath))).filter(Boolean);
      ctx.pendingFiles = [];
      return items;
    },
    checkLocation: async (loc) => {
      const r = resolveLocation(loc);
      if (r.type === 'url') return checkAddress(ctx, r.url);
      try {
        await fsp.access(r.path as string);
        return { ok: true };
      } catch {
        return { ok: false, error: ctx.locationError(loc, r) };
      }
    },
    librarySetCredentials: (location, user, password) => {
      if (typeof location !== 'string' || typeof user !== 'string' || typeof password !== 'string')
        return { ok: false, error: t('library.credentials.errors.invalid') };
      const why = ctx.credentials.set(location.trim(), user, password);
      return why ? { ok: false, error: t(`library.credentials.errors.${why}`) } : { ok: true };
    },
    librarySetToken: (location, protocol, token) => {
      if (typeof location !== 'string' || typeof token !== 'string' || !TOKEN_PROTOCOLS.includes(protocol))
        return { ok: false, error: t('library.credentials.errors.invalidToken') };
      const why = ctx.credentials.setToken(location.trim(), protocol, token.trim());
      return why ? { ok: false, error: t(`library.credentials.errors.${why}`) } : { ok: true };
    },
    pickFolder: (...args) => ctx.pickFolder(...args),
    pickFile: (...args) => ctx.pickFile(...args),
  } satisfies Partial<IpcImplementations>;
}
