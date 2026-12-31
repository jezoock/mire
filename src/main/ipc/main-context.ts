/**
 * Contexte des handlers IPC, assemblé à partir des services créés par la racine de composition
 * (src/main/index.ts). La fenêtre, les fichiers en attente et les infos manuelles sont lus au moment de l'appel.
 */
import type { ExternalPlayerInfo } from '@mire/shared/ipc';
import type { PendingFiles } from '../app/lifecycle.ts';
import type { Catalog } from '../catalog/index.ts';
import type { TagEngine } from '../catalog/tags/engine.ts';
import type { Pages } from '../catalog/pages/index.ts';
import type { Lists } from '../catalog/lists/index.ts';
import type { Folders } from '../catalog/folders.ts';
import type { Search } from '../catalog/search/index.ts';
import type { FilesService } from '../files/service.ts';
import type { ConfigService } from '../config/service.ts';
import type { Games } from '../games/index.ts';
import type { LanguageService } from '../i18n/index.ts';
import { locationError } from '../library/index.ts';
import type { LibraryService } from '../library/service.ts';
import type { AccessPolicy } from '../security/access-policy.ts';
import type { DataPaths } from '../storage/paths.ts';
import type { UsageService } from '../usage/index.ts';
import type { Drm, WebManager } from '../web/index.ts';
import type { Dialogs } from '../window/dialogs.ts';
import type { MainWindow } from '../window/main-window.ts';
import type { Rescue } from '../app/rescue.ts';
import type { Assistant } from '../app/assistant.ts';
import type { ElectronApis, MainContext } from './context.ts';

type Fn = (...args: any[]) => any;

export interface MainServices {
  electron: ElectronApis;
  config: ConfigService;
  usage: UsageService;
  i18n: LanguageService;
  catalog: Catalog;
  findTarget: MainContext['findTarget'];
  tags: TagEngine;
  pages: Pages;
  lists: Lists;
  folders: Folders;
  search: Search;
  fileManager: FilesService;
  plugins: MainContext['plugins'];
  repos: MainContext['repos'];
  continuity: MainContext['continuity'];
  themeImages: MainContext['themeImages'];
  access: AccessPolicy;
  window: Pick<MainWindow, 'get' | 'themeBackground'>;
  pending: PendingFiles;
  files: Pick<DataPaths, 'config' | 'metaDir'>;
  library: LibraryService;
  dialogs: Pick<Dialogs, 'openMedia' | 'pickFolder' | 'pickFile'>;
  web: WebManager;
  setMicrophone: MainContext['setMicrophone'];
  scraper: MainContext['scraper'];
  store: MainContext['store'];
  downloads: MainContext['downloads'];
  copies: MainContext['copies'];
  credentials: MainContext['credentials'];
  players: { playExternal: Fn; list: () => ExternalPlayerInfo[] };
  tv: { channels: Fn; watch: Fn; guide: Fn };
  drm: Pick<Drm, 'status'>;
  searchStreaming: Fn;
  games: Games;
  rescue: Pick<Rescue, 'takeStart' | 'themeOk'>;
  assistant: Pick<Assistant, 'state' | 'finish'>;
}

export function mainContext(s: MainServices): MainContext {
  return {
    electron: s.electron,
    config: s.config,
    usage: s.usage,
    i18n: s.i18n,
    catalog: s.catalog,
    findTarget: s.findTarget,
    tags: s.tags,
    pages: s.pages,
    lists: s.lists,
    folders: s.folders,
    search: s.search,
    fileManager: s.fileManager,
    plugins: s.plugins,
    repos: s.repos,
    continuity: s.continuity,
    themeImages: s.themeImages,
    access: s.access,
    get mainWindow() {
      return s.window.get();
    },
    get pendingFiles() {
      return s.pending.get();
    },
    set pendingFiles(next) {
      s.pending.set(next);
    },
    web: s.web,
    setMicrophone: s.setMicrophone,
    scraper: s.scraper,
    store: s.store,
    downloads: s.downloads,
    copies: s.copies,
    credentials: s.credentials,
    configPath: () => s.files.config,
    themeBackground: s.window.themeBackground,
    // Sans argument venu de l'interface : l'analyse complète, sources des plugins comprises.
    scanLibrary: () => s.library.scan(),
    findSubtitles: s.library.findSubtitles,
    openMediaDialog: s.dialogs.openMedia,
    itemFromPath: s.library.itemFromPath,
    locationError,
    pickFolder: s.dialogs.pickFolder,
    pickFile: s.dialogs.pickFile,
    metaDir: () => s.files.metaDir,
    playExternal: s.players.playExternal,
    externalPlayers: s.players.list,
    fetchChannels: s.tv.channels,
    channelStream: s.tv.watch,
    channelGuide: s.tv.guide,
    drmStatus: s.drm.status,
    searchStreaming: s.searchStreaming,
    games: s.games,
    rescue: s.rescue,
    assistant: s.assistant,
  };
}
