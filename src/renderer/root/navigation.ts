/**
 * Racine de composition, navigation entre les écrans : la section affichée, son hôte dans `#view`, l'en-tête, le
 * focus demandé au contenu, le retour, et l'horloge. Chaque écran garde son hôte : il est replacé, jamais réécrit.
 */
import { $ } from '../core/dom.ts';
import { S } from '../state/index.ts';
import { api } from '../api/index.ts';
import { focusSelectorOf } from '../nav/spatial.ts';
import { focusFirst } from '../nav/focus.ts';
import { pendingFocusDue } from '../nav/targets.ts';
import { DEMO_SECTION, demoTitle, isDemoHash, loadDemoTexts, viewDemo } from '../demo/index.ts';
import { CENTRE_VIEW, EXPLORER_VIEW, HOME_VIEW, PAGE_VIEW, SEARCH_VIEW, SETTINGS_VIEW, legacySectionOf } from '../shell/index.ts';
import { codeTheme, explorer, home, pages, rescue, search, shell } from './screens.ts';
import { ASSISTANT_VIEW, assistant, centre, settings, web } from './tools.ts';
import { fillDrmStatus, refreshAdblock } from './config.ts';
import { loadChannels } from './tv.ts';
import { openWebHome, renderRailSessions, syncWeb, webHome } from './sites.ts';
import { updateScrapeButton } from './library.ts';

/** Ce que montre `#view` pour une section : les hôtes des écrans, la page de démonstration, ou rien. */
export type ViewContent = { hosts: HTMLElement[] } | { demo: true } | null;

/** Hôtes des écrans, par section (l'explorateur a au-dessus de lui le bandeau du mode secours, P4-10). */
export function viewContent(section: string): ViewContent {
  const hosts: Record<string, () => HTMLElement[]> = {
    web: () => [web.host],
    [PAGE_VIEW]: () => [pages.host],
    [HOME_VIEW]: () => [home.host],
    [SEARCH_VIEW]: () => [search.host],
    [CENTRE_VIEW]: () => [centre.host],
    [EXPLORER_VIEW]: () => [rescue.host, explorer.host],
    [SETTINGS_VIEW]: () => [settings.host],
    [ASSISTANT_VIEW]: () => [assistant.host],
  };
  if (hosts[section]) return { hosts: hosts[section]() };
  return section === DEMO_SECTION ? { demo: true } : null;
}

const viewEl = (): HTMLElement => $('#view') as HTMLElement;

// Focus demandé au contenu par go() avant qu'il soit chargé (accueil, télévision) : donné une fois le contenu rendu,
// sauf si le focus a été placé ailleurs entre-temps (pendingFocusDue).
let pendingFocusFrom: Element | null = null;
export function takePendingFocus(): boolean {
  const a = document.activeElement;
  const due = pendingFocusDue(S.pendingFocus, pendingFocusFrom, a, document.body, !!a?.isConnected);
  S.pendingFocus = false;
  pendingFocusFrom = null;
  return due;
}

/** Affiche une section ; `focus: 'content'` donne le focus à son contenu (dès qu'il est rendu). */
export function go(section: string, { focus = 'keep' }: { focus?: string } = {}): void {
  const changed = section !== S.section;
  if (changed && S.section === 'web') void api.webHide();
  if (changed) S.draft = null;
  if (changed && section !== EXPLORER_VIEW) rescue.leave();
  S.section = section;
  document.body.dataset.section = section;
  // Thème avec code (P4-27a) : son cadre à la place de l'accueil et des pages ; les écrans du cœur à sa place.
  codeTheme.show(section === HOME_VIEW || section === PAGE_VIEW);
  shell.setSection(section, webHome());
  renderRailSessions();
  render({ resetScroll: changed });
  updateScrapeButton();
  if (section === SEARCH_VIEW) {
    search.focusField();
    // Les chaînes entrent au catalogue quand leur liste est lue : on la lit en arrière-plan.
    if (!S.channels && !S.tvLoading && !S.tvError) void loadChannels();
  }
  // Le contenu de la Recherche est son champ (ci-dessus).
  if (focus === 'content' && section === EXPLORER_VIEW) explorer.focusFirst();
  else if (focus === 'content' && section !== SEARCH_VIEW) {
    const placed = focusFirst();
    // Vue encore en chargement (télé) : le focus ira au contenu dès qu'il arrive. L'accueil rend ses rangées après
    // avoir lu le catalogue : le focus ira à la première barre une fois rendues.
    S.pendingFocus = section === HOME_VIEW || !viewEl().contains(document.activeElement);
    pendingFocusFrom = document.activeElement;
    // Focus différé jusqu'au rendu des composants : le contenu, rendu ensuite, le reprend là où il a été posé (le
    // menu, quand le contenu n'avait encore rien à focaliser), et pas là où il était avant.
    void placed.then((done) => {
      if (done && S.pendingFocus) pendingFocusFrom = document.activeElement;
    });
  }
}

