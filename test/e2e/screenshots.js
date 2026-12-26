'use strict';
/**
 * Comparaison des captures du test de bout en bout avec leurs références (test/e2e/__screenshots__/), sans dépendance :
 * PNG lu et écrit par node:zlib. Une capture est « différente » quand la part de ses pixels dont un canal s'écarte de
 * plus de `delta` (sur 255) dépasse `ratio`. Au-delà, la capture et l'image des différences sont écrites à côté de la
 * référence (`<nom>.actual.png`, `<nom>.diff.png`, non versionnées) et le test échoue à la fin du fichier.
 *
 * Les références versionnées sont celles de Linux : les polices et le lissage diffèrent sous Windows et macOS (P7-13).
 * Ailleurs que sous Linux, chaque capture est seulement gardée dans un sous-dossier au nom du système (`win32/`,
 * `darwin/`, non versionnés), avec son écart à la référence pour information : elle ne fait jamais échouer le test.
 *
 * MIRE_UPDATE_SCREENSHOTS=1 réécrit les références au lieu de les comparer (sous Linux seulement).
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// Canaux par pixel selon le type de couleur du PNG (gris, RVB, gris + alpha, RVBA), en 8 bits.
const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 };

// Seuils choisis d'après l'écart mesuré entre la CI et une session de travail (PR de P4-24b) : avec RENDER_ARGS, au
// plus 0,30 % des pixels s'écartent de plus de 64 (lissage des polices) ; d'un passage à l'autre au même endroit, 0 %.
const DEFAULTS = { delta: 64, ratio: 0.01 };
const REFERENCE_PLATFORM = 'linux';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunks(buf) {
  if (!buf.subarray(0, 8).equals(SIGNATURE)) throw new Error('Pas une image PNG');
  const list = [];
  for (let at = 8; at < buf.length;) {
    const length = buf.readUInt32BE(at);
    list.push({ type: buf.toString('latin1', at + 4, at + 8), data: buf.subarray(at + 8, at + 8 + length) });
    at += length + 12;
  }
  return list;
}

const paeth = (a, b, c) => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

// Retire le filtre d'une ligne (spécification PNG, 9.2) ; `prev` est la ligne précédente déjà décodée.
function unfilter(type, line, prev, bpp) {
  for (let i = 0; i < line.length; i++) {
    const a = i >= bpp ? line[i - bpp] : 0;
    const b = prev[i];
    const c = i >= bpp ? prev[i - bpp] : 0;
    if (type === 1) line[i] += a;
    else if (type === 2) line[i] += b;
    else if (type === 3) line[i] += (a + b) >> 1;
    else if (type === 4) line[i] += paeth(a, b, c);
    else if (type !== 0) throw new Error(`Filtre PNG inconnu : ${type}`);
  }
}

/** Lit un PNG 8 bits non entrelacé ; renvoie { width, height, data } en RVBA. */
function decodePng(buf) {
  const list = chunks(buf);
  const ihdr = list.find((c) => c.type === 'IHDR')?.data;
  if (!ihdr) throw new Error('PNG sans en-tête');
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const [depth, colorType, , , interlace] = ihdr.subarray(8, 13);
  const bpp = CHANNELS[colorType];
  if (depth !== 8 || !bpp || interlace) throw new Error(`PNG non pris en charge (profondeur ${depth}, type ${colorType})`);
  const raw = zlib.inflateSync(Buffer.concat(list.filter((c) => c.type === 'IDAT').map((c) => c.data)));
  const stride = width * bpp;
  const data = Buffer.alloc(width * height * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    unfilter(raw[y * (stride + 1)], line, prev, bpp);
    for (let x = 0, o = y * width * 4; x < width; x++, o += 4) {
      const p = x * bpp;
      const grey = bpp < 3;
      data[o] = line[p];
      data[o + 1] = grey ? line[p] : line[p + 1];
      data[o + 2] = grey ? line[p] : line[p + 2];
      data[o + 3] = bpp === 2 || bpp === 4 ? line[p + bpp - 1] : 255;
    }
    prev = line;
  }
  return { width, height, data };
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])));
  return Buffer.concat([head, data, crc]);
}

/** Écrit un PNG RVBA 8 bits (sans filtre) depuis { width, height, data }. */
function encodePng({ width, height, data }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) data.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/**
 * Compare deux images décodées. Renvoie la part de pixels différents (`ratio`, 1 si les tailles diffèrent), leur
 * nombre, le plus grand écart d'un canal et l'image des différences (référence estompée, pixels différents en rouge).
 */
