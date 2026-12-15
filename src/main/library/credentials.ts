/**
 * Identifiants d'un emplacement de la bibliothèque (P6-12a, P6-09a) : un identifiant et un mot de passe saisis avec
 * l'adresse d'un serveur web ou d'un stockage WebDAV protégé (Nextcloud…), ou le jeton (clé d'API) d'un serveur
 * Jellyfin, Emby ou Plex. C'est le cœur qui les garde, jamais un plugin.
 *
 * - **Rangement** : `library-credentials.json` du dossier de données, à part de la configuration (ni l'interface, ni
 *   un export, ni un import ne les voient), chiffrés par `safeStorage` quand le système le permet (sinon gardés tels
 *   quels avec `encrypted: false`, comme les réglages `secret` des plugins). Ils ne repartent jamais : l'interface sait
 *   seulement qu'il y en a (`has`), et rien ne les écrit dans un journal, une erreur, une adresse ou le catalogue.
 * - **Rattachés à l'adresse** telle que saisie (celle de `library.sources`) : ils ne valent que tant qu'un emplacement
 *   de la bibliothèque a cette adresse, et partent avec lui (`prune`, à chaque changement de configuration).
 * - **Envoyés par le cœur seul** (`header`), dans l'en-tête de leur forme (`CREDENTIAL_SCHEMES` : `Authorization: Basic`
 *   pour un identifiant et un mot de passe, `X-Emby-Token` ou `X-Plex-Token` pour un jeton), pour une adresse sous celle
 *   de l'emplacement (même règle que l'accord des adresses, `urlGranted` : origine exacte, chemin égal ou en dessous),
 *   jamais à une autre origine. `https:` seulement, ou `http:` vers une adresse du réseau local (`isLocalHost` : nom
 *   local, adresse privée) : beaucoup de NAS et de serveurs de la maison ne servent que `http:`, et le secret ne quitte
 *   alors pas le réseau de la maison ; sur Internet, il passerait en clair, donc jamais.
 */
import { TOKEN_PROTOCOLS, type TokenProtocol } from '@mire/shared';
import type { SecretBox } from '../plugins/settings.ts';
import { isLocalHost, urlGranted } from '../plugins/permissions.ts';
import { createJsonStore, type JsonStore } from '../storage/json-store.ts';

export const CREDENTIAL_LIMITS = Object.freeze({ user: 256, password: 1024 });

export const TOKEN_LIMIT = 512;
/** Jeton : caractères visibles seulement, ni espace ni retour à la ligne (en-tête HTTP). */
const TOKEN_TEXT = /^[\x21-\x7e]+$/;

/** Raison d'un refus, que l'interface traduit (`library.credentials.errors.<raison>`). */
export type CredentialRefusal = 'notWeb' | 'insecure' | 'invalid' | 'invalidToken';

/**
 * Forme des identifiants d'un emplacement, et ce qui les porte : nom de l'en-tête et verbes qui le reçoivent. Lire
 * seulement (rien n'est modifié chez l'utilisateur) : `GET`, `HEAD`, et `PROPFIND` pour lister un dossier WebDAV. Un
 * jeton de serveur multimédia vaut souvent un administrateur (clé d'API Jellyfin) : `GET` et `HEAD` suffisent à lister
 * et lire (Jellyfin `GET /Items`, `GET /Items/{id}/PlaybackInfo`, `GET /Videos/{id}/stream` ; Plex
 * `GET /library/sections/{id}/all`, `GET /library/parts/…`), `POST` n'est donc jamais accompagné du jeton.
 */
export const CREDENTIAL_SCHEMES = Object.freeze({
  basic: { header: 'Authorization', methods: Object.freeze(['GET', 'HEAD', 'PROPFIND']) },
  jellyfin: { header: 'X-Emby-Token', methods: Object.freeze(['GET', 'HEAD']) },
  plex: { header: 'X-Plex-Token', methods: Object.freeze(['GET', 'HEAD']) },
});
export type CredentialScheme = keyof typeof CREDENTIAL_SCHEMES;
/** Genres d'emplacements qui demandent un jeton plutôt qu'un identifiant et un mot de passe (`TOKEN_PROTOCOLS`). */
export type TokenScheme = TokenProtocol & CredentialScheme;
export const isTokenScheme = (v: unknown): v is TokenScheme => (TOKEN_PROTOCOLS as readonly unknown[]).includes(v);

/** Noms (en minuscules) des en-têtes qui portent des identifiants : ceux d'un plugin y sont ignorés sous un emplacement protégé. */
export const CREDENTIAL_HEADERS: readonly string[] = Object.values(CREDENTIAL_SCHEMES).map((s) => s.header.toLowerCase());

/** En-tête que le cœur ajoute pour une adresse : nom, valeur, et verbes qui le reçoivent. */
export interface CredentialHeader {
  name: string;
  value: string;
  methods: readonly string[];
}

