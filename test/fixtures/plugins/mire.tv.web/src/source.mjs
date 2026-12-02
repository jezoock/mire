/**
 * Portail web d'un service de télévision (contribution `sources`, id `tv-web`) : reprise de la source `tv-web` du cœur
 * de Mire (avant P5-06). Les packs de box (SFR, B.tv, Molotov…) décrivent le service et dépendent de ce plugin.
 *
 * Contrat du cœur (`src/main/plugins/bridges.ts`, P5-06) : le service de télévision choisi est proposé comme emplacement
 * de type `tv` (`location.tv` : identifiant, nom, `portal` vrai pour un portail), avec l'adresse `https:` du portail
 * (`url`). Le plugin rend un seul élément, ouvert comme un site dans la vue web de Mire (`site: 'tv:<service>'`) : c'est
 * Mire qui ouvre la vue, d'après sa configuration. Le plugin ne lit rien sur le réseau : aucune permission.
 */

const isHttps = (s) => /^https:\/\/\S+$/i.test(String(s || ''));

/** Adresse sous sa forme de clé (comme `normalizeUrl` du cœur) : forme canonique de `URL`, sans fragment. */
export function normalizeUrl(u) {
  try {
    const url = new URL(u);
    url.hash = '';
    return url.href;
  } catch {
    return u;
  }
}

const escapePart = (s) => s.replace(/%/g, '%25').replace(/\|/g, '%7C');

/** Clé du portail : celle que donnait le cœur, `tv:<service>|<adresse>` (`tvChannelKey` sans numéro). */
export const portalKey = (service, url) => `tv:${escapePart(String(service).trim())}|${normalizeUrl(url)}`;

function isPortal(location) {
  if (!location || !Array.isArray(location.kinds) || !location.kinds.includes('tv')) return false;
  const tv = location.tv;
  return !!tv && typeof tv.id === 'string' && tv.id !== '' && tv.portal === true && isHttps(location.url);
}

export default function createSource() {
  return {
    id: 'tv-web',
    tags: ['tv'],
    handles: (location) => isPortal(location),
    instance: (location) => location.url,
    async scan(location) {
      if (!isPortal(location)) return [];
      const { id, name } = location.tv;
      return [
        {
          key: portalKey(id, location.url),
          name: name || id,
          open: { kind: 'site', url: location.url, site: `tv:${id}` },
          tags: ['tv'],
          infos: {},
          images: {},
        },
      ];
    },
  };
}
