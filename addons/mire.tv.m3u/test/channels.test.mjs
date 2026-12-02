// Lecture des listes M3U, qualité des flux, regroupement des variantes d'une chaîne : reprise des tests du cœur de
// Mire (test/tv/channels.test.ts, avant P5-06).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupChannels, pickVariant, qualityOf } from '../src/channels.mjs';
import { parseM3U } from '../src/parse.mjs';

describe('parseM3U', () => {
  it('titre après la première virgule hors guillemets, attributs', () => {
    const text = ['#EXTM3U', '#EXTINF:-1 tvg-chno="2" tvg-logo="http://logo/f2.png" group-title="Nationales, TNT",France 2, la chaîne', 'rtsp://box/f2'].join(
      '\r\n',
    );
    assert.deepEqual(parseM3U(text), [{ title: 'France 2, la chaîne', logo: 'http://logo/f2.png', group: 'Nationales, TNT', chno: '2', url: 'rtsp://box/f2' }]);
  });

  it('attributs insensibles à la casse, sans virgule : titre vide', () => {
    assert.deepEqual(parseM3U('#EXTINF:-1 TVG-LOGO="l"\nhttp://x'), [{ title: '', logo: 'l', group: '', chno: '', url: 'http://x' }]);
  });

  it('lignes sans #EXTINF : l’adresse sert de titre ; commentaires et lignes vides ignorés', () => {
    const text = '#EXTM3U\n\n  http://a/1.ts  \n#EXTVLCOPT:x\n#EXTINF:-1,Chaîne\n\nhttp://a/2.ts\nhttp://a/3.ts';
    assert.deepEqual(parseM3U(text), [
      { title: 'http://a/1.ts', url: 'http://a/1.ts', logo: '', group: '', chno: '' },
      { title: 'Chaîne', logo: '', group: '', chno: '', url: 'http://a/2.ts' },
      { title: 'http://a/3.ts', url: 'http://a/3.ts', logo: '', group: '', chno: '' },
    ]);
  });
});

it('qualityOf', () => {
  assert.equal(qualityOf('HD', ''), 'hd');
  assert.equal(qualityOf('', 'rtsp://box/?flavour=hd'), 'hd');
  assert.equal(qualityOf('4K', ''), 'hd');
  assert.equal(qualityOf('bas débit', ''), 'ld');
  assert.equal(qualityOf('', 'http://x?flavour=ld'), 'ld');
  assert.equal(qualityOf('SD', ''), 'sd');
  assert.equal(qualityOf('Standard', ''), 'sd');
  assert.equal(qualityOf('', 'http://x/'), 'other');
  // « hd » doit être un mot entier.
  assert.equal(qualityOf('Shdw', ''), 'other');
});

describe('groupChannels', () => {
  const e = (title, url, extra = {}) => ({ title, url, logo: '', group: '', chno: '', ...extra });

  it('numéro dans tvg-chno ou dans le titre, variantes « (HD) » regroupées', () => {
    const out = groupChannels([
      e('2 - France 2 (HD)', 'http://f2?flavour=hd'),
      e('2 - France 2 (SD)', 'http://f2?flavour=sd'),
      e('TF1', 'http://tf1', { chno: '1', logo: 'tf1.png' }),
    ]);
    assert.deepEqual(out, [
      { number: 1, name: 'TF1', logo: 'tf1.png', group: '', variants: [{ label: '', url: 'http://tf1', q: 'other' }] },
      {
        number: 2,
        name: 'France 2',
        logo: '',
        group: '',
        variants: [
          { label: 'HD', url: 'http://f2?flavour=hd', q: 'hd' },
          { label: 'SD', url: 'http://f2?flavour=sd', q: 'sd' },
        ],
      },
    ]);
  });

  it('tvg-chno prioritaire sur le numéro du titre ; numéro illisible : pas de numéro', () => {
    assert.equal(groupChannels([e('5. Arte', 'http://a', { chno: '7' })])[0].number, 7);
    assert.equal(groupChannels([e('5. Arte', 'http://a')])[0].name, 'Arte');
    assert.equal(groupChannels([e('Arte', 'http://a', { chno: 'a' })])[0].number, null);
  });

  it('tri : numérotées d’abord, puis par nom (ordre français)', () => {
    const out = groupChannels([e('Zèbre', 'z'), e('Éclair', 'e'), e('10 - Dix', 'd'), e('Abeille', 'a'), e('3 - Trois', 't')]);
    assert.deepEqual(
      out.map((c) => c.name),
      ['Trois', 'Dix', 'Abeille', 'Éclair', 'Zèbre'],
    );
  });

  it('sans titre : l’adresse sert de nom', () => {
    assert.equal(groupChannels([e('', 'http://x')])[0].name, 'http://x');
  });
});

it('pickVariant : HD d’abord, puis la plus proche ; la première à qualité égale', () => {
  const v = (q, url = q) => ({ q, url });
  assert.equal(pickVariant([v('ld'), v('sd'), v('hd')]).q, 'hd');
  assert.equal(pickVariant([v('ld'), v('other'), v('sd')]).q, 'sd');
  assert.equal(pickVariant([v('ld'), v('other')]).q, 'other');
  assert.equal(pickVariant([v('sd', 'a'), v('sd', 'b')]).url, 'a');
  assert.equal(pickVariant([]), null);
});

describe('playlist Freebox d’exemple', () => {
  const text = readFileSync(new URL('./fixtures/freebox.m3u', import.meta.url), 'utf8');
  const channels = groupChannels(parseM3U(text));

  it('une chaîne par numéro, variantes HD, standard et bas débit regroupées', () => {
    assert.deepEqual(
      channels.map((c) => [c.number, c.name, c.variants.map((v) => v.q)]),
      [
        [2, 'France 2', ['hd', 'sd', 'ld']],
        [3, 'France 3', ['hd', 'ld']],
        [5, 'France 5', ['other']],
        [7, 'Arte', ['sd', 'hd']],
        [999, 'Radio FIP', ['other']],
      ],
    );
  });

  it('libellés et adresses rtsp conservés', () => {
    assert.deepEqual(channels[0].variants[2], {
      label: 'bas débit',
      url: 'rtsp://mafreebox.freebox.fr/fbxtv_pub/stream?namespace=1&service=201&flavour=ld',
      q: 'ld',
    });
    assert.equal(channels[2].variants[0].label, '');
  });
});
