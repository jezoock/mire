/** Télévision : service choisi, chaînes du service choisi (lues par les sources des plugins, P5-06). */
import type { MainContext } from '../context.ts';
import type { IpcImplementations } from '../register.ts';

export function tvHandlers(ctx: MainContext) {
  return {
    // Seulement un service de la liste, que son pack n'a pas laissé de côté (ou aucun : `''`).
    tvSetActive: (id) => {
      const want = typeof id === 'string' ? id : '';
      const known = want === '' || ctx.config.get().tv.services.some((s) => s.id === want && s.inactive !== true);
      return known ? ctx.config.update((c) => ({ ...c, tv: { ...c.tv, active: want } })) : ctx.config.get();
    },
    tvChannels: (...args) => ctx.fetchChannels(...args),
    // Clés des chaînes affichées seulement : le service du programme vérifie qu'elles sont de la liste ouverte.
    tvGuide: (keys) => ctx.channelGuide(keys),
    // L'interface désigne la chaîne par sa clé : le flux vient du catalogue, puis le lecteur externe s'ouvre.
    tvWatch: async (key) => {
      const r = await ctx.channelStream(typeof key === 'string' ? key : '');
      if (!r?.ok) return r;
      return ctx.playExternal(r.url, r.title, 0);
    },
  } satisfies Partial<IpcImplementations>;
}
