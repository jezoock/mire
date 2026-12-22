// FLAC : « fLaC » (après un éventuel tag ID3v2), puis des blocs de métadonnées. STREAMINFO donne la durée,
// VORBIS_COMMENT les infos, PICTURE la pochette. Chaque bloc est lu seul, borné.
import { LIMITS, startsWith, u24be } from './reader.mjs';
import { parseComments, parsePictureBlock } from './vorbis.mjs';

const STREAMINFO = 0;
const VORBIS_COMMENT = 4;
const PICTURE = 6;

/** Durée d'un bloc STREAMINFO (34 octets), en secondes ; `null` si inconnue. */
export function streamInfoDuration(b) {
  if (b.length < 18) return null;
  const rate = (b[10] << 12) | (b[11] << 4) | (b[12] >> 4);
  const samples = (b[13] & 0x0f) * 0x100000000 + ((b[14] << 24) >>> 0) + (b[15] << 16) + (b[16] << 8) + b[17];
  return rate && samples ? samples / rate : null;
}

/** Blocs de métadonnées à partir de `start` (où se trouve « fLaC »). */
export async function readFlac(reader, start, out) {
  const magic = await reader.bytes(start, 4);
  if (!startsWith(magic, 'fLaC')) return false;
  let pos = start + 4;
  const pictures = [];
  for (let n = 0; n < LIMITS.blocks && pos + 4 <= reader.size; n++) {
    const h = await reader.bytes(pos, 4);
    if (h.length < 4) break;
    const last = h[0] & 0x80;
    const type = h[0] & 0x7f;
    const len = u24be(h, 1);
    const body = pos + 4;
    pos = body + len;
    if (type === 127 || pos > reader.size) break;
    if (type === STREAMINFO && len >= 18) out.add('duration', [streamInfoDuration(await reader.bytes(body, 34))]);
    else if (type === VORBIS_COMMENT) parseComments(await reader.bytes(body, Math.min(len, LIMITS.text)), out);
    // Une image n'est plus lue une fois la pochette de face trouvée.
    else if (type === PICTURE && pictures.length < LIMITS.pictures && len <= LIMITS.cover + 4096 && !pictures.some((p) => p.type === 3)) {
      const p = parsePictureBlock(await reader.bytes(body, len));
      if (p) pictures.push(p);
    }
    if (last) break;
  }
  const front = pictures.find((p) => p.type === 3) ?? pictures[0];
  if (front) out.cover(front.data);
  return true;
}
