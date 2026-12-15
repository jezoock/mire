/**
 * Lecteur EXIF borné, sans dépendance : JPEG (segment APP1 « Exif »), TIFF (infos au début du fichier) et HEIF
 * (HEIC, AVIF : élément `Exif` de la boîte `meta`). Il ne lit que des morceaux du fichier, par `read(offset, length)`,
 * et ne garde que la date de prise de vue, l'appareil et, si on le lui demande, la position.
 *
 * Bornes : nombre de lectures et taille de chacune, segments et boîtes parcourus, entrées et répertoires (IFD) lus,
 * longueur des textes ; chaque décalage est vérifié avant d'être lu, un répertoire n'est jamais lu deux fois. Un fichier
 * malformé rend `null` (ou des infos partielles), jamais une boucle ni une exception non rattrapée.
 */

export const LIMITS = Object.freeze({
  /** Première lecture : le début du fichier. */
  head: 16 * 1024,
  /** Une lecture : 64 Kio au plus (un segment APP1 de JPEG ne dépasse pas cette taille). */
  block: 64 * 1024,
  /** Lectures par fichier, la première comprise. */
  reads: 8,
  /** Segments JPEG ou boîtes HEIF parcourus avant d'abandonner. */
  segments: 32,
  /** Position au-delà de laquelle on ne cherche plus les infos (JPEG, boîtes de premier niveau HEIF). */
  scan: 1024 * 1024,
  /** Taille de la boîte `meta` d'un HEIF. */
  meta: 256 * 1024,
  /** Éléments décrits dans `iinf` et `iloc`. */
  items: 1024,
  /** Entrées d'un répertoire TIFF. */
  entries: 512,
  /** Répertoires TIFF lus (principal, Exif, GPS). */
  ifds: 3,
  /** Octets lus pour un texte (marque, modèle, date). */
  text: 128,
  /** Longueur gardée d'un texte. */
  textKept: 64,
});

/** Erreur de format : rattrapée par `readExif`, qui rend alors `null`. */
class Malformed extends Error {}

const ascii4 = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

/**
 * Lecture bornée d'un fichier : le début est gardé, chaque autre lecture compte. `read` peut rendre moins d'octets
 * que demandé (fin du fichier).
 */
