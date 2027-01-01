// Contrat IPC : la table, le preload et les handlers du processus principal décrivent les mêmes méthodes,
// avec exactement les noms et les canaux de l'ancien preload (src/preload/preload.js avant P1-08).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { IPC_EVENTS, IPC_METHODS, createApi, type IpcRendererLike } from '@mire/shared/ipc';
import { DOMAINS, createHandlers } from '../../src/main/ipc/handlers/index.ts';
import { checkImplementations, registerHandlers } from '../../src/main/ipc/register.ts';
import type { MainContext } from '../../src/main/ipc/context.ts';

const ROOT = path.join(import.meta.dirname, '..', '..');

// Copie figée de l'ancien preload : méthode de window.api → canal ipcRenderer.invoke.
const ORIGINAL_METHODS: Record<string, string> = {
  getConfig: 'config:get',
  saveConfig: 'config:save',
  revealConfig: 'config:reveal',
  scanLibrary: 'library:scan',
  subtitles: 'media:subtitles',
  openMediaDialog: 'media:openDialog',
  fromPaths: 'media:fromPaths',
  takePendingFiles: 'app:pendingFiles',
  pickFolder: 'dialog:folder',
  pickFile: 'dialog:file',
  playExternal: 'player:external',
  tvChannels: 'tv:channels',
  webOpen: 'web:open',
  webShow: 'web:show',
  webHide: 'web:hide',
  webBounds: 'web:bounds',
  webNav: 'web:nav',
  webClose: 'web:close',
  webFocus: 'web:focus',
  webKey: 'web:key',
  webLearnSearch: 'web:learnSearch',
  webSessions: 'web:sessions',
  romSites: 'roms:sites',
  romDownload: 'roms:download',
  bookmarkAdd: 'bookmarks:add',
  bookmarkRemove: 'bookmarks:remove',
  bookmarkOpen: 'bookmarks:open',
  gameBookmarkAdd: 'gameBookmarks:add',
  gameBookmarkSetConsole: 'gameBookmarks:setConsole',
  gameBookmarkRemove: 'gameBookmarks:remove',
  gameBookmarkDownload: 'gameBookmarks:download',
  romListSource: 'roms:listSource',
  gameDelete: 'games:delete',
  gamesCleanup: 'games:cleanup',
  downloadsList: 'downloads:list',
  downloadsAddUrl: 'downloads:addUrl',
  downloadsAddTorrentFile: 'downloads:addTorrentFile',
  downloadsPause: 'downloads:pause',
  downloadsResume: 'downloads:resume',
  downloadsCancel: 'downloads:cancel',
  downloadsRemove: 'downloads:remove',
  downloadsClear: 'downloads:clear',
  downloadsReveal: 'downloads:reveal',
  downloadsRunInstaller: 'downloads:runInstaller',
  downloadsPickDir: 'downloads:pickDir',
  configExport: 'config:export',
  configImport: 'config:import',
  tvDetect: 'tv:detect',
  tvSetActive: 'tv:setActive',
  biosAdd: 'store:biosAdd',
  biosOpen: 'store:biosOpen',
  drmStatus: 'drm:status',
  adblockStatus: 'adblock:status',
  adblockSetEnabled: 'adblock:setEnabled',
  adblockToggleSite: 'adblock:toggleSite',
  adblockSetLists: 'adblock:setLists',
  adblockUpdate: 'adblock:update',
  searchStreaming: 'search:streaming',
  scanGameSources: 'games:scanSources',
  launchGamePath: 'games:launchPath',
  metaAll: 'meta:all',
  metaSet: 'meta:set',
  metaPickImage: 'meta:pickImage',
  metaReset: 'meta:reset',
  checkLocation: 'location:check',
  scrapeData: 'scrape:data',
  scrapeRun: 'scrape:run',
  scrapeOne: 'scrape:one',
  scrapeCandidates: 'scrape:candidates',
  pickImageFile: 'image:pick',
  scrapeCancel: 'scrape:cancel',
  scrapeForget: 'scrape:forget',
  scrapeClear: 'scrape:clear',
  storeCatalog: 'store:catalog',
  storeInstall: 'store:install',
  storeUninstall: 'store:uninstall',
  storeGame: 'store:game',
  storeImport: 'store:import',
  storePickRoot: 'store:pickRoot',
  launchGame: 'games:launch',
  addGame: 'games:add',
  listRoms: 'emu:roms',
  launchRom: 'emu:launch',
  toggleFullscreen: 'window:fullscreen',
  quit: 'app:quit',
};

