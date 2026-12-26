/**
 * Permissions accordées à un site précis (P7-11), en plus de `WEB_PERMISSIONS` : la capture de la souris
 * (`pointerLock`), celle du clavier (`keyboardLock`) et le micro (`media`, audio seulement), pour les jeux dans le cloud.
 *
 * - Seul le service d'un plugin inclus ou du dépôt officiel peut les demander (`plugins.webApps()`, relu à chaque
 *   demande : un plugin désactivé ne donne plus rien).
 * - Elles ne valent que pour l'origine exacte de l'adresse du service : ni un sous-domaine, ni un cadre d'une autre
 *   origine, ni le site montré dans la page d'un autre.
 * - Le micro attend en plus l'accord de l'utilisateur, gardé par origine dans un fichier à part de la configuration
 *   (un import de configuration n'accorde rien). Sans réponse, il est refusé ; retiré, la page qui l'écoutait est
 *   rechargée : c'est le seul moyen de couper une capture en cours.
 *
 * Échap rend la souris et le clavier : c'est Chromium qui s'en charge, avant la page (vérifié par
 * `test/e2e/site-permissions.e2e.js`). Rien ici ne doit l'en empêcher.
 */
import type { WebAppPermission } from '@mire/plugin-sdk';
import { createJsonStore } from '../storage/json-store.ts';

/** Ce qu'il faut d'un service (`WebApp` de `plugins/web-apps.ts`). */
export interface PermissionSite {
  name: string;
  url: string;
  permissions: readonly WebAppPermission[];
}

/** Page (sous-ensemble de `webContents`). */
export interface PermissionPage {
  /** Cadre principal : l'adresse de la page affichée (`getURL` donne déjà celle d'une navigation en cours). */
  mainFrame?: { url?: string } | null;
  getURL(): string;
  isDestroyed(): boolean;
  reload(): void;
}

/** Ce qu'Electron dit d'une demande (`setPermissionRequestHandler`) ou d'une vérification (`setPermissionCheckHandler`). */
export interface PermissionDetails {
  requestingUrl?: string;
  mediaTypes?: readonly string[];
  mediaType?: string;
}

/** Réponses de l'utilisateur pour le micro, par origine. */
export interface MicrophoneChoices {
  get(origin: string): boolean | undefined;
  set(origin: string, on: boolean): void;
}

export interface SitePermissionsDeps {
  sites: () => readonly PermissionSite[];
  choices: MicrophoneChoices;
  /** La page est-elle celle que l'utilisateur a sous les yeux ? Sinon, rien ne lui est demandé. */
  front: (page: PermissionPage) => boolean;
  /** Pose la question à l'utilisateur ; la réponse arrive par `setMicrophone`. */
  ask: (question: { origin: string; name: string }) => void;
}

const SITE_PERMISSIONS: readonly string[] = ['pointerLock', 'keyboardLock', 'media'] satisfies WebAppPermission[];

/** Origine d'une adresse `https:`, ou `null`. */
export function httpsOrigin(url: unknown): string | null {
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' ? u.origin : null;
  } catch {
    return null;
  }
}

function pageOrigin(page: PermissionPage): string | null {
  if (page.isDestroyed()) return null;
  return httpsOrigin(page.mainFrame?.url || page.getURL());
}

