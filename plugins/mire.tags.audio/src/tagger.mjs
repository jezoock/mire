/**
 * Infos des fichiers audio (contribution `taggers`, id `audio`, `reads: ['audio']`) : lit les tags ID3v2 et ID3v1 (MP3),
 * les commentaires Vorbis (FLAC, Ogg Vorbis, Opus) et les atomes MP4 (M4A) des fichiers locaux de la bibliothèque :
 * titre, artiste, artiste de l'album, album, piste, disque, année, genres, durée, et la pochette intégrée, que Mire
 * range avec les images du catalogue. Mire prête au plugin, le temps d'un lot, les dossiers de ces fichiers.
 *
 * Lecture bornée (`reader.mjs`) ; un fichier illisible, malformé ou d'un format inconnu ne donne rien (jamais
 * d'erreur : elle ferait désactiver le plugin). Ce qui a été lu est gardé (`cache.mjs`) : un fichier inchangé n'est
 * pas relu au lancement suivant, sauf une fois par pochette, pour la donner à Mire.
 */
import { createCache } from './cache.mjs';
import { coverId } from './hash.mjs';
import { EXTENSIONS, readAudioTags } from './tags.mjs';

/** Fichier audio local d'un élément (pas une adresse) dont on sait lire le format : chemin et extension. */
export function audioFileOf(e) {
  if (e?.open?.kind !== 'file' || typeof e.open.path !== 'string' || !Array.isArray(e.tags) || !e.tags.includes('audio')) return null;
  const path = e.open.path;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) return null;
  const ext = /\.([a-z0-9]{1,5})$/i.exec(path)?.[1]?.toLowerCase();
  return ext && EXTENSIONS.has(ext) ? { path, ext } : null;
}

/** Source de lecture d'un fichier par `ctx.files` : lectures partielles. */
const sourceOf = (files, path, size) => ({ size, read: (offset, length) => files.readBytes(path, { offset, length }) });

export function createAudioTagger(ctx, { cacheLimits } = {}) {
  const cache = createCache(ctx.storage, cacheLimits);
  /** Pochettes déjà données à Mire pendant ce lancement : les suivantes ne passent que leur identifiant. */
  const sent = new Set();

  function result(infos, id, data) {
    const out = { infos };
    if (id && (data || sent.has(id))) {
      out.images = { poster: sent.has(id) ? { id } : { id, data } };
      sent.add(id);
    }
    return Object.keys(infos).length || out.images ? out : null;
  }

  async function read(path, size) {
    const tags = await readAudioTags(sourceOf(ctx.files, path, size));
    if (!tags) return { infos: {}, id: null, data: null };
    return { infos: tags.infos, id: tags.cover ? coverId(tags.cover) : null, data: tags.cover };
  }

  return {
    id: 'audio',
    async compute(e) {
      const file = audioFileOf(e);
      if (!file) return null;
      try {
        const st = await ctx.files.stat(file.path);
        if (!st) return null;
        const known = await cache.get(file.path, st.size, st.modified);
        // Déjà lu : seules ses infos, sauf si sa pochette n'a pas encore été donnée à Mire pendant ce lancement.
        if (known && (!known.cover || sent.has(known.cover))) return result(known.infos, known.cover, null);
        const { infos, id, data } = await read(file.path, st.size);
        await cache.set(file.path, st.size, st.modified, infos, id);
        return result(infos, id, data);
      } catch {
        // Fichier disparu, illisible, refusé : rien, sans erreur.
        return null;
      }
    },
  };
}

export default function createTagger(ctx) {
  return createAudioTagger(ctx);
}