function createReader(read) {
  let head = null;
  let count = 0;
  async function fetch(offset, length) {
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length <= 0) throw new Malformed('range');
    if (length > LIMITS.block) throw new Malformed('block');
    if (++count > LIMITS.reads) throw new Malformed('reads');
    const bytes = await read(offset, length);
    if (!(bytes instanceof Uint8Array)) throw new Malformed('read');
    return bytes.length > length ? bytes.subarray(0, length) : bytes;
  }
  return {
    async bytes(offset, length) {
      if (!head) head = await fetch(0, LIMITS.head);
      // Dans le début déjà lu, ou après la fin d'un fichier plus court que ce début : rien à relire.
      if (offset + length <= head.length || (head.length < LIMITS.head && offset >= 0)) return head.subarray(offset, offset + length);
      return fetch(offset, length);
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// TIFF : répertoires (IFD) et valeurs

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

const TAG = Object.freeze({
  make: 0x010f,
  model: 0x0110,
  dateTime: 0x0132,
  exifIfd: 0x8769,
  gpsIfd: 0x8825,
  dateOriginal: 0x9003,
  dateDigitized: 0x9004,
  latRef: 0x0001,
  lat: 0x0002,
  lonRef: 0x0003,
  lon: 0x0004,
});

/** Lecteur des valeurs d'un bloc TIFF (en-tête compris), dans les deux ordres d'octets. */
function tiffView(t) {
  if (t.length < 8) return null;
  const little = t[0] === 0x49 && t[1] === 0x49;
  if (!little && !(t[0] === 0x4d && t[1] === 0x4d)) return null;
  const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const u16 = (o) => dv.getUint16(o, little);
  const u32 = (o) => dv.getUint32(o, little);
  if (u16(2) !== 42) return null;
  const seen = new Set();

  /** Répertoire à `offset` : étiquette → entrée. Hors du bloc, déjà lu ou en trop : `null`. */
  function ifd(offset) {
    if (offset < 8 || offset + 2 > t.length || seen.has(offset) || seen.size >= LIMITS.ifds) return null;
    seen.add(offset);
    const declared = u16(offset);
    if (declared === 0 || declared > LIMITS.entries) return null;
    // Répertoire coupé par la fin du bloc : on garde les entrées entières.
    const n = Math.min(declared, Math.floor((t.length - offset - 2) / 12));
    const entries = new Map();
    for (let i = 0; i < n; i++) {
      const at = offset + 2 + i * 12;
      const type = u16(at + 2);
      const size = TYPE_SIZE[type];
      if (!size) continue;
      const count = u32(at + 4);
      const total = size * count;
      const data = total <= 4 ? at + 8 : u32(at + 8);
      if (count === 0 || data + total > t.length) continue;
      if (!entries.has(u16(at))) entries.set(u16(at), { type, count, data });
    }
    return entries;
  }

  /** Texte (ASCII, ou UTF-8 en pratique) : sans caractère de contrôle, espaces réduites, `undefined` s'il est vide. */
  function text(entries, tag) {
    const e = entries?.get(tag);
    if (!e || (e.type !== 2 && e.type !== 7 && e.type !== 1)) return undefined;
    const raw = t.subarray(e.data, e.data + Math.min(e.count, LIMITS.text));
    const end = raw.indexOf(0);
    const s = new TextDecoder('utf-8')
      .decode(end >= 0 ? raw.subarray(0, end) : raw)
      .replace(/[\u0000-\u001f\u007f-\u009f�]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return s ? s.slice(0, LIMITS.textKept).trim() : undefined;
  }

  /** Entier (SHORT ou LONG), le premier de l'entrée. */
  function long(entries, tag) {
    const e = entries?.get(tag);
    if (!e) return undefined;
    if (e.type === 3) return u16(e.data);
    if (e.type === 4) return u32(e.data);
    return undefined;
  }

  /** `n` fractions (RATIONAL) ; `undefined` si l'une a un dénominateur nul. */
  function rationals(entries, tag, n) {
    const e = entries?.get(tag);
    if (!e || e.type !== 5 || e.count < n) return undefined;
    const out = [];
    for (let i = 0; i < n; i++) {
      const den = u32(e.data + i * 8 + 4);
      if (den === 0) return undefined;
      out.push(u32(e.data + i * 8) / den);
    }
    return out;
  }

  return { ifd, text, long, rationals, first: () => u32(4) };
}

// ---------------------------------------------------------------------------------------------------------------
// Valeurs gardées

const DATE_RE = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/;
const two = (n) => String(n).padStart(2, '0');

/**
 * Date de prise de vue EXIF (« 2024:07:14 15:03:22 », heure de l'appareil) → « 2024-07-14T15:03:22 » ; `undefined`
 * pour une date vide (« 0000:00:00 »), impossible ou hors de 1800 à 2200.
 */
export function exifDate(s) {
  const m = typeof s === 'string' ? DATE_RE.exec(s.trim()) : null;
  if (!m) return undefined;
  const [y, mo, d, h, mi, se] = m.slice(1).map((v) => (v === undefined ? 0 : Number(v)));
  if (y < 1800 || y > 2200 || mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || se > 59) return undefined;
  if (d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return undefined;
  return `${y}-${two(mo)}-${two(d)}T${two(h)}:${two(mi)}:${two(se)}`;
}

/** Appareil : « Canon EOS R6 » (le modèle seul quand il commence déjà par la marque), sinon « Apple iPhone 13 ». */
export function cameraName(make, model) {
  if (!model) return make || undefined;
  if (!make) return model;
  const first = (s) => s.split(' ')[0].toLowerCase();
  return first(model) === first(make) ? model : `${make} ${model}`.slice(0, LIMITS.textKept).trim();
}

/** Degrés, minutes, secondes et hémisphère → degrés décimaux (6 décimales, une dizaine de centimètres). */
function coordinate(dms, ref, max, negative) {
  if (!dms || (ref !== negative && ref !== (negative === 'S' ? 'N' : 'E'))) return undefined;
  const [d, m, s] = dms;
  if (![d, m, s].every(Number.isFinite) || d > max || m >= 60 || s >= 60.5) return undefined;
  const v = d + m / 60 + s / 3600;
  if (v > max) return undefined;
  const rounded = Math.round(v * 1e6) / 1e6;
  return ref === negative ? -rounded : rounded;
}

/** Infos d'un bloc TIFF : `{ taken?, make?, model?, latitude?, longitude? }`, ou `null` s'il n'y a rien. */
export function parseTiff(t, { position = false } = {}) {
  const v = t ? tiffView(t) : null;
  if (!v) return null;
  const main = v.ifd(v.first());
  if (!main) return null;
  const exifAt = v.long(main, TAG.exifIfd);
  const exif = exifAt ? v.ifd(exifAt) : null;
  const out = {};
  const taken = exifDate(v.text(exif, TAG.dateOriginal)) ?? exifDate(v.text(exif, TAG.dateDigitized)) ?? exifDate(v.text(main, TAG.dateTime));
  if (taken) out.taken = taken;
  const make = v.text(main, TAG.make);
  const model = v.text(main, TAG.model);
  if (make) out.make = make;
  if (model) out.model = model;
  // La position n'est lue que si on la demande : sinon le répertoire GPS n'est même pas ouvert.
  const gpsAt = position ? v.long(main, TAG.gpsIfd) : undefined;
  const gps = gpsAt ? v.ifd(gpsAt) : null;
  if (gps) {
    const latitude = coordinate(v.rationals(gps, TAG.lat, 3), v.text(gps, TAG.latRef), 90, 'S');
    const longitude = coordinate(v.rationals(gps, TAG.lon, 3), v.text(gps, TAG.lonRef), 180, 'W');
    // « 0, 0 » : un appareil sans position l'écrit souvent ainsi ; ce n'est pas une vraie position.
    if (latitude !== undefined && longitude !== undefined && (latitude !== 0 || longitude !== 0)) Object.assign(out, { latitude, longitude });
  }
  return Object.keys(out).length ? out : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Conteneurs : où se trouve le bloc TIFF

const EXIF_HEADER = [0x45, 0x78, 0x69, 0x66, 0, 0]; // « Exif\0\0 »
const startsWith = (b, sig, at = 0) => b.length >= at + sig.length && sig.every((x, i) => b[at + i] === x);

/** JPEG : segments jusqu'à l'APP1 « Exif » ; le bloc TIFF qui le suit, ou `null`. */
async function jpegTiff(r) {
  let pos = 2;
  for (let i = 0; i < LIMITS.segments && pos < LIMITS.scan; i++) {
    const h = await r.bytes(pos, 4);
    if (h.length < 2 || h[0] !== 0xff) return null;
    const marker = h[1];
    // Octet de remplissage, marqueurs sans longueur.
    if (marker === 0xff) {
      pos += 1;
      continue;
    }
    if (marker === 0x01 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
      pos += 2;
      continue;
    }
    // Début de l'image ou fin du fichier : les infos sont toujours avant.
    if (marker === 0xda || marker === 0xd9 || h.length < 4) return null;
    const len = (h[2] << 8) | h[3];
    if (len < 2) return null;
    if (marker === 0xe1 && len > 2 + EXIF_HEADER.length) {
      const seg = await r.bytes(pos + 4, len - 2);
      if (seg.length === len - 2 && startsWith(seg, EXIF_HEADER)) return seg.subarray(EXIF_HEADER.length);
    }
    pos += 2 + len;
  }
  return null;
}

/** Curseur borné sur un bloc de boîtes ISO BMFF : toute lecture hors du bloc lève `Malformed`. */
function cursor(b, start = 0, end = b.length) {
  let at = start;
  const need = (n) => {
    if (at + n > end) throw new Malformed('box');
  };
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const c = {
    get at() {
      return at;
    },
    u8: () => (need(1), b[at++]),
    u16: () => (need(2), (at += 2), dv.getUint16(at - 2)),
    u32: () => (need(4), (at += 4), dv.getUint32(at - 4)),
    /** Entier de 0, 4 ou 8 octets (tailles de `iloc`) ; au-delà des entiers sûrs : `Malformed`. */
    uint(size) {
      if (size === 0) return 0;
      if (size === 4) return c.u32();
      if (size !== 8) throw new Malformed('size');
      const v = c.u32() * 2 ** 32 + c.u32();
      if (!Number.isSafeInteger(v)) throw new Malformed('size');
      return v;
    },
    type: () => (need(4), (at += 4), ascii4(b, at - 4)),
    skip(n) {
      need(n);
      at += n;
    },
  };
  return c;
}

/** Boîtes filles d'un bloc : `{ type, start, end }` (contenu, en-tête exclu). */
function boxes(b, start, end) {
  const out = [];
  let at = start;
  while (at + 8 <= end && out.length < LIMITS.segments) {
    const c = cursor(b, at, end);
    let size = c.u32();
    const type = c.type();
    if (size === 1) size = c.uint(8);
    else if (size === 0) size = end - at;
    const body = c.at;
    if (size < body - at || at + size > end) break;
    out.push({ type, start: body, end: at + size });
    at += size;
  }
  return out;
}

/** `iinf` : identifiant de l'élément de type `Exif`, ou `undefined`. */
function exifItemId(b, box) {
  const c = cursor(b, box.start, box.end);
  const version = c.u8();
  c.skip(3);
  const count = Math.min(version === 0 ? c.u16() : c.u32(), LIMITS.items);
  let at = c.at;
  for (let i = 0; i < count; i++) {
    const [infe] = boxes(b, at, box.end);
    if (!infe || infe.type !== 'infe') return undefined;
    const e = cursor(b, infe.start, infe.end);
    const v = e.u8();
    e.skip(3);
    if (v >= 2) {
      const id = v === 2 ? e.u16() : e.u32();
      e.skip(2);
      if (e.type() === 'Exif') return id;
    }
    at = infe.end;
  }
  return undefined;
}

/** `iloc` : position et longueur dans le fichier de l'élément `id` (premier morceau), ou `undefined`. */
function itemLocation(b, box, id) {
  const c = cursor(b, box.start, box.end);
  const version = c.u8();
  c.skip(3);
  if (version > 2) return undefined;
  const sizes = c.u8();
  const more = c.u8();
  const offsetSize = sizes >> 4;
  const lengthSize = sizes & 15;
  const baseSize = more >> 4;
  const indexSize = version === 0 ? 0 : more & 15;
  if (![offsetSize, lengthSize, baseSize, indexSize].every((s) => s === 0 || s === 4 || s === 8)) return undefined;
  const count = Math.min(version < 2 ? c.u16() : c.u32(), LIMITS.items);
  for (let i = 0; i < count; i++) {
    const itemId = version < 2 ? c.u16() : c.u32();
    const method = version === 0 ? 0 : c.u16() & 15;
    c.skip(2);
    const base = c.uint(baseSize);
    const extents = c.u16();
    let first;
    for (let x = 0; x < extents; x++) {
      if (x >= 16) throw new Malformed('extents');
      c.uint(indexSize);
      const offset = c.uint(offsetSize);
      const length = c.uint(lengthSize);
      if (x === 0) first = { offset: base + offset, length };
    }
    // Seulement un élément rangé dans le fichier (méthode 0), pas dans `idat` ni ailleurs.
    if (itemId === id) return method === 0 && first && first.length > 0 && Number.isSafeInteger(first.offset) ? first : undefined;
  }
  return undefined;
}

const HEIF_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1', 'avif', 'avis']);

/** HEIF : boîte `meta`, élément `Exif` ; le bloc TIFF, ou `null`. */
async function heifTiff(r, head) {
  const ftyp = boxes(head, 0, head.length)[0];
  if (!ftyp || ftyp.type !== 'ftyp' || ftyp.end - ftyp.start < 8) return null;
  const brands = [];
  for (let at = ftyp.start; at + 4 <= ftyp.end; at += at === ftyp.start ? 8 : 4) brands.push(ascii4(head, at));
  if (!brands.some((x) => HEIF_BRANDS.has(x))) return null;
  // Boîtes de premier niveau jusqu'à `meta` (lues en-tête par en-tête).
  let pos = ftyp.end;
  let meta = null;
  for (let i = 0; i < LIMITS.segments && pos < LIMITS.scan && !meta; i++) {
    const h = await r.bytes(pos, 16);
    if (h.length < 8) return null;
    const c = cursor(h);
    let size = c.u32();
    const type = c.type();
    if (size === 1) size = c.uint(8);
    if (size < c.at) return null;
    if (type === 'meta') {
      if (size > LIMITS.meta) return null;
      // La boîte `meta` peut dépasser une lecture : par morceaux de 64 Kio au plus.
      const parts = [];
      for (let at = pos + c.at; at < pos + size; at += LIMITS.block) parts.push(await r.bytes(at, Math.min(LIMITS.block, pos + size - at)));
      meta = concat(parts);
      if (meta.length !== size - c.at) return null;
    }
    pos += size;
  }
  if (!meta || meta.length < 4) return null;
  const children = boxes(meta, 4, meta.length);
  const iinf = children.find((x) => x.type === 'iinf');
  const iloc = children.find((x) => x.type === 'iloc');
  if (!iinf || !iloc) return null;
  const id = exifItemId(meta, iinf);
  const where = id === undefined ? undefined : itemLocation(meta, iloc, id);
  if (!where) return null;
  const item = await r.bytes(where.offset, Math.min(where.length, LIMITS.block));
  // L'élément commence par la position de l'en-tête TIFF (souvent après « Exif\0\0 »).
  if (item.length < 4) return null;
  const skip = new DataView(item.buffer, item.byteOffset, 4).getUint32(0);
  return skip + 4 < item.length ? item.subarray(4 + skip) : null;
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/**
 * Infos EXIF d'un fichier lu par `read(offset, length)` (promesse d'un `Uint8Array`) : `{ taken?, make?, model?,
 * latitude?, longitude? }`, ou `null` (format inconnu, pas d'EXIF, fichier malformé). `position` : lire aussi la
 * position GPS. Une erreur de `read` (fichier absent, refusé) est transmise ; une erreur de format ne l'est pas.
 */
export async function readExif(read, { position = false } = {}) {
  const r = createReader(read);
  try {
    const head = await r.bytes(0, LIMITS.head);
    if (head.length < 12) return null;
    let tiff = null;
    if (head[0] === 0xff && head[1] === 0xd8) tiff = await jpegTiff(r);
    else if (tiffView(head)) tiff = await r.bytes(0, LIMITS.block);
    else if (ascii4(head, 4) === 'ftyp') tiff = await heifTiff(r, head);
    return parseTiff(tiff, { position });
  } catch (err) {
    if (err instanceof Malformed || err instanceof RangeError) return null;
    throw err;
  }
}
