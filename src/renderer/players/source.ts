/**
 * Ce qu'un lecteur ouvre pour un fichier, sans DOM : un fichier de cet ordinateur tout de suite ; pour une adresse, la
 * copie de l'élément si le processus principal en a une lisible (P7-08), sinon l'adresse elle-même.
 */
import { mediaUrl } from '../core/media.ts';

/** Demande au processus principal ce qu'il faut ouvrir (`api.copiesPlayPath`). */
export type PlayPath = (path: string) => Promise<unknown>;

const isRemote = (path: string) => /^https?:\/\//i.test(path);

/**
 * Donne à `open` l'adresse à lire. Pour une adresse web, `empty` est d'abord appelé (l'ancien média ne doit ni continuer
 * ni compter pour le nouveau), et la réponse est ignorée si `current` ne vaut plus (autre fichier, lecteur fermé).
 */
export function openSource(path: string, ask: PlayPath, { open, empty, current }: { open(url: string): void; empty(): void; current(): boolean }): void {
  if (!isRemote(path)) return open(mediaUrl(path));
  empty();
  void ask(path)
    .catch(() => null)
    .then((found) => {
      if (current()) open(mediaUrl(typeof found === 'string' && found ? found : path));
    });
}
