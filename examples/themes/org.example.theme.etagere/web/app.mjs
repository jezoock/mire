// Thème d'exemple « Étagère » : un index des pages à gauche, une étagère de couvertures à droite (un regroupement
// s'ouvre, un élément se lit ou se lance), le détail de l'élément choisi en dessous.
// Le thème ne connaît que l'API des thèmes (`mire-theme-client.mjs`) : ni chemin, ni fichier du catalogue.
import { connect, ThemeApiError } from './mire-theme-client.mjs';
import { keyAction, needsMore, padAction, route, step } from './navigation.mjs';
import { t, useLanguage } from './texts.mjs';

const $ = (id) => document.getElementById(id);
const els = {
  pages: $('pages'),
  shelf: $('shelf'),
  crumbs: $('crumbs'),
  name: $('detail-name'),
  line: $('detail-line'),
  hint: $('detail-hint'),
  status: $('status'),
};
const LAST_PAGE = 'derniere-page';

const mire = await connect();
const state = {
  pages: [],
  page: 0,
  /** Regroupements ouverts : leur référence, leur nom et la carte à retrouver au retour. */
  trail: [],
  /** Cartes chargées : `{ group }` ou `{ element }`. */
  items: [],
  total: 0,
  next: null,
  card: 0,
  zone: 'index',
  /** Numéro de la dernière demande de niveau : une réponse plus ancienne est jetée. */
  run: 0,
  loading: false,
};

const el = (tag, className, text) => Object.assign(document.createElement(tag), { className: className ?? '', textContent: text ?? '' });
const setStatus = (text) => (els.status.textContent = text);

// ---------- Textes ----------

function drawStaticTexts() {
  $('index-title').textContent = t('index');
  $('shelf-title').textContent = t('shelf');
  document.title = t('shelf');
}

// ---------- Index des pages ----------

function drawIndex() {
  els.pages.replaceChildren(
    ...state.pages.map((page, i) => {
      const button = el('button', 'index__page', page.name);
      button.type = 'button';
      button.dataset.page = page.id;
      button.addEventListener('click', (e) => e.detail > 0 && choosePage(i, 'shelf'));
      const item = el('li');
      item.append(button);
      return item;
    }),
  );
  markPage();
}

function markPage() {
  els.pages.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-current', String(i === state.page)));
}

async function choosePage(i, zone) {
  state.page = i;
  state.trail = [];
  markPage();
  if (zone === 'index') toIndex();
  mire.storage.set(LAST_PAGE, state.pages[i].id).catch(() => {});
  await loadLevel();
  if (zone === 'shelf' && state.items.length) toShelf();
}

// ---------- Niveaux : une tranche à la fois ----------

const request = () => ({ page: state.pages[state.page].id, group: state.trail.at(-1)?.ref ?? null });

/** Cartes d'un niveau : ses regroupements ou ses éléments. */
const itemsOf = (level) => (level?.kind === 'groups' ? level.groups.map((group) => ({ group })) : (level?.elements ?? []).map((element) => ({ element })));

async function loadLevel() {
  const run = ++state.run;
  const { page, group } = request();
  Object.assign(state, { items: [], next: null, total: 0, card: 0, loading: false });
  els.shelf.replaceChildren();
  els.shelf.setAttribute('aria-busy', 'true');
  drawCrumbs();
  describe(null);
  const level = await mire.pages.level(page, group);
  if (run !== state.run) return;
  take(level);
  els.shelf.setAttribute('aria-busy', 'false');
  document.body.dataset.loaded = String(run);
}

/** Ajoute une tranche aux cartes. Seules les nouvelles cartes sont créées : rien n'est redessiné. */
function take(level) {
  const added = itemsOf(level);
  const first = state.items.length;
  state.items.push(...added);
  state.total = level?.total ?? state.items.length;
  state.next = level?.next ?? null;
  els.shelf.append(...added.map((item, i) => card(item, first + i)));
  els.shelf.dataset.total = String(state.total);
  els.shelf.dataset.loaded = String(state.items.length);
  if (!state.items.length) els.shelf.append(el('li', 'shelf__empty', t('empty')));
  if (state.zone === 'shelf') describe(state.items[state.card]);
}

async function loadMore() {
  if (state.loading || state.next === null) return;
  const run = state.run;
  const { page, group } = request();
  state.loading = true;
  const level = await mire.pages.level(page, group, state.next).catch(() => null);
  if (run !== state.run) return;
  state.loading = false;
  if (!level) state.next = null;
  else take(level);
}

/** Charge des tranches jusqu'à ce que la carte `index` existe (retour d'un regroupement). */
async function fillTo(index) {
  const run = state.run;
  while (run === state.run && state.items.length <= index && state.next !== null) await loadMore();
}

// ---------- L'étagère ----------

function card(item, index) {
  const li = el('li', 'shelf__slot');
  const button = el('button', 'card');
  button.type = 'button';
  button.dataset.index = String(index);
  button.dataset.kind = item.group ? 'group' : 'element';
  const name = item.group?.name ?? item.element.name;
  const poster = item.element?.images?.poster;
  // Images : chargées à l'approche de l'écran, décodées hors du fil principal ; sans affiche, la première lettre.
  const cover = poster
    ? Object.assign(el('img', 'card__cover'), { src: poster, alt: '', loading: 'lazy', decoding: 'async' })
    : el('span', 'card__cover card__cover--letter', [...name][0]?.toUpperCase());
  button.append(cover, el('span', 'card__name', name));
  if (item.group) button.classList.add('card--group');
  if (item.element?.unavailable) button.classList.add('card--unavailable');
  li.append(button);
  return li;
}

