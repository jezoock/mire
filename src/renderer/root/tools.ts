/**
 * Racine de composition, écrans d'outils : Centre, assistant du premier lancement, Réglages et vue web. Comme ceux
 * de `screens.ts`, chacun reçoit ici ce qu'il doit lire ; les opérations qu'ils déclenchent sont celles des autres
 * modules de la racine.
 */
import { safeColor } from '../core/colors.ts';
import { ICON } from '../core/icons.ts';
import { $ } from '../core/dom.ts';
import { S } from '../state/index.ts';
import { toast } from '../ui/toast.ts';
import { api } from '../api/index.ts';
import { i18n, t } from '../i18n/index.ts';
import { focusFirst, restoreFocus } from '../nav/focus.ts';
import { callAction } from '../controllers/registry.ts';
import { CENTRE_VIEW, HOME_VIEW, SETTINGS_VIEW } from '../shell/index.ts';
import { homeOptions } from '../home/index.ts';
import { createWeb } from '../web/index.ts';
import { adblockStatusText, createSettings } from '../settings/index.ts';
import { consoleCards } from '../games/model.ts';
import { STEP_FOCUS, createAssistant } from '../assistant/index.ts';
import { createCentre } from '../centre/index.ts';
import type { Data } from '../controllers/types.ts';
import { answer } from './answer.ts';
import { controllers } from './ui.ts';
import { drmText, menuSettings, pluginPaletteChoices } from './config.ts';
import { loadCatalog, loadPlugins } from './centre.ts';
import { go } from './navigation.ts';
import { webShouldShow } from './sites.ts';
import { availableSites, focusLost, onLanguageChange, themeText } from './common.ts';
import { home, pages, shell } from './screens.ts';

/** Section de l'assistant du premier lancement (P4-23) : sans cible du routeur. */
export const ASSISTANT_VIEW = 'assistant';

// Centre (P4-18) : téléchargements et apps, rédigés par les catalogues d'après les données du processus principal.
export const centre = createCentre({
  t,
  language: () => i18n.language,
  downloads: () => S.downloads,
  torrentClient: () => S.dlSettings?.torrentClient,
  catalog: () => S.catalog,
  loadCatalog: () => loadCatalog(),
  apps: () => ({ picks: S.raPick, progress: S.storeProgress, consoles: S.config?.emulators ?? [] }),
  consoles: () => consoleCards(S.config?.emulators, t),
  // Plugins et dépôts (P4-19) : listes lues sans réseau ; seul « Rechercher des mises à jour » lit les dépôts en ligne.
  plugins: () => (S.plugins ? { ...S.plugins, progress: S.pluginProgress, sheet: S.pluginSheet } : null),
  loadPlugins: () => loadPlugins(),
  onLanguageChange,
  // Centre redessiné : le focus va où l'action l'a demandé (fiche ouverte, refermée) ; s'il était sur un bouton
  // retiré, au premier élément du contenu.
  onRendered: () => {
    if (S.section !== CENTRE_VIEW) return;
    const sel = centre.takeFocus();
    if (sel) return restoreFocus({ el: null, sel: `#view mire-centre ${sel}` });
    if (focusLost()) focusFirst();
  },
});

// Assistant du premier lancement (P4-23) : section sans cible du routeur, ouverte au démarrage d'une nouvelle
// installation ou depuis les Réglages ; il installe par les dépôts, comme le Centre.
export const assistant = createAssistant({
  t,
  language: () => i18n.language,
  show: () => go(ASSISTANT_VIEW, { focus: 'content' }),
  leave(to) {
    if (to === 'centre') {
      centre.showTab('plugins');
      shell.open('screen:center', { focus: 'content' });
    } else go(HOME_VIEW, { focus: 'content' });
  },
  onLanguageChange,
  // Étape changée : le focus va au premier choix (ou au bouton principal) ; s'il s'est perdu, au contenu.
  onRendered: () => {
    if (S.section !== ASSISTANT_VIEW) return;
    if (assistant.takeFocus()) return restoreFocus({ el: null, sel: `#view mire-assistant ${STEP_FOCUS}` });
    if (focusLost()) focusFirst();
  },
});

