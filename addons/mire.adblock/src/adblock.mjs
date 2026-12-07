/**
 * Bloqueur de publicités des sites ouverts dans Mire (moteur open source de Ghostery), repris de
 * `src/main/web/adblock.ts` de Mire avant P5-17b. C'est une extension des vues web (contribution `webExtensions`) :
 * Mire lui passe les requêtes réseau, lui demande ses scripts correcteurs avant chaque page, lui soumet les
 * navigations et, pour le masquage, ce que le préchargement des vues web a relevé dans la page (`cosmetics`) ; il
 * insère lui-même le CSS rendu. Le plugin ne reçoit que `ExtensionSession` (adresse d'une vue web), jamais la page.
 *
 * Réglages : `allowlist` (sites où il est désactivé, que le bouclier de la barre du site modifie) et `customLists`
 * (listes de filtres en plus). L'interrupteur d'avant est l'activation du plugin.
 */
import { Request } from '@ghostery/adblocker';
import { parse as parseDomain } from 'tldts-experimental';
import { createLists } from './lists.mjs';

export { CHUNK, EXTRA_LISTS, LIST_HOSTS, REFRESH_MS, RESOURCES_URL, listAllowed } from './lists.mjs';

export function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** Site d'une adresse (deux derniers niveaux du nom d'hôte), comme dans Mire. */
export const siteOf = (url) => hostOf(url).split('.').slice(-2).join('.');

/** Le site de cette page est-il dans la liste « bloqueur désactivé » ? */
export function pageAllowed(allowlist, pageUrl) {
  const h = hostOf(pageUrl ?? '');
  if (!h) return false;
  return (allowlist || []).some((d) => h === d || h.endsWith(`.${d}`));
}

/** Requête du moteur d'après les détails donnés par Mire (champs d'une requête d'Electron). */
export function requestOf(details) {
  const { id, url, resourceType, referrer, webContentsId } = details;
  return Request.fromRawDetails({
    requestId: `${id}`,
    sourceUrl: referrer,
    ...(webContentsId ? { tabId: webContentsId } : {}),
    type: resourceType || 'other',
    url,
  });
}

