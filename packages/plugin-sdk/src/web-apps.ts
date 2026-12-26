/**
 * Service de streaming (contribution de données `webApps`, P5-05) : un site par contribution. Le cœur lit le fichier
 * (`src/main/plugins/web-apps.ts`, format en tête de ce fichier) ; le SDK porte ici ce qui en est validé de la même
 * façon par `mire-plugin validate` et par le cœur.
 *
 * - `gamepad` (facultatif, P6-06a) : `"site"` si le site se joue à la manette (jeux dans le cloud) : quand sa vue web a
 *   la main, Mire lui laisse la manette (la page la lit par l'API Gamepad du navigateur) au lieu d'en traduire les
 *   boutons en touches ; F9 rend la main à Mire. `"mire"` (ou absent) : Mire garde la manette, comme pour tout site.
 *   L'utilisateur a le dernier mot (réglage du site, dans sa barre) : le champ n'en donne que la valeur par défaut.
 *   Aucune permission n'est demandée pour cela : l'API Gamepad n'en a pas.
 * - `permissions` (facultatif, P7-11, plugin du dépôt officiel seulement) : ce que le site demande au navigateur en plus
 *   de ce que Mire accorde à tous, parmi `"pointerLock"` (capture de la souris, visée d'un jeu), `"keyboardLock"`
 *   (touches gardées par le site en plein écran) et `"media"` (le micro ; jamais la caméra). Accordées à l'origine
 *   exacte de `url` seulement (ni un sous-domaine, ni un cadre d'une autre origine) ; le micro est en plus demandé à
 *   l'utilisateur. Un plugin d'une autre provenance qui déclare ce champ est refusé.
 */
import type { ValidationIssue } from './validate.ts';

/** Valeurs du champ `gamepad` d'un site : qui reçoit la manette quand sa vue web a la main. */
export const WEB_APP_GAMEPAD = ['mire', 'site'] as const;
export type WebAppGamepad = (typeof WEB_APP_GAMEPAD)[number];

/**
 * Champ `gamepad` d'un site : `'site'` ou `'mire'` (absent : `'mire'`). Une valeur invalide donne `'mire'` et un
 * problème (le cœur l'ignore, `mire-plugin validate` la refuse).
 */
export function readWebAppGamepad(v: unknown): { gamepad: WebAppGamepad; issue: ValidationIssue | null } {
  if (v === undefined || v === 'mire') return { gamepad: 'mire', issue: null };
  if (v === 'site') return { gamepad: 'site', issue: null };
  return { gamepad: 'mire', issue: { code: 'invalid-web-app', path: 'gamepad', message: 'gamepad : « site » ou « mire ».' } };
}

/** Valeurs du champ `permissions` d'un site (noms des permissions d'Electron ; `media` : le micro seulement). */
export const WEB_APP_PERMISSIONS = ['pointerLock', 'keyboardLock', 'media'] as const;
export type WebAppPermission = (typeof WEB_APP_PERMISSIONS)[number];

const isPermission = (v: unknown): v is WebAppPermission => (WEB_APP_PERMISSIONS as readonly unknown[]).includes(v);

/**
 * Champ `permissions` d'un site. `official` : le plugin vient du dépôt officiel (ou est livré avec Mire) ; ce n'est
 * jamais déduit de son identifiant. Au moindre problème, aucune permission n'est retenue.
 */
export function readWebAppPermissions(v: unknown, { official = false } = {}): { permissions: WebAppPermission[]; issue: ValidationIssue | null } {
  if (v === undefined) return { permissions: [], issue: null };
  const refuse = (code: string, message: string) => ({ permissions: [], issue: { code, path: 'permissions', message } });
  if (!official) return refuse('reserved-permissions', 'permissions : réservé aux plugins du dépôt officiel.');
  if (!Array.isArray(v) || !v.every(isPermission) || new Set(v).size !== v.length)
    return refuse('invalid-web-app', `permissions : liste sans doublon parmi ${WEB_APP_PERMISSIONS.map((p) => `« ${p} »`).join(', ')}.`);
  return { permissions: [...v], issue: null };
}