// Copie figée de l'ancien preload : abonnement de window.api → canal ipcRenderer.on.
const ORIGINAL_EVENTS: Record<string, string> = {
  onTvDetected: 'tv-detected',
  onDownload: 'download',
  onDownloadFinished: 'download-finished',
  onDownloadAdded: 'download-added',
  onRomDownload: 'rom-download',
  onWebBlocked: 'web-blocked',
  onWebAdblocked: 'web-adblocked',
  onRomProgress: 'rom-progress',
  onScrapeProgress: 'scrape-progress',
  onStoreProgress: 'store-progress',
  onOpenFiles: 'open-files',
  onWebState: 'web-state',
  onWebSessions: 'web-sessions',
  onWebError: 'web-error',
  onWebClosed: 'web-closed',
  onWebFocus: 'web-focus',
  onMireFocus: 'web-mire-focus',
};

// Méthodes ajoutées après P1-08 (absentes de l'ancien preload).
const ADDED_METHODS: Record<string, string> = {
  gameSystems: 'games:systems', // P1-03 : référentiel des systèmes pour l'interface
  // P1-09 : données d'usage tenues par le processus principal
  usageGet: 'usage:get',
  usageMigrate: 'usage:migrate',
  usageAddRecent: 'usage:addRecent',
  usageRemoveRecent: 'usage:removeRecent',
  usageResume: 'usage:resume',
  usageSaveResume: 'usage:saveResume',
  usageClearResume: 'usage:clearResume',
  usageSetVolume: 'usage:setVolume',
  usageAddQuery: 'usage:addQuery',
  usageClearQueries: 'usage:clearQueries',
  i18nGet: 'i18n:get', // P1-28 : langue de l'interface et catalogues
  catalogElement: 'catalog:element', // P2-01 : élément du catalogue d'après sa clé
  // P2-04 : tags et infos modifiés à la main, tags connus
  catalogSetTags: 'catalog:setTags',
  catalogSetInfos: 'catalog:setInfos',
  tagsList: 'tags:list',
  tagsOverview: 'tags:overview',
  tagsRename: 'tags:rename',
  tagsMerge: 'tags:merge',
  tagsRemove: 'tags:remove',
  tagsSetLook: 'tags:setLook',
  // P4-22 : éditeurs (image choisie sur le disque, images effacées, réinitialisation)
  catalogPickImage: 'catalog:pickImage',
  catalogClearImages: 'catalog:clearImages',
  catalogReset: 'catalog:reset',
  catalogGroup: 'catalog:group',
  catalogEditGroup: 'catalog:editGroup',
  catalogGroupPickImage: 'catalog:groupPickImage',
  catalogGroupFetch: 'catalog:groupFetch',
  // P2-07 : pages et regroupements
  pagesList: 'pages:list',
  pagesGet: 'pages:get',
  pagesSave: 'pages:save',
  pagesRemove: 'pages:remove',
  pagesOverview: 'pages:overview',
  pagesPreview: 'pages:preview',
  pagesReset: 'pages:reset',
  catalogPage: 'catalog:page',
  // P4-08 : parcours par source et par dossier (explorateur)
  catalogSources: 'catalog:sources',
  catalogFolder: 'catalog:folder',
  // P2-08 : listes
  listsList: 'lists:list',
  listsGet: 'lists:get',
  listsCreate: 'lists:create',
  listsRename: 'lists:rename',
  listsRemove: 'lists:remove',
  listsReorder: 'lists:reorder',
  listsAdd: 'lists:add',
  listsRemoveItems: 'lists:removeItems',
  listsMove: 'lists:move',
  catalogSearch: 'catalog:search',
  // P2-10 : gestion des fichiers
  filesRename: 'files:rename',
  filesMove: 'files:move',
  filesRemove: 'files:remove',
  filesCheck: 'files:check', // P4-09 : actions de l'explorateur
  // P3-03 : plugins
  pluginsList: 'plugins:list',
  pluginsSetEnabled: 'plugins:setEnabled',
  tvWatch: 'tv:watch', // P4-16 : chaîne désignée par sa clé, variante choisie par le service
  tvGuide: 'tv:guide', // P6-24a : programme des chaînes affichées, d'après leurs clés
  consoleSave: 'consoles:save', // P4-17 : consoles créées à la main et émulateur choisi
  consoleRemove: 'consoles:remove',
  consoleEmulators: 'consoles:emulators',
  consoleSetEmulator: 'consoles:setEmulator',
  gameEmulators: 'games:emulators',
  gameSetEmulator: 'games:setEmulator',
  gameLaunch: 'games:launchElement',
  gameDeleteElement: 'games:deleteElement',
  pluginsSettings: 'plugins:settings',
  pluginsSetSetting: 'plugins:setSetting',
  // P4-20 : fournisseurs d'infos des plugins
  pluginsMetadataProviders: 'plugins:metadataProviders',
  // P4-10 : mode secours
  rescueStart: 'rescue:start',
  rescueThemeOk: 'rescue:themeOk',
  assistantState: 'assistant:state', // P4-23 : ouvrir l'assistant du premier lancement, langues du système
  assistantFinish: 'assistant:finish', // P4-23 : assistant terminé ou passé
  // P3-07 : client des dépôts
  reposList: 'repos:list',
  reposRefresh: 'repos:refresh',
  reposPlugins: 'repos:plugins',
  reposInspect: 'repos:inspect',
  reposAdd: 'repos:add',
  reposRemove: 'repos:remove',
  pluginsInstall: 'plugins:install',
  pluginsConsent: 'plugins:consent',
  pluginsUpdate: 'plugins:update',
  pluginsUninstall: 'plugins:uninstall',
  // P5-01 : continuité pour les installations existantes
  pluginsContinuity: 'plugins:continuity',
  pluginsContinuitySeen: 'plugins:continuitySeen',
  // P5-04 : profils de manettes des plugins
  gamepadsProfiles: 'gamepads:profiles',
  // P5-20 : lecteurs externes des plugins
  externalPlayers: 'player:externalList',
  // P5-02 : palettes des plugins
  palettesList: 'palettes:list',
  // P4-27b : images des éléments servies aux thèmes avec code
  themesImages: 'themes:images',
  // P5-17b : bouclier de la barre du site, pour les extensions des vues web des plugins
  webToggleSite: 'web:toggleSite',
  // P7-11 : micro accordé ou refusé à un site
  webSetMicrophone: 'web:setMicrophone',
  // P6-18a : paroles du morceau lu par le lecteur de musique
  catalogLyrics: 'catalog:lyrics',
  // P7-06 : suite de lecture d'un fichier d'après les infos
  catalogPlaySequence: 'catalog:playSequence',
  // P6-12a : identifiants d'un emplacement de la bibliothèque, gardés par le processus principal
  librarySetCredentials: 'library:setCredentials',
  // P6-09a : jeton d'un serveur Jellyfin, Emby ou Plex de la bibliothèque, gardé par le processus principal
  librarySetToken: 'library:setToken',
  // P7-07 : fin de lecture, et accord de l'utilisateur pour qu'un plugin la reçoive
  usagePlaybackEnded: 'usage:playbackEnded',
  pluginsSetPlayback: 'plugins:setPlayback',
  // P7-08 : copies d'éléments distants
  copiesState: 'copies:state',
  copiesDownload: 'copies:download',
  copiesRemove: 'copies:remove',
  copiesPlayPath: 'copies:playPath',
  // P7-08b : accord de l'utilisateur pour un hôte non déclaré
  copiesAllowHost: 'copies:allowHost',
  pluginsForgetDownloadHost: 'plugins:forgetDownloadHost',
};

