/**
 * Manette transmise à un site (P6-06a). Quand la vue web d'un site a la main et que ce réglage est actif, Mire ne
 * traduit plus les boutons de la manette en touches ni en actions : la page la lit elle-même (API Gamepad du
 * navigateur). F9 rend la main à Mire.
 */

/** Ce qu'il faut d'un site de la configuration (`WebSite`) pour décider. */
export interface SiteGamepadFields {
  /** Le plugin du service le demande (champ `gamepad: "site"` de sa contribution `webApps`). */
  gamepadWanted?: unknown;
  /** Choix de l'utilisateur ; absent : ce que demande le plugin. */
  gamepadToSite?: unknown;
  [key: string]: unknown;
}

/** Vrai si la manette va au site quand sa vue a la main : le choix de l'utilisateur, sinon la demande du plugin. */
export function siteGetsGamepad(site: SiteGamepadFields | null | undefined): boolean {
  if (!site) return false;
  if (typeof site.gamepadToSite === 'boolean') return site.gamepadToSite;
  return site.gamepadWanted === true;
}
