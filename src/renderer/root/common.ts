/**
 * Racine de composition, outils communs aux écrans (`screens.ts`, `tools.ts`). Ce module n'importe aucun autre module
 * de la racine : ses valeurs existent avant que les écrans soient créés, quel que soit l'ordre d'évaluation.
 */
import { isSiteAvailable } from '@mire/shared';
import { S } from '../state/index.ts';
import { i18n, t } from '../i18n/index.ts';

/** Prévient à chaque changement de langue de l'interface. */
export const onLanguageChange = (listener: () => void) => i18n.onChange(listener);

/** Sites de streaming disponibles (ceux d'un plugin désactivé n'y sont pas). */
export const availableSites = () => (S.config?.web ?? []).filter(isSiteAvailable);

/** Le focus s'est perdu (élément retiré, rien de focalisé). */
export const focusLost = (): boolean => {
  const a = document.activeElement;
  return !a || a === document.body || !a.isConnected;
};

/** Nom et description d'un thème des pages : une clé de catalogue, ou un texte tel quel. */
export const themeText = (n: string | { key: string }): string => (typeof n === 'string' ? n : t(n.key));
