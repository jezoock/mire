/**
 * Racine de composition, actions des thèmes avec code (P4-27b) : ce que l'aiguilleur (`themes/code/`) fait pour un
 * thème, uniquement par les contrôleurs de l'interface (ouvrir un élément, l'éditeur de ses infos, un écran du cœur,
 * les commandes des lecteurs) ; les éléments y sont désignés par leur clé. Aucune méthode IPC nouvelle.
 */
import type { ThemePlaybackCommand, ThemePlaybackState, ThemeScreen } from '../../../packages/plugin-sdk/src/theme-api.ts';
import { invokeAction } from '../controllers/registry.ts';
import type { ThemeActionsSource } from '../themes/code/index.ts';
import { CENTRE_VIEW, EXPLORER_VIEW, SEARCH_VIEW, SETTINGS_VIEW } from '../shell/index.ts';
import { videoState } from '../players/video.ts';
import { musicState } from '../players/audio.ts';
import { audio, getVolume, video } from '../players/volume.ts';

const SCREENS: Readonly<Record<ThemeScreen, string>> = {
  settings: SETTINGS_VIEW,
  centre: CENTRE_VIEW,
  search: SEARCH_VIEW,
  explorer: EXPLORER_VIEW,
};

/** Événements des lecteurs qui changent l'état vu par un thème (la position, elle, se redemande). */
const PLAYBACK_EVENTS = ['play', 'pause', 'ended', 'emptied', 'loadedmetadata', 'volumechange', 'seeked'] as const;

/** Commande d'un lecteur : son contrôleur et sa méthode. */
function playerCall(tag: string, command: ThemePlaybackCommand, playing: boolean, value: number | null): [string, string, object?] | null {
  switch (command) {
    case 'toggle':
      return [tag, 'togglePlay'];
    case 'pause':
      return playing ? [tag, 'togglePlay'] : null;
    case 'resume':
      return playing ? null : [tag, 'togglePlay'];
    case 'seek':
      return [tag, 'seek', { seconds: value }];
    case 'next':
      return [tag, 'next'];
    case 'previous':
      return [tag, 'previous'];
    case 'stop':
      return [tag, tag === 'mire-video-player' ? 'close' : 'stop'];
    case 'volume':
      return ['mire-player', 'setVolume', { volume: value }];
  }
}

export function createThemeActions({ active }: { active(): boolean }): ThemeActionsSource {
  const playing = () => {
    const v = videoState();
    if (v) return { tag: 'mire-video-player', kind: 'video' as const, ...v };
    const m = musicState();
    return m ? { tag: 'mire-mini-player', kind: 'music' as const, ...m } : null;
  };

  return {
    active,
    // Activation par l'utilisateur : un clic ou une touche dans le cadre active aussi la page de Mire (son parent).
    userActive: () => !!(navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive,
    open: async (key) => (await invokeAction('mire-page', 'openElement', { key })).ok,
    // L'éditeur rend la main quand il se ferme : le thème n'attend pas.
    edit: async (key) => {
      void invokeAction('mire-editor', 'edit', { key });
      return true;
    },
    screen: (name) => void invokeAction('mire-app', 'go', { section: SCREENS[name], focus: 'content' }),
    playback(): ThemePlaybackState {
      const p = playing();
      if (!p) return { kind: null, playing: false, position: 0, duration: null, volume: getVolume(), title: null };
      return { kind: p.kind, playing: p.playing, position: p.position, duration: p.duration, volume: getVolume(), title: p.title };
    },
    control(command, value) {
      const p = playing();
      if (!p) return false;
      const call = playerCall(p.tag, command, p.playing, value);
      if (call) void invokeAction(call[0], call[1], call[2] as Record<string, unknown> | undefined);
      return true;
    },
    onPlaybackChange(listener) {
      for (const type of PLAYBACK_EVENTS) for (const el of [video, audio]) el.addEventListener(type, listener);
      return () => {
        for (const type of PLAYBACK_EVENTS) for (const el of [video, audio]) el.removeEventListener(type, listener);
      };
    },
  };
}
