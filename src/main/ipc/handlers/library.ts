/** Bibliothèque et fichiers : analyse des sources, sous-titres, fichiers ouverts, emplacements, boîtes de dialogue. */
import fsp from 'node:fs/promises';
import * as http from '../../net/http.ts';
import { resolveLocation } from '../../library/location.ts';
import type { MainContext } from '../context.ts';
import type { IpcImplementations } from '../register.ts';
import { t } from '../../i18n/current.ts';

/**
 * Une adresse de la bibliothèque répond-elle ? Un stockage WebDAV (P6-12a) est interrogé par `PROPFIND` (profondeur 0) ;
 * avec les identifiants de l'emplacement s'il en a, sans suivre de redirection (ils n'iraient nulle part ailleurs).
 */
async function checkAddress(ctx: MainContext, url: string): Promise<{ ok: boolean; error?: string | null }> {
  const webdav = ctx.config.get().library.sources.some((s) => s.location === url && s.protocol === 'webdav');
  const auth = ctx.credentials.authorization(url);
  const headers: Record<string, string> = { ...(webdav ? { depth: '0' } : {}), ...(auth ? { authorization: auth } : {}) };
  try {
    const res = await http.request(url, {
      timeout: 10000,
      headers,
      ...(webdav ? { method: 'PROPFIND' } : {}),
      ...(auth ? { redirect: 'manual' as const } : {}),
    });
    await res.body?.cancel().catch(() => {});
    if (res.status === 401) return { ok: false, error: t(auth ? 'library.errors.credentialsRefused' : 'library.errors.credentialsNeeded') };
    const ok = res.ok || (!!auth && res.status >= 300 && res.status < 400);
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
    pickFolder: (...args) => ctx.pickFolder(...args),
    pickFile: (...args) => ctx.pickFile(...args),
  } satisfies Partial<IpcImplementations>;
}
