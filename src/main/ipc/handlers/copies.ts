/** Copies d'éléments distants (P7-08) : l'interface ne donne que la clé d'un élément, ou l'adresse à lire. */
import type { MainContext } from '../context.ts';
import type { IpcImplementations } from '../register.ts';

export function copiesHandlers(ctx: MainContext) {
  return {
    copiesState: (key) => ctx.copies.state(key),
    copiesDownload: (key) => ctx.copies.download(key),
    // L'hôte n'est accepté que si c'est celui que le processus principal vient de demander pour cet élément.
    copiesAllowHost: (key, host) => ctx.copies.allowHost(key, host),
    copiesRemove: (key) => ctx.copies.remove(key),
    copiesPlayPath: (target) => (typeof target === 'string' ? ctx.copies.playPath(target) : ''),
  } satisfies Partial<IpcImplementations>;
}
