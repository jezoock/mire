/** Gestionnaire de téléchargements. */
import type { MainContext } from '../context.ts';
import type { IpcImplementations } from '../register.ts';
import { t } from '../../i18n/current.ts';

/**
 * Contexte venu de l'interface : seulement la console de destination (son dossier est choisi par le processus
 * principal ; jamais un chemin d'enregistrement ni une fiche à relancer).
 */
function fromUi(dlCtx: unknown): { console?: string } {
  const c = dlCtx && typeof dlCtx === 'object' ? (dlCtx as { console?: unknown }).console : undefined;
  return typeof c === 'string' && c ? { console: c } : {};
}

export function downloadsHandlers(ctx: MainContext) {
  return {
    downloadsList: () => ({ items: ctx.downloads.list(), settings: ctx.downloads.settings() }),
    // Un lien (http, magnet…), jamais un chemin de fichier : celui-ci vient de la boîte de dialogue ci-dessous.
    downloadsAddUrl: (url, dlCtx) => ctx.downloads.addLink(typeof url === 'string' ? url.trim() : '', fromUi(dlCtx)),
    downloadsAddTorrentFile: async (dlCtx) => {
      const r = await ctx.electron.dialog.showOpenDialog(ctx.mainWindow, {
        title: t('dialogs.chooseTorrent'),
        properties: ['openFile'],
        filters: [{ name: 'Torrents', extensions: ['torrent'] }],
      });
      if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
      return ctx.downloads.add(r.filePaths[0], fromUi(dlCtx));
    },
    downloadsPause: (id) => ctx.downloads.pause(id),
    downloadsResume: (id) => ctx.downloads.resume(id),
    downloadsCancel: (id, removeFiles) => ctx.downloads.cancel(id, removeFiles !== false),
    downloadsRemove: (id) => ctx.downloads.remove(id),
    downloadsClear: () => ctx.downloads.clearFinished(),
    downloadsReveal: (id) => ctx.downloads.reveal(id),
    downloadsRunInstaller: (id, file) => ctx.downloads.runInstaller(id, file),
  } satisfies Partial<IpcImplementations>;
}
