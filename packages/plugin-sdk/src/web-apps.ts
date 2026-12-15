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
