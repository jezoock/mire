// Fabrique de fichiers EXIF minuscules pour les tests : bloc TIFF, JPEG (APP1 « Exif ») et HEIC (élément `Exif` de la
// boîte `meta`). Aucune vraie photo : les valeurs sont celles que le test choisit (positions fictives).

const TYPES = { ascii: 2, short: 3, long: 4, rational: 5 };

function encode({ type, value }, little) {
  if (type === TYPES.ascii) return { bytes: Uint8Array.from([...new TextEncoder().encode(value), 0]), count: null };
  if (type === TYPES.short || type === TYPES.long) {
    const size = type === TYPES.short ? 2 : 4;
    const b = new Uint8Array(size);
    const dv = new DataView(b.buffer);
    if (size === 2) dv.setUint16(0, value, little);
    else dv.setUint32(0, value, little);
    return { bytes: b, count: 1 };
  }
  const b = new Uint8Array(value.length * 8);
  const dv = new DataView(b.buffer);
  value.forEach(([n, d], i) => {
    dv.setUint32(i * 8, n, little);
    dv.setUint32(i * 8 + 4, d, little);
  });
  return { bytes: b, count: value.length };
}

export const ascii = (tag, value) => ({ tag, type: TYPES.ascii, value });
export const long = (tag, value) => ({ tag, type: TYPES.long, value });
export const rational = (tag, value) => ({ tag, type: TYPES.rational, value });

/** @typedef {{ tag: number, type: number, value: string | number | number[][] }} Entry */

/**
 * Bloc TIFF : répertoire principal, puis Exif et GPS s'ils sont donnés (pointeurs ajoutés au principal).
 * @param {{ little?: boolean, ifd0?: Entry[], exif?: Entry[] | null, gps?: Entry[] | null }} [options]
 */
export function tiff({ little = true, ifd0 = [], exif = null, gps = null } = {}) {
  const ifds = [{ entries: [...ifd0] }];
  for (const [entries, tag] of [
    [exif, 0x8769],
    [gps, 0x8825],
  ]) {
    if (!entries) continue;
    const d = { entries: [...entries] };
    ifds[0].entries.push({ tag, type: TYPES.long, value: 0, target: d });
    ifds.push(d);
  }
  let pos = 8;
  for (const d of ifds) {
    d.entries.sort((a, b) => a.tag - b.tag);
    d.at = pos;
    let data = pos + 2 + d.entries.length * 12 + 4;
    for (const e of d.entries) {
      e.enc = encode(e, little);
      if (e.enc.bytes.length > 4) {
        e.dataAt = data;
        data += e.enc.bytes.length + (e.enc.bytes.length & 1);
      }
    }
    pos = data;
  }
  const out = new Uint8Array(pos);
  const dv = new DataView(out.buffer);
  out.set(little ? [0x49, 0x49] : [0x4d, 0x4d]);
  dv.setUint16(2, 42, little);
  dv.setUint32(4, 8, little);
  for (const d of ifds) {
    dv.setUint16(d.at, d.entries.length, little);
    d.entries.forEach((e, i) => {
      const at = d.at + 2 + i * 12;
      if (e.target) e.enc = encode({ type: TYPES.long, value: e.target.at }, little);
      dv.setUint16(at, e.tag, little);
      dv.setUint16(at + 2, e.type, little);
      dv.setUint32(at + 4, e.enc.count ?? e.enc.bytes.length, little);
      if (e.dataAt === undefined) out.set(e.enc.bytes, at + 8);
      else {
        dv.setUint32(at + 8, e.dataAt, little);
        out.set(e.enc.bytes, e.dataAt);
      }
    });
  }
  return out;
}

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const u16be = (n) => Uint8Array.from([n >> 8, n & 255]);
const u32be = (n) => Uint8Array.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
const text = (s) => new TextEncoder().encode(s);

/** JPEG : APP0 (JFIF), APP1 « Exif » avec le bloc TIFF, puis un début d'image factice. */
export function jpeg(tiffBlock, { app0 = true } = {}) {
  const app1 = concat(text('Exif\0\0'), tiffBlock);
  return concat(
    Uint8Array.from([0xff, 0xd8]),
    app0 ? concat(Uint8Array.from([0xff, 0xe0]), u16be(16), text('JFIF\0'), new Uint8Array(9)) : new Uint8Array(0),
    Uint8Array.from([0xff, 0xe1]),
    u16be(app1.length + 2),
    app1,
    Uint8Array.from([0xff, 0xda, 0x00, 0x02, 1, 2, 3, 0xff, 0xd9]),
  );
}

const box = (type, ...body) => {
  const content = concat(...body);
  return concat(u32be(content.length + 8), text(type), content);
};
const fullBox = (type, version, ...body) => box(type, Uint8Array.from([version, 0, 0, 0]), ...body);
const infe = (id, type) => fullBox('infe', 2, u16be(id), u16be(0), text(type), Uint8Array.from([0]));

/** HEIC : `ftyp`, `meta` (`iinf`, `iloc`), puis `mdat` avec une image factice et l'élément `Exif`. */
export function heic(tiffBlock, { brand = 'heic', compatible = ['mif1', brand] } = {}) {
  const image = Uint8Array.from([0, 0, 0, 4, 1, 2, 3, 4]);
  const exif = concat(u32be(6), text('Exif\0\0'), tiffBlock);
  const ftyp = box('ftyp', text(brand), u32be(0), ...compatible.map(text));
  const build = (start) =>
    fullBox(
      'meta',
      0,
      fullBox('iinf', 0, u16be(2), infe(1, 'hvc1'), infe(2, 'Exif')),
      fullBox(
        'iloc',
        0,
        Uint8Array.from([0x44, 0x00]),
        u16be(2),
        concat(u16be(1), u16be(0), u16be(1), u32be(start), u32be(image.length)),
        concat(u16be(2), u16be(0), u16be(1), u32be(start + image.length), u32be(exif.length)),
      ),
    );
  const metaSize = build(0).length;
  const start = ftyp.length + metaSize + 8;
  return concat(ftyp, build(start), box('mdat', image, exif));
}

/** Position d'un texte (nom de boîte) dans un fichier. */
export function indexOfText(file, s, from = 0) {
  const t = text(s);
  for (let i = from; i + t.length <= file.length; i++) if (t.every((b, k) => file[i + k] === b)) return i;
  return -1;
}

/** Lecture par morceaux d'un fichier en mémoire, comme `ctx.files.readBytes(…, { offset, length })` ; compte les appels. */
export function reader(file) {
  const calls = [];
  const read = async (offset, length) => {
    calls.push([offset, length]);
    return file.subarray(offset, offset + length);
  };
  return { read, calls };
}

/** Générateur pseudo-aléatoire reproductible (mulberry32). */
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
