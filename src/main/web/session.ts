/**
 * Session des vues web (`persist:web`) : permissions accordées aux pages, téléchargements et liens magnet, extensions
 * (bloqueur, extensions des plugins) et script d'avant-page. Les objets Electron sont injectés.
 */
import type { CosmeticPage } from '@mire/plugin-sdk';
import { setupCosmetics } from './cosmetics.ts';
import type { WebSession } from './extensions.ts';
import type { PermissionDetails, PermissionPage, SitePermissions } from './site-permissions.ts';

export const WEB_PARTITION = 'persist:web';

/**
 * Canal synchrone par lequel web-preload.js demande ce qu'il doit faire dans la page qui se charge : le script
 * d'avant-page, et s'il relève la page pour le masquage (`{ script, cosmetics }`).
 */
export const BEFORE_PAGE_CHANNEL = 'mire:before-page';

// Permissions accordées à toutes les pages. Souris, clavier et micro sont accordés site par site
// (site-permissions.ts, P7-11) ; tout le reste est refusé. L'accès au stockage est accordé, comme dans Chrome,
// aux cadres de vérification qui le demandent.
export const WEB_PERMISSIONS: readonly string[] = [
  'fullscreen',
  'clipboard-sanitized-write',
  'mediaKeySystem',
  'protected-media-identifier',
  'storage-access',
  'top-level-storage-access',
];

export const isPermissionAllowed = (permission: string) => WEB_PERMISSIONS.includes(permission);

export type Sender = { getURL(): string; isDestroyed(): boolean; session?: unknown };

export interface WebSessionDeps {
  session: WebSession & {
    on(event: 'will-download', listener: (event: unknown, item: unknown, wc: any) => void): unknown;
    setPermissionRequestHandler(handler: (wc: any, permission: string, callback: (ok: boolean) => void, details?: any) => void): void;
    setPermissionCheckHandler(handler: (wc: PermissionPage | null, permission: string, requestingOrigin: string, details: PermissionDetails) => boolean): void;
    registerPreloadScript(script: { type: 'frame'; filePath: string }): unknown;
    storagePath?: string | null;
  };
  ipcMain: { on(channel: string, listener: (event: any, ...args: any[]) => void): unknown };
  preloadPath: string;
  onDownload: (event: unknown, item: unknown, wc: unknown) => void;
  /** Lien magnet : pris par le gestionnaire de téléchargements (true) ou non. */
  takeMagnet: (url: string, wc: unknown) => boolean;
  /** Souris, clavier et micro, site par site (P7-11). */
  permissions: Pick<SitePermissions, 'handles' | 'request' | 'check'>;
  /** Extensions des vues web (src/main/web/extensions.ts). */
  extensions: {
    attach(session: WebSession): void;
    beforePageScript(url: string, topUrl?: string): string;
    wantsCosmetics(): boolean;
    cosmetics(page: CosmeticPage): Promise<string>;
  };
}

/**
 * Cette page est-elle une vue web (de la session `ses`) ? Le canal d'avant-page est commun à tout le processus
 * principal : la fenêtre de Mire, qui n'a pas ce preload, ne doit rien recevoir ; une extension d'un plugin ne voit
 * que l'adresse des vues web (plugin-extensions.ts).
 */
export function isWebView(sender: Sender | null | undefined, ses: { storagePath?: string | null }): sender is Sender {
  if (!sender || sender.isDestroyed()) return false;
  const s = sender.session as { storagePath?: string | null } | undefined;
  if (!s) return false;
  return s === ses || (!!ses.storagePath && s.storagePath === ses.storagePath);
}

export function setupWebSession(deps: WebSessionDeps) {
  const ses = deps.session;
  // Pas de setUserAgent ici : l'identité vient de app.userAgentFallback, la même pour tous les cadres.
  ses.on('will-download', deps.onDownload);
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    if (permission === 'openExternal' && deps.takeMagnet(details?.externalURL || '', wc)) {
      callback(false);
      return;
    }
    if (deps.permissions.handles(permission)) deps.permissions.request(wc, permission, details ?? {}, callback);
    else callback(isPermissionAllowed(permission));
  });
  // Sans ce gestionnaire, Electron répond oui à toute vérification : la page croirait le micro accordé et lirait le nom
  // des micros et des caméras. Les autres vérifications gardent la réponse d'Electron ; leur demande est refusée plus haut.
  ses.setPermissionCheckHandler((wc, permission, origin, details) =>
    deps.permissions.handles(permission) ? deps.permissions.check(wc, permission, details.requestingUrl || origin, details.mediaType) : true,
  );

  // Script exécuté au tout début de chaque page (web-preload.js), avant le code du site.
  ses.registerPreloadScript({ type: 'frame', filePath: deps.preloadPath });
  // Extensions : un seul écouteur par événement réseau, qui les appelle dans l'ordre.
  deps.extensions.attach(ses);
  deps.ipcMain.on(BEFORE_PAGE_CHANNEL, (event, url) => {
    const sender = event.sender as Sender | undefined;
    if (!isWebView(sender, ses)) {
      event.returnValue = { script: '', cosmetics: false };
      return;
    }
    const href = String(url || '');
    event.returnValue = { script: deps.extensions.beforePageScript(href, sender!.getURL() || href), cosmetics: deps.extensions.wantsCosmetics() };
  });
  // Masquage d'après la page : relevés des pages, CSS des extensions inséré dans le cadre qui l'a demandé.
  setupCosmetics({ ipcMain: deps.ipcMain, session: ses, cosmetics: (page) => deps.extensions.cosmetics(page) });
}
