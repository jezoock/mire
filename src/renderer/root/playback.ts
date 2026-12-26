/**
 * Racine de composition, lecture : un fichier ouvert dans son contexte (sa saison, son album ou les autres fichiers de
 * son dossier), les lecteurs intégrés (players/), le lecteur externe, le clavier et la manette (nav/), les touches
 * multimédias et le glisser-déposer de fichiers.
 */
import { $ } from '../core/dom.ts';
import { S } from '../state/index.ts';
import { api } from '../api/index.ts';
import { t } from '../i18n/index.ts';
import { toast } from '../ui/toast.ts';
import { initKeyboard } from '../nav/keyboard.ts';
import { initGamepad } from '../nav/gamepad.ts';
import { audio, initAudio, playQueue, stepTrack } from '../players/audio.ts';
import { initVideo, isVideoOpen, openVideo, stepVideo, video, videoKey } from '../players/video.ts';
import { imageKey, initImages, isImagesOpen, openImages } from '../players/images.ts';
import type { Controllers } from '../controllers/index.ts';
import type { PadButton, PadContext } from '../nav/gamepad-data.ts';
import type { Playable } from '../players/types.ts';
import { answer } from './answer.ts';
import type { Data } from '../controllers/types.ts';
import { HOME_VIEW, SETTINGS_VIEW } from '../shell/index.ts';
import { codeTheme, rescue } from './screens.ts';
import { go, render } from './navigation.ts';
import { webShouldShow } from './sites.ts';
import { removeRecent } from './usage.ts';
import { contextOf, selectionOf } from './model.ts';
import { activePadToSite } from '../web/model.ts';

export function pauseAudio(): void {
  audio.pause();
}

function playList(list: Data[], i: number): void {
  const it = list[i];
  if (!it) return;
  if (it.kind === 'video') openVideo(list as Playable[], i);
  else if (it.kind === 'audio') playQueue(list as Playable[], i);
  else openImages(list as Playable[], i);
}

/** `level` : clés des éléments du niveau de page d'où le fichier est ouvert. */
async function playWithContext(item: Data, level: string[]): Promise<void> {
  const pool = item.kind === 'video' ? S.videos : item.kind === 'audio' ? S.tracks : S.images;
  // Le catalogue ne répond pas : le dossier reste.
  const sequence = item.kind === 'image' ? null : await answer(api.catalogPlaySequence(item.path, level)).catch(() => null);
  const { list, index } = contextOf(item, pool, sequence);
  playList(list, index);
}

export function playInContext(item: Data, level: string[] = []): void {
  void playWithContext(item, level);
}

export function openItems(items: Data[] | null | undefined): void {
  if (!items?.length) return toast(t('app.play.nothing'));
  const { list, context } = selectionOf(items);
  if (context) playInContext(list[0] as Data);
  else playList(list, 0);
}

export async function openFileDialog(): Promise<void> {
  const items = await api.openMediaDialog();
  if (Array.isArray(items) && items.length) openItems(items);
}

