// Ogg (Vorbis, Opus) : les pages du premier flux sont lues dans l'ordre jusqu'au deuxième paquet, celui des
// commentaires (qui peut s'étendre sur plusieurs pages avec sa pochette) ; la durée vient de la position de la dernière
// page, lue dans la fin du fichier.
import { LIMITS, startsWith, u32le, u64le } from './reader.mjs';
import { parseComments } from './vorbis.mjs';

const PAGE_HEADER = 27;
/** Taille maximale d'un paquet de commentaires réuni : texte et pochette en base64. */
const MAX_PACKET = LIMITS.text + Math.ceil((LIMITS.cover * 4) / 3) + 4096;
/** Fin du fichier lue pour trouver la dernière page. */
const TAIL = 64 * 1024;

/** En-tête d'une page à `pos` de `b` : position (granule), flux, taille de l'en-tête et du contenu ; `null` sinon. */
export function pageHeader(b, pos = 0) {
  if (!startsWith(b, 'OggS', pos) || b[pos + 4] !== 0 || pos + PAGE_HEADER > b.length) return null;
  const segments = b[pos + 26];
  const headLen = PAGE_HEADER + segments;
  if (pos + headLen > b.length) return null;
  const lacing = b.subarray(pos + PAGE_HEADER, pos + headLen);
  let bodyLen = 0;
  for (const l of lacing) bodyLen += l;
  return { granule: u64le(b, pos + 6), serial: u32le(b, pos + 14), headLen, bodyLen, lacing };
}

/** Les deux premiers paquets du premier flux logique. */
async function firstPackets(reader) {
  const packets = [];
  let current = [];
  let currentLen = 0;
  let serial = null;
  let pos = 0;
  for (let n = 0; n < LIMITS.pages && packets.length < 2 && pos < reader.size; n++) {
    const head = await reader.bytes(pos, PAGE_HEADER + 255);
    const page = pageHeader(head);
    if (!page) break;
    const body = pos + page.headLen;
    pos = body + page.bodyLen;
    if (serial === null) serial = page.serial;
    if (page.serial !== serial) continue; // page d'un autre flux (fichier multiplexé)
    const data = await reader.bytes(body, page.bodyLen);
    let off = 0;
    for (const l of page.lacing) {
      if (currentLen + l > MAX_PACKET) return packets;
      current.push(data.subarray(off, off + l));
      currentLen += l;
      off += l;
      // Un segment de moins de 255 octets termine le paquet.
      if (l < 255) {
        packets.push(concat(current, currentLen));
        current = [];
        currentLen = 0;
        if (packets.length >= 2) break;
      }
    }
  }
  return packets;
}

function concat(parts, length) {
  if (parts.length === 1) return parts[0];
  const out = new Uint8Array(length);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Position (granule) de la dernière page de ce flux dans la fin du fichier ; `null` si introuvable. */
async function lastGranule(reader, serial) {
  const start = Math.max(0, reader.size - TAIL);
  const tail = await reader.bytes(start, reader.size - start);
  for (let i = tail.length - PAGE_HEADER; i >= 0; i--) {
    if (tail[i] !== 0x4f || !startsWith(tail, 'OggS', i)) continue;
    const page = pageHeader(tail, i);
    if (page && page.serial === serial && page.granule !== null) return page.granule;
  }
  return null;
}

/** Ogg Vorbis ou Opus : commentaires, pochette et durée. */
export async function readOgg(reader, out) {
  const first = pageHeader(reader.head);
  if (!first) return false;
  const [id, comments] = await firstPackets(reader);
  if (!id || !comments) return false;
  let rate = 0;
  let skip = 0;
  if (id[0] === 1 && startsWith(id, 'vorbis', 1) && comments[0] === 3 && startsWith(comments, 'vorbis', 1)) {
    rate = u32le(id, 12);
    parseComments(comments.subarray(7), out);
  } else if (startsWith(id, 'OpusHead') && startsWith(comments, 'OpusTags')) {
    rate = 48000;
    skip = id[10] | (id[11] << 8);
    parseComments(comments.subarray(8), out);
  } else return false;
  if (rate) {
    const granule = await lastGranule(reader, first.serial).catch(() => null);
    if (granule !== null && granule > skip) out.add('duration', [(granule - skip) / rate]);
  }
  return true;
}
