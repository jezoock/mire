/** Vues web intégrées (bouclier des extensions compris), DRM et recherche dans les services de streaming. */
import type { MainContext } from '../context.ts';
import type { IpcImplementations } from '../register.ts';

export function webHandlers(ctx: MainContext) {
  return {
    webOpen: (id, url, opts) => ctx.web.open(id, url, opts),
    webShow: (id, bounds, focus) => ctx.web.show(id, bounds, focus),
    webHide: () => ctx.web.hide(),
    webBounds: (bounds) => ctx.web.setBounds(bounds),
    webNav: (action) => ctx.web.nav(action),
    webClose: (id) => ctx.web.close(id),
    webFocus: () => ctx.web.focus(),
    webKey: (name) => ctx.web.key(name),
    webLearnSearch: (id) => ctx.web.learnSearch(id),
    webSessions: () => ctx.web.sessions(),
    drmStatus: (...args) => ctx.drmStatus(...args),
    searchStreaming: (...args) => ctx.searchStreaming(...args),

    webToggleSite: () => ctx.web.toggleSite(),
    webSetMicrophone: (origin, on) => ctx.setMicrophone(origin, on),
  } satisfies Partial<IpcImplementations>;
}
