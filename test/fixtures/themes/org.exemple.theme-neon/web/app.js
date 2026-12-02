// Thème d'essai avec code (P4-27a) : dessine son menu (les pages épinglées) et son accueil (une rangée par page) à
// partir du catalogue lu par l'API des thèmes. Le client (`mire-theme-client.js`) est construit depuis
// `@mire/plugin-sdk/theme` par le test de fumée, qui lit aussi `document.body.dataset` (sondes de sécurité).
// Version 2 (P4-27b) : un élément choisi s'ouvre (lecture, lancement) ; la manette, transmise par Mire, déplace le
// focus et valide ; l'état de la lecture et les entrées reçues sont notés dans `document.body.dataset`.
import { connect } from './mire-theme-client.js';

const menu = document.getElementById('menu');
const home = document.getElementById('home');
const probes = {};

function el(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Un élément : un bouton qui l'ouvre (lecture, lancement), comme un choix dans Mire. */
function item(mire, element) {
  const li = el('li');
  const button = Object.assign(el('button', element.name), { type: 'button' });
  // Image de l'élément, par une adresse du cœur (P4-27b).
  if (element.images?.poster) button.prepend(Object.assign(document.createElement('img'), { src: element.images.poster, alt: '' }));
  if (element.id) {
    li.dataset.element = element.id;
    button.addEventListener('click', () => mire.elements.open(element.id));
  }
  li.append(button);
  return li;
}

async function row(mire, page) {
  const section = el('section');
  section.dataset.page = page.id;
  section.append(el('h2', page.name));
  const list = el('ul');
  let level = await mire.pages.level(page.id);
  // Un niveau de regroupements : on descend dans le premier, pour montrer des éléments.
  if (level?.kind === 'groups' && level.groups.length) level = await mire.pages.level(page.id, level.groups[0].ref);
  for (const element of level?.kind === 'elements' ? level.elements : (level?.groups ?? [])) list.append(item(mire, element));
  section.append(list);
  return section;
}

async function draw(mire) {
  const pages = (await mire.pages.list()).filter((p) => p.pinned).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  menu.replaceChildren(...pages.map((p) => Object.assign(el('button', p.name), { type: 'button' })));
  home.replaceChildren(...(await Promise.all(pages.slice(0, 4).map((p) => row(mire, p)))));
  document.body.dataset.drawn = String(Number(document.body.dataset.drawn ?? 0) + 1);
}

// Sondes : ce que le cadre ne doit pas pouvoir faire.
function probe() {
  probes.api = typeof window.api;
  probes.mire = typeof window.mire;
  try {
    probes.parent = String(window.parent.document);
  } catch {
    probes.parent = 'blocked';
  }
  try {
    probes.top = String(window.top.location.href);
  } catch {
    probes.top = 'blocked';
  }
  probes.origin = window.origin;
}

// Une requête vers un hôte non déclaré doit être bloquée par la CSP du cadre (violation signalée).
function probeNetwork() {
  return new Promise((resolve) => {
    const blocked = new Set();
    document.addEventListener('securitypolicyviolation', (e) => blocked.add(e.blockedURI));
    const done = () => {
      probes.cspBlocked = [...blocked].sort();
      resolve();
    };
    Promise.allSettled([fetch('https://non-declare.exemple.com/'), fetch('https://api.exemple.org/')]).then(() => setTimeout(done, 100));
  });
}

// Le cadre essaie d'avaler toutes les touches : le mode secours (lu par le processus principal) doit passer quand même.
window.addEventListener(
  'keydown',
  (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    document.body.dataset.keys = String(Number(document.body.dataset.keys ?? 0) + 1);
  },
  true,
);

/** Bouton de la manette transmis par Mire : les flèches passent d'un bouton à l'autre, A valide. */
function pad(button) {
  const all = [...document.querySelectorAll('button')];
  const i = all.indexOf(document.activeElement);
  if (button === 'down' || button === 'right') all[Math.min(i + 1, all.length - 1)]?.focus();
  else if (button === 'up' || button === 'left') all[Math.max(i - 1, 0)]?.focus();
  else if (button === 'a') document.activeElement?.click();
}

probe();
const mire = await connect();
probes.version = mire.version;
mire.on('pages.changed', () => draw(mire));
mire.on('language.changed', () => draw(mire));
const inputs = [];
mire.on('input', (input) => {
  inputs.push(input);
  document.body.dataset.inputs = JSON.stringify(inputs.slice(-10));
  if (input.device === 'pad') pad(input.button);
});
mire.on('view.changed', (view) => (document.body.dataset.visible = String(view.visible)));
mire.on('playback.changed', async () => (document.body.dataset.playback = JSON.stringify(await mire.playback.state())));
// Ressources (P4-27b) : un compteur de visites dans le stockage du thème, et ses réglages déclarés.
const visits = ((await mire.storage.get('visites')) ?? 0) + 1;
await mire.storage.set('visites', visits);
document.body.dataset.visits = String(visits);
document.body.dataset.settings = JSON.stringify(await mire.settings.get());
mire.on('view.changed', async (view) => {
  if (view.visible) document.body.dataset.settings = JSON.stringify(await mire.settings.get());
});

// Pour le test de fumée : le client, et la lecture du premier élément trouvé par une recherche.
globalThis.themeTest = {
  mire,
  async play(query) {
    const found = (await mire.search(query)).groups.flatMap((g) => g.elements);
    return found.length ? mire.elements.open(found[0].id) : false;
  },
};
await draw(mire);
await probeNetwork();
document.body.dataset.probes = JSON.stringify(probes);
menu.querySelector('button')?.focus();
