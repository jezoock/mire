/**
 * Vues web intégrées (sites de streaming, sites de jeux, marque-pages, portails TV) : gestionnaire des vues,
 * entrées, session, extensions, identité, raccourcis, recherche mémorisée et Widevine.
 */
export { createWebManager, downloadContextOf, roundRect, windowOpenAction, WEB_PREFERENCES, type WebManager } from './manager.ts';
export {
  BUILTIN_RESOLVERS,
  brandColor,
  consoleName,
  consoleSites,
  createEntryRegistry,
  NEUTRAL_COLOR,
  romEntryFor,
  viewKindOf,
  type EntryRegistry,
  type WebViewKind,
} from './entries.ts';
export { BEFORE_PAGE_CHANNEL, isPermissionAllowed, isWebView, setupWebSession, WEB_PARTITION, WEB_PERMISSIONS, type WebSessionDeps } from './session.ts';
export {
  beforePageScriptOf,
  composeWebRequest,
  cosmeticsOf,
  createWebExtensions,
  WEB_REQUEST_EVENTS,
  type RequestDetails,
  type RequestResponse,
  type WebExtension,
  type WebExtensions,
  type WebRequestEvent,
  type WebRequestHandlers,
  type WebSession,
} from './extensions.ts';
export { createPluginExtensions, pluginRequestDetails, pluginResponse, type PluginExtensionEntry, type PluginExtensions } from './plugin-extensions.ts';
export { COSMETIC_LIMITS, COSMETICS_CHANNEL, cosmeticCss, cosmeticPage, createRateLimit, setupCosmetics, type CosmeticsDeps } from './cosmetics.ts';
export { chromeLikeUserAgent, nativeUserAgent } from './user-agent.ts';
export { padInputEvents, PAD_KEYS, shortcutAction, type ShortcutAction } from './shortcuts.ts';
export { searchTemplate, withSearchTemplate, type LearnResult } from './learn-search.ts';
export { createDrm, type Drm, type DrmStatus } from './drm.ts';
export {
  createMicrophoneChoices,
  createSitePermissions,
  httpsOrigin,
  type MicrophoneChoices,
  type PermissionDetails,
  type PermissionPage,
  type PermissionSite,
  type SitePermissions,
  type SitePermissionsDeps,
} from './site-permissions.ts';
export { createWebLayer, type WebLayer, type WebLayerDeps } from './setup.ts';
export type * from './types.ts';
