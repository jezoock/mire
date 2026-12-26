/**
 * Fin de lecture (P7-07), sans DOM : retient ce qu'un lecteur est en train de lire, et l'annonce une seule fois quand
 * la lecture finit (jusqu'au bout, arrêtée ou remplacée). Le processus principal décide seul de ce qui en part, et vers
 * quels plugins (`src/main/plugins/playback.ts`).
 */
import type { Playable } from './types.ts';

/** Ce qui est lu d'un élément `<video>` ou `<audio>`. */
export interface PlaybackClock {
  readonly currentTime: number;
  readonly duration: number;
}

export interface PlaybackEnd {
  /** La lecture de `item` commence. */
  started(item: Playable): void;
  /** Le lecteur repart : après une fin sans autre source, c'est une nouvelle lecture du même élément. */
  resumed(): void;
  /** La lecture finit : à appeler avant de changer ou de vider la source. Sans effet si rien n'a été lu. */
  ended(): void;
}

export function createPlaybackEnd(clock: PlaybackClock, send: (path: string, position: number, duration: number | null) => void): PlaybackEnd {
  let playing: string | null = null;
  let last: string | null = null;
  return {
    started(item) {
      playing = last = item.path;
    },
    resumed() {
      playing ??= last;
    },
    ended() {
      const path = playing;
      playing = null;
      const { currentTime, duration } = clock;
      if (path && currentTime > 0) send(path, currentTime, Number.isFinite(duration) ? duration : null);
    },
  };
}
