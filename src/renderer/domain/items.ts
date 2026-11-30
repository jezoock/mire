/** Éléments de la bibliothèque : ordre alphabétique, titres de morceaux et groupes de dossier. */

/** Ordre alphabétique de l'interface : chiffres comparés comme des nombres, accents et casse ignorés. */
export const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });

// Titres de morceaux et groupes de dossier : déplacés dans `@mire/shared` (P2-05), utilisés ici par les lecteurs et
// par les tags automatiques du processus principal.
export { cleanTrack, folderText } from '@mire/shared';
