// Lecture bornée d'un fichier : début du fichier gardé en mémoire, puis des lectures partielles comptées. Un fichier
// malformé ou hostile (tailles mensongères, boucles de cadres) ne fait jamais lire plus que ces bornes.

export const LIMITS = Object.freeze({
  /** Début du fichier lu d'un coup : en-têtes ID3, FLAC, Ogg et MP4 y sont presque toujours. */
  head: 64 * 1024,
  /** Partie texte d'un tag (bloc de commentaires, tag sans sa pochette) : 1 Mio. */
  text: 1024 * 1024,
  /** Pochette : 4 Mio (au-delà, elle est laissée). */
  cover: 4 * 1024 * 1024,
  /** Tag ID3v2 ou liste d'atomes MP4 lus en entier : texte et pochette, 6 Mio. */
  tag: 6 * 1024 * 1024,
  /** Octets lus en tout pour un fichier. */
  total: 12 * 1024 * 1024,
  /** Lectures pour un fichier (chacune passe par le processus principal). */
  reads: 48,
  /** Fenêtre lue d'avance pour une petite lecture hors du début (en-têtes de pages Ogg, d'atomes MP4). */
  window: 256 * 1024,
  /** Cadres ID3, commentaires Vorbis, atomes MP4 parcourus. */
  frames: 512,
  /** Blocs de métadonnées FLAC. */
  blocks: 64,
  /** Pages Ogg. */
  pages: 512,
  /** Images examinées dans un tag. */
  pictures: 8,
  /** Caractères gardés d'une valeur. */
  value: 300,
  /** Genres gardés. */
  genres: 10,
});

/** Lecture refusée parce qu'elle dépasserait les bornes : l'analyse s'arrête avec ce qu'elle a. */
export class BoundsError extends Error {}

/**
 * Lecteur borné de `source` (`{ size, read(offset, length) }`, `read` rend une promesse d'octets) : `bytes(offset,
 * length)` rend au plus `length` octets à partir de `offset` (moins à la fin du fichier), du début gardé en mémoire
 * quand c'est possible.
 */
export function createReader(source, limits = LIMITS) {
  const size = Number.isSafeInteger(source?.size) && source.size >= 0 ? source.size : 0;
  let head = new Uint8Array(0);
  let window = { offset: 0, bytes: new Uint8Array(0) };
  let reads = 0;
  let total = 0;

  async function fetch(offset, length) {
    if (reads >= limits.reads || total + length > limits.total) throw new BoundsError('read budget');
    reads++;
    total += length;
    const got = await source.read(offset, length);
    if (!(got instanceof Uint8Array)) throw new BoundsError('not bytes');
    return got.length > length ? got.subarray(0, length) : got;
  }

  return {
    size,
    /** Lit le début du fichier (une fois). */
    async init() {
      head = size ? await fetch(0, Math.min(size, limits.head)) : head;
      return head;
    },
    get head() {
      return head;
    },
    async bytes(offset, length) {
      if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0) throw new BoundsError('range');
      const n = Math.min(length, Math.max(0, size - offset));
      if (!n) return new Uint8Array(0);
      if (offset + n <= head.length) return head.subarray(offset, offset + n);
      const w = window;
      if (offset >= w.offset && offset + n <= w.offset + w.bytes.length) return w.bytes.subarray(offset - w.offset, offset - w.offset + n);
      if (n > limits.window / 4) return fetch(offset, n);
      // Petite lecture : une fenêtre est lue d'avance, les suivantes y sont souvent.
      window = { offset, bytes: await fetch(offset, Math.min(limits.window, size - offset)) };
      return window.bytes.subarray(0, n);
    },
  };
}

// Entiers lus dans un tableau d'octets, sans jamais déborder (0 au-delà de la fin).
const at = (b, i) => (i >= 0 && i < b.length ? b[i] : 0);
export const u16be = (b, i) => at(b, i) * 0x100 + at(b, i + 1);
export const u24be = (b, i) => at(b, i) * 0x10000 + u16be(b, i + 1);
export const u32be = (b, i) => at(b, i) * 0x1000000 + u24be(b, i + 1);
export const u32le = (b, i) => at(b, i + 3) * 0x1000000 + at(b, i + 2) * 0x10000 + at(b, i + 1) * 0x100 + at(b, i);
/** Entier de 64 bits non signé (petit-boutiste) ; `null` au-delà des entiers sûrs. */
export function u64le(b, i) {
  const hi = u32le(b, i + 4);
  if (hi > 0x1fffff) return null;
  return hi * 0x100000000 + u32le(b, i);
}
export function u64be(b, i) {
  const hi = u32be(b, i);
  if (hi > 0x1fffff) return null;
  return hi * 0x100000000 + u32be(b, i + 4);
}

/** Quatre caractères ASCII (identifiant d'un cadre ou d'un atome). */
export const ascii = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));

/** `b` commence-t-il par ces caractères à `i` ? */
export const startsWith = (b, text, i = 0) => b.length >= i + text.length && [...text].every((c, k) => b[i + k] === c.charCodeAt(0));
