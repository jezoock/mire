/**
 * Portails web de télévision proposés d'office (ils ne sont pas vidés à l'installation), ouverts dans la vue intégrée.
 * Les listes de chaînes M3U des box (Freebox, Orange) viennent des packs de box depuis P5-06
 * (`src/main/plugins/tv-services.ts`) ; ces portails suivront (seconde partie de P5-06).
 */
import type { TvService } from '@mire/shared';

export const DEFAULT_TV: readonly TvService[] = [
  { id: 'sfr', name: 'SFR TV', kind: 'web', url: 'https://tv.sfr.fr/' },
  { id: 'bouygues', name: 'B.tv (Bouygues)', kind: 'web', url: 'https://www.bouyguestelecom.fr/tv-direct/' },
  { id: 'molotov', name: 'Molotov', kind: 'web', url: 'https://www.molotov.tv/' },
];
