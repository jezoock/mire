/**
 * Racine de composition, contrôleurs (P4-04) : les opérations de la racine qu'ils demandent (`RootUi`), leur
 * création, les boîtes de dialogue (P4-06), les éditeurs (P4-22) et le message d'une action en échec.
 */
import { S, PAGE } from '../state/index.ts';
import { api } from '../api/index.ts';
import { t } from '../i18n/index.ts';
import { toast } from '../ui/toast.ts';
import * as dialogs from '../ui/dialogs.ts';
import { initDemoDialogs } from '../demo/index.ts';
import { createControllers, type Controllers } from '../controllers/index.ts';
import { setActionErrorHandler } from '../controllers/registry.ts';
import type { RootUi } from '../controllers/types.ts';
import { cardKeyOf, groupRefOf, initEditors } from '../editors/index.ts';
import { isGameBookmarkKey, isGameKey } from '../games/model.ts';
import { musicUi, playQueue, toggleAudio } from '../players/audio.ts';
import { videoUi } from '../players/video.ts';
import { imagesUi } from '../players/images.ts';
import { setVolume } from '../players/volume.ts';
import { EXPLORER_VIEW, SEARCH_VIEW, CENTRE_VIEW, PAGE_VIEW } from '../shell/index.ts';
import { levelKeysOf } from '../pages/model.ts';
import { explorer, pageThemes, pages, pluralOf, rescue, search, shell } from './screens.ts';
import { assistant, centre, settings } from './tools.ts';
import { back, go, render } from './navigation.ts';
import { openPageSettings, revealSettings, saveUi, setCfg } from './config.ts';
import { addSourceFolder, askSourceAddress, reloadScrape, removeSource, scan, startScrape } from './library.ts';
import { openExternal, openFileDialog, pauseAudio, playInContext, playRecent } from './playback.ts';
import { addRecent, getQueries, rememberQuery } from './usage.ts';
import { loadChannels, playChannel } from './tv.ts';
import { learnSearch, openBookmark, openRomBrowser, openSite, openTvWeb, openWeb, refreshWebBar, syncWeb } from './sites.ts';
import { bookmarkCurrentGame, bookmarkCurrentPage, downloadGameBookmark } from './bookmarks.ts';
import { addGame, afterStoreChange, loadCatalog, loadPlugins, updateDlBadge } from './centre.ts';

/** Pages créées, modifiées ou supprimées (P4-21) : le menu suit. */
export async function reloadPages(): Promise<void> {
  const list = await api.pagesList().catch(() => null);
  if (Array.isArray(list)) shell.setPages(list);
}

/**
 * Opérations de la racine demandées par les contrôleurs. Construites à la création des contrôleurs : les écrans
 * (`screens.ts`) existent alors.
 */
const createRootUi = (): RootUi => ({
  render,
  go,
  back,
  openPageSettings,
  revealSettings,
  confirm: dialogs.confirmDialog,
  selectedKey: () => cardKeyOf() ?? (S.section === EXPLORER_VIEW ? explorer.selectedKey() : null),
  selectedGroup: () => groupRefOf(document.activeElement, pages.route()),
  afterEdit: () => {
    if (S.section === SEARCH_VIEW) search.refresh();
  },
  reloadPages,
  afterConsolesChange(config) {
    S.config = config as typeof S.config;
    S.romsCache = {};
    S.romSites = {};
    render();
  },
  openFileDialog,
  scan,
  addSourceFolder,
  askSourceAddress,
  removeSource,
  startScrape,
  reloadScrape,
  pageLevelKeys: (key) => (S.section === PAGE_VIEW ? levelKeysOf(pages.current(), key) : []),
  playInContext,
  playRecent,
  playQueue: (list, i) => playQueue(list, i),
  pauseAudio,
  toggleAudio,
  openExternal,
  addRecent,
  video: videoUi,
  music: musicUi,
  images: imagesUi,
  setVolume: (v) => void setVolume(v),
  playChannel,
  loadChannels,
  downloadGameBookmark,
  addGame,
  openRomBrowser,
  openWeb,
  openTvWeb,
  openBookmark,
  bookmarkCurrentPage,
  bookmarkCurrentGame,
  learnSearch,
  syncWeb,
  refreshWebBar,
  getQueries,
  rememberQuery,
  search,
  explorer,
  settings,
  rescue: { themes: pageThemes, refresh: () => rescue.refresh() },
  assistant: {
    session: () => assistant.session(),
    refresh: (focus) => assistant.refresh(focus),
    open: () => assistant.open(),
    close: (to) => assistant.close(to),
  },
  updateDlBadge,
  loadCatalog,
  afterStoreChange,
  showCentreTab: (tab) => {
    centre.showTab(tab);
    if (S.section === CENTRE_VIEW) render();
  },
  setCfg,
  saveUi,
  loadPlugins,
  refreshCentre(focus) {
    if (focus) centre.focusAfterRender(focus);
    centre.refresh();
  },
  open: (target, opts) => shell.open(target, opts),
  cycle: (step) => shell.cycle(step),
  openPageGroup: (value) => pages.openGroup(value),
  openPagePath: (path) => pages.openPath(path),
  loadMorePage: () => pages.loadMore(),
  openSite,
});

let created: Controllers | null = null;

/** Les contrôleurs (créés par `initControllers`). */
export function controllers(): Controllers {
  if (!created) throw new Error('Contrôleurs pas encore créés');
  return created;
}

/** Boîtes de dialogue, contrôleurs, hôte des actions des jeux, éditeurs, message d'une action en échec. */
export function initControllers(): Controllers {
  // Boîtes de dialogue sur les composants (P4-06) : la vue web native se masque tant qu'une boîte est ouverte.
  dialogs.initDialogs({
    t,
    pickFile: () => api.pickFile('program') as Promise<string | null>,
    pickFolder: () => api.pickFolder() as Promise<string | null>,
    onOpenChange: () => syncWeb(),
    toastWithAction: (message, opts) => toast(message, opts),
  });
  initDemoDialogs();
  const C = createControllers({
    S,
    api,
    toast,
    t,
    plural: pluralOf,
    ui: createRootUi(),
    page: PAGE,
    dialogs: { act: dialogs.dialogAction, form: dialogs.openForm, pick: dialogs.pickCandidate },
  });
  created = C;
  // Jeux (P4-17) : hôte des actions de `mire-games` ; un jeu ouvre sa boîte (émulateur, lancer, infos, supprimer).
  document.body.appendChild(document.createElement('mire-games'));
  initEditors(
    document,
    (key: string) => (isGameKey(key) || isGameBookmarkKey(key) ? C.games.gameOptions({ key }) : C.editor.edit({ key })),
    (node: Element | null) => {
      const ref = groupRefOf(node, pages.route());
      if (ref) void C.editor.editGroup(ref);
      return ref;
    },
  );
  setActionErrorHandler((error, { tag, method }) => {
    console.error(`Action ${tag}.${method} :`, error);
    toast(t('app.errors.actionFailed'), { duration: 6000 });
  });
  return C;
}
