// Textes du thème : ses propres catalogues (`i18n/`), dans la langue de Mire, avec l'anglais en repli. Les catalogues
// sont des modules JSON : le cadre n'a pas le droit de faire de requête (`connect-src 'none'`), mais ses scripts
// viennent de son propre dossier.
import fr from '../i18n/fr.json' with { type: 'json' };
import en from '../i18n/en.json' with { type: 'json' };
import { format, lookup, pickLanguage } from './navigation.mjs';

const CATALOGS = { fr: fr.messages.ui, en: en.messages.ui };
let current = CATALOGS.en;

/** Choisit la langue (celle de Mire) ; rend celle retenue. */
export function useLanguage(language) {
  const code = pickLanguage(language, Object.keys(CATALOGS));
  current = CATALOGS[code];
  document.documentElement.lang = code;
  return code;
}

/** Texte de la clé `ui.<key>` du catalogue. */
export const t = (key, vars) => format(lookup(current, key), vars);
