'use strict';
/**
 * Script chargé au tout début des pages des sites ouverts dans Mire (avant leur propre code).
 * Il exécute le script d'avant-page que lui donne le processus principal : celui des extensions des vues web
 * (scripts correcteurs du bloqueur de publicités, identité de la connexion Google ; src/main/web/extensions.ts).
 * Si une extension masque des éléments d'après la page (src/main/web/cosmetics.ts), il relève les classes,
 * identifiants et liens des éléments et les envoie au processus principal, qui insère le CSS rendu. Sur la plupart
 * des pages, il n'y a rien à faire. Rien n'est exposé aux pages.
 */
const { ipcRenderer, webFrame } = require('electron');

const COSMETICS_CHANNEL = 'mire:cosmetics';
// Bornes du relevé (le processus principal les vérifie aussi) : textes par liste et par envoi, longueur d'un texte,
// textes retenus en tout dans une page (au-delà, le relevé s'arrête).
const MAX_ITEMS = 1000;
const MAX_NAME = 256;
const MAX_HREF = 2048;
const MAX_KNOWN = 50000;
const IGNORED_TAGS = new Set(['BR', 'HEAD', 'LINK', 'META', 'SCRIPT', 'STYLE', 'S']);

/** Relève les classes, identifiants et liens nouveaux de la page et les envoie, par paquets bornés. */
function watchPage() {
  const known = { classes: new Set(), ids: new Set(), hrefs: new Set() };
  let total = 0;
  let observer = null;
  const fresh = { classes: [], ids: [], hrefs: [] };

  function note(kind, value, max) {
    if (typeof value !== 'string' || !value || value.length > max || known[kind].has(value) || total >= MAX_KNOWN) return;
    known[kind].add(value);
    total += 1;
    fresh[kind].push(value);
  }

  function collect(root) {
    const all = [root, ...root.querySelectorAll('[id],[class],[href]')];
    for (const el of all) {
      if (!el || el.nodeType !== 1 || IGNORED_TAGS.has(el.nodeName) || el === document.documentElement || el === document.body) continue;
      note('ids', el.getAttribute('id'), MAX_NAME);
      for (const c of el.classList) note('classes', c, MAX_NAME);
      note('hrefs', el.getAttribute('href'), MAX_HREF);
    }
  }

  function flush() {
    while (fresh.classes.length || fresh.ids.length || fresh.hrefs.length) {
      ipcRenderer.send(COSMETICS_CHANNEL, {
        first: false,
        classes: fresh.classes.splice(0, MAX_ITEMS),
        ids: fresh.ids.splice(0, MAX_ITEMS),
        hrefs: fresh.hrefs.splice(0, MAX_ITEMS),
      });
    }
    if (total >= MAX_KNOWN && observer) {
      observer.disconnect();
      observer = null;
    }
  }

  // Envoi regroupé : 25 ms après le dernier changement, une seconde au plus après le premier.
  let waitTimer = null;
  let maxTimer = null;
  const pending = new Set();
  function run() {
    clearTimeout(waitTimer);
    clearTimeout(maxTimer);
    waitTimer = null;
    maxTimer = null;
    for (const el of pending) if (el.isConnected) collect(el);
    pending.clear();
    flush();
  }
  function later() {
    if (maxTimer === null) maxTimer = setTimeout(run, 1000);
    clearTimeout(waitTimer);
    waitTimer = setTimeout(run, 25);
  }

  ipcRenderer.send(COSMETICS_CHANNEL, { first: true, classes: [], ids: [], hrefs: [] });
  window.addEventListener(
    'DOMContentLoaded',
    () => {
      collect(document.documentElement);
      flush();
      if (total >= MAX_KNOWN) return;
      observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type === 'attributes' && m.target.nodeType === 1) pending.add(m.target);
          else for (const n of m.addedNodes) if (n.nodeType === 1) pending.add(n);
        }
        if (pending.size > 512) run();
        else later();
      });
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'id', 'href'], childList: true, subtree: true });
    },
    { once: true, passive: true },
  );
  window.addEventListener('pagehide', () => observer && observer.disconnect(), { once: true, passive: true });
}

// Les scripts correcteurs du bloqueur doivent passer avant ceux du site, comme dans uBlock Origin ; ce script de
// page s'exécute avant tout code du site. Electron ne l'exécute que dans le cadre principal de chaque page.
if (location.protocol === 'https:' || location.protocol === 'http:') {
  const page = ipcRenderer.sendSync('mire:before-page', location.href) || {};
  if (page.script) webFrame.executeJavaScript(page.script).catch(() => {});
  if (page.cosmetics === true) watchPage();
}
