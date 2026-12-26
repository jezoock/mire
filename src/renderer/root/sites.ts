/**
 * Racine de composition, sites : services de streaming, portails de télévision, sites de jeux d'une console et
 * marque-pages, ouverts dans la vue web intégrée (P4-16) ; sites ouverts dans le menu ; événements des vues web.
 */
import { $ } from '../core/dom.ts';
import { safeColor } from '../core/colors.ts';
import { S } from '../state/index.ts';
import { api } from '../api/index.ts';
import { t } from '../i18n/index.ts';
import { toast } from '../ui/toast.ts';
import * as dialogs from '../ui/dialogs.ts';
import { callAction } from '../controllers/registry.ts';
import { isVideoOpen } from '../players/video.ts';
import { isImagesOpen } from '../players/images.ts';
import { webHome as webHomeOf } from '../web/index.ts';
import type { Data } from '../controllers/types.ts';
import { shell } from './screens.ts';
import { web } from './tools.ts';
import { go, render } from './navigation.ts';
import { revealSettings } from './config.ts';
import { pauseAudio } from './playback.ts';

/** Page d'où vient une vue web : Jeux pour les sites de jeux, Télévision pour les portails TV, sinon Streaming. */
export function webHome(id: string | null = S.webActive): string {
  return webHomeOf(id);
}

// Sites ouverts dans le menu, sous leur page d'origine : les services sous Streaming, les portails TV sous
// Télévision, les sites de jeux d'une console sous Jeux.
export function renderRailSessions(): void {
  shell.setSessions(S.webSessions, S.webActive ?? '', webHome, (c) => safeColor(c as string | null));
}

export function webShouldShow(): boolean {
  return S.section === 'web' && !!S.webActive && !isVideoOpen() && !isImagesOpen() && !dialogs.dialogsOpen();
}

// Une couche plein écran (vidéo locale, images) ou une boîte sur les composants (P4-06) passe devant : la vue web se
// cache, puis revient.
export function syncWeb(focus = false): void {
  if (S.section === 'web') web.sync(focus);
}

/** Retour d'un site : sa page d'origine (Streaming, Télévision, Jeux), dans la vue de page comme depuis le menu. */
export function openWebHome(home: string): void {
  if (!shell.open(home, { focus: 'content' })) go(home, { focus: 'content' });
}

/** Barre du site redessinée d'après le dernier état publié (bloqueur changé, éléments bloqués). */
export function refreshWebBar(): void {
  if (S.section === 'web') web.set(S.webActive, S.webStates[S.webActive as string] ?? null);
}

/**
 * Affiche un site ouvert par le processus principal. `pause` : la musique s'arrête (pas pour un service qui joue en
 * arrière-plan) ; `again` : la section est réaffichée même si un site l'est déjà (menu et en-tête suivent).
 */
function showSite(id: string, state: unknown, { pause = true, again = false } = {}): void {
  if (pause) pauseAudio();
  S.webActive = id;
  if (state) S.webStates[id] = state as Data;
  S.webFocusOnShow = true;
  if (S.section === 'web' && !again) render();
  else go('web');
}

/** Ouvre un service de streaming (sur une adresse facultative). */
export async function openWeb(id: string, url?: string): Promise<void> {
  const w = S.config!.web.find((x) => x.id === id);
  if (!w) return;
  if (!S.webSessions.some((x) => x.id === id)) toast(t('webView.opening', { name: w.name ?? '' }), { duration: 2500 });
  const r = (await api.webOpen(id, url)) as Data | null;
  if (!r?.ok) return toast(r?.error || t('webView.openFailed'), { duration: 7000 });
  if (!r.integrated) return toast(t('webView.inBrowser', { name: w.name ?? '' }));
  showSite(id, r.state, { pause: !w.background, again: true });
}

/** Service de télé par portail web (SFR, Bouygues, Molotov) : ouvert dans la vue intégrée. */
export async function openTvWeb(tv: Data): Promise<void> {
  const id = `tv:${tv.id}`;
  const r = (await api.webOpen(id)) as Data | null;
  if (!r?.ok) return toast(r?.error || t('webView.openFailed'), { duration: 7000 });
  showSite(id, r.state);
}

export async function openBookmark(id: string): Promise<void> {
  const r = (await api.bookmarkOpen(id)) as Data | null;
  if (!r?.ok) return toast(r?.error || t('webView.openFailed'), { duration: 7000 });
  showSite(`bm:${id}`, r.state);
}

