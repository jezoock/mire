/**
 * Services de télévision connus des anciennes versions de Mire : copie figée, lue seulement par la migration v5 (elle
 * crée la liste des services d'une ancienne installation). Ne plus la modifier : depuis P5-06, les services sont
 * décrits par les packs de box (`mire.tv.*`, packs `tvService`, voir `src/main/plugins/tv-services.ts`). `detect` : adresse
 * de l'ancienne détection de la box (retirée par P5-06), que la normalisation efface.
 */
import type { TvService } from '@mire/shared';

const SERVICES = [
  {
    id: 'freebox',
    name: 'Freebox TV',
    kind: 'playlist',
    url: 'http://mafreebox.freebox.fr/freeboxtv/playlist.m3u',
    detect: 'http://mafreebox.freebox.fr/',
    quality: 'hd',
  },
  { id: 'orange', name: 'Orange TV', kind: 'playlist', url: 'http://lafibre.info/images/orange/TV_sur_PC_Orange.m3u', detect: 'http://livebox.home/' },
  { id: 'sfr', name: 'SFR TV', kind: 'web', url: 'https://tv.sfr.fr/', detect: 'http://192.168.1.1/' },
  { id: 'bouygues', name: 'B.tv (Bouygues)', kind: 'web', url: 'https://www.bouyguestelecom.fr/tv-direct/', detect: 'http://mabbox.bytel.fr/' },
  { id: 'molotov', name: 'Molotov', kind: 'web', url: 'https://www.molotov.tv/', detect: '' },
] as const satisfies readonly TvService[];

/** Copie modifiable de la liste figée. */
export const legacyTvServices = (): TvService[] => structuredClone(SERVICES) as unknown as TvService[];