const showError = (err: Error) => toast(err.message, { duration: 6000 });

// Réglages (P4-20) : panneaux générés depuis le schéma des réglages et les manifestes des plugins, enregistrés dès
// qu'ils changent.
export const settings = createSettings({
  t,
  sources: () => {
    const config = S.config!;
    return {
      config,
      languages: i18n.available,
      sites: availableSites(),
      pageThemes: pages.engine.list().map((th) => ({ id: th.id, name: themeText(th.name), description: th.description ? themeText(th.description) : '' })),
      currentPageTheme: pages.engine.current().id,
      homeLists: (['rows', 'bars', 'sites'] as const).map((kind) => ({
        kind,
        label: t(`home.settings.${kind}`),
        items: homeOptions(config.ui.home, kind, { t, pages: shell.pages(), lists: home.lists(), sites: config.web, color: safeColor }),
      })),
      adblockStatus: S.adblock ? adblockStatusText(S.adblock, t, (d) => i18n.engine?.formatDate(d) ?? d.toLocaleDateString()) : '',
      drmStatus: drmText(),
      configPath: S.configPath,
      sourceStatus: S.sourceStatus as Data,
      gameSourceStatus: S.gameSourceStatus as Data,
      scanning: !!S.scanning,
      pluginPalettes: pluginPaletteChoices(),
    };
  },
  plugins: () => answer(api.pluginsSettings()),
  pages: () => answer(api.pagesOverview()),
  tags: () => answer(api.tagsOverview()),
  lists: () => answer(api.listsList()),
  pluginNames: async () => {
    const list = await api.pluginsList();
    return Object.fromEntries((Array.isArray(list) ? list : []).map((p) => [p.id, p.name]));
  },
  providers: () => answer(api.pluginsMetadataProviders()),
  onChange: (key, value) => controllers().settings.setValue({ key, value }).catch(showError),
  onOrder: (kind, keys) => controllers().settings.setOrder({ kind, keys }).catch(showError),
  onLanguageChange,
  // Réglages redessinés : le focus, s'il était sur un bouton retiré, va au premier élément du contenu.
  onRendered: () => {
    if (S.section === SETTINGS_VIEW && focusLost()) focusFirst();
  },
});

// Vue web (P4-16) : barre du site et place de la vue native, d'après l'état publié par le processus principal.
export const web = createWeb({
  t,
  icons: {
    back: ICON.chevL,
    forward: ICON.chevR,
    reload: ICON.reload,
    search: ICON.search,
    shield: ICON.shield,
    shieldOff: ICON.shieldOff,
    star: ICON.star,
    fullscreen: ICON.fullscreen,
    globe: ICON.globe,
    close: ICON.close,
  },
  adblock: () => !!S.adblock?.enabled,
  menu() {
    if (!document.body.classList.contains('menu-auto') || !document.body.classList.contains('menu-open')) return null;
    const r = $('#rail')?.getBoundingClientRect();
    return r ? { box: { x: r.left, y: r.top, width: r.width, height: r.height }, side: menuSettings().position } : null;
  },
  shouldShow: () => webShouldShow(),
  show: (id, bounds, focus) => api.webShow(id, bounds, focus),
  bounds: (bounds) => api.webBounds(bounds),
  hide: () => api.webHide(),
  onSite: (id, site) => callAction('mire-page', 'openRomSites', { consoleId: String(id).slice(4), site }),
  onLanguageChange,
});

/** Le focus arrive dans la barre du site (clic, flèches) : Mire a le clavier, la manette pilote la barre, plus le site. */
export function initTools(): void {
  web.host.addEventListener('focusin', () => {
    S.webFocused = false;
  });
}
