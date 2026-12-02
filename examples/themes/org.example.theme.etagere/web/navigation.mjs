// Logique de navigation du thème Étagère, sans DOM ni API de Mire : le clavier et la manette donnent les mêmes
// actions, qu'une même fonction traduit en commandes. Testée seule (`test/navigation.test.mjs`).

const KEY_ACTIONS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'ok', Escape: 'back', Backspace: 'back' };
const PAD_ACTIONS = { up: 'up', down: 'down', left: 'left', right: 'right', a: 'ok', b: 'back' };
// Actions qu'on ne répète pas quand le bouton est maintenu : valider deux fois ouvrirait deux fois.
const ONCE = new Set(['ok', 'back']);

/** Action d'une touche du clavier (`KeyboardEvent.key`), ou `null`. */
export const keyAction = (key) => KEY_ACTIONS[key] ?? null;

/** Action d'une entrée de la manette (`{ button, repeat }` de l'événement `input`), ou `null`. */
export function padAction({ button, repeat = false }) {
  const action = PAD_ACTIONS[button] ?? null;
  return action && repeat && ONCE.has(action) ? null : action;
}

/** Nouvelle position après un déplacement, bornée à la liste (`-1` si elle est vide). */
export const step = (index, delta, count) => (count ? Math.min(Math.max(index + delta, 0), count - 1) : -1);

/** Faut-il lire la tranche suivante ? Oui quand il en reste une et que le focus s'approche de la fin de ce qui est chargé. */
export const needsMore = (index, count, next, margin = 8) => next !== null && count - index <= margin;

/**
 * Commande d'une action, selon la zone qui a le focus : `index` (les pages) ou `shelf` (l'étagère).
 * `ctx` : `index` (carte du focus), `count` (cartes chargées), `depth` (regroupements ouverts).
 */
export function route(zone, action, { index, count, depth }) {
  if (zone === 'index') {
    if (action === 'up') return { type: 'page', delta: -1 };
    if (action === 'down') return { type: 'page', delta: 1 };
    return (action === 'right' || action === 'ok') && count ? { type: 'to-shelf' } : null;
  }
  if (action === 'left') return index > 0 ? { type: 'card', delta: -1 } : { type: 'to-index' };
  if (action === 'right') return { type: 'card', delta: 1 };
  if (action === 'ok') return { type: 'activate' };
  if (action === 'back') return depth > 0 ? { type: 'up-level' } : { type: 'to-index' };
  return null;
}

/** Texte d'un catalogue : `{nom}` remplacé par sa valeur, laissé tel quel s'il n'est pas fourni. */
export const format = (template, vars = {}) => template.replace(/\{(\w+)\}/g, (whole, name) => (name in vars ? String(vars[name]) : whole));

/** Langue du catalogue à employer d'après celle de Mire (`fr`, `fr-CA`…) : la même, sinon le repli. */
export function pickLanguage(language, available, fallback = 'en') {
  const base = String(language).toLowerCase().split('-')[0];
  return available.includes(base) ? base : fallback;
}

/** Texte d'une clé à points (`kind.game`) dans un arbre de messages, ou la clé elle-même si elle manque. */
export function lookup(messages, key) {
  const found = key.split('.').reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), messages);
  return typeof found === 'string' ? found : key;
}