// Méthodes retirées en P4-24a2 (retrait de l'interface historique) : plus aucun appelant dans l'interface.
const REMOVED_METHODS: Record<string, string> = {
  bookmarkRemove: 'bookmarks:remove',
  gameDelete: 'games:delete',
  downloadsPickDir: 'downloads:pickDir',
  launchGamePath: 'games:launchPath',
  metaAll: 'meta:all',
  metaSet: 'meta:set',
  metaPickImage: 'meta:pickImage',
  metaReset: 'meta:reset',
  pickImageFile: 'image:pick',
  scrapeCancel: 'scrape:cancel',
  scrapeForget: 'scrape:forget',
  launchGame: 'games:launch',
  launchRom: 'emu:launch',
  listsGet: 'lists:get',
  listsRemoveItems: 'lists:removeItems',
  listsMove: 'lists:move',
  // P5-06 : détection de la box retirée (le choix de la box se fait par son pack).
  tvDetect: 'tv:detect',
  // P5-17b : le bloqueur devient le plugin `mire.adblock` (réglages du plugin ; bouclier : webToggleSite).
  adblockStatus: 'adblock:status',
  adblockSetEnabled: 'adblock:setEnabled',
  adblockToggleSite: 'adblock:toggleSite',
  adblockSetLists: 'adblock:setLists',
  adblockUpdate: 'adblock:update',
};