/** Extension des vues web (contribution `webExtensions` « adblock »). `lists` : les listes (tests). */
export default async function createAdblock(ctx, { lists = createLists(ctx) } = {}) {
  let engine = null;
  let session = null;
  let building = null;
  const counts = new Map(); // page (webContents) → nombre d'éléments bloqués

  const allowlist = () => (ctx.settings.get('allowlist') ?? []).filter((d) => typeof d === 'string');
  const allowed = (url) => pageAllowed(allowlist(), url);
  const pageUrlOf = (id, fallback) => (id && session ? session.pageUrl(id) : '') || fallback || '';
  const running = () => !!engine && !!session;

  function refresh() {
    if (!building) {
      building = lists
        .build()
        .then((e) => {
          engine = e;
          return true;
        })
        .catch((err) => {
          // Sans connexion : les sites marchent sans bloqueur (ou avec le moteur en cache), nouvel essai plus tard.
          ctx.log.warn(`Listes non mises à jour : ${err?.message ?? err}`);
          return false;
        })
        .finally(() => {
          building = null;
        });
    }
    return building;
  }

  // Moteur en cache tout de suite ; listes téléchargées en arrière-plan s'il manque ou date de plus de quatre jours.
  const cached = await lists.load();
  engine = cached.engine;
  if (cached.stale) void refresh();
  // Listes de l'utilisateur changées : le moteur est reconstruit.
  ctx.settings.onChange((key) => {
    if (key === 'customLists') void refresh();
  });

  // Scripts correcteurs d'une page, à exécuter avant ceux du site (chacun dans son bloc : leurs déclarations ne se
  // gênent pas, et l'échec de l'un n'arrête pas les autres). Sur YouTube, ils retirent les publicités du lecteur.
  function scriptletsFor(url) {
    if (!running() || !/^https?:/i.test(url) || allowed(url)) return '';
    try {
      const parsed = parseDomain(url);
      const { active, scripts } = engine.getCosmeticsFilters({
        url,
        hostname: parsed.hostname || '',
        domain: parsed.domain || '',
        getBaseRules: false,
        getInjectionRules: true,
        getExtendedRules: false,
        getRulesFromHostname: true,
        getRulesFromDOM: false,
      });
      if (active === false || !scripts.length) return '';
      return scripts.map((code) => `try {\n${code}\n} catch (e) {}`).join('\n');
    } catch {
      return '';
    }
  }

  // Masquage : règles de base et du site au début de la page, puis celles qui visent ce que la page contient.
  function cosmetics(page) {
    if (!running() || allowed(page.url)) return undefined;
    const parsed = parseDomain(page.url);
    const { active, styles } = engine.getCosmeticsFilters({
      domain: parsed.domain || '',
      hostname: parsed.hostname || '',
      url: page.url,
      classes: page.classes,
      hrefs: page.hrefs,
      ids: page.ids,
      getBaseRules: page.first,
      getInjectionRules: false,
      getExtendedRules: false,
      getRulesFromHostname: page.first,
      getRulesFromDOM: !page.first,
    });
    return active === false || !styles ? undefined : { css: styles };
  }

  // Redirection publicitaire : la page part vers une régie (« clic sur la vidéo → page de pub »).
  function guardNavigation(url, fromUrl) {
    if (!running() || !/^https?:/i.test(url) || allowed(fromUrl)) return false;
    if (fromUrl && siteOf(url) === siteOf(fromUrl)) return false;
    try {
      return !!engine.match(Request.fromRawDetails({ url, type: 'main_frame', sourceUrl: fromUrl || url })).match;
    } catch {
      return false;
    }
  }

  function onBeforeRequest(details) {
    if (!running() || allowed(pageUrlOf(details.webContentsId, details.referrer))) return {};
    const request = requestOf(details);
    if (request.isMainFrame()) return {};
    const { redirect, match } = engine.match(request);
    if (redirect) return { redirectURL: redirect.dataUrl };
    if (!match) return {};
    const id = details.webContentsId;
    if (typeof id === 'number' && id >= 0) counts.set(id, (counts.get(id) || 0) + 1);
    return { cancel: true };
  }

  // Règles `$csp` : politique de sécurité ajoutée à la réponse d'une page ou d'un cadre.
  function onHeadersReceived(details) {
    if (!running() || allowed(pageUrlOf(details.webContentsId, details.url))) return {};
    if (details.resourceType !== 'mainFrame' && details.resourceType !== 'subFrame') return {};
    const csp = engine.getCSPDirectives(requestOf(details));
    if (csp === undefined) return {};
    const responseHeaders = { ...(details.responseHeaders || {}) };
    const policies = csp.split(';').map((p) => p.trim());
    for (const [name, values] of Object.entries(responseHeaders)) {
      if (name.toLowerCase() !== 'content-security-policy') continue;
      policies.push(...values);
      delete responseHeaders[name];
    }
    responseHeaders['content-security-policy'] = [policies.join(';')];
    return { responseHeaders };
  }

  // Bouclier : active ou désactive le bloqueur pour le site de la page (www. retiré).
  async function toggleSite(url) {
    const h = hostOf(url).replace(/^www\./, '');
    if (!h) return !allowed(url);
    const list = allowlist();
    const next = list.includes(h) ? list.filter((d) => d !== h) : [...list, h];
    await ctx.settings.set('allowlist', next);
    return !allowed(url);
  }

  return {
    id: 'adblock',
    attach(s) {
      session = s;
    },
    detach() {
      session = null;
    },
    webRequest: { onBeforeRequest, onHeadersReceived },
    beforePageScript: (url) => scriptletsFor(url),
    guardNavigation,
    cosmetics,
    blockedCount: (id) => counts.get(id) || 0,
    resetPage: (id) => void counts.delete(id),
    activeOn: (url) => !allowed(url),
    toggleSite,
    /** Liste rafraîchie maintenant (tests) ; rend vrai si un nouveau moteur est en place. */
    refresh,
    /** Moteur prêt (tests). */
    ready: () => !!engine,
  };
}
