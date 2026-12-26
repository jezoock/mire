'use strict';
/** Ce qui dépend de la machine dans le test de bout en bout : le dossier temporaire et la taille de la fenêtre. */
const fs = require('node:fs');
const os = require('node:os');

// Chemin réel : sous macOS, le dossier temporaire passe par un lien symbolique (/var → /private/var), et Mire ne sert
// pas à un thème avec code une image dont le chemin traverse un lien.
const TMP = fs.realpathSync(os.tmpdir());

const SIZE = { width: 1600, height: 900 };

/** Fenêtre de Mire à taille fixe : même mise en page et mêmes captures, quel que soit l'écran. */
async function fixWindow(app, page) {
  await app.evaluate(({ BrowserWindow }, { width, height }) => {
    // Pas la fenêtre, cachée, de l'hôte isolé des plugins de code (`mire-plugin://host`, P5-09).
    const win = BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().startsWith('mire-plugin:'));
    win.setFullScreen(false);
    win.setContentSize(width, height);
  }, SIZE);
  // macOS borne la fenêtre à la taille de l'écran, petit sur les machines de la CI : la page est rendue à la taille voulue.
  if (process.platform === 'darwin') await page.setViewportSize(SIZE);
}

module.exports = { TMP, fixWindow };