// Événements retirés : P5-06, détection de la box.
const REMOVED_EVENTS: Record<string, string> = { onTvDetected: 'tv-detected' };
const EXPECTED_EVENTS = Object.fromEntries(Object.entries(ORIGINAL_EVENTS).filter(([name]) => !(name in REMOVED_EVENTS)));

/** Méthodes de la table attendues : celles de l'ancien preload et celles ajoutées depuis, moins celles retirées. */
const EXPECTED_METHODS = Object.fromEntries(Object.entries({ ...ORIGINAL_METHODS, ...ADDED_METHODS }).filter(([name]) => !(name in REMOVED_METHODS)));

// Événements ajoutés après P1-08.
const ADDED_EVENTS: Record<string, string> = {
  onLanguageChange: 'i18n:changed', // P1-28 : changement de langue à chaud
  onPagesChange: 'pages:changed', // P2-07 : contenu d'une page changé
  onListsChange: 'lists:changed', // P2-08 : liste changée
  onFoldersChange: 'folders:changed', // P4-08 : sources ou dossiers changés (explorateur)
  onRescue: 'rescue:open', // P4-10 : ouvrir l'explorateur en mode secours
  onPluginsProgress: 'plugins:progress', // P3-07 : avancement d'une installation depuis un dépôt
  onPluginsContinuity: 'plugins:continuity-changed', // P5-01 : récapitulatif de la continuité changé
  onGamepadsChange: 'gamepads:changed', // P5-04 : profils de manettes changés
  onExternalPlayersChange: 'player:externalChanged', // P5-20 : lecteurs externes changés
  onPalettesChange: 'palettes:changed', // P5-02 : palettes des plugins changées
  onWebMicrophone: 'web-microphone', // P7-11 : le site affiché demande le micro
};

// Méthode de l'ancien preload qui ne passe pas par l'IPC.
const LOCAL_METHODS = ['pathForFile'];

// Contexte factice : les fabriques de handlers ne font que créer des fonctions, sans rien appeler.
const fakeContext = () => new Proxy({}, { get: () => () => undefined }) as unknown as MainContext;

describe('contrat IPC : la table', () => {
  it('reprend les 85 méthodes de l’ancien preload et leurs canaux, plus celles ajoutées depuis, moins celles retirées', () => {
    assert.equal(Object.keys(ORIGINAL_METHODS).length, 85);
    assert.deepEqual({ ...IPC_METHODS }, EXPECTED_METHODS);
  });

  it('les méthodes retirées (P4-24a2, P5-06, P5-17b) ne sont plus dans la table, ni leurs canaux', () => {
    assert.equal(Object.keys(REMOVED_METHODS).length, 22);
    for (const [name, channel] of Object.entries(REMOVED_METHODS)) {
      assert.equal(name in IPC_METHODS, false, name);
      assert.equal(Object.values<string>(IPC_METHODS).includes(channel), false, channel);
    }
  });

  it('reprend les 17 événements et leurs canaux, moins ceux retirés, plus les événements ajoutés depuis', () => {
    assert.equal(Object.keys(ORIGINAL_EVENTS).length, 17);
    assert.deepEqual({ ...IPC_EVENTS }, { ...EXPECTED_EVENTS, ...ADDED_EVENTS });
    for (const [name, channel] of Object.entries(REMOVED_EVENTS)) assert.ok(!(name in IPC_EVENTS) && !Object.values<string>(IPC_EVENTS).includes(channel));
  });

  it('n’emploie chaque canal qu’une fois', () => {
    const channels = Object.values(IPC_METHODS);
    assert.equal(new Set(channels).size, channels.length);
    const events = Object.values(IPC_EVENTS);
    assert.equal(new Set(events).size, events.length);
  });
});

