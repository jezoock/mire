/**
 * Infos des photos (contribution `taggers`, id `exif`, P6-02) : date de prise de vue, appareil et, si le réglage
 * `readPosition` est activé, position GPS, lues dans l'EXIF de chaque image locale de la bibliothèque.
 *
 * Contrat du cœur (`src/main/plugins/taggers.ts`) : la contribution déclare `reads: ["image"]` ; le cœur lui prête, le
 * temps d'un lot, le fichier de chaque image locale du lot, et rien d'autre. Seul le début du fichier est lu
 * (`ctx.files.readBytes` avec `offset` et `length`, bornes de `exif.mjs`). Le plugin n'a aucun hôte Internet : la
 * position reste dans le catalogue de cet ordinateur.
 *
 * Infos posées : `taken` (« 2024-07-14T15:03:22 », heure de l'appareil, pour trier), `year` (2024) et `month`
 * (« 2024-07 ») pour regrouper, `camera` (« Canon EOS R6 »), `latitude` et `longitude` (degrés décimaux) ; tag `photo`
 * pour une image qui a une date de prise de vue ou un appareil.
 */
import { cameraName, readExif } from './exif.mjs';

/** Réglage : lire la position (désactivé par défaut, voir le manifeste). */
export const POSITION_SETTING = 'readPosition';

/** Image locale : son chemin, sinon `null` (adresse, flux, autre type de fichier). */
export function imagePath(e) {
  if (e?.open?.kind !== 'file' || typeof e.open.path !== 'string' || !Array.isArray(e.tags) || !e.tags.includes('image')) return null;
  const p = e.open.path;
  // Chemin absolu de cet ordinateur ou d'un partage monté (`/…`, `C:\…`, `\\serveur\…`), jamais une adresse.
  return /^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(p) ? p : null;
}

/** Résultat du tag automatique d'après les infos EXIF lues, ou `null`. */
export function resultOf(exif) {
  if (!exif) return null;
  const infos = {};
  if (exif.taken) {
    infos.taken = exif.taken;
    infos.year = Number(exif.taken.slice(0, 4));
    infos.month = exif.taken.slice(0, 7);
  }
  const camera = cameraName(exif.make, exif.model);
  if (camera) infos.camera = camera;
  if (typeof exif.latitude === 'number' && typeof exif.longitude === 'number') {
    infos.latitude = exif.latitude;
    infos.longitude = exif.longitude;
  }
  if (!Object.keys(infos).length) return null;
  return infos.taken || infos.camera ? { tags: ['photo'], infos } : { infos };
}

/**
 * Tag automatique. `ctx` : contexte du plugin (`files.readBytes`, `settings.get`, `log`). Un fichier illisible,
 * absent ou malformé ne donne rien : aucune erreur ne remonte au cœur (elle désactiverait le plugin).
 */
export default function createTagger(ctx) {
  return {
    id: 'exif',
    async compute(e) {
      const p = imagePath(e);
      if (!p || !ctx) return null;
      const position = ctx.settings.get(POSITION_SETTING) === true;
      try {
        return resultOf(await readExif((offset, length) => ctx.files.readBytes(p, { offset, length }), { position }));
      } catch {
        return null;
      }
    },
  };
}
