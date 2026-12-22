// Tags d'un fichier audio : format reconnu à ses premiers octets (l'extension ne sert qu'à éviter de lire un fichier
// d'un format qu'on ne sait pas lire), valeurs brutes réunies, puis ramenées aux infos de Mire.
import { readFlac } from './flac.mjs';
import { genreList } from './genres.mjs';
import { id3Header, readId3v1, readId3v2 } from './id3.mjs';
import { readMp4 } from './mp4.mjs';
import { readOgg } from './ogg.mjs';
import { BoundsError, createReader, startsWith } from './reader.mjs';

/** Extensions des fichiers lus (en minuscules, sans le point). */
export const EXTENSIONS = new Set(['mp3', 'mp2', 'aac', 'flac', 'ogg', 'oga', 'opus', 'm4a', 'm4b', 'mp4']);

/** Valeurs brutes : la première trouvée l'emporte (ID3v2 avant ID3v1), les genres s'ajoutent. */
export function createCollector() {
  const fields = {};
  let cover = null;
  return {
    fields,
    add(field, list) {
      const found = (list ?? []).filter((v) => v !== null && v !== undefined && v !== '');
      if (!found.length) return;
      if (field === 'genres') fields.genres = [...(fields.genres ?? []), ...found];
      else if (fields[field] === undefined) fields[field] = found;
    },
    cover(data) {
      if (!cover && data?.length) cover = data;
    },
    get coverData() {
      return cover;
    },
  };
}

/** Numéro de piste ou de disque : « 3 », « 03/12 » → 3 ; `null` hors de 1 à 999. */
export function numberOf(v) {
  const m = /^\s*0*(\d{1,3})(?:\s*\/\s*\d*)?\s*$/.exec(String(v ?? ''));
  const n = m ? Number(m[1]) : NaN;
  return n >= 1 && n <= 999 ? n : null;
}

/** Année d'une date (« 2001 », « 2001-05-12 », « 2001-05-12T10:00 ») ; `null` hors de 1000 à 2999. */
export function yearOf(v) {
  const m = /^\s*(\d{4})(?:$|[-/.T\s])/.exec(String(v ?? ''));
  const n = m ? Number(m[1]) : NaN;
  return n >= 1000 && n <= 2999 ? n : null;
}

/** Durée en secondes, arrondie ; `null` si absente ou impossible (plus de 100 jours). */
export function durationOf(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0.5 && n < 100 * 86400 ? Math.round(n) : null;
}

const sameText = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0;

/**
 * Infos de Mire d'après les valeurs brutes. `artist` est l'artiste de l'album (à défaut, celui du morceau) : c'est lui
 * qui range la page Musique, pour qu'une compilation ou un morceau « avec » un invité reste dans son album ;
 * `trackArtist` garde l'artiste du morceau quand il est différent.
 */
export function toInfos(fields) {
  const first = (k) => fields[k]?.[0];
  /** @type {Record<string, string | number | string[]>} */
  const infos = {};
  const text = (k, v) => {
    if (typeof v === 'string' && v) infos[k] = v;
  };
  const num = (k, v) => {
    if (typeof v === 'number') infos[k] = v;
  };
  const trackArtist = first('artist');
  const albumArtist = first('albumArtist');
  text('title', first('title'));
  text('artist', albumArtist ?? trackArtist);
  if (albumArtist && trackArtist && !sameText(albumArtist, trackArtist)) text('trackArtist', trackArtist);
  text('album', first('album'));
  num('track', numberOf(first('track')));
  num('disc', numberOf(first('disc')));
  num('year', yearOf(first('year')) ?? yearOf(first('originalYear')));
  const genres = genreList(fields.genres ?? []);
  if (genres) infos.genres = genres;
  // ID3 donne la durée en millisecondes (TLEN), les autres formats en secondes.
  const length = first('length');
  num('duration', durationOf(first('duration')) ?? durationOf(length !== undefined && /^\d+$/.test(length) ? Number(length) / 1000 : NaN));
  return infos;
}

/**
 * Lit les tags de `source` (`{ size, read(offset, length) }`). Rend les infos et la pochette (`cover` : octets, ou
 * `null`), ou `null` si le format n'est pas reconnu. Bornes atteintes : ce qui a été lu jusque-là ; une erreur de
 * lecture du fichier (refus, fichier disparu) est rendue comme une exception : l'appelant décide.
 */
export async function readAudioTags(source) {
  const reader = createReader(source);
  const head = await reader.init();
  const out = createCollector();
  let known;
  try {
    known = await readFormat(reader, head, out);
  } catch (err) {
    // Bornes atteintes : ce qui a déjà été lu reste bon.
    if (!(err instanceof BoundsError)) throw err;
    known = Object.keys(out.fields).length > 0 || !!out.coverData;
  }
  if (!known) return null;
  return { infos: toInfos(out.fields), cover: out.coverData };
}

async function readFormat(reader, head, out) {
  if (startsWith(head, 'OggS')) return readOgg(reader, out);
  if (startsWith(head, 'ftyp', 4)) return readMp4(reader, out);
  const id3 = id3Header(head);
  const after = id3 ? await readId3v2(reader, out) : 0;
  // FLAC précédé d'un tag ID3v2 (rare) : ses blocs complètent ce que le tag n'a pas donné.
  if (startsWith(head, 'fLaC') || (id3 && startsWith(await reader.bytes(after, 4), 'fLaC'))) return readFlac(reader, after, out);
  const v1 = await readId3v1(reader, out);
  return !!id3 || v1;
}
