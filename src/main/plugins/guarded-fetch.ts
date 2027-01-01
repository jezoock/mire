/**
 * Requêtes HTTP faites au nom d'un plugin, avec ses droits et pas davantage : `ctx.http` (`context.ts`) et la copie d'un
 * élément distant (`downloads/element.ts`, P7-08) passent toutes les deux par ici, donc par les mêmes règles.
 *
 * - Adresse de la bibliothèque que ce plugin lit (`origins`, P5-12) ou saisie dans l'un de ses réglages `url`
 *   (`entered`, P6-24b) : permise, origine exacte et sous son chemin, réseau local compris.
 * - Toute autre adresse : hôte déclaré dans `permissions.hosts`, et dont le nom ne mène pas au réseau local.
 * - Copie d'un élément seulement (`agreed`, P7-08b) : aussi un hôte que l'utilisateur a accepté pour ce plugin, en
 *   `https:`, jamais le réseau local, même pour un plugin qui en a la permission. `ctx.http` ne passe pas d'`agreed`.
 * - Les redirections sont suivies une à une ; chacune repasse par ces règles, et les identifiants d'un emplacement
 *   (P6-12a, P6-09a) sont recalculés à chaque saut.
 */
import dns from 'node:dns';
import { HttpError, request, type FetchLike } from '../net/http.ts';
import { CREDENTIAL_HEADERS, type CredentialHeader } from '../library/credentials.ts';
import { CHANNEL_ERRORS, ChannelError } from './channel.ts';
import { consentHost, isLocalHost, urlGranted, urlRefusal, type Granted } from './permissions.ts';

export const MAX_REDIRECTS = 5;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export interface GuardedFetchDeps {
  /** fetch utilisé par le client HTTP (tests) ; par défaut le fetch global. */
  fetch?: FetchLike;
  /** Résolution d'un nom (tests) ; par défaut `dns.lookup(host, { all: true })`. */
  lookup?: (host: string) => Promise<{ address: string }[]>;
  /**
   * Adresses accordées à chaque plugin d'après la configuration (P5-12) : celles des emplacements de la bibliothèque
   * qu'il lit, tant qu'ils y restent. Rien n'est mémorisé.
   */
  origins?: { list(pluginId: string): string[] };
  /**
   * Adresses saisies par l'utilisateur dans les réglages `url` de chaque plugin (P6-24b), accordées selon la même règle.
   * À part d'`origins` : elles ne donnent jamais droit aux identifiants d'un emplacement de la bibliothèque.
   */
  entered?: { list(pluginId: string): string[] };
  /**
   * Identifiants des emplacements de la bibliothèque (P6-12a, P6-09a), gardés par le cœur : l'en-tête à ajouter pour une
   * adresse sous l'un des emplacements donnés, avec les verbes qui le reçoivent (`null` sinon), et si une adresse est
   * sous un emplacement qui en a (les en-têtes d'identifiants du plugin y sont alors ignorés). Le plugin ne les reçoit
   * jamais.
   */
  credentials?: { header(url: URL, within: readonly string[]): CredentialHeader | null; covers(url: URL): boolean };
}

export interface GuardedRequest {
  method: string;
  headers: Record<string, string>;
  body?: string;
  /** Délai de chaque saut, corps compris ; absent : aucun (l'appelant arrête par `signal`). */
  timeout?: number;
  signal: AbortSignal;
}

/**
 * Adresse refusée à un plugin ; `host` : l'hôte refusé, pour un message à l'utilisateur ; `ask` : l'accord de
 * l'utilisateur pour cet hôte suffirait (P7-08b).
 */
export class RefusedAddress extends ChannelError {
  readonly host: string;
  readonly ask: boolean;
  constructor(message: string, host: string, ask = false) {
    super(CHANNEL_ERRORS.refused, message);
    this.host = host;
    this.ask = ask;
  }
}

/** Ce qu'un plugin peut faire d'une adresse : la demander, la demander si l'utilisateur accepte son hôte, ou rien. */
export type Access = 'allowed' | 'ask' | 'refused';

/** Échec d'une requête, en diagnostic du canal (jamais l'erreur brute, qui peut citer l'adresse). */
export const httpFailure = (err: unknown): unknown =>
  err instanceof HttpError
    ? new ChannelError(CHANNEL_ERRORS.http, err.message)
    : err instanceof ChannelError
      ? err
      : new ChannelError(CHANNEL_ERRORS.http, 'HTTP request failed.');

/**
 * Requêtes du plugin `id`, dont le manifeste donne les permissions `granted`. `agreed` : hôtes que l'utilisateur a
 * acceptés pour la copie d'un élément (P7-08b) ; absent, aucun accord n'est possible.
 */
