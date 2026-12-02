// Thème modèle : le plus petit thème avec code qui marche. Il liste les pages de Mire, puis les éléments de la page
// choisie ; un élément s'ouvre, se lit ou se lance comme un choix dans Mire. La manette arrive comme un événement
// `input` ; le clavier, comme dans n'importe quelle page, par `keydown`.
import { connect } from './mire-theme-client.mjs';
import fr from '../i18n/fr.json' with { type: 'json' };
import en from '../i18n/en.json' with { type: 'json' };

const catalogs = { fr: fr.messages, en: en.messages };
const pagesNav = document.getElementById('pages');
const list = document.getElementById('elements');
const status = document.getElementById('status');

const mire = await connect();
const { language } = await mire.app.info();
const texts = catalogs[language] ?? catalogs.en;
const t = (key, vars = {}) => texts.ui[key].replace(/\{(\w+)\}/g, (_, name) => vars[name] ?? '');

document.documentElement.lang = language in catalogs ? language : 'en';
document.getElementById('pages-title').textContent = t('pages');

function button(label, onClick) {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
  b.addEventListener('click', onClick);
  return b;
}

async function open(element) {
  status.textContent = t('opening', { name: element.name });
  const ok = await mire.elements.open(element.id).catch(() => false);
  status.textContent = ok ? '' : t('failed', { name: element.name });
}

// Un niveau d'une page : des regroupements (on les ignore ici) ou des éléments.
async function show(page, from) {
  const level = await mire.pages.level(page.id);
  const elements = level?.kind === 'elements' ? level.elements : [];
  list.replaceChildren(...elements.map((e) => button(e.name, () => open(e))));
  if (!elements.length) list.textContent = t('empty');
  for (const b of pagesNav.querySelectorAll('button')) b.ariaCurrent = String(b === from);
}

for (const page of await mire.pages.list()) {
  const b = button(page.name, () => show(page, b));
  pagesNav.append(b);
}
pagesNav.querySelector('button')?.focus();

// Une seule façon de déplacer le focus, pour le clavier et pour la manette (un thème complet gère aussi B, les
// gâchettes, le maintien…). Le navigateur ne déplace pas le focus avec les flèches : c'est au thème de le faire.
const MOVES = { up: -1, left: -1, down: 1, right: 1 };
function move(direction) {
  const all = [...document.querySelectorAll('button')];
  const i = all.indexOf(document.activeElement);
  all[Math.min(Math.max(i + MOVES[direction], 0), all.length - 1)]?.focus();
}

mire.on('input', (input) => {
  if (input.device === 'pad' && input.button in MOVES) move(input.button);
  else if (input.device === 'pad' && input.button === 'a') document.activeElement?.click();
});
window.addEventListener('keydown', (e) => {
  const direction = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.key];
  if (!direction) return;
  e.preventDefault();
  move(direction);
});
document.body.dataset.ready = 'true';
