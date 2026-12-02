// Catalogues de test : l'anglais du cœur et le français (`fr.json`, qui n'est plus au cœur depuis P5-08c : il vient par le pack).
import { BUILTIN_CATALOGS, createI18n, type Catalog } from '@mire/shared/i18n';
import type { Translator } from '../../src/main/i18n/index.ts';
import fr from '../../packages/shared/src/i18n/locales/fr.json' with { type: 'json' };

export const FR = fr as Catalog;
export const EN = BUILTIN_CATALOGS.en!;
/** Les deux langues, comme avant P5-08c (tests de l'interface en français et en anglais). */
export const FR_EN: Readonly<Record<string, Catalog>> = { fr: FR, en: EN };

/** Traducteur du processus principal en français (sans service de langue, le défaut est l'anglais) : `useLanguage(frenchTranslator())`. */
export function frenchTranslator(): Translator {
  const engine = createI18n({ locale: 'fr', catalogs: { ...FR_EN } });
  return { language: () => engine.locale, t: (key, vars) => engine.t(key, vars) };
}

/** Traducteur d'une langue du français ou de l'anglais (remplace `builtinTranslator`, qui ne connaît plus que l'anglais). */
export function translatorFor(locale: string): Translator {
  const engine = createI18n({ locale, catalogs: { ...FR_EN } });
  return { language: () => engine.locale, t: (key, vars) => engine.t(key, vars) };
}
