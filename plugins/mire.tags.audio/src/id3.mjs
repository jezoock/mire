// ID3v2 (2.2, 2.3, 2.4) en tête du fichier, et ID3v1 dans ses 128 derniers octets. Cadres lus : titre, artistes,
// album, piste, disque, année, genre, durée et image (pochette de face de préférence). Cadres compressés ou chiffrés
// laissés ; désynchronisation (2.3 : tout le tag, 2.4 : par cadre) défaite.
import { LIMITS, ascii, startsWith, u16be, u24be, u32be } from './reader.mjs';
import { clean, decodeId3, latin1, values } from './text.mjs';

/** Taille « synchsafe » (7 bits par octet) ; `null` si un octet a son bit de poids fort. */
export function synchsafe(b, i) {
  let n = 0;
  for (let k = 0; k < 4; k++) {
    const v = b[i + k] ?? 0;
    if (v & 0x80) return null;
    n = n * 128 + v;
  }
  return n;
}

/** Défait la désynchronisation : chaque `FF 00` redevient `FF`. */
export function unsync(b) {
  if (!b.includes(0xff)) return b;
  const out = new Uint8Array(b.length);
  let n = 0;
  for (let i = 0; i < b.length; i++) {
    out[n++] = b[i];
    if (b[i] === 0xff && b[i + 1] === 0x00) i++;
  }
  return out.subarray(0, n);
}

/** En-tête ID3v2 à `offset` de `head` : version, drapeaux, taille totale (en-tête et pied compris) ; `null` sinon. */
export function id3Header(head, offset = 0) {
  if (head.length < offset + 10 || !startsWith(head, 'ID3', offset)) return null;
  const major = head[offset + 3];
  const flags = head[offset + 5];
  const size = synchsafe(head, offset + 6);
  if (major < 2 || major > 4 || head[offset + 4] === 0xff || size === null) return null;
  const footer = major === 4 && flags & 0x10 ? 10 : 0;
  return { major, flags, size, total: 10 + size + footer };
}

// Identifiants des cadres (2.3/2.4, puis 2.2) → champ.
const TEXT_FRAMES = {
  TIT2: 'title',
  TT2: 'title',
  TPE1: 'artist',
  TP1: 'artist',
  TPE2: 'albumArtist',
  TP2: 'albumArtist',
  TALB: 'album',
  TAL: 'album',
  TRCK: 'track',
  TRK: 'track',
  TPOS: 'disc',
  TPA: 'disc',
  TDRC: 'year',
  TYER: 'year',
  TYE: 'year',
  TDOR: 'originalYear',
  TORY: 'originalYear',
  TOR: 'originalYear',
  TCON: 'genres',
  TCO: 'genres',
  TLEN: 'length',
  TLE: 'length',
};

/** Fin d'une chaîne terminée par un caractère nul dans l'encodage donné (2 octets nuls alignés en UTF-16). */
function stringEnd(b, start, encoding) {
  if (encoding === 1 || encoding === 2) {
    for (let i = start; i + 1 < b.length; i += 2) if (b[i] === 0 && b[i + 1] === 0) return { end: i, next: i + 2 };
  } else {
    const i = b.indexOf(0, start);
    if (i >= 0) return { end: i, next: i + 1 };
  }
  return { end: b.length, next: b.length };
}

/** Image d'un cadre APIC (2.3/2.4) ou PIC (2.2) : type de l'image et octets ; `null` si illisible ou trop grosse. */
function pictureFrame(data, v22) {
  const encoding = data[0];
  let i = 1;
  if (v22) i += 3;
  else {
    const mime = data.indexOf(0, i);
    if (mime < 0) return null;
    i = mime + 1;
  }
  const type = data[i];
  const desc = stringEnd(data, i + 1, encoding);
  const bytes = data.subarray(desc.next);
  if (!bytes.length || bytes.length > LIMITS.cover) return null;
  return { type, data: bytes };
}

