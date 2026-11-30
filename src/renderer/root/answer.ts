import type { Failure } from '@mire/shared/ipc';

/**
 * Réponse du processus principal passée telle quelle à un écran : une erreur inattendue (`Failure`) lui arrive comme
 * avant la racine en TypeScript, et l'écran l'écarte (liste vide, niveau absent). Seul le type l'ignore.
 */
export const answer = <T>(p: Promise<T | Failure>): Promise<T> => p as Promise<T>;
