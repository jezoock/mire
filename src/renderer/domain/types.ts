/**
 * Données manipulées par la logique de l'interface. Les types restent larges, comme ceux de `state/` :
 * les éléments viennent du processus principal et ne sont pas encore décrits (`@mire/shared/ipc`).
 */

/** Élément affiché : vidéo, morceau, image… */
export interface Item {
  kind?: string;
  name?: string;
  path?: string;
  dir?: string;
  folder?: string;
  [key: string]: unknown;
}
