/**
 * Connexion Google dans les sites ouverts dans Mire (extension des vues web, reprise de `src/main/web/google-signin.ts`
 * de Mire avant P5-17) : sur la page de connexion (accounts.google.com), et pour tout ce qu'elle charge, la vue web
 * donne l'identité d'origine du moteur (Electron) au lieu de l'identité « Chrome » que Mire donne aux sites.
 *
 * Google y refuse un navigateur intégré qui se présente comme Chrome (« Ce navigateur ou cette application ne sont
 * peut-être pas sécurisés ») et accepte celui qui donne sa vraie identité. Les requêtes reçoivent cette identité
 * (en-tête User-Agent), et la page aussi en JavaScript (navigator.userAgent) : Google refuse la connexion si les deux
 * diffèrent.
 *
 * Mire ne donne à l'extension que `pageUrl` (adresse d'une vue web) et `nativeUserAgent` (`ExtensionSession`).
 */
import { URL } from 'node:url';

export const SIGNIN_HOSTS = new Set(['accounts.google.com']);

const hostOf = (url) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
};

export const isSigninPage = (url) => SIGNIN_HOSTS.has(hostOf(url));

/** Identité à imposer pour une page : l'identité d'origine sur la page de connexion Google, sinon aucune (''). */
export const signinUserAgent = (pageUrl, nativeUa) => (isSigninPage(pageUrl) ? nativeUa : '');

/** Script de page : navigator.userAgent (et appVersion) alignés sur l'identité envoyée dans les requêtes. */
export function userAgentScript(ua) {
  const value = JSON.stringify(ua);
  const appVersion = JSON.stringify(ua.replace(/^Mozilla\//, ''));
  return [
    `Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => ${value}, configurable: true });`,
    `Object.defineProperty(Navigator.prototype, 'appVersion', { get: () => ${appVersion}, configurable: true });`,
  ].join('\n');
}

/** Extension des vues web (contribution `webExtensions` « google-signin »). */
export default function createGoogleSignin() {
  let session = null;
  // Page d'où part une requête : elle-même pour un document principal, sinon la page de la vue qui la charge.
  const pageOf = (details) => (details.resourceType === 'mainFrame' ? details.url : (session?.pageUrl(details.webContentsId) ?? ''));
  const nativeUa = () => session?.nativeUserAgent ?? '';
  return {
    id: 'google-signin',
    attach(s) {
      session = s;
    },
    detach() {
      session = null;
    },
    webRequest: {
      onBeforeSendHeaders(details) {
        const ua = signinUserAgent(pageOf(details), nativeUa());
        return ua ? { requestHeaders: { ...details.requestHeaders, 'User-Agent': ua } } : undefined;
      },
    },
    // Le cadre et la page qui le contient doivent tous deux être la page de connexion : les cadres de Google dans
    // un autre site gardent l'identité « Chrome », comme leurs requêtes.
    beforePageScript(url, topUrl) {
      if (!isSigninPage(url)) return '';
      const ua = signinUserAgent(topUrl, nativeUa());
      return ua ? userAgentScript(ua) : '';
    },
  };
}