/** Lit une entrée de « Reprendre » : le fichier relu sur le disque (retiré de la liste s'il a disparu). */
export async function playRecent(it: Data | undefined): Promise<void> {
  if (!it) return;
  if (it.remote || /^https?:\/\//i.test(it.path)) return playInContext(it);
  const found = await api.fromPaths([it.path]);
  const fresh = Array.isArray(found) ? found[0] : undefined;
  if (!fresh) {
    toast(t('app.play.gone', { name: it.name }));
    removeRecent(it.path);
    if (S.section === HOME_VIEW) render();
    return;
  }
  playInContext(fresh);
}

export async function openExternal(it: { path: string; name: string }, start = 0): Promise<void> {
  const r = (await api.playExternal(it.path, it.name, start)) as Data;
  toast(r.ok ? t('app.play.external', { name: it.name }) : r.error, { duration: r.ok ? 3000 : 7000 });
}

/** Le focus est-il libre pour le thème avec code : sur la page, dans l'interface inerte sous le cadre, ou dans le cadre ? */
function themeHasKeys(): boolean {
  const a = document.activeElement;
  return !a || a === document.body || a.matches('iframe.mire-theme-frame') || !!a.closest('mire-app .app');
}

/**
 * Manette sur l'écran d'un thème avec code (P4-27b) : Affichage et le bouton central restent au cœur et ouvrent les
 * Réglages (on peut toujours changer de thème) ; les autres boutons sont transmis au thème.
 */
function themePad(button: PadButton, repeat: boolean): boolean {
  if (!codeTheme.visible()) return false;
  if (button === 'select' || button === 'home') {
    if (!repeat) go(SETTINGS_VIEW, { focus: 'content' });
    return true;
  }
  return codeTheme.input({ device: 'pad', button, repeat });
}

// Contexte des touches et de la manette : les lecteurs, puis le site affiché (une boîte au premier plan passe avant :
// nav/gamepad.ts la trouve elle-même).
function padContext(): PadContext {
  if (isVideoOpen()) return 'video';
  if (isImagesOpen()) return 'image';
  if (S.section === 'web' && webShouldShow()) return 'web';
  return 'list';
}

/** Touches multimédias du système : la vidéo ouverte, sinon la musique. */
function initMediaSession(): void {
  if (!('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  ms.setActionHandler('play', () => void (isVideoOpen() ? video.play() : audio.play()).catch(() => {}));
  ms.setActionHandler('pause', () => (isVideoOpen() ? video.pause() : audio.pause()));
  ms.setActionHandler('previoustrack', () => (isVideoOpen() ? stepVideo(-1) : stepTrack(-1)));
  ms.setActionHandler('nexttrack', () => (isVideoOpen() ? stepVideo(1) : stepTrack(1)));
}

/** Fichiers glissés sur la fenêtre : la zone de dépôt s'affiche, puis ils sont lus. */
function initDrop(): void {
  const dropEl = $('#drop') as HTMLElement;
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    dragDepth += 1;
    dropEl.hidden = false;
  });
  window.addEventListener('dragleave', () => {
    dragDepth -= 1;
    if (dragDepth > 0) return;
    dragDepth = 0;
    dropEl.hidden = true;
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropEl.hidden = true;
    const paths = [...(e.dataTransfer?.files || [])].map((f) => api.pathForFile(f)).filter(Boolean);
    if (paths.length) openItems((await api.fromPaths(paths)) as Data[]);
  });
}

/** Lecteurs, clavier, manette, touches multimédias, glisser-déposer ; une vignette absente laisse place au titre. */
export function initPlayback(C: Controllers): void {
  initAudio(C);
  initVideo(C);
  initImages(C);
  initKeyboard(
    {
      overlayKey: (key, fromPad) => (isVideoOpen() ? videoKey(key, fromPad) : isImagesOpen() ? imageKey(key, fromPad) : null),
      webBarDown: (el) => {
        if (S.section !== 'web' || !el?.closest('mire-webbar')) return false;
        C.web.focusSite();
        return true;
      },
      // Thème avec code (P4-27b) : la touche lui est transmise, puis il reçoit le clavier.
      themeKey: (key) => codeTheme.visible() && themeHasKeys() && codeTheme.input({ device: 'key', key }),
    },
    C,
  );
  initGamepad(
    {
      context: padContext,
      // Mode secours (P4-10) : Affichage + Menu ouvrent l'explorateur, quel que soit le thème.
      rescue: () => rescue.request({ reason: 'pad' }),
      theme: themePad,
      // Profils de manettes des plugins (P5-04).
      profiles: () => answer(api.gamepadsProfiles()),
      onProfilesChange: (listener) => api.onGamepadsChange(listener),
      // Manette transmise au site affiché (P6-06a), d'après son dernier état publié.
      padToSite: () => activePadToSite(S.webActive, S.webStates),
    },
    C,
  );
  initMediaSession();
  initDrop();
  document.addEventListener(
    'error',
    (e) => {
      const el = e.target as Element | null;
      if (el?.tagName === 'IMG' && el.closest('.art')) el.remove();
    },
    true,
  );
}
