/**
 * Cadre d'un thème avec son propre code (P4-27a, D-23) : une `iframe` plein fenêtre, chargée depuis
 * `mire-theme://<id>/…`, sandboxée avec `allow-scripts` seul (origine opaque : ni `allow-same-origin`, ni fenêtres, ni
 * navigation du haut, ni formulaires). Le cadre ne reçoit ni le préchargement ni l'API de l'interface (`api/`) :
 * seulement un port.
 *
 * Poignée de main : seul un message `ready` venu du `contentWindow` de ce cadre crée un `MessageChannel` ; un port est
 * transféré à ce même `contentWindow` (l'origine du cadre est opaque : la cible `'*'` est inévitable, d'où la
 * vérification de la source), l'autre est servi par l'aiguilleur. Un nouveau `ready` (page du thème rechargée)
 * remplace la connexion précédente.
 */
import { THEME_HANDSHAKE_KEY } from '../../../../packages/plugin-sdk/src/theme-api.ts';
import { serveThemePort, type DispatcherDeps, type PortLike, type ThemeConnection } from './dispatcher.ts';

/** Attributs de sécurité du cadre, vérifiés par les tests. */
export const THEME_FRAME_SANDBOX = 'allow-scripts';
export const THEME_FRAME_ALLOW = 'gamepad; autoplay; fullscreen';

export interface ThemeFrameOptions {
  /** Adresse de la page d'entrée (`mire-theme://<id>/…`). */
  url: string;
  /** Élément qui reçoit le cadre. */
  host: HTMLElement;
  deps: DispatcherDeps;
  /** Libellé accessible du cadre. */
  label: string;
}

export interface ThemeFrame {
  readonly frame: HTMLIFrameElement;
  /** Connexion en cours (après la poignée de main), ou `null`. */
  connection(): ThemeConnection | null;
  destroy(): void;
}

export function mountThemeFrame({ url, host, deps, label }: ThemeFrameOptions): ThemeFrame {
  if (!url.startsWith('mire-theme://')) throw new Error('mire-theme:// attendu');
  const doc = host.ownerDocument;
  const win = doc.defaultView!;
  const frame = doc.createElement('iframe');
  frame.className = 'mire-theme-frame';
  frame.setAttribute('sandbox', THEME_FRAME_SANDBOX);
  frame.setAttribute('allow', THEME_FRAME_ALLOW);
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('title', label);
  frame.src = url;
  let current: ThemeConnection | null = null;

  const onMessage = (e: MessageEvent) => {
    // Seul le cadre de ce thème peut ouvrir l'échange ; tout autre message est ignoré.
    if (!frame.contentWindow || e.source !== frame.contentWindow) return;
    const data = e.data as Record<string, unknown> | null;
    if (typeof data !== 'object' || data === null || data[THEME_HANDSHAKE_KEY] !== 'ready') return;
    current?.close();
    const channel = new MessageChannel();
    current = serveThemePort(channel.port1 as unknown as PortLike, deps);
    frame.contentWindow.postMessage({ [THEME_HANDSHAKE_KEY]: 'port' }, '*', [channel.port2]);
  };
  win.addEventListener('message', onMessage);
  host.append(frame);

  return {
    frame,
    connection: () => current,
    destroy() {
      win.removeEventListener('message', onMessage);
      current?.close();
      current = null;
      frame.remove();
    },
  };
}