/** Lit les cadres d'un tag ID3v2 déjà en mémoire (`tag` : octets après l'en-tête de 10 octets). */
export function parseId3v2(tag, header, out) {
  const { major, flags } = header;
  // 2.2 : le drapeau 0x40 annonce une compression que personne n'a jamais définie : tag laissé.
  if (major === 2 && flags & 0x40) return;
  let b = major < 4 && flags & 0x80 ? unsync(tag) : tag;
  let pos = 0;
  if (major > 2 && flags & 0x40) {
    // En-tête étendu : sa taille ne compte pas son champ en 2.3, elle le compte (synchsafe) en 2.4.
    const ext = major === 3 ? u32be(b, 0) + 4 : synchsafe(b, 0);
    if (ext === null || ext > b.length) return;
    pos = ext;
  }
  const idLen = major === 2 ? 3 : 4;
  const headLen = major === 2 ? 6 : 10;
  const pictures = [];
  for (let n = 0; n < LIMITS.frames && pos + headLen <= b.length; n++) {
    const id = ascii(b, pos, idLen);
    if (!/^[A-Z0-9]+$/.test(id)) break; // remplissage (octets nuls) ou cadre illisible : fin du tag
    let size = major === 2 ? u24be(b, pos + 3) : major === 3 ? u32be(b, pos + 4) : synchsafe(b, pos + 4);
    // Certains logiciels écrivent en 2.4 une taille ordinaire : on la reprend si la taille synchsafe est impossible.
    if (major === 4 && (size === null || pos + headLen + size > b.length)) size = u32be(b, pos + 4);
    if (size === null || size <= 0 || pos + headLen + size > b.length) break;
    const fflags = major === 2 ? 0 : u16be(b, pos + 8);
    let data = b.subarray(pos + headLen, pos + headLen + size);
    pos += headLen + size;
    const frame = frameData(data, fflags, major, flags);
    if (!frame) continue;
    data = frame;
    if (id === 'APIC' || id === 'PIC') {
      if (pictures.length < LIMITS.pictures) {
        const p = pictureFrame(data, id === 'PIC');
        if (p) pictures.push(p);
      }
      continue;
    }
    if (id === 'TXXX' || id === 'TXX') {
      userText(data, out);
      continue;
    }
    const field = TEXT_FRAMES[id];
    if (field && data.length > 1) out.add(field, values(decodeId3(data[0], data.subarray(1))));
  }
  const front = pictures.find((p) => p.type === 3) ?? pictures[0];
  if (front) out.cover(front.data);
}

/** Données d'un cadre sans ses octets d'en-tête facultatifs ; `null` pour un cadre compressé ou chiffré. */
function frameData(data, fflags, major, tagFlags) {
  if (major === 3) {
    if (fflags & 0x00c0) return null; // compression, chiffrement
    return fflags & 0x0020 ? data.subarray(1) : data; // groupe
  }
  if (major === 4) {
    if (fflags & 0x000c) return null;
    let d = data;
    if (fflags & 0x0040) d = d.subarray(1); // groupe
    if (fflags & 0x0001) d = d.subarray(4); // longueur des données
    return fflags & 0x0002 || tagFlags & 0x80 ? unsync(d) : d;
  }
  return data;
}

/** Cadre TXXX : seul l'artiste de l'album (« ALBUMARTIST », « ALBUM ARTIST ») est repris. */
function userText(data, out) {
  if (data.length < 2) return;
  const enc = data[0];
  const desc = stringEnd(data, 1, enc);
  const name = clean(decodeId3(enc, data.subarray(1, desc.end)))
    .toUpperCase()
    .replace(/[\s_]/g, '');
  if (name === 'ALBUMARTIST') out.add('albumArtist', values(decodeId3(enc, data.subarray(desc.next))));
}

/** Tag ID3v2 en tête du fichier : lu (au plus `LIMITS.tag` octets) et analysé ; rend sa taille totale, ou 0. */
export async function readId3v2(reader, out) {
  const header = id3Header(reader.head);
  if (!header) return 0;
  const want = Math.min(header.size, LIMITS.tag);
  const tag = await reader.bytes(10, want);
  parseId3v2(tag, header, out);
  return header.total;
}

/** ID3v1 (et 1.1 : numéro de piste) dans les 128 derniers octets. */
export function parseId3v1(b, out) {
  if (b.length !== 128 || !startsWith(b, 'TAG')) return false;
  const text = (i, n) => clean(latin1(b.subarray(i, i + n)));
  out.add('title', [text(3, 30)]);
  out.add('artist', [text(33, 30)]);
  out.add('album', [text(63, 30)]);
  out.add('year', [text(93, 4)]);
  if (b[125] === 0 && b[126] !== 0) out.add('track', [String(b[126])]);
  if (b[127] !== 0xff) out.add('genres', [String(b[127])]);
  return true;
}

export async function readId3v1(reader, out) {
  if (reader.size < 128 + 10) return false;
  return parseId3v1(await reader.bytes(reader.size - 128, 128), out);
}
