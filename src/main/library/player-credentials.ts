/**
 * Identifiants d'un emplacement pour le lecteur (P6-12a, P6-09a) : une vidéo, une musique ou une image d'un serveur
 * protégé s'ouvre par son adresse, sans identifiants ni jeton dedans. Le cœur ajoute leur en-tête (`Authorization`,
 * `X-Emby-Token`, `X-Plex-Token`) aux requêtes de la fenêtre principale (sa session, `webRequest.onBeforeSendHeaders`)
 * pour une adresse sous un emplacement qui en a (règles de `credentials.ts` : origine exacte, chemin égal ou en
 * dessous, `https:` ou réseau local, verbes de lecture de sa forme). Seulement depuis la page de l'interface (pas
 * depuis le cadre d'un thème, ni une autre page de la session). Chaque saut d'une redirection repasse ici : vers une
 * autre origine, l'en-tête du cœur est retiré s'il est resté.
 *
 * Electron n'accepte qu'un écouteur par événement `webRequest` et par session : celui-ci est le seul de la session de
 * la fenêtre (les vues web et l'hôte des plugins ont la leur).
 */
import { CREDENTIAL_HEADERS, type CredentialHeader } from './credentials.ts';

/** Ce que reçoit l'écouteur (sous-ensemble de `OnBeforeSendHeadersListenerDetails` d'Electron). */
export interface RequestDetails {
  url: string;
  /** Verbe de la requête (`GET` si absent). */
  method?: string;
  webContentsId?: number;
  /** Cadre qui fait la requête : `parent` nul pour la page elle-même. */
  frame?: { parent: unknown } | null;
  requestHeaders: Record<string, string>;
}

export interface PlayerSession {
  webRequest: {
    onBeforeSendHeaders(
      filter: { urls: string[] },
      listener: (details: RequestDetails, callback: (response: { requestHeaders?: Record<string, string> }) => void) => void,
    ): void;
  };
}

export interface PlayerCredentialsDeps {
  credentials: { header(url: string): CredentialHeader | null; isOwn(value: string): boolean };
  /** Identifiant des `webContents` de la fenêtre principale, s'il y en a une. */
  windowId(): number | null;
}

/** En-têtes d'une requête de la session de la fenêtre, avec ou sans les identifiants d'un emplacement. */
export function playerHeaders(details: RequestDetails, deps: PlayerCredentialsDeps): Record<string, string> {
  const id = deps.windowId();
  const fromPage = id !== null && details.webContentsId === id && (!details.frame || details.frame.parent == null);
  const found = fromPage ? deps.credentials.header(details.url) : null;
  const own = found?.methods.includes((details.method || 'GET').toUpperCase()) ? found : null;
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(details.requestHeaders)) {
    // Celui du cœur resté d'un saut précédent, ou un autre de même nom posé par la page : celui du cœur seul passe.
    const name = k.toLowerCase();
    if (CREDENTIAL_HEADERS.includes(name) && (name === own?.name.toLowerCase() || deps.credentials.isOwn(v))) continue;
    headers[k] = v;
  }
  if (own) headers[own.name] = own.value;
  return headers;
}

/** Branche l'écouteur sur la session de la fenêtre principale. */
export function attachPlayerCredentials(session: PlayerSession, deps: PlayerCredentialsDeps): void {
  session.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    callback({ requestHeaders: playerHeaders(details, deps) });
  });
}
