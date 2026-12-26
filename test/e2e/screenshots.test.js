'use strict';
// Comparaison des captures (P4-24b) : lecture et écriture des PNG, part de pixels différents, comparateur.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { decodePng, encodePng, compareImages, createMatcher, crc32 } = require('./screenshots');

const image = (width, height, rgba) => ({ width, height, data: Buffer.from(Array.from({ length: width * height }, () => rgba).flat()) });

// PNG RVB écrit à la main avec un filtre par ligne, pour vérifier que la lecture retire chacun des cinq filtres.
function filteredRgbPng() {
  const width = 3;
  const rows = [
    [10, 20, 30, 40, 50, 60, 70, 80, 90],
    [11, 21, 31, 41, 51, 61, 71, 81, 91],
    [12, 22, 32, 42, 52, 62, 72, 82, 92],
    [13, 23, 33, 43, 53, 63, 73, 83, 93],
    [14, 24, 34, 44, 54, 64, 74, 84, 94],
  ];
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  const raw = [];
  rows.forEach((row, y) => {
    const prev = y ? rows[y - 1] : row.map(() => 0);
    raw.push(y);
    row.forEach((v, i) => {
      const a = i >= 3 ? row[i - 3] : 0;
      const c = i >= 3 ? prev[i - 3] : 0;
      const pred = [0, a, prev[i], (a + prev[i]) >> 1, paeth(a, prev[i], c)][y];
      raw.push((v - pred + 256) & 0xff);
    });
  });
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])));
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(rows.length, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return {
    rows,
    png: Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.from(raw))), chunk('IEND', Buffer.alloc(0))]),
  };
}

describe('PNG', () => {
  it('crc32 donne la valeur connue de « IEND »', () => {
    assert.equal(crc32(Buffer.from('IEND', 'latin1')), 0xae426082);
  });

  it('écrit puis relit la même image', () => {
    const img = { width: 2, height: 2, data: Buffer.from([1, 2, 3, 255, 4, 5, 6, 128, 7, 8, 9, 0, 250, 251, 252, 255]) };
    const back = decodePng(encodePng(img));
    assert.equal(back.width, 2);
    assert.equal(back.height, 2);
    assert.deepEqual([...back.data], [...img.data]);
  });

  it('retire les cinq filtres de ligne d’un PNG RVB', () => {
    const { rows, png } = filteredRgbPng();
    const { data } = decodePng(png);
    rows.forEach((row, y) => {
      for (let x = 0; x < 3; x++) {
        assert.deepEqual([...data.subarray((y * 3 + x) * 4, (y * 3 + x) * 4 + 4)], [...row.slice(x * 3, x * 3 + 3), 255]);
      }
    });
  });

  it('refuse ce qui n’est pas un PNG', () => {
    assert.throws(() => decodePng(Buffer.from('pas une image')), /PNG/);
  });
});

describe('compareImages', () => {
  it('deux images identiques : aucun pixel différent', () => {
    const r = compareImages(image(4, 4, [10, 20, 30, 255]), image(4, 4, [10, 20, 30, 255]));
    assert.equal(r.ratio, 0);
    assert.equal(r.maxDelta, 0);
  });

  it('un écart sous la tolérance de couleur ne compte pas, au-delà il compte', () => {
    const a = image(10, 10, [100, 100, 100, 255]);
    const b = image(10, 10, [100, 100, 100, 255]);
    b.data[0] = 120; // écart de 20 : toléré
    b.data[4] = 140; // écart de 40 : différent
    const r = compareImages(a, b, { delta: 32 });
    assert.equal(r.count, 1);
    assert.equal(r.ratio, 0.01);
    assert.equal(r.maxDelta, 40);
    assert.deepEqual([...r.diff.data.subarray(4, 8)], [255, 0, 0, 255]);
  });

  it('des tailles différentes : tout est différent', () => {
    const r = compareImages(image(2, 2, [0, 0, 0, 255]), image(3, 2, [0, 0, 0, 255]));
    assert.equal(r.ratio, 1);
    assert.equal(r.sizeMismatch, true);
  });
});