function compareImages(expected, actual, { delta = DEFAULTS.delta } = {}) {
  if (expected.width !== actual.width || expected.height !== actual.height) {
    return { ratio: 1, count: actual.width * actual.height, maxDelta: 255, sizeMismatch: true, diff: null };
  }
  const { width, height } = actual;
  const diff = Buffer.alloc(width * height * 4);
  let count = 0;
  let maxDelta = 0;
  // Pixels au-delà d'écarts plus forts : distinguer le lissage des polices (écarts moyens) d'un vrai changement.
  const strong = { 64: 0, 128: 0 };
  // Rectangle qui contient les pixels différents : où regarder sans télécharger l'image des différences.
  const box = { left: width, top: height, right: -1, bottom: -1 };
  for (let i = 0; i < diff.length; i += 4) {
    let d = 0;
    for (let k = 0; k < 4; k++) d = Math.max(d, Math.abs(expected.data[i + k] - actual.data[i + k]));
    maxDelta = Math.max(maxDelta, d);
    if (d > 64) strong[64]++;
    if (d > 128) strong[128]++;
    if (d > delta) {
      count++;
      const p = i / 4;
      const [x, y] = [p % width, Math.floor(p / width)];
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y);
      diff[i] = 255;
    } else {
      const faded = 192 + (Math.round((expected.data[i] + expected.data[i + 1] + expected.data[i + 2]) / 3) >> 2);
      diff[i] = diff[i + 1] = diff[i + 2] = faded;
    }
    diff[i + 3] = 255;
  }
  const pixels = width * height;
  const over = { 64: strong[64] / pixels, 128: strong[128] / pixels };
  const area = count ? box : null;
  return { ratio: count / pixels, count, maxDelta, over, area, sizeMismatch: false, diff: { width, height, data: diff } };
}

const readNumber = (name, fallback) => {
  const value = Number(process.env[name]);
  return process.env[name] && Number.isFinite(value) ? value : fallback;
};

/**
 * Comparateur d'un fichier de test : `check(nom, png)` compare une capture à sa référence (ou la réécrit), `failures()`
 * liste celles qui dépassent le seuil, `summary()` résume les écarts mesurés.
 */
function createMatcher(dir, options = {}) {
  const update = options.update ?? process.env.MIRE_UPDATE_SCREENSHOTS === '1';
  const delta = options.delta ?? readNumber('MIRE_SCREENSHOTS_DELTA', DEFAULTS.delta);
  const ratio = options.ratio ?? readNumber('MIRE_SCREENSHOTS_RATIO', DEFAULTS.ratio);
  const platform = options.platform ?? process.platform;
  const compared = platform === REFERENCE_PLATFORM;
  const results = [];

  // Hors Linux : la capture est gardée à part, et son écart à la référence n'est que noté.
  function keep(name, png) {
    const folder = path.join(dir, platform);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, `${name}.png`), png);
    const actual = decodePng(png);
    const file = path.join(dir, `${name}.png`);
    const reference = fs.existsSync(file) ? compareImages(decodePng(fs.readFileSync(file)), actual, { delta }) : null;
    results.push({
      name,
      compared: false,
      width: actual.width,
      height: actual.height,
      ratio: reference?.ratio,
      sizeMismatch: reference?.sizeMismatch,
    });
  }

  // `only.ratio` : tolérance propre à une capture dont une partie varie d'un passage à l'autre (à justifier sur place).
  function check(name, png, only = {}) {
    if (!compared) return keep(name, png);
    const file = path.join(dir, `${name}.png`);
    for (const extra of ['actual', 'diff']) fs.rmSync(path.join(dir, `${name}.${extra}.png`), { force: true });
    if (update || !fs.existsSync(file)) {
      fs.writeFileSync(file, png);
      results.push({ name, written: true });
      return;
    }
    const result = compareImages(decodePng(fs.readFileSync(file)), decodePng(png), { delta });
    const limit = only.ratio ?? ratio;
    const failed = result.ratio > limit;
    if (failed) {
      fs.writeFileSync(path.join(dir, `${name}.actual.png`), png);
      if (result.diff) fs.writeFileSync(path.join(dir, `${name}.diff.png`), encodePng(result.diff));
    }
    results.push({
      name,
      failed,
      limit,
      ratio: result.ratio,
      over: result.over,
      area: result.area,
      maxDelta: result.maxDelta,
      sizeMismatch: result.sizeMismatch,
    });
  }

  const failures = () => results.filter((r) => r.failed);
  // Résultats lus par scripts/screenshots-report.mjs (étape de la CI) ; non versionnés.
  const writeReport = (suite) =>
    fs.writeFileSync(path.join(dir, `comparaison.${suite}.json`), `${JSON.stringify({ suite, delta, ratio, results }, null, 2)}\n`);
  const line = (r) => {
    if (r.written) return `${r.name} : référence écrite`;
    if (r.compared === false) return `${r.name} : prise en ${r.width}×${r.height}, non comparée`;
    return `${r.name} : ${(r.ratio * 100).toFixed(3)} % (écart max ${r.maxDelta})${r.sizeMismatch ? ', tailles différentes' : ''}`;
  };
  const summary = () => results.map(line).join('\n');
  return { check, failures, summary, writeReport, results, settings: { delta, ratio, update, compared } };
}

// Options de Chromium passées au lancement d'Electron par le test : rendu des polices sans lissage sous-pixel ni
// hinting du système, couleurs en sRGB, pour que les captures dépendent le moins possible de la machine.
const RENDER_ARGS = ['--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb'];

module.exports = { decodePng, encodePng, compareImages, createMatcher, crc32, DEFAULTS, RENDER_ARGS };
