'use strict';
/**
 * Chargé dans le processus principal d'Electron par `test/perf/startup.perf.js` (option -r d'Electron), avant le code
 * de Mire : note l'heure où la première fenêtre qui n'est pas l'hôte des plugins s'affiche (`show`). Rien d'autre ne
 * change ; le script la lit ensuite par `globalThis.__mirePerf`.
 */
const { app } = require('electron');

globalThis.__mirePerf = { shownAt: 0 };

app.on('browser-window-created', (_event, win) => {
  win.once('show', () => {
    if (globalThis.__mirePerf.shownAt) return;
    if (win.webContents.getURL().startsWith('mire-plugin:')) return;
    globalThis.__mirePerf.shownAt = Date.now();
  });
});
