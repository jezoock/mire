/**
 * Racine de composition, création des écrans : coquille, accueil, Centre, assistant, Recherche, explorateur,
 * Réglages, vue de page, mode secours et vue web. Chaque écran reçoit ici ce qu'il doit lire (état, client API,
 * catalogues) ; les opérations qu'ils déclenchent sont celles des autres modules de la racine.
 */
import { isSiteAvailable } from '@mire/shared';
import { pluralLabel, type PluralLabels } from '@mire/ui/utils';
import { onColor, safeColor } from '../core/colors.ts';
import { ICON } from '../core/icons.ts';
import { $ } from '../core/dom.ts';
import { S } from '../state/index.ts';
import { toast } from '../ui/toast.ts';
import type { Data } from '../controllers/types.ts';
import { api } from '../api/index.ts';
import { i18n, t } from '../i18n/index.ts';
import { focusFirst, restoreFocus } from '../nav/focus.ts';
import { callAction } from '../controllers/registry.ts';
import { CENTRE_VIEW, EXPLORER_VIEW, HOME_VIEW, PAGE_VIEW, SEARCH_VIEW, SETTINGS_VIEW, createShell } from '../shell/index.ts';
import { createPages } from '../pages/index.ts';
import { createHome, homeOptions } from '../home/index.ts';
import { createSearch } from '../search/index.ts';
import { createWeb } from '../web/index.ts';
import { createExplorer } from '../explorer/index.ts';
import { adblockStatusText, createSettings } from '../settings/index.ts';
import { consoleCards } from '../games/model.ts';
import { STEP_FOCUS, createAssistant } from '../assistant/index.ts';
import { createCentre } from '../centre/index.ts';
import { BUILTIN_THEMES } from '../themes/index.ts';
import { createRescue, createThemeWatch } from '../rescue/index.ts';
import { answer } from './answer.ts';
import { controllers } from './ui.ts';
import { drmText, menuSettings, pluginPaletteChoices } from './config.ts';
import { loadCatalog, loadPlugins } from './centre.ts';
import { go, render, takePendingFocus } from './navigation.ts';
import { loadChannelsForPage } from './tv.ts';
import { syncWeb, webShouldShow } from './sites.ts';
import { getQueries, getRecent, rememberQuery } from './usage.ts';

/** Section de l'assistant du premier lancement (P4-23) : sans cible du routeur. */
export const ASSISTANT_VIEW = 'assistant';

/** Texte au pluriel des nouveaux écrans, d'après les formes (`one`, `other`…) d'une clé des catalogues. */
export function pluralOf(key: string, count: number): string {
  const forms = i18n.raw(key);
  return forms && typeof forms === 'object' ? pluralLabel(forms as PluralLabels, count, i18n.language || 'fr') : '';
}

/** Pages du menu ; avant leur première lecture, aucune (comme avant). */
const menuPages = () => shell.pages() ?? [];
const onLanguageChange = (listener: () => void) => i18n.onChange(listener);
const availableSites = () => (S.config?.web ?? []).filter(isSiteAvailable);
/** Le focus s'est perdu (élément retiré, rien de focalisé). */
const focusLost = () => {
  const a = document.activeElement;
  return !a || a === document.body || !a.isConnected;
};

/* ---------- Coquille (P4-07) : menu, en-tête et aide de la manette, dans <mire-app> (shell/) ---------- */

export const shell = createShell({
  t,
  language: () => i18n.language,
  onLanguageChange,
  show: (section, { focus }) => go(section, { focus }),
  // Le menu rétractable s'ouvre ou se ferme : la vue web se replace.
  onLayout: () => {
    if (S.section === 'web') syncWeb();
  },
});

// Accueil (P4-12) : ses rangées, tirées des réglages de l'accueil, du catalogue et de « Reprendre ».
export const home = createHome({
  t,
  plural: pluralOf,
  raw: (key) => i18n.raw(key),
  language: () => i18n.language,
  settings: () => S.config?.ui?.home,
  pages: () => shell.pages(),
  lists: () => answer(api.listsList()),
  level: (id, path) => answer(api.catalogPage(id, path, null)),
  element: (key) => answer(api.catalogElement(key)),
  // « Reprendre » : la copie locale de la liste, que le contrôleur `mire-home` relit pour reprendre une lecture.
  recent: () => {
    const list = getRecent();
    S.recent = list as unknown as Data[];
    return list;
  },
  sites: availableSites,
  openSites: () => new Set(S.webSessions.map((x) => x.id)),
  color: safeColor,
  ink: onColor,
  onLanguageChange,
  onPagesChange: (listener) => api.onPagesChange(listener),
  // Rangées rendues : le focus va au contenu s'il était demandé, ou s'il s'est perdu.
  onRendered: () => {
    if (S.section !== HOME_VIEW) return;
    if (takePendingFocus()) focusFirst();
  },
});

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