export function createGuardedFetch(deps: GuardedFetchDeps, id: string, granted: Granted, agreed?: () => readonly string[]) {
  /**
   * Un hôte déclaré ne doit pas mener au réseau local : son nom est résolu et la requête refusée si l'une des
   * adresses est locale (un nom public peut pointer vers 192.168.1.1 ou 127.0.0.1). Reste un changement d'adresse
   * entre cette résolution et la connexion (TTL nul) : le fermer demanderait de fixer l'adresse résolue (P3-08).
   */
  async function checkResolved(host: string): Promise<void> {
    let addresses: { address: string }[];
    try {
      addresses = await (deps.lookup ?? ((h: string) => dns.promises.lookup(h, { all: true })))(host);
    } catch {
      throw new ChannelError(CHANNEL_ERRORS.http, `${host} could not be resolved.`);
    }
    if (addresses.some((a) => isLocalHost(a.address)))
      throw new RefusedAddress(`${host} leads to the local network: the "localNetwork" permission is needed (privileged plugins only).`, host);
  }

  /**
   * En-têtes d'un saut (P6-12a, P6-09a) : sous un emplacement qui a des identifiants, ceux du plugin (`Authorization`,
   * `X-Emby-Token`, `X-Plex-Token`) sont ignorés ; celui du cœur est ajouté pour une adresse d'un emplacement que ce
   * plugin lit, pour les verbes de sa forme (lire seulement). Recalculé à chaque redirection : jamais envoyé à une
   * autre origine ni au-dessus du chemin de l'emplacement.
   */
  function withCredentials(given: Record<string, string>, target: URL, assigned: readonly string[], method: string): Record<string, string> {
    const c = deps.credentials;
    if (!c?.covers(target)) return given;
    const headers = Object.fromEntries(Object.entries(given).filter(([k]) => !CREDENTIAL_HEADERS.includes(k)));
    const own = assigned.length ? c.header(target, assigned) : null;
    return own?.methods.includes(method) ? { ...headers, [own.name.toLowerCase()]: own.value } : headers;
  }

  /** L'utilisateur a-t-il donné cette adresse au plugin (bibliothèque : `own`, ou réglage) ? */
  function grantOf(target: URL): { assigned: string[]; own: boolean; entered: boolean } {
    const assigned = deps.origins?.list(id) ?? [];
    const own = urlGranted(target, assigned);
    return { assigned, own, entered: !own && urlGranted(target, deps.entered?.list(id) ?? []) };
  }

  /** Accord de l'utilisateur pour cette adresse, hors du manifeste : donné, à demander, ou impossible. */
  function agreement(target: URL): Access {
    const host = agreed ? consentHost(target) : null;
    if (!host) return 'refused';
    return agreed!().includes(host) ? 'allowed' : 'ask';
  }

  return {
    /** Ce que le plugin peut faire de cette adresse, d'après ce qui est déclaré et accordé (sans résoudre le nom). */
    access(target: URL): Access {
      const g = grantOf(target);
      return g.own || g.entered || urlRefusal(granted, target) === null ? 'allowed' : agreement(target);
    },

    /** Réponse à la fin des redirections, et l'adresse qui l'a donnée. */
    async fetch(url: URL, init: GuardedRequest): Promise<{ res: Response; url: string }> {
      let target = url;
      let { method, body } = init;
      for (let hop = 0; ; hop++) {
        // Adresse saisie par l'utilisateur et prise par ce plugin : ni hôte du manifeste, ni `localNetwork` demandés.
        const { assigned, own, entered } = grantOf(target);
        if (!own && !entered) {
          const why = urlRefusal(granted, target);
          const access = why ? agreement(target) : 'allowed';
          if (access !== 'allowed') throw new RefusedAddress(why!, consentHost(target) ?? target.hostname, access === 'ask');
          // Un hôte accepté par l'utilisateur ne profite pas de la permission `localNetwork`.
          if (why || !granted.localNetwork) await checkResolved(target.hostname);
        }
        const headers = withCredentials(init.headers, target, own ? assigned : [], method);
        const res = await request(target.href, {
          method,
          headers,
          body,
          timeout: init.timeout,
          signal: init.signal,
          redirect: 'manual',
          fetch: deps.fetch,
        }).catch((err) => {
          throw httpFailure(err);
        });
        const location = res.headers.get('location');
        if (!REDIRECTS.has(res.status) || !location) return { res, url: target.href };
        await res.body?.cancel().catch(() => {});
        if (hop >= MAX_REDIRECTS) throw new ChannelError(CHANNEL_ERRORS.http, `More than ${MAX_REDIRECTS} redirects.`);
        target = new URL(location, target);
        if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
          method = 'GET';
          body = undefined;
        }
      }
    },
  };
}

export type GuardedFetch = ReturnType<typeof createGuardedFetch>;