const cardButton = (i) => els.shelf.querySelector(`[data-index="${i}"]`);

function focusCard(i) {
  if (i < 0) return;
  state.card = i;
  state.zone = 'shelf';
  const button = cardButton(i);
  button?.focus({ preventScroll: true });
  button?.scrollIntoView({ inline: 'center', block: 'nearest' });
  describe(state.items[i]);
  if (needsMore(i, state.items.length, state.next)) loadMore();
}

function toShelf() {
  if (state.items.length) focusCard(Math.min(state.card, state.items.length - 1));
}

function toIndex() {
  state.zone = 'index';
  els.pages.querySelectorAll('button')[state.page]?.focus();
  describe(null);
}

function describe(item) {
  const name = item?.group?.name ?? item?.element?.name ?? '';
  els.name.textContent = name;
  const line = !item
    ? ''
    : item.group
      ? t('group', { count: item.group.count })
      : [t(`kind.${item.element.kind}`), item.element.unavailable ? t('unavailable') : ''].filter(Boolean).join(' · ');
  const position = item ? t('position', { position: state.card + 1, total: state.total }) : '';
  els.line.textContent = [line, position].filter(Boolean).join(' · ');
  els.hint.textContent = item ? t(item.group ? 'hintGroup' : 'hintCard') : '';
}

function drawCrumbs() {
  const names = [state.pages[state.page]?.name ?? t('root'), ...state.trail.map((g) => g.name)];
  els.crumbs.replaceChildren(...names.map((n) => el('li', 'crumbs__item', n)));
}

// ---------- Actions ----------

async function activate() {
  const item = state.items[state.card];
  if (!item) return;
  if (item.group) {
    state.trail.push({ ref: item.group.ref, name: item.group.name, back: state.card });
    const run = state.run + 1;
    await loadLevel();
    // Le focus n'est donné qu'à la dernière demande, et si l'utilisateur n'est pas déjà reparti vers l'index.
    if (state.zone === 'shelf' && run === state.run) focusCard(0);
  } else await open(item.element);
}

async function upLevel() {
  const { back } = state.trail.pop();
  const run = state.run + 1;
  await loadLevel();
  await fillTo(back);
  if (state.zone === 'shelf' && run === state.run) focusCard(back);
}

async function open(element) {
  setStatus(t('opening', { name: element.name }));
  try {
    setStatus((await mire.elements.open(element.id)) ? '' : t('notFound', { name: element.name }));
  } catch (error) {
    // `no-input` : pas d'entrée récente de l'utilisateur ; `inactive` : le thème n'est plus affiché.
    setStatus(error instanceof ThemeApiError && error.code === 'inactive' ? '' : t('failed', { name: element.name }));
  }
}

const COMMANDS = {
  page: ({ delta }) => state.pages.length && choosePage(step(state.page, delta, state.pages.length), 'index'),
  card: ({ delta }) => focusCard(step(state.card, delta, state.items.length)),
  'to-shelf': toShelf,
  'to-index': toIndex,
  activate,
  'up-level': upLevel,
};

/** Une action (clavier ou manette) : rend vrai si elle a fait quelque chose, pour retenir la touche. */
function handle(action) {
  const command = route(state.zone, action, { index: state.card, count: state.items.length, depth: state.trail.length });
  if (command) COMMANDS[command.type](command);
  return !!command;
}

// ---------- Entrées ----------

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  const action = keyAction(e.key);
  if (action && handle(action)) e.preventDefault();
});

// Touche reçue par Mire quand le focus n'était pas dans le cadre, et manette (Mire garde Affichage et le bouton
// central, qui ouvrent ses Réglages).
mire.on('input', (input) => {
  const action = input.device === 'pad' ? padAction(input) : keyAction(input.key);
  if (action) handle(action);
});

// Souris : un clic sur une carte ou sur une page. `detail` vaut 0 pour un clic fabriqué par le clavier.
els.shelf.addEventListener('click', (e) => {
  const button = e.target.closest('.card');
  if (!button || e.detail === 0) return;
  state.card = Number(button.dataset.index);
  state.zone = 'shelf';
  activate();
});

// Le thème revient à l'écran (après un lecteur, les Réglages) : le focus retrouve sa place.
mire.on('view.changed', ({ visible }) => {
  if (visible) state.zone === 'shelf' ? focusCard(state.card) : toIndex();
});

// Le cadre reprend le focus (clic, retour d'une autre fenêtre) : le focus retrouve sa place dans le thème.
window.addEventListener('focus', () => {
  if (document.activeElement === document.body && document.body.dataset.ready) state.zone === 'shelf' ? focusCard(state.card) : toIndex();
});

// Le catalogue ou la langue ont changé : on relit les pages et le niveau affiché, au même endroit.
async function refresh() {
  useLanguage((await mire.app.info()).language);
  drawStaticTexts();
  const id = state.pages[state.page]?.id ?? (await mire.storage.get(LAST_PAGE));
  state.pages = await mire.pages.list();
  state.page = Math.max(
    0,
    state.pages.findIndex((p) => p.id === id),
  );
  state.trail = [];
  drawIndex();
  if (state.pages.length) await loadLevel();
  if (state.zone === 'shelf') toShelf();
  else toIndex();
}
mire.on('pages.changed', refresh);
mire.on('language.changed', refresh);

await refresh();
document.body.dataset.ready = 'true';