describe('contrat IPC : window.api', () => {
  const calls: unknown[][] = [];
  const listeners = new Map<string, Set<(event: unknown, payload: unknown) => void>>();
  const ipc: IpcRendererLike = {
    invoke: async (channel, ...args) => {
      calls.push([channel, ...args]);
      return 'réponse';
    },
    on: (channel, listener) => {
      if (!listeners.has(channel)) listeners.set(channel, new Set());
      listeners.get(channel)!.add(listener);
    },
    removeListener: (channel, listener) => listeners.get(channel)?.delete(listener),
  };
  const api = createApi(ipc) as unknown as Record<string, (...args: unknown[]) => unknown>;

  it('a exactement les noms de l’ancien preload, plus les méthodes ajoutées', () => {
    const names = [...Object.keys(api), ...LOCAL_METHODS].sort();
    assert.deepEqual(names, [...Object.keys(EXPECTED_METHODS), ...Object.keys(EXPECTED_EVENTS), ...Object.keys(ADDED_EVENTS), ...LOCAL_METHODS].sort());
  });

  it('n’expose plus les méthodes retirées (P4-24a2)', () => {
    for (const name of Object.keys(REMOVED_METHODS)) assert.equal(name in api, false, name);
  });

  it('le preload expose createApi et pathForFile, et rien d’autre', () => {
    const source = fs.readFileSync(path.join(ROOT, 'src', 'preload', 'preload.js'), 'utf8');
    assert.match(source, /\.\.\.createApi\(ipcRenderer\)/);
    assert.match(source, /pathForFile: \(file\) =>/);
    // Aucun appel générique sur un canal choisi par la page.
    assert.doesNotMatch(source, /ipcRenderer\.(invoke|send|sendSync|on)\(/);
  });

  it('transmet le canal et tous les arguments', async () => {
    assert.equal(await api.webOpen('netflix', 'https://www.netflix.com/', { site: 1 }), 'réponse');
    assert.equal(await api.getConfig(), 'réponse');
    assert.deepEqual(calls, [['web:open', 'netflix', 'https://www.netflix.com/', { site: 1 }], ['config:get']]);
  });

  it('remet le contenu de l’événement au rappel, et renvoie de quoi se désabonner', () => {
    const received: unknown[] = [];
    const off = api.onDownload((p: unknown) => received.push(p)) as () => void;
    for (const listener of listeners.get('download')!) listener({ sender: null }, { id: 'a' });
    off();
    assert.equal(listeners.get('download')!.size, 0);
    assert.deepEqual(received, [{ id: 'a' }]);
  });
});

describe('contrat IPC : processus principal', () => {
  it('chaque méthode de la table a un handler et un seul, et chaque handler est dans la table', () => {
    const owners = new Map<string, string[]>();
    for (const [domain, factory] of Object.entries(DOMAINS)) {
      for (const name of Object.keys(factory(fakeContext()))) owners.set(name, [...(owners.get(name) || []), domain]);
    }
    const duplicated = [...owners].filter(([, domains]) => domains.length > 1);
    assert.deepEqual(duplicated, []);
    assert.deepEqual([...owners.keys()].sort(), Object.keys(IPC_METHODS).sort());
    for (const fn of Object.values(createHandlers(fakeContext()))) assert.equal(typeof fn, 'function');
  });

  it('enregistre un handler par canal', () => {
    const registered: string[] = [];
    registerHandlers({ handle: (channel) => registered.push(channel) }, IPC_METHODS, createHandlers(fakeContext()));
    assert.deepEqual(registered.sort(), Object.values(IPC_METHODS).sort());
  });

  it('refuse une implémentation manquante ou hors table', () => {
    const table = { a: 'x:a', b: 'x:b' };
    assert.throws(() => checkImplementations(table, { a: () => 1 }), /manquante \(b\)/);
    assert.throws(() => checkImplementations(table, { a: () => 1, b: () => 2, c: () => 3 }), /hors table \(c\)/);
    assert.doesNotThrow(() => checkImplementations(table, { a: () => 1, b: () => 2 }));
  });

  it('transmet les arguments et renvoie { ok: false, error } quand un handler échoue, comme avant', async () => {
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    const errors: unknown[][] = [];
    const consoleError = console.error;
    console.error = (...args: unknown[]) => errors.push(args);
    try {
      registerHandlers(
        { handle: (channel, fn) => handlers.set(channel, fn) },
        { add: 'calc:add', fail: 'calc:fail' },
        {
          add: async (a: number, b: number) => a + b,
          fail: () => {
            throw new Error('Panne.');
          },
        },
      );
      assert.equal(await handlers.get('calc:add')!({}, 2, 3), 5);
      assert.deepEqual(await handlers.get('calc:fail')!({}), { ok: false, error: 'Panne.' });
      assert.equal(errors[0][0], 'calc:fail');
    } finally {
      console.error = consoleError;
    }
  });

  it('chaque événement envoyé par le processus principal est dans la table, et inversement', () => {
    const sent = new Set<string>();
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(file);
        else if (/\.(js|ts)$/.test(entry.name)) {
          const source = fs.readFileSync(file, 'utf8');
          for (const m of source.matchAll(/(?:toUi|webContents\.send)\('([^']+)'/g)) sent.add(m[1]);
        }
      }
    };
    walk(path.join(ROOT, 'src', 'main'));
    assert.deepEqual([...sent].sort(), Object.values(IPC_EVENTS).sort());
  });
});
