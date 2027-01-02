/**
 * Mire : lecteur multimédia et frontend de jeux.
 * Racine de composition du processus principal : crée les services dans l'ordre, les relie entre eux, enregistre
 * l'IPC et ouvre la fenêtre. La logique vit dans les modules ; ici, seulement le câblage.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  WebContentsView,
  components,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  protocol,
  safeStorage,
  session,
  shell,
  webContents,
} from 'electron';
import { path7za } from '7zip-bin';
import { MIME, isSiteAvailable, type SystemHint } from '@mire/shared';
import { BUILTIN_CATALOGS } from '@mire/shared/i18n';
import { createArchive } from './archive/index.ts';
import { runApp, setApplicationMenu, type PendingFiles, type Running } from './app/lifecycle.ts';
import { createRescue } from './app/rescue.ts';
import { createAssistant } from './app/assistant.ts';
import type { Config, MediaKind } from '@mire/shared';
import { createCatalog } from './catalog/index.ts';
import { createMetadataStore, defaultKnown, metadataContributors, metadataOrder } from './catalog/metadata.ts';
import type { Contributor } from './catalog/tags/engine.ts';
import { createOverrides } from './catalog/overrides.ts';
import { createTagEngine } from './catalog/tags/engine.ts';
import { createPages } from './catalog/pages/index.ts';
import { createSearch } from './catalog/search/index.ts';
import { createLists } from './catalog/lists/index.ts';
import { fileTagRules } from './catalog/tags/file-rules.ts';
import { createRegistry } from './catalog/tags/registry.ts';
import { createTargetFinder } from './catalog/targets.ts';
import { syncFeeds } from './catalog/sync.ts';
import { createCopyLinks } from './copies/links.ts';
import { copyRoots } from './copies/place.ts';
import { createCopies } from './copies/service.ts';
import { createConfigService } from './config/index.ts';
import { createDownloads } from './downloads/index.ts';
import { onDownloadFinished } from './games/download-finished.ts';
import { createGames } from './games/index.ts';
import { gameLocations } from './games/pc/locations.ts';
import { romLocations } from './games/roms/locations.ts';
import { gameConfigFeed } from './games/element-sources.ts';
import { createLanguageService, useLanguage } from './i18n/index.ts';
import { t } from './i18n/current.ts';
import { registerIpc } from './ipc/handlers/index.ts';
import { mainContext } from './ipc/main-context.ts';
import { createLibraryService } from './library/service.ts';
import { createLocationCredentials } from './library/credentials.ts';
import { attachPlayerCredentials } from './library/player-credentials.ts';
import { libraryLocations } from './library/locations.ts';
import { normalizePath } from './catalog/keys.ts';
import type { PluginBridges } from './plugins/bridges.ts';
import { createGuardedFetch, type GuardedFetchDeps } from './plugins/guarded-fetch.ts';
import { catalogFollow } from './files/follow.ts';
import { managedRoots } from './files/roots.ts';
import { createFolders } from './catalog/folders.ts';
import { createFilesService } from './files/service.ts';
import { registerMediaProtocol, registerMediaScheme } from './media-protocol/index.ts';
import {
  createContextHandler,
  createJournal,
  createPluginBridges,
  createPluginService,
  createPluginSettings,
  createPluginState,
  electronRunners,
  folderPicker,
  PLUGIN_SCHEME_PRIVILEGES,
  THEME_SCHEME,
  THEME_SCHEME_PRIVILEGES,
  themeProtocolHandler,
  createThemeImages,
  pluginStorages,
  safeStorageBox,
} from './plugins/index.ts';
import { createInstaller } from './repos/installer.ts';
import { createRepoClient } from './repos/client.ts';
import { createContinuity } from './plugins/continuity.ts';
import { createLanguageInstall } from './plugins/language-install.ts';
import { withWebApps } from './plugins/web-apps.ts';
import { OFFICIAL_REPOSITORY } from './repos/official.ts';
import { createRepositories } from './repos/repositories.ts';
import { createTrustStore, toConfig } from './repos/trust.ts';
import { createLauncher, createPlayers, type ExternalPlayerSpec } from './platform/index.ts';
import { createScraper, guessSystem } from './scrape/index.ts';
import { createWatchSearch } from './search/watch.ts';
import { createTaggerImages } from './plugins/tagger-images.ts';
import { createAccessPolicy } from './security/access-policy.ts';
import { allowedFiles, allowedRoots, libraryFolders } from './security/allowed.ts';
import { flushWithin } from './storage/json-store.ts';
import { dataPaths } from './storage/paths.ts';
import { createStore } from './store/index.ts';
import { createTv, createTvGuide, tvLocationKey, tvLocations } from './tv/index.ts';
import { tvConfigFeed } from './tv/element-sources.ts';
import { withTvServices } from './plugins/tv-services.ts';
import { siteConfigFeed } from './web/element-sources.ts';
import { createUsageService } from './usage/index.ts';
import {
  chromeLikeUserAgent,
  createMicrophoneChoices,
  createWebLayer,
  nativeUserAgent,
  WEB_PARTITION,
  type ViewLike,
  type WebManagerDeps,
} from './web/index.ts';
import { createDialogs } from './window/dialogs.ts';
import { createMainWindow } from './window/main-window.ts';

const PLATFORM = process.platform;

// Dossier de données isolé (tests de bout en bout, essais) : fixé avant toute lecture de config ou de cache
// (aucun module ne lit `userData` au chargement).
if (process.env.MIRE_USER_DATA) app.setPath('userData', process.env.MIRE_USER_DATA);

// Identité « Chrome » pour toute l'application, fixée avant la création de la moindre page (src/main/web/user-agent.ts).
const NATIVE_UA = nativeUserAgent(app.userAgentFallback, app.getName());
app.userAgentFallback = chromeLikeUserAgent(app.userAgentFallback, app.getName());

// Le schéma media:// sert les fichiers locaux à l'interface, avec gestion des plages (avance rapide). Le schéma
// mire-plugin:// (P3-03, ADR 0002) n'est servi que sur les sessions de l'hôte isolé des plugins, jamais sur celle de
// la fenêtre ni des vues web : il est enregistré ici parce qu'Electron n'accepte qu'un appel avant `ready`. Le schéma
// mire-theme:// (P4-27) sert les thèmes avec leur propre code au cadre isolé de la fenêtre.
registerMediaScheme(protocol, [PLUGIN_SCHEME_PRIVILEGES, THEME_SCHEME_PRIVILEGES]);

/** Crée les services dans l'ordre, les relie, enregistre l'IPC et ouvre la fenêtre (application prête). */
function start(pending: PendingFiles): Running {
  const userData = app.getPath('userData');
  const files = dataPaths(userData);
  const dist = (...parts: string[]) => path.join(__dirname, '..', ...parts);

  // Configuration et données d'usage (« Reprendre », positions, volume, recherches récentes).
  // Premier lancement (P4-23) : la configuration n'existe pas encore ; à lire avant que le service ne la crée.
  const fresh = !fs.existsSync(files.config);
  const config = createConfigService({ file: files.config });
  const usage = createUsageService({ file: files.usage });
  // Identifiants des emplacements de la bibliothèque (P6-12a) et jetons des serveurs (P6-09a) : gardés par le cœur,
  // chiffrés, hors de la configuration ; ceux d'un emplacement retiré partent avec lui.
  const libraryLocationsOf = (c: Config) => c.library.sources.map((s) => s.location);
  const credentials = createLocationCredentials({
    file: files.libraryCredentials,
    box: safeStorageBox(safeStorage),
    locations: () => libraryLocationsOf(config.get()),
  });
  config.onChange((next, prev) => {
    if (JSON.stringify(libraryLocationsOf(next)) !== JSON.stringify(libraryLocationsOf(prev))) credentials.prune(libraryLocationsOf(prev));
  });
  // Catalogue d'éléments : alimenté par les analyses de la bibliothèque ; l'interface historique ne s'en sert pas.
  const catalog = createCatalog({ dir: files.catalogSources });
  // Modifications faites à la main (tags, infos, images), qui reprennent l'ancien meta/meta.json.
  const find = createTargetFinder(catalog);
  const overrides = createOverrides({ file: files.catalogOverrides, legacyFile: files.meta, find });
  // Infos en ligne (fiches des fournisseurs), qui reprennent l'ancien scrape/db.json.
  // Fiches d'un fournisseur devenu un plugin (TMDB, P5-15) : montrées sous le fournisseur du plugin (`providerRenames`).
  const metadata = createMetadataStore({ file: files.catalogMetadata, legacyFile: files.scrapeDb, find });

  // L'interface ne peut lire que les dossiers de la bibliothèque, les dossiers de ROMs
  // et les fichiers ouverts explicitement (boîte de dialogue, glisser-déposer).
  const roots = () => allowedRoots(config.get(), [files.scrapeImg, files.metaImg, files.romCache]);
  const access = createAccessPolicy({ roots, files: () => allowedFiles(config.get()) });
  // Une configuration modifiée : racines autorisées recalculées, sites ouverts à jour.
  config.onChange((next) => {
    access.invalidate();
    web.refreshEntries(next);
  });

  // Fenêtre fermée : l'application se ferme, sauf sous macOS.
  const onClosed = () => (PLATFORM === 'darwin' ? undefined : app.quit());
  const pages = { preload: dist('preload', 'preload.js'), html: dist('renderer', 'index.html') };
  // Mode secours (P4-10) : ne choisit que le premier écran ; aucune option ne change la fenêtre, la CSP ni les accès.
  const rescue = createRescue({ argv: process.argv });
  const window = createMainWindow({ BrowserWindow, shell, nativeTheme, config, files: pages, web: () => web, onClosed, rescue });
  const { toUi } = window;
  // Lecteur (P6-12a, P6-09a) : identifiants ou jeton d'un emplacement protégé ajoutés aux requêtes de la page de l'interface.
  attachPlayerCredentials(session.defaultSession, {
    credentials,
    windowId: () => {
      const w = window.get();
      return w && !w.isDestroyed() ? w.webContents.id : null;
    },
  });

  // Chaque analyse de la bibliothèque alimente aussi le catalogue d'éléments ; un emplacement lu par un plugin
  // (P5-11a, sources des plugins plus bas) est laissé à ce plugin.
  // L'analyse attend aussi celles des sources des plugins (P5-11c), une fois les plugins démarrés : l'interface
  // historique reçoit les fichiers d'un dossier lu par un plugin depuis le catalogue.
  let pluginBridges: PluginBridges | undefined;
  let pluginsReady: () => void = () => {};
  const pluginsStart = new Promise<void>((resolve) => (pluginsReady = resolve));
  const library = createLibraryService({
    config,
    access,
    catalog,
    claimed: (k) => pluginBridges?.claimed(k) ?? false,
    pluginScans: () => pluginsStart.then(() => pluginBridges?.rescan()),
    pluginSubtitles: async (p) => (pluginBridges ? pluginBridges.subtitles(p) : []),
    // Sous-titres d'un emplacement protégé (P6-12a, P6-09a) : lus avec ses identifiants ou son jeton.
    credential: (url) => credentials.header(url),
    // Emplacement injoignable pour le plugin qui le lit (serveur éteint, disque débranché) : l'état de la source le dit.
    pluginFailure: (k) => pluginBridges?.failure(k) ?? null,
  });
  const dialogs = createDialogs({ dialog, window: window.get, itemFromPath: library.itemFromPath });
  // Façade de l'interface historique sur les modifications faites à la main.
  // Chaînes du service choisi (P5-06) : lues par les sources des plugins (pont créé plus bas), relues dans le catalogue.
  const tv = createTv({
    config,
    catalog,
    readers: {
      ready: () => pluginsStart.then(() => pluginBridges?.idle()),
      claimed: (key) => pluginBridges?.claimed(key) ?? false,
      rescan: (keys) => pluginBridges?.rescanLocations(keys) ?? Promise.resolve(),
      failure: (key) => pluginBridges?.failure(key) ?? null,
    },
  });

  // Programme des chaînes (P6-24a) : demandé aux plugins de programme (pont créé plus bas), chaînes de la liste ouverte.
  const tvGuide = createTvGuide({
    element: (key) => catalog.element(key),
    location: () => {
      const svc = tv.active();
      return svc ? tvLocationKey(svc.id) : null;
    },
    sources: () => pluginBridges?.tvGuideProviders() ?? [],
    log: (message) => console.warn(message),
  });

  // Lancement de programmes (jeux, émulateurs, lecteur externe) ; « réduire pendant le jeu ».
  const launcher = createLauncher({ shell, minimizeWhileRunning: window.minimizeWhileRunning });
  // Lecteurs externes (P5-20) : décrits par les plugins, branchés une fois le service des plugins créé.
  let pluginPlayers: () => ExternalPlayerSpec[] = () => [];
  const players = createPlayers({ launcher, shell, settings: () => config.get(), isAllowed: (file) => access.isAllowed(file), players: () => pluginPlayers() });

  // Langue de l'interface : réglage ui.language, ou langue du système ; l'interface suit ses changements.
  const i18n = createLanguageService({ config, systemLanguages: () => app.getPreferredSystemLanguages(), dev: !app.isPackaged });
  i18n.onChange((info) => toUi('i18n:changed', info));
  // Textes du processus principal (erreurs, boîtes de dialogue, boutique) dans la langue de l'interface.
  useLanguage(i18n);

  // Vues web intégrées (src/main/web/setup.ts). Les types « Like » décrivent le sous-ensemble d'Electron utilisé.
  const webLayer = createWebLayer({
    window: window.get as unknown as WebManagerDeps['window'],
    createView: (webPreferences) => new WebContentsView({ webPreferences }) as unknown as ViewLike,
    config,
    // Sites de jeux des plugins actifs (packs `romSites`, P5-07) ; sans plugin, aucun site proposé d'office.
    defaultRomSites: (system) => plugins.romSitesFor(system),
    guessSystem: (emu) => guessSystem(emu as SystemHint),
    downloads: () => downloads,
    openInBrowser: players.openInBrowser,
    toUi,
    components,
    session: () => session.fromPartition(WEB_PARTITION),
    ipcMain,
    preloadPath: dist('preload', 'web-preload.js'),
    pluginExtensions: { nativeUserAgent: NATIVE_UA, contentsFromId: (id) => webContents.fromId(id) },
    // Souris, clavier et micro (P7-11) : lus des plugins à chaque demande, jamais de la configuration.
    sites: { list: () => plugins.webApps(), microphone: createMicrophoneChoices(files.sitePermissions) },
  });
  const { web, drm } = webLayer;

  const games = createGames({
    config,
    access,
    launcher,
    downloads: () => downloads,
    scraper: () => scraper,
    romCacheDir: () => files.romCache,
    pickFile: dialogs.pickFile,
    toUi,
    // Jeux PC des dossiers de jeux (P5-13) : trouvés par les sources des plugins (pont créé plus bas).
    pcFolders: {
      rescan: () => pluginBridges?.rescan() ?? Promise.resolve(),
      claimed: (key) => pluginBridges?.claimed(key) ?? false,
      catalog,
    },
    // Dossiers et sources en ligne des consoles (P5-14a, P5-14b) : lus par les sources des plugins, comme les dossiers
    // de jeux PC ; une source en ligne injoignable donne le message du plugin.
    romFolders: {
      ready: () => pluginsStart.then(() => pluginBridges?.idle()),
      rescan: (keys) => pluginBridges?.rescanLocations(keys) ?? Promise.resolve(),
      claimed: (key) => pluginBridges?.claimed(key) ?? false,
      failure: (key) => pluginBridges?.failure(key) ?? null,
      catalog,
    },
  });

  // Lecture des données, puis services qui en dépendent.
  config.load();
  // Après la configuration : ceux d'un emplacement qui n'y est plus partent.
  credentials.load();
  credentials.prune();
  usage.load();
  catalog.load();
  // Après le catalogue : les fiches de l'ancien meta.json se rangent sous la clé de leur élément.
  const migrated = overrides.load();
  if (migrated)
    console.log(
      `Catalogue : infos modifiées à la main reprises (${migrated.matched} rattachées à un élément, ${migrated.unmatched.length} gardées sous leur ancienne clé).`,
    );
  const scraped = metadata.load();
  if (scraped)
    console.log(
      `Catalogue : infos en ligne reprises (${scraped.matched} rattachées à un élément, ${scraped.unmatched.length} gardées sous leur ancienne clé).`,
    );
  // Tags et infos effectifs, index ; les règles par extension et l'ordre des fournisseurs suivent la configuration.
  // Tags automatiques des plugins actifs (P3-03 ; séries, films, musique, consoles et photos sont des plugins inclus
  // depuis P5-09), branchés une fois l'hôte de plugins créé, plus bas ; puis infos en ligne : le moteur fait passer les
  // infos en ligne avant celles des tags automatiques, quel que soit l'ordre de la liste.
  // Fournisseurs d'infos des plugins actifs (P4-20) : après ceux du cœur, sauf ordre choisi dans les Réglages.
  let pluginTaggers: () => Contributor[] = () => [];
  let pluginProviders: () => string[] = () => [];
  const contributors = () => [
    ...pluginTaggers(),
    ...metadataContributors(metadata, metadataOrder(config.get().catalog, [...new Set([...defaultKnown(), ...pluginProviders()])])),
  ];
  const registry = createRegistry(t);
  const tags = createTagEngine({
    catalog,
    overrides,
    registry,
    rules: () => fileTagRules(config.get().catalog),
    contributors: contributors(),
  });
  config.onChange((next, prev) => {
    if (JSON.stringify(next.catalog?.fileTags) !== JSON.stringify(prev.catalog?.fileTags)) tags.refreshRules();
    if (JSON.stringify(next.catalog?.metadataProviders) !== JSON.stringify(prev.catalog?.metadataProviders)) tags.setContributors(contributors());
  });
  // Pages : définitions lues, rien n'est calculé avant la première demande ; les pages touchées sont annoncées.
  const catalogPages = createPages({ file: files.catalogPages, engine: tags, catalog, translate: t });
  catalogPages.load();
  catalogPages.onChange((ids) => toUi('pages:changed', { pages: ids }));
  // Listes : fichier lu ; un élément disparu ou revenu fait annoncer les listes qui le contiennent.
  const lists = createLists({ file: files.catalogLists, engine: tags });
  lists.load();
  lists.onChange((ids) => toUi('lists:changed', { lists: ids }));
  // Explorateur (P4-08) : parcours par source et par dossier, calculé à la demande.
  const folders = createFolders({ catalog, engine: tags, roots: () => managedRoots(config.get()), fs: fs.promises });
  folders.onChange(() => toUi('folders:changed', undefined));
  config.onChange((next, prev) => {
    if (JSON.stringify(managedRoots(next)) !== JSON.stringify(managedRoots(prev))) folders.changed();
  });
  // Gestion des fichiers (P2-10) : seulement sous les dossiers locaux de la configuration ; suppression vers la
  // corbeille. Le catalogue suit ; les éléments déplacés reviennent sous leur nouvelle clé à l'analyse suivante,
  // lancée peu après la dernière opération (une sélection de plusieurs fichiers ne lance qu'une analyse).
  let rescanTimer: NodeJS.Timeout | undefined;
  let rescanPlugins = false;
  const later = (plugins: boolean) => {
    clearTimeout(rescanTimer);
    rescanPlugins ||= plugins;
    rescanTimer = setTimeout(() => {
      const opts = { plugins: rescanPlugins };
      rescanPlugins = false;
      library.scan(opts).catch((err: Error) => console.error('Catalogue (fichiers) :', err.message));
    }, 2000);
  };
  const rescan = () => later(true);
  // Un plugin prend ou rend un emplacement : ses propres analyses sont déjà lancées, seul le catalogue du cœur suit.
  const rescanCore = () => later(false);
  // Copies d'éléments distants (P7-08) : quel fichier de la bibliothèque est la copie de quel élément.
  const copyLinks = createCopyLinks({ file: files.catalogCopies });
  copyLinks.load();
  const fileManager = createFilesService({
    roots: () => managedRoots(config.get()),
    ops: { trash: (p) => shell.trashItem(p) },
    follow: catalogFollow({ catalog, overrides, metadata, lists, usage, copies: copyLinks, rescan }),
  });
  // Recherche : textes préparés à la première recherche, puis suivis par le moteur de tags.
  const search = createSearch({ engine: tags, catalog, pages: catalogPages, registry, translate: t });
  // Hôte de plugins (P3-03) : plugins inclus (resources/plugins/) et installés (userData/plugins/). Leurs tags et
  // infos vont au registre, leurs textes au moteur de traduction, leurs tags automatiques au moteur de tags. Sans
  // plugin, rien n'est créé ni démarré. Leur contexte (P3-04) : client HTTP du cœur limité aux hôtes déclarés,
  // dossiers accordés par l'utilisateur (mémorisés dans l'état), stockage dans userData/plugin-data/<id>/, réglages
  // sous `plugins.<id>` dans la configuration (secrets chiffrés par safeStorage quand le système le permet).
  const pluginState = createPluginState(files.pluginState);
  const storages = pluginStorages(files.pluginData);
  const pickFolder = folderPicker(dialog, window.get, (id) => ({
    title: t('plugins.folder.title', { name: plugins.list().find((p) => p.id === id)?.name ?? id }),
    button: t('plugins.folder.button'),
  }));
  // Dépôts tiers et accords pour leurs plugins de code sensible (P3-08), hors de la configuration.
  const trust = createTrustStore({ file: files.repoTrust });
  const pluginSettings = createPluginSettings({
    read: () => config.get().plugins,
    write: (id, values) => config.update((d) => void (d.plugins = { ...(d.plugins ?? {}), [id]: values })),
    box: safeStorageBox(safeStorage),
  });
  const taggerImages = createTaggerImages({ dir: files.tagImg });
  // Ce qu'un plugin peut joindre en plus des hôtes de son manifeste : pour `ctx.http`, et pour la copie d'un de ses
  // éléments distants (P7-08).
  const pluginNetwork: GuardedFetchDeps = {
    // Adresses de la bibliothèque qu'il lit (serveur web, liste en ligne, P5-12), tant qu'elles y restent.
    origins: { list: (id) => pluginBridges?.assignedUrls(id) ?? [] },
    // Adresses saisies dans ses réglages `url` (P6-24b).
    entered: { list: (id) => plugins.settingUrls(id) },
    // Identifiants et jetons de ces emplacements (P6-12a, P6-09a) : ajoutés par le cœur, jamais remis au plugin.
    credentials: { header: (url, within) => credentials.header(url, within), covers: (url) => credentials.covers(url) },
  };
  const plugins = createPluginService({
    roots: {
      bundled: app.isPackaged ? path.join(process.resourcesPath, 'plugins') : path.join(__dirname, '..', '..', 'resources', 'plugins'),
      installed: files.plugins,
    },
    appVersion: app.getVersion(),
    languages: Object.keys(BUILTIN_CATALOGS),
    state: pluginState,
    journal: createJournal({ dir: files.pluginLogs }),
    // Dossiers d'un plugin : ceux que l'utilisateur lui a accordés, ceux de la bibliothèque qu'il lit (P5-11a), le
    // dossier d'une vidéo pendant qu'il en cherche les sous-titres (P5-11b), et les fichiers d'un lot de ses tags
    // automatiques qui lisent des fichiers (P6-02).
    context: createContextHandler({
      pickFolder,
      folders: {
        list: (id) => [
          ...new Set([
            ...pluginState.folders(id),
            ...(pluginBridges?.assignedFolders(id) ?? []),
            ...(pluginBridges?.lentFolders(id) ?? []),
            ...plugins.lentFiles(id),
          ]),
        ],
        add: pluginState.addFolder,
      },
      ...pluginNetwork,
      storage: storages.of,
    }),
    settings: pluginSettings,
    flush: storages.flush,
    dropData: storages.drop,
    tagRegistry: registry,
    setTexts: (key, texts) => i18n.setPluginTexts(key, texts),
    translate: t,
    locale: () => i18n.language(),
    runners: electronRunners(dist('plugin-host')),
    consented: (c) => trust.consented(c),
    onTaggersChange: () => tags.setContributors(contributors()),
    refresh: (keys) => tags.refresh(keys),
    // Pochette d'un tag automatique qui lit les fichiers (P6-01) : rangée avec les images du catalogue.
    saveTaggerImage: (id, image) => taggerImages.save(id, image),
    // Fichier prêté à un tag automatique : seulement s'il est vraiment sous un dossier de la bibliothèque (P7-02).
    lendable: async (file) => (await access.realInside(file, libraryFolders(config.get()))).ok,
  });
  // Client des dépôts (P3-07) : index du dépôt officiel (clé intégrée, `repos/official.ts`) et des dépôts tiers
  // (P3-08) gardés en cache pour le hors ligne ; aucun accès réseau tant que l'interface ne demande pas de mise à jour
  // (`reposRefresh`, Centre P4-18) ou n'ajoute pas de dépôt.
  const repos = createRepoClient({
    repositories: createRepositories({
      cacheDir: files.repoCache,
      repositories: () => [OFFICIAL_REPOSITORY, ...trust.repositories().map(toConfig)],
    }),
    trust,
    installer: createInstaller({ pluginsDir: files.plugins }),
    plugins,
    appVersion: app.getVersion(),
    locale: () => i18n.language(),
    translate: t,
    onProgress: (p) => toUi('plugins:progress', p),
  });
  // Continuité (P5-01) : fonctions devenues des plugins pour une installation existante (règles de la migration v10).
  // Plugins inclus activés après le démarrage des plugins ; plugins à installer installés depuis le dépôt officiel
  // dès que son index se lit en ligne. C'est le seul accès réseau aux dépôts sans demande de l'interface, et seulement
  // s'il reste une installation en attente.
  const continuity = createContinuity({
    file: files.pluginContinuity,
    config,
    plugins,
    repos,
    translate: t,
    secrets: pluginSettings,
    onChange: (summary) => toUi('plugins:continuity-changed', summary),
  });
  // Pack de la langue du système installé d'office depuis le dépôt officiel (P5-08b) : un essai par lancement, après
  // la continuité (une installation à la fois), sans accès réseau si aucune langue ne manque.
  const languageInstall = createLanguageInstall({
    file: files.pluginLanguages,
    config,
    systemLanguages: () => app.getPreferredSystemLanguages(),
    available: () => i18n.snapshot().available.map((l) => l.code),
    plugins,
    repos,
  });
  // Thèmes avec leur propre code (P4-27) : `mire-theme://` sur la session de la fenêtre seulement (celle par défaut),
  // pour les seuls thèmes actifs qui ont une page d'entrée. Images des éléments (P4-27b) : par jeton, sous `/_core/`.
  const codeTheme = (id: string) => plugins.codeThemes().find((th) => th.id === id) ?? null;
  const themeImages = createThemeImages({ theme: codeTheme, element: (key) => tags.element(key), allowed: access.isAllowed });
  protocol.handle(
    THEME_SCHEME,
    themeProtocolHandler(codeTheme, (theme, kind, token) => (kind === 'image' ? themeImages.resolve(theme, token) : null)),
  );
  pluginTaggers = plugins.taggerContributors;
  pluginPlayers = plugins.externalPlayers;
  pluginProviders = () => plugins.metadataProviders().map((p) => p.id);
  // Palettes des plugins (P5-02) : fond de la fenêtre, et l'interface les redemande.
  const palettesChanged = () => {
    window.setPalettes((id) => plugins.palettes().palettes.find((p) => p.id === id) ?? null);
    toUi('palettes:changed');
  };
  plugins.onContributionsChange((kinds) => {
    if (kinds.includes('metadata')) tags.setContributors(contributors());
    // Thèmes des plugins (P5-10) : même canal que les palettes ; l'interface redemande les deux.
    if (kinds.includes('palettes') || kinds.includes('themes')) palettesChanged();
    // Profils de manettes (P5-04) : l'interface les redemande.
    if (kinds.includes('gamepads')) toUi('gamepads:changed');
    // Packs de langue (P5-08) : langues proposées par le sélecteur ; la langue retenue peut changer (`i18n:changed`).
    if (kinds.includes('languages')) {
      i18n.setLanguagePacks(plugins.languagePacks());
      languageInstall.observe();
    }
    // Pages prêtes à l'emploi (P5-03) : celles des plugins actifs ; le menu et l'Accueil se rafraîchissent par `pages:changed`.
    if (kinds.includes('pages')) catalogPages.setBuiltin(plugins.pageDefinitions());
    // Services de streaming (P5-05) : les sites de la configuration suivent les plugins actifs.
    if (kinds.includes('webApps')) {
      syncWebApps();
      webLayer.sitesChanged();
    }
    // Packs de box (P5-06) : les services de télévision de la configuration suivent les plugins actifs.
    if (kinds.includes('packs')) syncTvServices();
    // Lecteurs externes (P5-20) : l'interface montre ou cache son bouton.
    if (kinds.includes('apps')) toUi('player:externalChanged');
    // Extensions des vues web (P5-17) : un plugin installé, activé ou désactivé agit aussitôt, sans redémarrer.
    if (kinds.includes('webExtensions')) webLayer.syncPluginExtensions(plugins.local('webExtensions'));
    // Fournisseurs de téléchargements (P5-18) : de même ; les fiches qui les attendaient reprennent.
    if (kinds.includes('downloaders')) void downloads.setProviders(plugins.local('downloaders'));
  });
  catalogPages.setBuiltin(plugins.pageDefinitions());
  // Services de streaming des plugins (P5-05) : ajoutés, mis à jour ou masqués dans `config.web` ; sans changement,
  // rien n'est écrit (donc pas de boucle avec l'abonnement à la configuration).
  // Seulement une fois les plugins démarrés : avant, le registre est vide et tous les services paraîtraient absents.
  let pluginsStarted = false;
  function syncWebApps(): void {
    if (!pluginsStarted) return;
    const next = withWebApps(config.get(), plugins.webApps());
    if (next !== config.get()) config.update(() => next);
  }
  config.onChange(() => setImmediate(syncWebApps));
  // Services de télévision des packs de box (P5-06) : même règle que les services de streaming.
  function syncTvServices(): void {
    if (!pluginsStarted) return;
    const next = withTvServices(config.get(), plugins.tvServices());
    if (next !== config.get()) config.update(() => next);
  }
  config.onChange(() => setImmediate(syncTvServices));
  // Sources, infos en ligne et recherche des plugins (P3-04) : catalogue, moteur d'infos, `pluginBridges.search`.
  // Emplacements de la bibliothèque (P5-11a) : proposés aux sources des plugins ; quand un plugin en prend ou en rend
  // un, la bibliothèque du cœur est analysée de nouveau pour retirer ou retrouver ses propres éléments.
  const bridges = createPluginBridges({ service: plugins, catalog, onClaimsChange: rescanCore });
  pluginBridges = bridges;
  // Dossiers de jeux PC (P5-13), dossiers des consoles (P5-14a) et service de télévision choisi (P5-06) : proposés aux
  // sources des plugins de la même façon, avec le type `game`, `rom` ou `tv`.
  const syncLocations = (cfg: Config) =>
    void bridges.setLocations([
      ...libraryLocations(cfg.library.sources),
      ...gameLocations(cfg.gameSources),
      ...romLocations(cfg.emulators),
      ...tvLocations(cfg.tv),
    ]);
  syncLocations(config.get());
  // Les consoles des plugins donnent leurs repères de jeux en dossier aux emplacements (P7-10).
  plugins.onContributionsChange((kinds) => {
    if (kinds.includes('systems')) syncLocations(config.get());
  });
  config.onChange((next, prev) => {
    const where = (c: Config) => JSON.stringify([c.library.sources, c.gameSources, romLocations(c.emulators), tvLocations(c.tv)]);
    if (where(next) !== where(prev)) syncLocations(next);
  });
  i18n.onChange((info) => plugins.emit('language', { language: info.language }));
  // Une fiche enregistrée (ou oubliée) recalcule son élément ; une adresse analysée retrouve sa fiche.
  metadata.onChange((keys) => tags.refresh(keys));
  catalog.onChange(({ added }) => {
    if (added.length) metadata.adopt(added.map((k) => catalog.get(k)).filter((e) => !!e));
  });
  // Jeux ajoutés à la main, marque-pages, sites, portail de télévision : leurs éléments suivent la configuration ;
  // les consoles, dossiers de jeux et services qui n'y sont plus quittent le catalogue (P2-03). Après le moteur et
  // l'abonnement ci-dessus : un élément qui arrive retrouve aussitôt les fiches gardées sous son ancienne clé.
  const syncConfig = (cfg: Config) => {
    try {
      syncFeeds(catalog, [gameConfigFeed(cfg), tvConfigFeed(), siteConfigFeed(cfg)]);
    } catch (err) {
      console.error('Catalogue (configuration) :', (err as Error).message);
    }
  };
  syncConfig(config.get());
  config.onChange((next) => syncConfig(next));
  const sevenZipPath = path7za.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  const archive = createArchive({ sevenZipPath, copyPath: files.sevenZip });
  const scraper = createScraper({
    dataDir: userData,
    getConfig: config.get,
    listRoms: games.listRoms,
    onProgress: (p) => toUi('scrape-progress', p),
    store: metadata.scrapeStore,
    extraProviders: bridges.metadataProviders,
    onClear: bridges.forgetImages,
    ready: () => pluginsStart,
  });
  // Configuration lue et dossier d'images créé : les racines autorisées se calculeront à la première question.
  access.invalidate();
  const store = createStore({
    dataDir: userData,
    defaultRomsRoot: path.join(app.getPath('documents'), 'Mire', 'ROMs'),
    getConfig: config.get,
    saveConfig: config.replace,
    onProgress: (p) => toUi('store-progress', p),
    extract: archive.extract,
    // Émulateurs des plugins (P5-19) : le cœur n'en a plus aucun.
    emulators: () => plugins.emulators(),
    freeGames: () => plugins.freeGames(),
    paths: { home: app.getPath('home'), documents: app.getPath('documents'), appData: app.getPath('appData') },
  });
  // Copies d'éléments distants (P7-08) : demandées avec les droits du plugin de leur source (un plugin désactivé n'en a
  // plus), rangées dans un dossier de la bibliothèque ; seul ce dossier est analysé de nouveau.
  // Hôtes acceptés par l'utilisateur (P7-08b) : ici seulement, jamais pour `ctx.http`.
  const networkOf = (id: string) => {
    const granted = plugins.permissionsOf(id);
    return granted ? createGuardedFetch(pluginNetwork, id, granted, plugins.downloadHosts(id) ? () => plugins.downloadHosts(id) ?? [] : undefined) : null;
  };
  const copies = createCopies({
    links: copyLinks,
    element: (key) => tags.element(key),
    find,
    access: (id, url) => networkOf(id)?.access(url) ?? 'refused',
    consent: { allow: (id, host) => plugins.allowDownloadHost(id, host), nameOf: (id) => plugins.list().find((p) => p.id === id)?.name ?? id },
    inLibrary: async (file) => (await access.realInside(file, libraryFolders(config.get()))).ok,
    downloads: () => downloads,
    trash: (file) => fileManager.remove(file),
  });
  const downloads = createDownloads({
    dataDir: userData,
    getConfig: config.get,
    getSession: () => session.fromPartition(WEB_PARTITION),
    extract: archive.extract,
    shell,
    defaultDir: path.join(app.getPath('downloads'), 'Mire'),
    onChange: (item) => toUi('download', item),
    // Marque-pages de jeux et annonce « jeu ajouté » (src/main/games/download-finished.ts).
    onFinished: onDownloadFinished({ onBookmarkDownloaded: games.onBookmarkDownloaded, list: () => downloads.list(), toUi }),
    // Ajout sans personne pour en lire le résultat (fichier .torrent reçu, marque-page) : annoncé comme un lien ajouté.
    onAddFailed: (r) => toUi('download-added', r),
    elements: {
      describe: copies.describe,
      open: async (id, url, init) => {
        const network = networkOf(id);
        if (!network) throw new Error(`Plugin inactif : ${id}`);
        return network.fetch(new URL(url), { method: 'GET', ...init });
      },
      roots: (kind: MediaKind) => copyRoots(config.get(), kind),
      onCopied: ({ key, url, file, root }) => {
        copyLinks.add(key, url, file);
        void bridges.rescanLocations([normalizePath(root)]).catch((err: Error) => console.error('Copies :', err.message));
      },
    },
  });
  downloads.start().catch((err) => console.error('Téléchargements :', err.message));
  // Menu de macOS dans la langue de Mire, reconstruit quand elle change.
  const applyMenu = () => setApplicationMenu(Menu, PLATFORM, (key, vars) => i18n.t(key, vars), app.getName());
  applyMenu();
  if (PLATFORM === 'darwin') i18n.onChange(applyMenu);
  registerMediaProtocol(protocol, { realFile: access.realFile, mimeType: (file) => MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  // Extensions des plugins branchées sur la session des vues web, Widevine.
  webLayer.start();

  // Les handlers IPC (src/main/ipc/handlers/) reçoivent les services par leur contexte.
  const services = {
    config,
    usage,
    i18n,
    catalog,
    findTarget: find,
    tags,
    pages: catalogPages,
    lists,
    folders,
    search,
    fileManager,
    plugins,
    repos,
    continuity,
    themeImages,
    access,
    window,
    pending,
    files,
    library,
    dialogs,
    web,
    setMicrophone: webLayer.setMicrophone,
    scraper,
    store,
    downloads,
    copies,
    credentials,
  };
  // « Où regarder » : recherche d'un plugin (P5-15), rapprochée des sites configurés.
  const searchStreaming = createWatchSearch({
    search: pluginBridges.search, // Un service dont le plugin est désactivé ou absent n'est plus proposé (P5-05).
    sites: () => config.get().web.filter(isSiteAvailable),
  });
  // Assistant du premier lancement (P4-23) : ouvert au démarrage d'une nouvelle installation, jusqu'à la fin ou « Passer ».
  const assistant = createAssistant({ file: files.assistant, fresh, systemLanguages: () => app.getPreferredSystemLanguages() });
  registerIpc(
    ipcMain,
    mainContext({
      ...services,
      electron: { app, dialog, shell },
      // Lecteur externe : la copie d'un élément distant plutôt que son adresse (P7-08).
      players: {
        ...players,
        playExternal: async (target: unknown, title?: unknown, start?: unknown) =>
          players.playExternal(typeof target === 'string' ? await copies.playPath(target) : target, title, start),
      },
      tv: { ...tv, guide: tvGuide.request },
      drm,
      games,
      searchStreaming,
      rescue,
      assistant,
    }),
  );
  window.open();
  // Après la fenêtre : la découverte et le démarrage des plugins ne retardent pas l'affichage.
  // Code sensible des plugins inclus ou officiels (P3-05, P5-17, P5-18) : extensions des vues web et fournisseurs de
  // téléchargements, suivis ensuite à chaque changement des plugins.
  plugins
    .start()
    .then(() => {
      webLayer.syncPluginExtensions(plugins.local('webExtensions'));
      void downloads.setProviders(plugins.local('downloaders'));
      // Sans attendre : les installations en attente dépendent du réseau.
      void continuity.start().finally(() => languageInstall.start());
    })
    .catch((err: Error) => console.error('Plugins :', err.message))
    // Plugins démarrés : une palette choisie toujours absente est désormais manquante (P5-02).
    .finally(() => {
      pluginsStarted = true;
      pluginsReady();
      // Le premier site ouvert n'attend plus les extensions des plugins (bloqueur de publicités).
      webLayer.pluginsStarted();
      syncWebApps();
      syncTvServices();
      palettesChanged();
    });

  return {
    async onSecondInstance(paths) {
      if (!window.bringToFront()) return;
      const items = (await Promise.all(paths.map(library.itemFromPath))).filter(Boolean);
      if (items.length) toUi('open-files', items);
    },
    onActivate() {
      if (!BrowserWindow.getAllWindows().length) window.open();
    },
    beforeQuit() {
      downloads.stop().catch(() => {});
      const flushes = [scraper, downloads, usage, catalog, overrides, metadata, languageInstall].map((m) => () => m.flush());
      flushes.push(() => plugins.stop());
      return flushWithin(flushes, 2000);
    },
  };
}

runApp({ app, platform: PLATFORM, argv: process.argv, packaged: app.isPackaged, start });
