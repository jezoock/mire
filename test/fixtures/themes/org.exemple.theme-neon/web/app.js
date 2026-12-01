// Thème d'essai avec code (P4-27a) : dessine son menu (les pages épinglées) et son accueil (une rangée par page) à
// partir du catalogue lu par l'API des thèmes. Le client (`mire-theme-client.js`) est construit depuis
// `@mire/plugin-sdk/theme` par le test de fumée, qui lit aussi `document.body.dataset` (sondes de sécurité).
import { connect } from './mire-theme-client.js';

const menu = document.getElementById('menu');
const home = document.getElementById('home');
const probes = {};

function el(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

async function row(mire, page) {
  const section = el('section');
  section.dataset.page = page.id;
  section.append(el('h2', page.name));
  const list = el('ul');
  let level = await mire.pages.level(page.id);
  // Un niveau de regroupements : on descend dans le premier, pour montrer des éléments.
  if (level?.kind === 'groups' && level.groups.length) level = await mire.pages.level(page.id, level.groups[0].ref);
  for (const item of level?.kind === 'elements' ? level.elements : (level?.groups ?? [])) {
    const li = el('li', item.name);
    if (item.id) li.dataset.element = item.id;
    list.append(li);
  }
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

probe();
const mire = await connect();
probes.version = mire.version;
mire.on('pages.changed', () => draw(mire));
mire.on('language.changed', () => draw(mire));
await draw(mire);
await probeNetwork();
document.body.dataset.probes = JSON.stringify(probes);
menu.querySelector('button')?.focus();
