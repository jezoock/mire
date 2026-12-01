'use strict';
// Contrastes (P4-24b) : calcul WCAG, et chaque palette fournie par le cœur vérifiée au seuil AA.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { contrastRatio, luminance, mixWithBlack, tokensFromCss, palettePairs, AA_TEXT, AA_LARGE } = require('./contrast');

const PALETTES = path.join(__dirname, '..', '..', 'src', 'renderer', 'palettes');
const close = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} ≠ ${b}`);

describe('contrastes WCAG', () => {
  it('noir sur blanc : 21, une couleur sur elle-même : 1', () => {
    close(contrastRatio('#000000', '#ffffff'), 21);
    close(contrastRatio('#ffffff', '#000000'), 21);
    close(contrastRatio('#777777', '#777777'), 1);
  });

  it('valeurs de référence', () => {
    close(luminance('#ffffff'), 1);
    close(contrastRatio('#767676', '#ffffff'), 4.54); // gris le plus clair qui passe AA sur blanc
    close(contrastRatio('#959595', '#ffffff'), 3.0);
  });

  it('mélange avec du noir, comme color-mix', () => {
    assert.equal(mixWithBlack('#ffffff', 100), '#ffffff');
    assert.equal(mixWithBlack('#ffffff', 50), '#808080');
    assert.equal(mixWithBlack('#e9e7df', 0), '#000000');
  });

  it('refuse une couleur mal écrite', () => {
    assert.throws(() => contrastRatio('rouge', '#000000'), /#rrggbb/);
  });

  it('lit les jetons d’une feuille de palette', () => {
    assert.deepEqual(tokensFromCss("[data-palette='x'] {\n  --bg: #000000;\n  --ring-mix: 58%;\n}"), { bg: '#000000', 'ring-mix': '58%' });
  });

  it('anneau imposé par la palette (ring-from) : le même pour toutes les sections', () => {
    const pairs = palettePairs({
      text: '#ffffff',
      muted: '#ffffff',
      bg: '#000000',
      'bg-rail': '#000000',
      surface: '#000000',
      'surface-2': '#000000',
      'ring-from': '#ffe600',
      'bar-red': '#330000',
    });
    const rings = new Set(pairs.filter((p) => p.label.startsWith('focus')).map((p) => p.fg));
    assert.deepEqual([...rings], ['#ffe600']);
  });
});

describe('palettes du cœur au seuil AA', () => {
  const read = (id) => tokensFromCss(fs.readFileSync(path.join(PALETTES, id, `${id}.css`), 'utf8'));
  const ids = fs.readdirSync(PALETTES).filter((id) => fs.existsSync(path.join(PALETTES, id, `${id}.css`)));

  it('les palettes du cœur sont trouvées', () => {
    assert.ok(ids.includes('ecran') && ids.includes('contraste'));
  });

  for (const id of ids) {
    it(`${id} : texte ${AA_TEXT}:1, focus ${AA_LARGE}:1`, () => {
      const pairs = palettePairs(read(id), read('ecran'));
      const low = pairs.filter((p) => p.ratio < p.min).map((p) => `${p.label} : ${p.ratio.toFixed(2)} (${p.fg} sur ${p.bg})`);
      assert.deepEqual(low, []);
      assert.equal(pairs.length, 22);
    });
  }
});
