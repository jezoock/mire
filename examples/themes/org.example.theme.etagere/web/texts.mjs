// Textes du thème : ses propres catalogues (`i18n/`), dans la langue de Mire, avec l'anglais en repli. Le cadre ne peut
// pas lire de fichier JSON (sa CSP interdit toute requête) : `catalogs.mjs` en est la copie, fabriquée par `npm run texts`.
import CATALOGS from './catalogs.mjs';
import { format, lookup, pickLanguage } from './navigation.mjs';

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