/** Sites de jeux d'une console (ou des jeux PC) ; sans site, renvoie là où on peut en ajouter. */
export async function openRomBrowser(consoleId: unknown, { site, url }: { site?: number; url?: string } = {}): Promise<void> {
  const key = String(consoleId);
  const name = key === 'pc' ? t('app.games.pc') : S.config!.emulators.find((e) => e.id === key)?.name;
  if (name == null) return;
  const r = (await api.romSites(key)) as Data | null;
  S.romSites[key] = r?.sites || [];
  if (!(S.romSites[key] as unknown[]).length) {
    if (key === 'pc') {
      toast(t('app.games.noPcSite'), { duration: 7000 });
      revealSettings('games');
    } else {
      toast(t('app.games.noSite', { name }), { duration: 7000 });
      callAction('mire-games', 'editConsole', { id: key });
    }
    return;
  }
  const id = `rom:${key}`;
  if (!S.webSessions.some((x) => x.id === id)) toast(t('app.games.openingSites', { name }), { duration: 2500 });
  const res = (await api.webOpen(id, url, { site: site != null ? site : undefined })) as Data | null;
  if (!res?.ok) return toast(res?.error || t('webView.openFailed'), { duration: 7000 });
  showSite(id, res.state);
}

/** Mémorise la recherche du site affiché, pour le proposer dans Rechercher. */
export async function learnSearch(): Promise<void> {
  const r = (await api.webLearnSearch(S.webActive as string)) as Data | null;
  if (!r?.ok) return toast(r?.error || t('webView.learnFailed'), { duration: 9000 });
  S.config = r.config;
  // La barre se met à jour avec l'état publié (recherche mémorisée).
  toast(t('webView.learned'), { duration: 6000 });
}

/** Site ouvert, choisi dans le menu : un portail de télévision, les sites d'une console, un marque-page ou un service. */
export function openSite(id: string): void {
  if (id.startsWith('tv:')) callAction('mire-web', 'openPortal', { id: id.slice(3) });
  else if (id.startsWith('rom:')) callAction('mire-page', 'openRomSites', { consoleId: id.slice(4) });
  else if (id.startsWith('bm:')) callAction('mire-web', 'openBookmark', { id: id.slice(3) });
  else callAction('mire-web', 'open', { id });
}

// Origines dont la question sur le micro est déjà affichée.
const askingMicrophone = new Set<string>();

/** Le site affiché demande le micro (P7-11) : « Non » vient en premier, et fermer la boîte vaut un refus. */
async function askMicrophone({ origin, name }: { origin: string; name: string }): Promise<void> {
  if (askingMicrophone.has(origin)) return;
  askingMicrophone.add(origin);
  try {
    const res = await dialogs.openForm({
      title: t('webView.microphone.askTitle', { name }),
      help: t('webView.microphone.askHelp', { host: new URL(origin).host }),
      fields: [],
      actions: [
        { id: 'no', label: t('webView.microphone.no'), kind: 'primary' },
        { id: 'yes', label: t('webView.microphone.yes'), kind: 'ghost' },
      ],
    });
    await api.webSetMicrophone(origin, res.action === 'yes');
  } finally {
    askingMicrophone.delete(origin);
  }
  // Le jeu reprend le clavier et la souris.
  if (webShouldShow()) syncWeb(true);
}

/** Événements des vues web : état, sites ouverts, fermeture, erreurs, publicités bloquées, focus. */
export function initSites(): void {
  api.onWebState((st) => {
    const id = st.id as string;
    // Page qui peut capturer la souris ou le clavier (P7-11) : dire comment les reprendre, en y arrivant.
    if (st.capture && !S.webStates[id]?.capture && S.section === 'web' && id === S.webActive) toast(t('webView.capture'), { duration: 8000 });
    S.webStates[id] = st;
    if (S.section === 'web' && id === S.webActive) web.set(id, st);
  });
  api.onWebSessions((list) => {
    S.webSessions = Array.isArray(list) ? list : [];
    renderRailSessions();
  });
  api.onWebClosed(({ id }) => {
    delete S.webStates[id];
    if (S.webActive !== id) return;
    const home = webHome(id);
    S.webActive = null;
    if (S.section === 'web') openWebHome(home);
  });
  api.onWebError(({ message }) => toast(message, { duration: 8000 }));
  api.onWebBlocked(({ id, count }) => {
    if (S.webStates[id]) S.webStates[id] = { ...S.webStates[id], blocked: count };
    if (id === S.webActive) refreshWebBar();
  });
  api.onWebMicrophone((question) => void askMicrophone(question));
  let lastAdToast = 0;
  api.onWebAdblocked(({ host }) => {
    if (Date.now() - lastAdToast < 4000) return;
    lastAdToast = Date.now();
    toast(host ? t('app.web.adRedirectFrom', { host }) : t('app.web.adRedirect'), { duration: 3000 });
  });
  api.onWebFocus((focused) => {
    S.webFocused = !!focused;
  });
  api.onMireFocus(() => {
    S.webFocused = false;
    document.body.classList.remove('mouse');
    const target = (S.section === 'web' && web.firstButton()) || $('.rail-item[aria-current]');
    target?.focus();
  });
}
