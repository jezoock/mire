/** Sites de streaming. */
import { slug } from '@mire/shared';
import type { WebSite } from '@mire/shared';
import { isObjectLike } from './common.ts';

export function normalizeWeb(list: unknown[]): WebSite[] {
  return list
    .filter((w) => isObjectLike(w) && w.url)
    .map((w: any, i) =>
      withGamepad({
        ...w,
        id: String(w.id || slug(w.name) || `site-${i}`),
        mode: w.mode === 'browser' ? 'browser' : 'integrated',
        search: typeof w.search === 'string' ? w.search : '',
      }),
    );
}

/** Manette transmise au site (P6-06a) : des oui ou non seulement ; une autre valeur est oubliée. */
function withGamepad(w: WebSite): WebSite {
  if (w.gamepadWanted !== true) delete w.gamepadWanted;
  if (typeof w.gamepadToSite !== 'boolean') delete w.gamepadToSite;
  return w;
}
