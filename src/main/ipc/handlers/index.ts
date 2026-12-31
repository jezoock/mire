/** Assemble les handlers de tous les domaines en une implémentation complète du contrat IPC. */
import { IPC_METHODS } from '@mire/shared/ipc';
import type { MainContext } from '../context.ts';
import { registerHandlers, type IpcImplementations, type IpcMainLike } from '../register.ts';
import { appHandlers } from './app.ts';
import { bookmarksHandlers } from './bookmarks.ts';
import { catalogHandlers } from './catalog.ts';
import { configHandlers } from './config.ts';
import { copiesHandlers } from './copies.ts';
import { downloadsHandlers } from './downloads.ts';
import { filesHandlers } from './files.ts';
import { gamesHandlers } from './games.ts';
import { i18nHandlers } from './i18n.ts';
import { libraryHandlers } from './library.ts';
import { pluginsHandlers } from './plugins.ts';
import { scrapeHandlers } from './scrape.ts';
import { storeHandlers } from './store.ts';
import { tvHandlers } from './tv.ts';
import { usageHandlers } from './usage.ts';
import { webHandlers } from './web.ts';

/** Fabriques des handlers, une par domaine ; chaque méthode du contrat appartient à un seul domaine. */
export const DOMAINS = {
  app: appHandlers,
  bookmarks: bookmarksHandlers,
  catalog: catalogHandlers,
  config: configHandlers,
  copies: copiesHandlers,
  downloads: downloadsHandlers,
  files: filesHandlers,
  games: gamesHandlers,
  i18n: i18nHandlers,
  library: libraryHandlers,
  plugins: pluginsHandlers,
  scrape: scrapeHandlers,
  store: storeHandlers,
  tv: tvHandlers,
  usage: usageHandlers,
  web: webHandlers,
};

export function createHandlers(ctx: MainContext): IpcImplementations {
  return Object.assign({}, ...Object.values(DOMAINS).map((domain) => domain(ctx)));
}

/** Enregistre auprès d'`ipcMain` un handler pour chaque méthode du contrat. */
export function registerIpc(ipcMain: IpcMainLike, ctx: MainContext): void {
  registerHandlers(ipcMain, IPC_METHODS, createHandlers(ctx));
}
