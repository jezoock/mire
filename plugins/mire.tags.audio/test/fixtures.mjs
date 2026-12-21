// Petits fichiers audio fabriqués pour les tests : seulement les tags (et l'en-tête qui les annonce), pas de son.

export const enc = new TextEncoder();
export const bytes = (...parts) => {
  const list = parts.map((p) => (typeof p === 'string' ? enc.encode(p) : p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const out = new Uint8Array(list.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of list) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};
export const latin1 = (s) => Uint8Array.from([...s].map((c) => c.charCodeAt(0) & 0xff));
export const be32 = (n) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
export const le32 = (n) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
export const be16 = (n) => [(n >>> 8) & 0xff, n & 0xff];
export const synchsafe = (n) => [(n >>> 21) & 0x7f, (n >>> 14) & 0x7f, (n >>> 7) & 0x7f, n & 0x7f];
export const utf16le = (s, bom = true) => {
  const out = bom ? [0xff, 0xfe] : [];
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 0xff, s.charCodeAt(i) >> 8);
  return Uint8Array.from(out);
};
export const utf16be = (s, bom = false) => {
  const out = bom ? [0xfe, 0xff] : [];
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) >> 8, s.charCodeAt(i) & 0xff);
  return Uint8Array.from(out);
};

/** Une « image » JPEG : ses premiers octets suffisent à la reconnaître. */
export const jpeg = (n = 64, seed = 1) => {
  const b = new Uint8Array(n);
  b.set([0xff, 0xd8, 0xff, 0xe0]);
  for (let i = 4; i < n; i++) b[i] = (i * 31 + seed) & 0xff;
  return b;
};
export const png = (n = 64) => {
  const b = new Uint8Array(n);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return b;
};

/** Faux son MPEG après le tag (quelques octets de trame). */
const AUDIO = Uint8Array.from([0xff, 0xfb, 0x90, 0x64, ...new Array(400).fill(0x55)]);

// ---------------------------------------------------------------------------------------------------------------- ID3

/** Cadre texte : encodage (0 Latin-1, 1 UTF-16 avec marque, 2 UTF-16 BE, 3 UTF-8) et texte. */
export function textFrame(id, text, encoding = 3) {
  const body = encoding === 0 ? latin1(text) : encoding === 1 ? utf16le(text) : encoding === 2 ? utf16be(text) : enc.encode(text);
  return [id, bytes([encoding], body)];
}

export function apicFrame(data, { type = 3, mime = 'image/jpeg', v22 = false } = {}) {
  return v22 ? ['PIC', bytes([0], 'JPG', [type], [0], data)] : ['APIC', bytes([0], mime, [0], [type], 'Pochette', [0], data)];
}

/** Tag ID3v2 (2.2, 2.3 ou 2.4) suivi d'un faux son ; `size` force la taille annoncée (taille mensongère). */
export function id3v2(major, frames, { size, padding = 32, flags = 0, frameFlags = 0, after = AUDIO, v1 } = {}) {
  const encoded = frames.map(([id, data]) => {
    if (major === 2) return bytes(id, [(data.length >> 16) & 0xff, (data.length >> 8) & 0xff, data.length & 0xff], data);
    return bytes(id, major === 4 ? synchsafe(data.length) : be32(data.length), be16(frameFlags), data);
  });
  const body = bytes(...encoded, new Uint8Array(padding));
  return bytes('ID3', [major, 0, flags], synchsafe(size ?? body.length), body, after, v1 ?? []);
}

/** ID3v1.1 : 128 octets à la fin. */
export function id3v1({ title = '', artist = '', album = '', year = '', track = 0, genre = 255 } = {}) {
  const field = (s, n) => {
    const b = new Uint8Array(n);
    b.set(latin1(s).subarray(0, n));
    return b;
  };
  return bytes('TAG', field(title, 30), field(artist, 30), field(album, 30), field(year, 4), field('', 28), [0, track, genre]);
}

// --------------------------------------------------------------------------------------------------------- Vorbis

export function vorbisComments(fields, vendor = 'mire-test') {
  const v = enc.encode(vendor);
  const entries = fields.map(([k, val]) => (typeof val === 'string' ? enc.encode(`${k}=${val}`) : bytes(`${k}=`, val)));
  return bytes(le32(v.length), v, le32(entries.length), ...entries.flatMap((e) => [Uint8Array.from(le32(e.length)), e]));
}

/** Bloc PICTURE de FLAC (aussi encodé en base64 dans un METADATA_BLOCK_PICTURE). */
export function pictureBlock(data, type = 3, mime = 'image/jpeg') {
  return bytes(be32(type), be32(mime.length), mime, be32(0), new Uint8Array(16), be32(data.length), data);
}

export const base64 = (b) => btoa(String.fromCharCode(...b));

// ------------------------------------------------------------------------------------------------------------ FLAC

function flacBlock(type, data, last) {
  return bytes([(last ? 0x80 : 0) | type, (data.length >> 16) & 0xff, (data.length >> 8) & 0xff, data.length & 0xff], data);
}

