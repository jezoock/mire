/**
 * Repli des éléments bloqués (comme Adblock Plus) : un cadre, une image, une vidéo ou un objet dont la requête est
 * annulée par une extension des vues web ne laisse pas de case vide dans la page. Le cœur insère lui-même, depuis le
 * processus principal, le CSS qui les cache (sélecteurs d'après l'adresse annulée), dans la vue web de la requête
 * seulement. Rien de propre à une extension : seule l'annulation compte.
 */
import type { RequestDetails, RequestResponse } from '@mire/plugin-sdk';

/** Types de requête dont l'élément est replié. */
export const COLLAPSE_TYPES: ReadonlySet<string> = new Set(['subFrame', 'sub_frame', 'image', 'media', 'object']);
/** Adresses repliées par envoi, et délai de regroupement. */
const MAX_URLS = 80;
const MAX_URL = 2048;
const DELAY_MS = 300;

/** Page d'une vue web (sous-ensemble de `WebContents`). */
export interface CollapsePage {
  isDestroyed(): boolean;
  insertCSS(css: string, options?: { cssOrigin?: 'user' | 'author' }): Promise<unknown>;
}

const quote = (u: string) =>
  `"${u
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/[\n\r\f]/g, ' ')}"`;

/** CSS qui cache les éléments chargeant ces adresses. */
export function collapseCss(urls: readonly string[]): string {
  if (!urls.length) return '';
  const selectors = urls.flatMap((u) => {
    const q = quote(u);
    return [`iframe[src=${q}]`, `img[src=${q}]`, `embed[src=${q}]`, `object[data=${q}]`, `video[src=${q}]`];
  });
  return `${selectors.join(',')}{display:none!important}`;
}

/** `page(id)` : la vue web de Mire de cet identifiant (jamais la fenêtre principale), sinon `null`. */
export function createCollapse(page: (webContentsId: number) => CollapsePage | null, delayMs = DELAY_MS) {
  const pending = new Map<number, Set<string>>();

  function flush(id: number) {
    const urls = [...(pending.get(id) ?? [])].slice(0, MAX_URLS);
    pending.delete(id);
    const wc = page(id);
    if (!wc || wc.isDestroyed() || !urls.length) return;
    wc.insertCSS(collapseCss(urls), { cssOrigin: 'user' }).catch(() => {});
  }

  /** Requête signalée par l'hôte des extensions : repliée si elle est annulée et d'un type replié. */
  return function onBlocked(details: RequestDetails, response: RequestResponse): void {
    const id = details.webContentsId;
    if (!response.cancel || typeof id !== 'number' || !COLLAPSE_TYPES.has(details.resourceType ?? '')) return;
    if (typeof details.url !== 'string' || !/^https?:/i.test(details.url) || details.url.length > MAX_URL) return;
    if (!pending.has(id)) {
      pending.set(id, new Set());
      const timer = setTimeout(() => flush(id), delayMs);
      timer.unref?.();
    }
    pending.get(id)!.add(details.url);
  };
}
