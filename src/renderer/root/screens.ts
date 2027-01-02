/**
 * Racine de composition, création des écrans : coquille, accueil, Centre, assistant, Recherche, explorateur,
 * Réglages, vue de page, mode secours et vue web. Chaque écran reçoit ici ce qu'il doit lire (état, client API,
 * catalogues) ; les opérations qu'ils déclenchent sont celles des autres modules de la racine.
 */
import { pluralLabel, type PluralLabels } from '@mire/ui/utils';
import { onColor, safeColor } from '../core/colors.ts';
import { S } from '../state/index.ts';
import { api } from '../api/index.ts';
import { i18n, t } from '../i18n/index.ts';
import { focusFirst } from '../nav/focus.ts';
import { EXPLORER_VIEW, HOME_VIEW, PAGE_VIEW, SEARCH_VIEW, createShell } from '../shell/index.ts';
import { createPages } from '../pages/index.ts';
import { createHome } from '../home/index.ts';
import { createSearch } from '../search/index.ts';
import { createExplorer } from '../explorer/index.ts';
import { BUILTIN_THEMES } from '../themes/index.ts';
import { createRescue, createThemeWatch } from '../rescue/index.ts';
import { createCodeThemeHost } from '../themes/code/index.ts';
import { createThemeActions } from './theme-actions.ts';
import { themeResources } from './theme-resources.ts';
import type { Data } from '../controllers/types.ts';
import { answer } from './answer.ts';
import { availableSites, focusLost, onLanguageChange, themeText } from './common.ts';
import { go, render, takePendingFocus } from './navigation.ts';
import { loadChannelsForPage } from './tv.ts';
import { syncWeb } from './sites.ts';
import { getQueries, getRecent, rememberQuery } from './usage.ts';

/** Texte au pluriel des nouveaux écrans, d'après les formes (`one`, `other`…) d'une clé des catalogues. */
export function pluralOf(key: string, count: number): string {
  const forms = i18n.raw(key);
  return forms && typeof forms === 'object' ? pluralLabel(forms as PluralLabels, count, i18n.language || 'fr') : '';
}

/** Pages du menu ; avant leur première lecture, aucune (comme avant). */
const menuPages = () => shell.pages() ?? [];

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
  // Copie d'un élément distant (P7-08) ; une erreur n'en propose pas.
  copy: async (key) => {
    const r = await api.copiesState(key);
    return r && 'state' in r ? r : null;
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
  // Le thème Mire et ceux des plugins arrivent avec les palettes des plugins (`loadPluginPalettes`).
  themesReady: false,
  // Le thème des pages habille aussi l'accueil (P4-12) : même palette, mêmes polices, même fond.
  themed: [home.host],
  // Programme des chaînes affichées (P6-24a), heures dans la langue de l'interface.
  tvGuide: async (keys) => {
    const r = await api.tvGuide(keys);
    return 'available' in r ? r : null;
  },
  time: (ms) => new Date(ms).toLocaleTimeString(i18n.language || 'fr', { hour: '2-digit', minute: '2-digit' }),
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

// Thème avec son propre code (P4-27a) : son cadre remplace l'accueil et les pages ; les écrans du cœur s'affichent à
// sa place. Son chargement est suivi comme celui d'un thème (mode secours). Ses actions (P4-27b) ne sont permises que
// quand il est affiché.
export const codeTheme = createCodeThemeHost({
  host: document.body,
  app: () => document.querySelector<HTMLElement>('mire-app .app'),
  deps: { api, actions: createThemeActions({ active: () => codeTheme.visible() }), text: themeText, language: () => i18n.language },
  resources: themeResources,
  label: () => t('themes.codeFrame'),
  onLoad: (load) => themeWatch.load(load),
});
/** Adresse de la page d'entrée de chaque thème avec code, et son plugin, par identifiant (thèmes des plugins). */
let codeEntries = new Map<string, { url: string; plugin: string }>();

/** Thèmes avec code connus (palettes et thèmes des plugins reçus) : le cadre suit le thème choisi. */
export function setCodeThemes(entries: ReadonlyMap<string, { url: string; plugin: string }>): void {
  codeEntries = new Map(entries);
  applyCodeTheme();
}

function applyCodeTheme(): void {
  const id = pages.engine.current().id;
  const entry = codeEntries.get(id);
  codeTheme.apply(entry ? { id, ...entry } : null);
  codeTheme.show(S.section === HOME_VIEW || S.section === PAGE_VIEW);
}

/** Branche les écrans entre eux et sur les événements du processus principal. */
export function initScreens(): void {
  home.attach(pages.engine);
  pages.engine.onLoad((load) => themeWatch.load(load));
  pages.engine.onChange(() => applyCodeTheme());
  api.onRescue((req) => rescue.request(req));
}