/** STREAMINFO : fréquence et nombre d'échantillons (durée = échantillons / fréquence). */
export function streamInfo(rate = 44100, samples = 44100 * 180) {
  const b = new Uint8Array(34);
  b[10] = (rate >> 12) & 0xff;
  b[11] = (rate >> 4) & 0xff;
  b[12] = ((rate & 0x0f) << 4) | 0x02;
  b[13] = Math.floor(samples / 0x100000000) & 0x0f;
  b.set(be32(samples >>> 0), 14);
  return b;
}

/**
 * @param {{ comments?: [string, string | Uint8Array][], pictures?: { data: Uint8Array, type?: number }[], blocks?: [number, Uint8Array][] }} [options]
 */
export function flac({ comments = [], pictures = [], blocks } = {}) {
  const list = blocks ?? [[0, streamInfo()], [4, vorbisComments(comments)], ...pictures.map((p) => [6, pictureBlock(p.data, p.type)])];
  return bytes('fLaC', ...list.map(([t, d], i) => flacBlock(t, d, i === list.length - 1)), AUDIO);
}

// ------------------------------------------------------------------------------------------------------------- Ogg

/** Pages Ogg d'un flux : chaque paquet découpé en segments, `perPage` segments au plus par page. */
export function oggPages(packets, { serial = 0x1234, granules = [], perPage = 255, lastGranule } = {}) {
  const pages = [];
  let seq = 0;
  const page = (segs, data, granule, type) =>
    bytes('OggS', [0, type], le32(granule >>> 0), le32(Math.floor(granule / 0x100000000)), le32(serial), le32(seq++), le32(0), [segs.length], segs, data);
  packets.forEach((packet, k) => {
    const segs = [];
    for (let left = packet.length; ; left -= 255) {
      segs.push(Math.min(left, 255));
      if (left < 255) break;
    }
    for (let i = 0, off = 0; i < segs.length; i += perPage) {
      const chunk = segs.slice(i, i + perPage);
      const len = chunk.reduce((a, b) => a + b, 0);
      pages.push(page(chunk, packet.subarray(off, off + len), granules[k] ?? 0, i === 0 ? (k === 0 ? 2 : 0) : 1));
      off += len;
    }
  });
  if (lastGranule !== undefined) pages.push(page([10], new Uint8Array(10), lastGranule, 4));
  return bytes(...pages);
}

export function opus(fields, { preSkip = 312, granule = 48000 * 200 + 312, perPage } = {}) {
  const head = bytes('OpusHead', [1, 2], [preSkip & 0xff, preSkip >> 8], le32(48000), [0, 0, 0]);
  const tags = bytes('OpusTags', vorbisComments(fields));
  return oggPages([head, tags], { lastGranule: granule, perPage });
}

export function oggVorbis(fields, { rate = 44100, granule = 44100 * 60 } = {}) {
  const id = bytes([1], 'vorbis', le32(0), [2], le32(rate), le32(0), le32(128000), le32(0), [0xb8, 1]);
  const comments = bytes([3], 'vorbis', vorbisComments(fields), [1]);
  return oggPages([id, comments], { lastGranule: granule });
}

// ------------------------------------------------------------------------------------------------------------- MP4

export const atom = (type, ...content) => {
  const body = bytes(...content);
  return bytes(be32(body.length + 8), latin1(type), body);
};
export const dataAtom = (kind, value) => atom('data', be32(kind), be32(0), value);
export const textItem = (type, text) => atom(type, dataAtom(1, enc.encode(text)));

/** M4A : `ftyp`, un faux son (`mdat`, de `mdatSize` octets), puis `moov` (durée et infos) à la fin. */
export function m4a(items, { timescale = 44100, duration = 44100 * 240, mdatSize = 200 * 1024, qtMeta = false } = {}) {
  const mvhd = atom('mvhd', [0, 0, 0, 0], be32(0), be32(0), be32(timescale), be32(duration), new Uint8Array(80));
  const hdlr = atom('hdlr', be32(0), be32(0), 'mdir', 'appl', new Uint8Array(9));
  const meta = qtMeta ? atom('meta', hdlr, atom('ilst', ...items)) : atom('meta', [0, 0, 0, 0], hdlr, atom('ilst', ...items));
  const moov = atom('moov', mvhd, atom('udta', meta));
  return bytes(atom('ftyp', 'M4A ', be32(0), 'M4A mp42isom'), atom('mdat', new Uint8Array(mdatSize)), moov);
}

// ----------------------------------------------------------------------------------------------------------- Source

/** Source en mémoire qui compte ses lectures. */
export function memorySource(file) {
  const stats = { reads: 0, bytes: 0 };
  return {
    stats,
    size: file.length,
    async read(offset, length) {
      stats.reads++;
      const got = file.subarray(offset, offset + length);
      stats.bytes += got.length;
      return got;
    },
  };
}
