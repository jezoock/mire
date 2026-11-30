/** Accès au document et échappement du texte inséré dans le HTML. */

/** Premier élément qui correspond au sélecteur, ou `null`. */
export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T | null => root.querySelector<T>(sel);

/** Tous les éléments qui correspondent au sélecteur, dans un vrai tableau. */
export const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T[] => [...root.querySelectorAll<T>(sel)];

const ESC_MAP: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Texte sûr dans du HTML (contenu ou valeur d'attribut) ; `null` et `undefined` donnent une chaîne vide. */
export const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => ESC_MAP[c] as string);

/** Attributs d'un élément créé par `h` : une valeur `true` donne l'attribut sans valeur, `false` et `null` l'omettent. */
export type Attrs = Record<string, string | number | boolean | null | undefined>;

/**
 * Élément créé par le DOM, sans `innerHTML` : attributs posés un à un (jamais interprétés comme du HTML), enfants
 * ajoutés tels quels (un texte devient un nœud texte).
 */
export function h(tag: string, attrs: Attrs = {}, ...children: (Node | string)[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false || value == null) continue;
    el.setAttribute(name, value === true ? '' : String(value));
  }
  el.append(...children);
  return el;
}