interface StoredCredential {
  /** `{"user","password"}` ou `{"scheme","token"}` en JSON, chiffré (base 64) ou tel quel. */
  $secret: string;
  encrypted: boolean;
}

interface CredentialsFile {
  version: 1;
  locations: Record<string, StoredCredential>;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isStored = (v: unknown): v is StoredCredential => isObject(v) && typeof v.$secret === 'string' && typeof v.encrypted === 'boolean';

/** Adresse lue, ou `null`. */
function parse(url: string | URL): URL | null {
  if (url instanceof URL) return url;
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** Peut-on envoyer un mot de passe à cette adresse ? `https:`, ou `http:` vers le réseau local ; jamais avec des identifiants dans l'adresse. */
export function credentialTransportAllowed(url: URL): boolean {
  if (url.username || url.password) return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && isLocalHost(url.hostname);
}

/** Refus d'identifiants pour cette adresse, ou `null` s'ils sont acceptés. Ni l'identifiant ni le mot de passe ne sont cités. */
export function credentialRefusal(location: string, user: string, password: string): CredentialRefusal | null {
  const url = /^https?:\/\//i.test(location) ? parse(location) : null;
  if (!url) return 'notWeb';
  if (url.username || url.password) return 'invalid';
  if (!credentialTransportAllowed(url)) return 'insecure';
  // Basic : l'identifiant ne peut pas contenir de deux-points ; aucun caractère de contrôle (en-tête HTTP).
  // eslint-disable-next-line no-control-regex
  const control = /[\u0000-\u001f\u007f]/;
  if (!user || user.includes(':') || control.test(user) || control.test(password)) return 'invalid';
  if (user.length > CREDENTIAL_LIMITS.user || password.length > CREDENTIAL_LIMITS.password) return 'invalid';
  return null;
}

/** Refus d'un jeton pour cette adresse, ou `null` s'il est accepté. Le jeton n'est jamais cité. */
export function tokenRefusal(location: string, token: string): CredentialRefusal | null {
  const url = /^https?:\/\//i.test(location) ? parse(location) : null;
  if (!url) return 'notWeb';
  if (url.username || url.password) return 'invalid';
  if (!credentialTransportAllowed(url)) return 'insecure';
  return TOKEN_TEXT.test(token) && token.length <= TOKEN_LIMIT ? null : 'invalidToken';
}

/** En-tête `Authorization` d'un identifiant et d'un mot de passe (UTF-8, RFC 7617). */
export const basicAuthorization = (user: string, password: string): string => `Basic ${Buffer.from(`${user}:${password}`, 'utf8').toString('base64')}`;

export interface LocationCredentialsOptions {
  file: string;
  box: SecretBox;
  /** Adresses des emplacements de la bibliothèque, telles que saisies (`library.sources[].location`). */
  locations(): readonly string[];
  log?: (message: string) => void;
}

/** En-tête d'une forme d'identifiants. */
const headerOf = (scheme: CredentialScheme, value: string): CredentialHeader => ({
  name: CREDENTIAL_SCHEMES[scheme].header,
  value,
  methods: CREDENTIAL_SCHEMES[scheme].methods,
});

export function createLocationCredentials({ file, box, locations, log = (m) => console.error(m) }: LocationCredentialsOptions) {
  const store: JsonStore<CredentialsFile> = createJsonStore<CredentialsFile>(file, {
    defaults: () => ({ version: 1, locations: {} }),
    setAside: true,
    space: 2,
    onCorrupt: () => log('Bibliothèque : fichier des identifiants illisible, mis de côté ; ils seront à saisir de nouveau.'),
  });
  /** Adresse de l'emplacement → en-tête à ajouter, déchiffré une fois. */
  let headers = new Map<string, CredentialHeader>();

  function reveal(location: string, v: StoredCredential): CredentialHeader | null {
    let text: string;
    try {
      if (!v.encrypted) text = v.$secret;
      else if (box.available()) text = box.decrypt(v.$secret);
      else return null;
      const o = JSON.parse(text) as unknown;
      if (isObject(o) && isTokenScheme(o.scheme) && typeof o.token === 'string' && TOKEN_TEXT.test(o.token)) return headerOf(o.scheme, o.token);
      if (!isObject(o) || typeof o.user !== 'string' || typeof o.password !== 'string') throw new Error('format');
      return headerOf('basic', basicAuthorization(o.user, o.password));
    } catch {
      // Chiffrés sur une autre machine ou par un autre compte : à saisir de nouveau. Ni la valeur ni l'erreur ne sont écrites.
      log(`Bibliothèque : identifiants de ${hostOf(location)} illisibles ; il faudra les saisir de nouveau.`);
      return null;
    }
  }

  const hostOf = (location: string) => parse(location)?.host || '?';

  /** Range le secret d'une adresse (déjà vérifié) et l'en-tête qu'il donne. */
  function keep(location: string, secret: object, header: CredentialHeader): void {
    const text = JSON.stringify(secret);
    const next = { ...store.get().locations };
    next[location] = box.available() ? { $secret: box.encrypt(text), encrypted: true } : { $secret: text, encrypted: false };
    headers.set(location, header);
    store.set({ version: 1, locations: next });
  }

  /** Retire le secret d'une adresse. */
  function forget(location: string): void {
    if (!Object.hasOwn(store.get().locations, location)) return;
    const next = { ...store.get().locations };
    delete next[location];
    headers.delete(location);
    store.set({ version: 1, locations: next });
  }

  function load(): void {
    const raw = store.load();
    const kept: Record<string, StoredCredential> = {};
    headers = new Map();
    for (const [location, v] of Object.entries(isObject(raw.locations) ? raw.locations : {})) {
      if (!isStored(v)) continue;
      kept[location] = v;
      const h = reveal(location, v);
      if (h) headers.set(location, h);
    }
    store.get().locations = kept;
  }

  /** Emplacements configurés qui ont des identifiants lisibles. */
  const configured = (): string[] => {
    const now = new Set(locations());
    return [...headers.keys()].filter((l) => now.has(l));
  };

  return {
    load,

    /** Vrai si l'emplacement (adresse telle que saisie) a des identifiants. Rien d'autre ne sort d'ici vers l'interface. */
    has: (location: string): boolean => headers.has(location),

    /**
     * Range (ou remplace) les identifiants d'une adresse ; identifiant et mot de passe vides : les retire. Rend la
     * raison d'un refus, ou `null`. Ils ne servent que tant qu'un emplacement de la bibliothèque a cette adresse.
     */
    set(location: string, user: string, password: string): CredentialRefusal | null {
      if (!user && !password) {
        forget(location);
        return null;
      }
      const why = credentialRefusal(location, user, password);
      if (!why) keep(location, { user, password }, headerOf('basic', basicAuthorization(user, password)));
      return why;
    },

    /**
     * Range (ou remplace) le jeton d'un serveur Jellyfin, Emby ou Plex (P6-09a), envoyé dans l'en-tête de son genre ;
     * jeton vide : retiré. Rend la raison d'un refus, ou `null`.
     */
    setToken(location: string, scheme: TokenScheme, token: string): CredentialRefusal | null {
      if (!isTokenScheme(scheme)) return 'invalid';
      if (!token) {
        forget(location);
        return null;
      }
      const why = tokenRefusal(location, token);
      if (!why) keep(location, { scheme, token }, headerOf(scheme, token));
      return why;
    },

    /**
     * Retire les identifiants des adresses qui ne sont plus dans la bibliothèque ; rend leur nombre. `previous` : ne
     * retire que celles qui y étaient (changement de configuration) ; des identifiants rangés juste avant l'ajout de
     * leur emplacement restent. Sans `previous` (démarrage) : toutes celles qui n'y sont pas.
     */
    prune(previous?: readonly string[]): number {
      const now = new Set(locations());
      const before = previous ? new Set(previous) : null;
      const stored = store.get().locations;
      const gone = Object.keys(stored).filter((l) => !now.has(l) && (!before || before.has(l)));
      if (!gone.length) return 0;
      const next = { ...stored };
      for (const l of gone) {
        delete next[l];
        headers.delete(l);
      }
      store.set({ version: 1, locations: next });
      return gone.length;
    },

    /**
     * En-tête à ajouter pour cette adresse (nom, valeur et verbes qui le reçoivent), ou `null` : l'emplacement configuré
     * dont elle est l'adresse ou une adresse en dessous (le plus précis s'il y en a plusieurs), et seulement par un
     * transport permis. `within` : emplacements parmi lesquels chercher (ceux qu'un plugin lit) ; tous ceux de la
     * bibliothèque sinon.
     */
    header(url: string | URL, within?: readonly string[]): CredentialHeader | null {
      const u = parse(url);
      if (!u || !credentialTransportAllowed(u)) return null;
      const allowed = within ? new Set(within) : null;
      let best: { location: string; length: number } | null = null;
      for (const location of configured()) {
        if (allowed && !allowed.has(location)) continue;
        if (!urlGranted(u, [location])) continue;
        const length = parse(location)?.pathname.length ?? 0;
        if (!best || length > best.length) best = { location, length };
      }
      return best ? (headers.get(best.location) ?? null) : null;
    },

    /** Vrai si l'adresse est sous un emplacement qui a des identifiants (les en-têtes d'identifiants d'un plugin y sont ignorés). */
    covers(url: string | URL): boolean {
      const u = parse(url);
      return !!u && configured().some((location) => urlGranted(u, [location]));
    },

    /** Vrai si cet en-tête est l'un de ceux du cœur (pour le retirer d'une requête qui n'y a pas droit). */
    isOwn: (value: string): boolean => [...headers.values()].some((h) => h.value === value),

    flush: () => store.flush(),
  };
}

export type LocationCredentials = ReturnType<typeof createLocationCredentials>;
