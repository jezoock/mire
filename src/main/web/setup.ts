/**
 * Assemblage des vues web intégrées pour la racine de composition : Widevine, gestionnaire des vues, puis, au
 * démarrage, les extensions des plugins (bloqueur de publicités, connexion Google…) branchées sur la session
 * `persist:web`. Le premier site ouvert attend Widevine, puis le démarrage des plugins (pour ne pas laisser passer de
 * publicités avant que le bloqueur soit branché).
 */
import type { ConfigService } from '../config/service.ts';
import { createCollapse, type CollapsePage } from './collapse.ts';
import { createDrm, type Components } from './drm.ts';
import { createWebExtensions, type WebExtension, type WebExtensions } from './extensions.ts';
import { createWebManager } from './manager.ts';
import { createPluginExtensions, type PluginExtensionEntry } from './plugin-extensions.ts';
import { isWebView, setupWebSession, type Sender, type WebSessionDeps } from './session.ts';
import { createSitePermissions, type MicrophoneChoices, type PermissionSite } from './site-permissions.ts';
import type { WebManagerDeps } from './types.ts';

export interface WebLayerDeps extends Pick<
  WebManagerDeps,
  'window' | 'createView' | 'defaultRomSites' | 'guessSystem' | 'downloads' | 'openInBrowser' | 'toUi'
> {
  config: Pick<ConfigService, 'get' | 'update' | 'replace'>;
  /** API `components` de castLabs Electron (absente d'Electron standard). */
  components?: Components | null;
  /** Session des vues web (`session.fromPartition(WEB_PARTITION)`). */
  session: () => WebSessionDeps['session'];
  ipcMain: WebSessionDeps['ipcMain'];
  preloadPath: string;
  /** Extensions des plugins : identité d'origine du moteur, et webContents d'après son identifiant (`webContents.fromId`). */
  pluginExtensions: { nativeUserAgent: string; contentsFromId: (id: number) => Sender | null | undefined };
  /** Permissions des sites (P7-11) : services des plugins actifs, et réponses de l'utilisateur pour le micro. */
  sites: { list: () => readonly PermissionSite[]; microphone: MicrophoneChoices };
  /** Délais d'attente de Widevine et du démarrage des plugins avant le premier site (tests). */
  drmTimeoutMs?: number;
  extensionsTimeoutMs?: number;
}

export function createWebLayer(deps: WebLayerDeps) {
  const drm = createDrm({
    components: deps.components,
    timeoutMs: deps.drmTimeoutMs,
    onError: (err) => console.error('Widevine :', (err as Error)?.message || err),
  });
  let extensions: WebExtensions | null = null;
  let pluginsStarted: () => void = () => {};
  const pluginsReady = new Promise<void>((resolve) => {
    pluginsStarted = resolve;
  });
  let extensionsReady: Promise<unknown> = Promise.resolve();

  const { window, createView, config, defaultRomSites, guessSystem, downloads, openInBrowser, toUi } = deps;
  const permissions = createSitePermissions({
    sites: deps.sites.list,
    choices: deps.sites.microphone,
    front: (page) => web.isFront(page),
    ask: (question) => toUi('web-microphone', question),
  });
  const web = createWebManager({
    ...{ window, createView, config, defaultRomSites, guessSystem, downloads, openInBrowser, toUi },
    extensions: () => extensions,
    permissions,
    whenReady: async () => {
      await drm.whenReady();
      await extensionsReady;
    },
  });

  // Repli des éléments annulés : seulement dans une vue web de Mire.
  const collapse = createCollapse((id) => {
    const wc = deps.pluginExtensions.contentsFromId(id) as (Sender & CollapsePage) | null | undefined;
    return isWebView(wc, deps.session()) ? wc : null;
  });

  // Extensions des plugins arrivées avant `start()`.
  const pending: WebExtension[] = [];
  // Une extension d'un plugin ne voit que l'adresse des vues web de Mire (jamais la fenêtre de Mire).
  const fromPlugins = createPluginExtensions({
    nativeUserAgent: deps.pluginExtensions.nativeUserAgent,
    pageUrl(id) {
      const wc = deps.pluginExtensions.contentsFromId(id);
      return isWebView(wc, deps.session()) ? wc.getURL() : '';
    },
  });

  /** Branche les extensions sur la session, lance Widevine. */
  function start() {
    // Une requête annulée ou redirigée par une extension : le compteur de la page est remis à jour, l'élément annulé
    // replié.
    extensions = createWebExtensions(pending, {
      onBlocked: (details, response) => {
        if (typeof details.webContentsId === 'number') web.onBlockedCount(details.webContentsId);
        collapse(details, response);
      },
    });
    setupWebSession({
      session: deps.session(),
      ipcMain: deps.ipcMain,
      preloadPath: deps.preloadPath,
      onDownload: web.onDownload,
      takeMagnet: web.takeMagnet,
      permissions,
      extensions,
    });
    drm.start();
    // Le premier site ouvert attend que les plugins aient démarré et branché leurs extensions (dix secondes au plus).
    extensionsReady = Promise.race([
      pluginsReady,
      new Promise((resolve) => {
        setTimeout(resolve, deps.extensionsTimeoutMs ?? 10000).unref?.();
      }),
    ]);
  }

  return {
    web,
    drm,
    /**
     * Extensions des vues web des plugins actifs (`plugins.local('webExtensions')`) : à rappeler à chaque changement
     * des plugins (P5-17). Rend le nombre d'extensions nouvelles.
     */
    syncPluginExtensions(list: readonly PluginExtensionEntry[]): number {
      const added = fromPlugins.sync(list);
      if (extensions) return extensions.add(added);
      pending.push(...added);
      return added.length;
    },
    /** Réponse ou réglage de l'utilisateur pour le micro d'un site (P7-11) ; `null` : ce site ne le demande pas. */
    setMicrophone(origin: unknown, on: unknown): { on: boolean } | null {
      const r = permissions.setMicrophone(origin, on);
      if (r) web.permissionsChanged();
      return r;
    },
    /** Les services des plugins ont changé : ceux qui n'y sont plus perdent leurs permissions aussitôt. */
    sitesChanged() {
      permissions.sitesChanged();
      web.permissionsChanged();
    },
    /** Plugins démarrés (avec ou sans erreur) : le premier site n'attend plus leurs extensions. */
    pluginsStarted: () => pluginsStarted(),
    start,
  };
}

export type WebLayer = ReturnType<typeof createWebLayer>;
