// Messages du plugin montrés par Mire : ceux de la section `source` de i18n/fr.json et i18n/en.json (un test vérifie
// qu'ils sont identiques), sauf `source.name` que Mire lit lui-même. L'hôte isolé ne lit pas les catalogues : le code
// les embarque.

const TEXTS = {
  fr: {
    unavailable: '{service} ne répond pas. La télévision par playlist fonctionne seulement quand l’ordinateur est sur le réseau de la box (Wi-Fi ou câble).',
    noChannels: 'La playlist ne contient aucune chaîne.',
  },
  en: {
    unavailable: "{service} isn't responding. Playlist TV only works when the computer is on the box's network (Wi-Fi or cable).",
    noChannels: 'The playlist has no channels.',
  },
};

export const TEXT_CATALOGS = TEXTS;

/** Traduction d'après la langue de l'interface (`fr`, `fr-BE`… → français ; sinon anglais). */
export function translator(locale) {
  const lang = /^fr\b/i.test(String(locale || '')) ? 'fr' : 'en';
  return (key, vars = {}) => TEXTS[lang][key].replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}
