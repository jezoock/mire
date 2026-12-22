// MP4 / M4A : atomes (taille sur 32 bits, ou 64 bits si elle vaut 1 ; 0 : jusqu'à la fin du parent). Chemin suivi :
// moov → mvhd (durée), moov → udta → meta → ilst (infos et pochette). Seuls les en-têtes sont lus en parcourant ;
// la liste `ilst` est lue en une fois, bornée.
import { LIMITS, ascii, startsWith, u16be, u32be, u64be } from './reader.mjs';
import { utf16, utf8, values } from './text.mjs';

const ITEMS = {
  '©nam': 'title',
  '©ART': 'artist',
  aART: 'albumArtist',
  '©alb': 'album',
  '©day': 'year',
  '©gen': 'genres',
};

/** Atomes enfants de [start, end) : type, début du contenu, fin ; s'arrête à un atome mal formé. */
async function children(reader, start, end) {
  const out = [];
  let pos = start;
  for (let n = 0; n < LIMITS.frames && pos + 8 <= end; n++) {
    const h = await reader.bytes(pos, 16);
    if (h.length < 8) break;
    let size = u32be(h, 0);
    const type = ascii(h, 4, 4);
    let body = pos + 8;
    if (size === 1) {
      size = h.length >= 16 ? u64be(h, 8) : null;
      body = pos + 16;
    } else if (size === 0) size = end - pos;
    if (size === null || size < body - pos || pos + size > end) break;
    out.push({ type, body, end: pos + size });
    pos += size;
  }
  return out;
}

const find = (list, type) => list.find((a) => a.type === type);

/** Durée de l'atome mvhd, en secondes ; `null` si inconnue. */
export function mvhdDuration(b) {
  const v = b[0];
  const scale = v === 1 ? u32be(b, 20) : u32be(b, 12);
  const duration = v === 1 ? u64be(b, 24) : u32be(b, 16);
  return scale && duration ? duration / scale : null;
}

/** Valeur d'un atome `data` : texte, nombre ou image selon son type. */
function dataValue(b) {
  if (b.length < 16 || !startsWith(b, 'data', 4)) return null;
  const kind = u32be(b, 8) & 0xffffff;
  const value = b.subarray(16, u32be(b, 0) ? Math.min(b.length, u32be(b, 0)) : b.length);
  return { kind, value };
}

/** Infos et pochette des éléments d'une liste `ilst` déjà en mémoire. */
export function parseIlst(b, out) {
  let pos = 0;
  for (let n = 0; n < LIMITS.frames && pos + 8 <= b.length; n++) {
    const size = u32be(b, pos);
    if (size < 8 || pos + size > b.length) break;
    const type = ascii(b, pos + 4, 4);
    const item = b.subarray(pos + 8, pos + size);
    pos += size;
    const d = dataValue(item);
    if (!d) continue;
    const field = ITEMS[type];
    // Types de données : 1 UTF-8, 2 UTF-16 gros-boutiste, 13 JPEG, 14 PNG, 0 et 21 binaire ou entier.
    if (field && (d.kind === 1 || d.kind === 2) && d.value.length <= LIMITS.text) out.add(field, values(d.kind === 1 ? utf8(d.value) : utf16(d.value, false)));
    else if ((type === 'trkn' || type === 'disk') && d.value.length >= 4) out.add(type === 'trkn' ? 'track' : 'disc', [String(u16be(d.value, 2))]);
    else if (type === 'gnre' && d.value.length >= 2) out.add('genres', [String(u16be(d.value, 0) - 1)]);
    else if (type === 'covr' && (d.kind === 13 || d.kind === 14 || d.kind === 0) && d.value.length <= LIMITS.cover) out.cover(d.value);
  }
}

/** `meta` est un atome « complet » (version et drapeaux) en MP4, pas toujours en QuickTime : on regarde ce qui suit. */
async function metaChildren(reader, meta) {
  const peek = await reader.bytes(meta.body, 12);
  const start = startsWith(peek, 'hdlr', 4) ? meta.body : meta.body + 4;
  return children(reader, start, meta.end);
}

export async function readMp4(reader, out) {
  if (!startsWith(reader.head, 'ftyp', 4)) return false;
  const top = await children(reader, 0, reader.size);
  const moov = find(top, 'moov');
  if (!moov) return true;
  const inMoov = await children(reader, moov.body, moov.end);
  const mvhd = find(inMoov, 'mvhd');
  if (mvhd) out.add('duration', [mvhdDuration(await reader.bytes(mvhd.body, 32))]);
  const udta = find(inMoov, 'udta');
  const meta = (udta && find(await children(reader, udta.body, udta.end), 'meta')) ?? find(inMoov, 'meta');
  if (!meta) return true;
  const ilst = find(await metaChildren(reader, meta), 'ilst');
  if (ilst) parseIlst(await reader.bytes(ilst.body, Math.min(ilst.end - ilst.body, LIMITS.tag)), out);
  return true;
}