// Recherche (P4-13) : le catalogue groupé par page, « Où regarder » et les sites, rédigés par les catalogues.
export const search = createSearch({
  t,
  raw: (key) => i18n.raw(key),
  catalog: (q) => answer(api.catalogSearch(q)),
  watch: (q) => api.searchStreaming(q),
  pages: menuPages,
  sites: availableSites,
  color: safeColor,
  ink: onColor,
  recent: () => getQueries(),
  remember: (q) => rememberQuery(q),
  onLanguageChange,
  // Recherche redessinée : le focus, s'il était sur une carte retirée, va au champ.
  onRendered: () => {
    if (S.section === SEARCH_VIEW && focusLost()) search.focusField();
  },
});

// Explorateur (P4-08) : tout le catalogue en colonnes (pages, listes, tags, sources, dossiers), puis l'aperçu d'un élément.
export const explorer = createExplorer({
  t,
  plural: pluralOf,
  pages: menuPages,
  lists: () => answer(api.listsList()),
  tags: () => answer(api.tagsList()),
  level: (id, path, cursor) => answer(api.catalogPage(id, path, cursor)),
  element: (key) => answer(api.catalogElement(key)),
  sources: () => answer(api.catalogSources()),
  folder: (source, path, cursor) => answer(api.catalogFolder(source, path, cursor)),
  check: async (paths) => {
    const r = await api.filesCheck(paths);
    return Array.isArray(r) ? r : null;
  },
  onLanguageChange,
  onPagesChange: (listener) => {
    api.onPagesChange(listener);
    api.onListsChange(listener);
    api.onFoldersChange(listener);
  },
  shown: () => S.section === EXPLORER_VIEW,
  // Colonnes redessinées : le focus, s'il était sur une ligne retirée, revient à la première colonne.
  onRendered: () => {
    if (S.section === EXPLORER_VIEW && focusLost()) explorer.focusFirst();
  },
});

/** Nom et description d'un thème des pages : une clé de catalogue, ou un texte tel quel. */
const themeText = (n: string | { key: string }) => (typeof n === 'string' ? n : t(n.key));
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

// Pages de la coquille (P4-11) : la vue de page, remplie d'après la route et le thème choisi.
export const pages = createPages({
  router: shell.router,
  pages: () => shell.pages(),
  level: (id, path, cursor) => answer(api.catalogPage(id, path, cursor)),
  onPagesChange: (listener) => api.onPagesChange(listener),
  t,
  raw: (key) => i18n.raw(key),
  onLanguageChange,
  themes: BUILTIN_THEMES,
  // Le thème des pages habille aussi l'accueil (P4-12) : même palette, mêmes polices, même fond.
  themed: [home.host],
  // Niveau rendu : titre de l'en-tête ; le focus, s'il était sur une carte retirée, va au premier élément du contenu.
  onLoaded: () => {
    if (S.section !== PAGE_VIEW) return;
    loadChannelsForPage();
    render();
    if (focusLost()) focusFirst();
  },
});

/** Thèmes des pages, nommés dans la langue de l'interface. */
export const pageThemes = () => pages.engine.list().map((th) => ({ id: th.id, name: themeText(th.name) }));

// Mode secours (P4-10) : bandeau au-dessus de l'explorateur, qui s'ouvre sur une demande ou quand le thème ne
// s'affiche pas (introuvable, fichier en échec, délai dépassé). Un thème affiché sans souci le signale au processus
// principal, pour qui les plantages précédents ne comptent plus.
export const rescue = createRescue({
  t,
  themes: () => {
    const cur = pages.engine.current().id;
    return pageThemes().map((th) => ({ ...th, current: th.id === cur }));
  },
  themeName: (id) => pageThemes().find((th) => th.id === id)?.name ?? id,
  openExplorer: () => go(EXPLORER_VIEW, { focus: 'content' }),
  onLanguageChange,
});

const themeWatch = createThemeWatch({
  onFail: (req) => rescue.request(req),
  onStable: () => {
    void api.rescueThemeOk();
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

/** Branche les écrans entre eux et sur les événements du processus principal. */
export function initScreens(): void {
  home.attach(pages.engine);
  pages.engine.onLoad((load) => themeWatch.load(load));
  api.onRescue((req) => rescue.request(req));
  // Le focus arrive dans la barre (clic, flèches) : Mire a le clavier, la manette pilote la barre et non plus le site.
  web.host.addEventListener('focusin', () => {
    S.webFocused = false;
  });
}