export function createSitePermissions(deps: SitePermissionsDeps) {
  /** Demandes de micro en attente d'une réponse. */
  let waiting: { page: PermissionPage; origin: string; callback: (ok: boolean) => void }[] = [];
  /** Pages qui ont reçu le micro depuis leur chargement. */
  const listening = new Set<PermissionPage>();

  /** Service qui demande cette permission pour cette origine. */
  const siteFor = (origin: string | null, permission: WebAppPermission): PermissionSite | undefined =>
    origin ? deps.sites().find((s) => s.permissions.includes(permission) && httpsOrigin(s.url) === origin) : undefined;

  /** Origine de la page si le cadre qui demande est de cette même origine. */
  function originOf(page: PermissionPage | null | undefined, requestingUrl: unknown): string | null {
    const top = page ? pageOrigin(page) : null;
    return top && httpsOrigin(requestingUrl) === top ? top : null;
  }

  const microphoneGranted = (origin: string | null): boolean => !!siteFor(origin, 'media') && deps.choices.get(origin!) === true;

  function requestMicrophone(page: PermissionPage, origin: string | null, details: PermissionDetails, callback: (ok: boolean) => void): void {
    const types = details.mediaTypes ?? [];
    const site = siteFor(origin, 'media');
    // La caméra, même avec le micro, et la capture d'écran (aucun type annoncé) sont refusées.
    if (!site || !origin || !types.length || types.some((type) => type !== 'audio')) return callback(false);
    const choice = deps.choices.get(origin);
    if (choice === true) listening.add(page);
    if (choice !== undefined) return callback(choice);
    // Pendant la question, la vue est cachée derrière la boîte : une seconde demande attend la même réponse.
    if (!deps.front(page) && !waiting.some((w) => w.page === page)) return callback(false);
    waiting.push({ page, origin, callback });
    deps.ask({ origin, name: site.name });
  }

  /** Recharge les pages qui écoutent sans en avoir encore le droit. */
  function cutMicrophones(): void {
    for (const page of [...listening]) {
      if (page.isDestroyed()) listening.delete(page);
      else if (!microphoneGranted(pageOrigin(page))) {
        listening.delete(page);
        page.reload();
      }
    }
  }

  return {
    /** Permissions décidées ici, et non par `WEB_PERMISSIONS`. */
    handles: (permission: string): permission is WebAppPermission => SITE_PERMISSIONS.includes(permission),

    /** Demande d'une page ; `callback` est toujours appelé, au plus tard quand elle change ou se ferme. */
    request(page: PermissionPage, permission: WebAppPermission, details: PermissionDetails, callback: (ok: boolean) => void): void {
      const origin = originOf(page, details.requestingUrl);
      if (permission === 'media') requestMicrophone(page, origin, details, callback);
      else callback(!!siteFor(origin, permission));
    },

    /** État d'une permission, sans rien demander (`navigator.permissions`, noms des micros). */
    check(page: PermissionPage | null, permission: WebAppPermission, requestingUrl: unknown, mediaType?: string): boolean {
      const origin = originOf(page, requestingUrl);
      if (permission === 'media') return mediaType !== 'video' && microphoneGranted(origin);
      return !!siteFor(origin, permission);
    },

    /**
     * Réponse ou réglage de l'utilisateur pour le micro d'un site. `null` : aucun service actif ne le demande pour
     * cette origine, rien n'est gardé.
     */
    setMicrophone(origin: unknown, on: unknown): { on: boolean } | null {
      if (typeof origin !== 'string' || typeof on !== 'boolean' || !siteFor(origin, 'media')) return null;
      deps.choices.set(origin, on);
      const answered = waiting.filter((w) => w.origin === origin);
      waiting = waiting.filter((w) => w.origin !== origin);
      for (const { page, callback } of answered) {
        const ok = on && pageOrigin(page) === origin;
        if (ok) listening.add(page);
        callback(ok);
      }
      cutMicrophones();
      return { on };
    },

    /** Ce que la barre du site en montre : le micro (`null` : pas demandé), et si la page peut capturer souris ou clavier. */
    stateOf(page: PermissionPage): { microphone: { origin: string; on: boolean } | null; capture: boolean } {
      const origin = pageOrigin(page);
      return {
        microphone: origin && siteFor(origin, 'media') ? { origin, on: microphoneGranted(origin) } : null,
        capture: !!siteFor(origin, 'pointerLock') || !!siteFor(origin, 'keyboardLock'),
      };
    },

    /** L'utilisateur est-il en train de répondre pour cette page ? */
    asking: (page: PermissionPage): boolean => waiting.some((w) => w.page === page),

    /** Autre page dans la vue, ou vue fermée : ses demandes sont refusées, sa capture est finie. */
    left(page: PermissionPage): void {
      listening.delete(page);
      const gone = waiting.filter((w) => w.page === page);
      waiting = waiting.filter((w) => w.page !== page);
      for (const w of gone) w.callback(false);
    },

    /** Les services ont changé (plugin désactivé, retiré) : le micro d'un site qui n'en est plus un est coupé. */
    sitesChanged: cutMicrophones,
  };
}

export type SitePermissions = ReturnType<typeof createSitePermissions>;

/** Réponses gardées dans `site-permissions.json` ; seuls des oui et des non pour des origines `https:` sont relus. */
export function createMicrophoneChoices(file: string): MicrophoneChoices {
  const store = createJsonStore<{ microphone: Record<string, boolean> }>(file, {
    defaults: { microphone: {} },
    setAside: true,
    onCorrupt: (err) => console.error('Permissions des sites illisibles :', err.message),
    space: 2,
  });
  const read: unknown = store.load().microphone;
  const known = new Map(
    Object.entries(read && typeof read === 'object' ? read : {}).filter((e): e is [string, boolean] => typeof e[1] === 'boolean' && httpsOrigin(e[0]) === e[0]),
  );
  return {
    get: (origin) => known.get(origin),
    set(origin, on) {
      known.set(origin, on);
      store.set({ microphone: Object.fromEntries(known) });
    },
  };
}
