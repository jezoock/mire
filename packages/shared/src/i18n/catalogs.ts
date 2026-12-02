/**
 * Catalogue intégré à Mire : l'anglais seulement (D-20, P5-08c). Le français et les autres langues viennent par des packs
 * de langue ; le catalogue français reste dans `locales/fr.json` (règle D-11) : `npm run i18n:check` le compare à
 * l'anglais, `npm run lang:pack` en produit le pack `mire.lang.fr`.
 */
import en from './locales/en.json' with { type: 'json' };
import type { Catalog } from './types.ts';

export const BUILTIN_CATALOGS: Readonly<Record<string, Catalog>> = { en };

/** Langue de référence des catalogues : celle dans laquelle les textes sont écrits d'abord. */
export const REFERENCE_LANGUAGE = 'en';
