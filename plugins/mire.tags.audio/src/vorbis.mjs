// Commentaires Vorbis (FLAC, Ogg Vorbis, Opus) : « CHAMP=valeur » en UTF-8, longueurs en petit-boutiste. Et l'image
// au format du bloc PICTURE de FLAC, seule ou encodée en base64 dans un commentaire METADATA_BLOCK_PICTURE.
import { LIMITS, u32be, u32le } from './reader.mjs';
import { latin1, utf8, values } from './text.mjs';

const FIELDS = {
  TITLE: 'title',
  ARTIST: 'artist',
  ALBUMARTIST: 'albumArtist',
  'ALBUM ARTIST': 'albumArtist',
  ALBUM_ARTIST: 'albumArtist',
  ALBUM: 'album',
  TRACKNUMBER: 'track',
  DISCNUMBER: 'disc',
  DATE: 'year',
  YEAR: 'year',
  ORIGINALDATE: 'originalYear',
  ORIGINALYEAR: 'originalYear',
  GENRE: 'genres',
};

/** Image au format du bloc PICTURE de FLAC : type et octets ; `null` si illisible ou trop grosse. */
export function parsePictureBlock(b) {
  let i = 0;
  const type = u32be(b, i);
  i += 4;
  const mimeLen = u32be(b, i);
  i += 4 + mimeLen;
  const descLen = u32be(b, i);
  i += 4 + descLen + 16; // description, puis largeur, hauteur, profondeur, couleurs
  const len = u32be(b, i);
  i += 4;
  if (i > b.length || !len || len > LIMITS.cover || i + len > b.length) return null;
  return { type, data: b.subarray(i, i + len) };
}

/** Base64 (avec ou sans remplissage) → octets ; `null` si ce n'en est pas. */
function fromBase64(s) {
  const t = s.replace(/\s+/g, '');
  if (!t || t.length > Math.ceil((LIMITS.cover * 4) / 3) + 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(t)) return null;
  try {
    const bin = atob(t);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/**
 * Commentaires d'un paquet ou d'un bloc (`b` commence à la longueur du nom du logiciel). Les valeurs trop longues
 * pour être utiles (hors image) sont laissées ; le paquet tronqué s'arrête au dernier commentaire entier.
 */
export function parseComments(b, out) {
  let i = 0;
  const vendor = u32le(b, i);
  i += 4 + vendor;
  const count = u32le(b, i);
  i += 4;
  if (i > b.length) return;
  const pictures = [];
  for (let n = 0; n < Math.min(count, LIMITS.frames) && i + 4 <= b.length; n++) {
    const len = u32le(b, i);
    i += 4;
    if (len > b.length - i) break;
    const entry = b.subarray(i, i + len);
    i += len;
    const eq = entry.indexOf(0x3d); // « = »
    if (eq <= 0) continue;
    const name = String.fromCharCode(...entry.subarray(0, Math.min(eq, 64))).toUpperCase();
    const value = entry.subarray(eq + 1);
    if (name === 'METADATA_BLOCK_PICTURE' || name === 'COVERART') {
      if (pictures.length >= LIMITS.pictures) continue;
      const bytes = fromBase64(latin1(value));
      const p = bytes && (name === 'COVERART' ? { type: 3, data: bytes } : parsePictureBlock(bytes));
      if (p && p.data.length <= LIMITS.cover) pictures.push(p);
      continue;
    }
    const field = FIELDS[name];
    if (field && value.length <= LIMITS.text) out.add(field, values(utf8(value)));
  }
  const front = pictures.find((p) => p.type === 3) ?? pictures[0];
  if (front) out.cover(front.data);
}