export function back(): void {
  if (S.section === PAGE_VIEW && pages.back()) return;
  if (S.section === EXPLORER_VIEW && explorer.back()) return;
  if (S.section === 'web') return openWebHome(webHome());
  if (S.section !== HOME_VIEW) go(HOME_VIEW, { focus: 'content' });
}

/** Place le contenu de la section dans `#view` (les hôtes ne sont replacés que s'ils ont changé). */
function place(view: HTMLElement, content: ViewContent): void {
  if (content && 'hosts' in content) {
    const { hosts } = content;
    if (view.childElementCount !== hosts.length || hosts.some((el, i) => view.children[i] !== el)) view.replaceChildren(...hosts);
  } else if (content) view.replaceChildren(viewDemo());
  else view.replaceChildren();
}

/** Redessine la section affichée : en-tête, contenu, focus gardé sur le même élément s'il existe encore. */
export function render({ resetScroll = false }: { resetScroll?: boolean } = {}): void {
  const view = viewEl();
  const active = document.activeElement;
  const hadFocus = view.contains(active);
  const selector = hadFocus && active ? focusSelectorOf(active as HTMLElement) : null;

  const sec = S.section;
  document.body.dataset.accent = sec === PAGE_VIEW ? (legacySectionOf(shell.router.current().target) ?? '') : sec;
  const title = sec === DEMO_SECTION ? demoTitle() : sec === PAGE_VIEW ? pages.title() : undefined;
  shell.setHeader({ view: sec, title });

  place(view, viewContent(sec));
  if (sec === HOME_VIEW) home.refresh();
  if (sec === SEARCH_VIEW) search.refresh();
  if (sec === CENTRE_VIEW) centre.refresh();
  if (sec === EXPLORER_VIEW) explorer.refresh();
  if (sec === SETTINGS_VIEW) settings.refresh({ plugins: true });
  if (resetScroll) view.scrollTop = 0;

  if (hadFocus) {
    const again = selector && view.querySelector<HTMLElement>(selector);
    if (again) again.focus({ preventScroll: true });
    else focusFirst();
  }
  if (sec === HOME_VIEW) tick();
  if (sec === SETTINGS_VIEW) {
    void fillDrmStatus();
    void refreshAdblock();
  }
  if (sec === 'web') {
    web.set(S.webActive, S.webStates[S.webActive as string] ?? null);
    requestAnimationFrame(() => {
      syncWeb(S.webFocusOnShow);
      S.webFocusOnShow = false;
    });
  }
}

/** Horloge de l'en-tête et de l'accueil. */
export function tick(): void {
  const now = new Date();
  shell.tick(now);
  home.tick(now);
}

// Page de démonstration de l'interface (P4-01), cachée : ouverte par l'adresse #demo (voir demo/index.ts).
async function openDemoFromHash(): Promise<void> {
  if (!isDemoHash(location.hash)) return;
  await loadDemoTexts();
  go(DEMO_SECTION, { focus: 'content' });
}

export function initNavigation(): void {
  addEventListener('hashchange', () => void openDemoFromHash());
}