describe('createMatcher', () => {
  const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mire-shots-'));

  it('écrit la référence absente, puis accepte une capture identique', () => {
    const d = dir();
    const png = encodePng(image(4, 4, [1, 2, 3, 255]));
    const m = createMatcher(d, { platform: 'linux', update: false });
    m.check('a', png);
    assert.ok(fs.existsSync(path.join(d, 'a.png')));
    m.check('a', png);
    assert.deepEqual(m.failures(), []);
    assert.match(m.summary(), /a : référence écrite\na : 0\.000 %/);
  });

  it('au-delà du seuil : échec, capture et différences écrites à côté', () => {
    const d = dir();
    fs.writeFileSync(path.join(d, 'b.png'), encodePng(image(10, 10, [0, 0, 0, 255])));
    const changed = image(10, 10, [0, 0, 0, 255]);
    changed.data.fill(255, 0, 8); // deux pixels blancs : 2 %
    const m = createMatcher(d, { platform: 'linux', update: false, delta: 32, ratio: 0.01 });
    m.check('b', encodePng(changed));
    assert.equal(m.failures().length, 1);
    assert.ok(fs.existsSync(path.join(d, 'b.actual.png')));
    assert.ok(fs.existsSync(path.join(d, 'b.diff.png')));
    // Sous le seuil : les fichiers d'un échec précédent sont retirés.
    createMatcher(d, { platform: 'linux', update: false, delta: 32, ratio: 0.05 }).check('b', encodePng(changed));
    assert.ok(!fs.existsSync(path.join(d, 'b.diff.png')));
  });

  it('une capture peut avoir sa propre tolérance', () => {
    const d = dir();
    fs.writeFileSync(path.join(d, 'v.png'), encodePng(image(10, 10, [0, 0, 0, 255])));
    const changed = image(10, 10, [0, 0, 0, 255]);
    changed.data.fill(255, 0, 12); // trois pixels : 3 %
    const m = createMatcher(d, { platform: 'linux', update: false, delta: 64, ratio: 0.01 });
    m.check('v', encodePng(changed), { ratio: 0.04 });
    assert.deepEqual(m.failures(), []);
    assert.equal(m.results[0].limit, 0.04);
  });

  it('mise à jour : la référence est réécrite sans comparaison', () => {
    const d = dir();
    fs.writeFileSync(path.join(d, 'c.png'), encodePng(image(2, 2, [0, 0, 0, 255])));
    const png = encodePng(image(2, 2, [255, 255, 255, 255]));
    const m = createMatcher(d, { platform: 'linux', update: true });
    m.check('c', png);
    assert.deepEqual(m.failures(), []);
    assert.ok(fs.readFileSync(path.join(d, 'c.png')).equals(png));
  });

  it('hors Linux : la capture est gardée à part, sans échec ni référence réécrite', () => {
    const d = dir();
    const reference = encodePng(image(10, 10, [0, 0, 0, 255]));
    fs.writeFileSync(path.join(d, 'w.png'), reference);
    const png = encodePng(image(10, 10, [255, 255, 255, 255]));
    for (const update of [false, true]) {
      const m = createMatcher(d, { platform: 'win32', update });
      m.check('w', png);
      m.check('neuve', png);
      assert.deepEqual(m.failures(), []);
      assert.equal(m.results[0].ratio, 1);
      assert.match(m.summary(), /w : prise en 10×10, non comparée\nneuve : prise en 10×10, non comparée/);
    }
    assert.ok(fs.readFileSync(path.join(d, 'w.png')).equals(reference));
    assert.ok(fs.readFileSync(path.join(d, 'win32', 'w.png')).equals(png));
    assert.ok(!fs.existsSync(path.join(d, 'neuve.png')));
  });
});
