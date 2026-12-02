/** Télévision : les services de l'utilisateur et des packs de box (P5-06), le service choisi. */
import { newId, slug } from '@mire/shared';
import type { TvService, TvSettings } from '@mire/shared';
import { isObjectLike, listOf } from './common.ts';

/** `src` : section `tv` d'origine ; un service sans adresse est écarté, un identifiant en double garde le dernier. */
export function normalizeTv(src: unknown): TvSettings {
  const tv = isObjectLike(src) ? src : {};
  const byId = new Map<string, TvService>();
  for (const t of listOf(tv.services)) {
    if (!isObjectLike(t) || !t.url) continue;
    const id = String(t.id || slug(t.name) || newId());
    // `detect` : adresse de la détection de la box, retirée par P5-06.
    const { detect: _detect, ...rest } = { ...(byId.get(id) || {}), ...t } as TvService;
    byId.set(id, { ...rest, id, kind: t.kind === 'web' ? 'web' : 'playlist' } as TvService);
  }
  const out: TvSettings = { services: [...byId.values()], active: typeof tv.active === 'string' ? tv.active : '' };
  if (out.active && !out.services.some((t) => t.id === out.active)) out.active = '';
  return out;
}
