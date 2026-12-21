import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import createTagger, { imagePath, POSITION_SETTING, resultOf } from '../src/tagger.mjs';
import { ascii, jpeg, rational, tiff } from './build.mjs';

const read = (rel) => JSON.parse(readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8'));
const manifest = read('mire-plugin.json');

/** Photo fictive : date, appareil, position au large (aucune personne réelle). */
const file = jpeg(
  tiff({
    ifd0: [ascii(0x010f, 'Apple'), ascii(0x0110, 'iPhone 13')],
    exif: [ascii(0x9003, '2023:12:31 23:59:59')],
    gps: [
      ascii(0x0001, 'N'),
      rational(0x0002, [
        [10, 1],
        [0, 1],
        [0, 1],
      ]),
      ascii(0x0003, 'E'),
      rational(0x0004, [
        [20, 1],
        [30, 1],
        [0, 1],
      ]),
    ],
  }),
);

/** Contexte factice : fichiers en mémoire (lectures notées), réglages. */
function fakeCtx(files, settings = {}) {
  const reads = [];
  return {
    reads,
    settings: { get: (k) => settings[k] },
    files: {
      async readBytes(p, o) {
        reads.push([p, o]);
        if (!files[p]) throw new Error('File not found.');
        return files[p].subarray(o.offset, o.offset + o.length);
      },
    },
  };
}

const el = (path, tags = ['image', 'local'], kind = 'file') => ({
  key: `local:${path}`,
  source: { plugin: 'mire.source.local', instance: '/photos' },
  name: 'IMG_0001',
  open: { kind, path },
  tags,
  infos: {},
  images: {},
  added: 0,
});

test('manifeste : niveau code, permission folders seule, lit les images, position désactivée par défaut', () => {
  assert.equal(manifest.id, 'mire.tags.exif');
  assert.equal(manifest.level, 'code');
  assert.deepEqual(manifest.permissions, { folders: true });
  const [c] = manifest.contributes.taggers;
  assert.equal(c.id, 'exif');
  assert.deepEqual(c.reads, ['image']);
  assert.deepEqual(c.tags, ['photo']);
  assert.deepEqual(Object.keys(c.infos).sort(), ['camera', 'latitude', 'longitude', 'month', 'taken', 'year']);
  assert.deepEqual(manifest.settings, [{ key: POSITION_SETTING, type: 'toggle', default: false }]);
  const page = read(manifest.contributes.pages[0].file);
  assert.equal(page.id, manifest.contributes.pages[0].id);
  assert.deepEqual(page.groupBy, ['year', 'month']);
  for (const lang of ['fr', 'en']) {
    const { meta, messages } = read(`i18n/${lang}.json`);
    assert.equal(meta.code, lang);
    assert.equal(typeof messages.plugin.name, 'string');
    for (const t of c.tags) assert.equal(typeof messages.tags[t], 'string', `${lang} tags.${t}`);
    for (const i of Object.keys(c.infos)) assert.equal(typeof messages.infos[i], 'string', `${lang} infos.${i}`);
    assert.equal(typeof messages.settings[POSITION_SETTING].label, 'string');
    assert.equal(typeof messages.pages[page.name.key.split('.')[1]], 'string');
  }
});

test('photo : date (tri, année, mois), appareil ; position seulement avec le réglage', async () => {
  const off = fakeCtx({ '/photos/IMG_0001.jpg': file });
  assert.deepEqual(await createTagger(off).compute(el('/photos/IMG_0001.jpg')), {
    tags: ['photo'],
    infos: { taken: '2023-12-31T23:59:59', year: 2023, month: '2023-12', camera: 'Apple iPhone 13' },
  });
  // Seul le début du fichier est lu.
  assert.ok(off.reads.every(([, o]) => o.length <= 64 * 1024 && Number.isInteger(o.offset)));
  const on = fakeCtx({ '/photos/IMG_0001.jpg': file }, { [POSITION_SETTING]: true });
  const r = await createTagger(on).compute(el('/photos/IMG_0001.jpg'));
  assert.equal(r.infos.latitude, 10);
  assert.equal(r.infos.longitude, 20.5);
});

test('le réglage est relu à chaque calcul (changé dans les Réglages : le cœur recalcule)', async () => {
  const settings = {};
  const ctx = fakeCtx({ '/p/a.jpg': file }, settings);
  const tagger = createTagger(ctx);
  assert.equal((await tagger.compute(el('/p/a.jpg'))).infos.latitude, undefined);
  settings[POSITION_SETTING] = true;
  assert.equal((await tagger.compute(el('/p/a.jpg'))).infos.latitude, 10);
});

test('rien à lire : pas une image, pas un fichier local, fichier absent ou sans EXIF', async () => {
  const ctx = fakeCtx({ '/p/vide.jpg': new Uint8Array(100) });
  const tagger = createTagger(ctx);
  assert.equal(await tagger.compute(el('/p/clip.mp4', ['video', 'local'])), null);
  assert.equal(await tagger.compute(el('https://exemple.test/a.jpg', ['image', 'remote'])), null);
  assert.equal(await tagger.compute(el('/p/a.jpg', ['image'], 'stream')), null);
  assert.equal(ctx.reads.length, 0, 'aucune lecture pour ces éléments');
  assert.equal(await tagger.compute(el('/p/absent.jpg')), null);
  assert.equal(await tagger.compute(el('/p/vide.jpg')), null);
});

test('chemins locaux reconnus, adresses refusées', () => {
  assert.equal(imagePath(el('/photos/a.jpg')), '/photos/a.jpg');
  assert.equal(imagePath(el('C:\\Photos\\a.jpg')), 'C:\\Photos\\a.jpg');
  assert.equal(imagePath(el('\\\\nas\\photos\\a.jpg')), '\\\\nas\\photos\\a.jpg');
  assert.equal(imagePath(el('smb://nas/photos/a.jpg')), null);
  assert.equal(imagePath(el('photos/a.jpg')), null);
});

test('résultat : tag `photo` seulement avec une date ou un appareil', () => {
  assert.equal(resultOf(null), null);
  assert.equal(resultOf({}), null);
  assert.deepEqual(resultOf({ make: 'Canon' }), { tags: ['photo'], infos: { camera: 'Canon' } });
  assert.deepEqual(resultOf({ latitude: 1, longitude: 2 }), { infos: { latitude: 1, longitude: 2 } });
});
