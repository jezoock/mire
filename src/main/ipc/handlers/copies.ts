/** Copies d'éléments distants (P7-08) : l'interface ne donne que la clé d'un élément, ou l'adresse à lire. */
import type { MainContext } from '../context.ts';
import type { IpcImplementations } from '../register.ts';

export function copiesHandlers(ctx: MainContext) {
  return {
    copiesState: (key) => ctx.copies.state(key),
    copiesDownload: async (key) => {
      const r = await ctx.copies.download(key);
      return r.ok ? { ok: true, ...(r.id ? { id: r.id } : {}), ...(r.duplicate ? { duplicate: true } : {}) } : { ok: false, error: r.error };
    },
    copiesRemove: (key) => ctx.copies.remove(key),
    copiesPlayPath: (target) => (typeof target === 'string' ? ctx.copies.playPath(target) : ''),
  } satisfies Partial<IpcImplementations>;
}
