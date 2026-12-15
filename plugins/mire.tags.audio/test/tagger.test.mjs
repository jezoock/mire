// Tag automatique `audio` (P6-01) avec un faux contexte : fichiers en mémoire lus par `ctx.files`, stockage en mémoire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from './fixtures.mjs';
import createTagger, { audioFileOf, createAudioTagger } from '../src/tagger.mjs';
import { CACHE_LIMITS, createCache } from '../src/cache.mjs';
import { coverId } from '../src/hash.mjs';

function fakeCtx(files, storage = new Map()) {
  const calls = { stat: 0, read: 0 };
  return {
    calls,
    storage: {
      get: async (k) => structuredClone(storage.get(k)),
      set: async (k, v) => void storage.set(k, structuredClone(v)),
    },
    files: {
      async stat(path) {
        calls.stat++;
        const f = files.get(path);
        return f ? { path, size: f.bytes.length, modified: f.modified ?? 1 } : null;
      },
      async readBytes(path, { offset = 0, length } = {}) {
        calls.read++;
        const f = files.get(path);
        if (!f) throw Object.assign(new Error('File not found.'), { code: 'io-error' });
        if (f.refuse) throw Object.assign(new Error('This folder has not been granted to the plugin.'), { code: 'refused' });
        return f.bytes.slice(offset, offset + length);
      },
    },
  };
}

const element = (path, tags = ['audio', 'local']) => ({
  key: `local:${path}`,
  source: { plugin: 'mire.source.local', instance: '/m' },
  name: 'x',
  open: { kind: 'file', path },
  tags,
  infos: {},
  images: {},
  added: 0,
});

test('fichier audio : seulement un fichier local, tagué audio, d’un format lu', () => {
  assert.deepEqual(audioFileOf(element('/m/a.MP3')), { path: '/m/a.MP3', ext: 'mp3' });
  assert.equal(audioFileOf(element('/m/a.wav')), null);
  assert.equal(audioFileOf(element('/m/a.mp3', ['video'])), null);
  assert.equal(audioFileOf(element('https://exemple.org/a.mp3')), null);
  assert.equal(audioFileOf({ ...element('/m/a.mp3'), open: { kind: 'stream', url: '/m/a.mp3' } }), null);
});

test('infos et pochette ; la pochette n’est donnée qu’une fois par lancement, ensuite par son identifiant', async () => {
  const cover = F.jpeg(2000);
  const album = (title, n) =>
    F.id3v2(3, [
      F.textFrame('TIT2', title),
      F.textFrame('TPE1', 'Daft Punk'),
      F.textFrame('TALB', 'Discovery'),
      F.textFrame('TRCK', String(n)),
      F.apicFrame(cover),
    ]);
  const files = new Map([
    ['/m/01.mp3', { bytes: album('One More Time', 1) }],
    ['/m/02.mp3', { bytes: album('Aerodynamic', 2) }],
  ]);
  const ctx = fakeCtx(files);
  const tagger = createTagger(ctx);
  assert.equal(tagger.id, 'audio');
  const one = await tagger.compute(element('/m/01.mp3'));
  assert.deepEqual(one.infos, { title: 'One More Time', artist: 'Daft Punk', album: 'Discovery', track: 1 });
  assert.deepEqual(one.images.poster, { id: coverId(cover), data: cover });
  const two = await tagger.compute(element('/m/02.mp3'));
  assert.deepEqual(two.images.poster, { id: coverId(cover) }, 'même pochette : son identifiant seul');
  assert.equal(await tagger.compute(element('/m/absent.mp3')), null);
  assert.equal(await tagger.compute(element('/m/a.wav')), null);
});

test('cache : un fichier inchangé n’est pas relu au lancement suivant (sauf une fois par pochette) ; changé, il l’est', async () => {
  const storage = new Map();
  const files = new Map([
    ['/m/a.flac', { bytes: F.flac({ comments: [['TITLE', 'A']], pictures: [{ data: F.jpeg(100) }] }) }],
    ['/m/b.flac', { bytes: F.flac({ comments: [['TITLE', 'B']], pictures: [{ data: F.jpeg(100) }] }) }],
    ['/m/c.flac', { bytes: F.flac({ comments: [['TITLE', 'C']] }) }],
  ]);
  const first = fakeCtx(files, storage);
  const t1 = createAudioTagger(first, { cacheLimits: { ...CACHE_LIMITS, delay: 0 } });
  for (const p of files.keys()) await t1.compute(element(p));
  // Écriture différée (ici sans délai).
  for (let i = 0; i < 20 && !storage.has('tags-v1'); i++) await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(Object.keys(storage.get('tags-v1').entries), ['/m/a.flac', '/m/b.flac', '/m/c.flac']);

  const second = fakeCtx(files, storage);
  const t2 = createTagger(second);
  assert.deepEqual((await t2.compute(element('/m/c.flac'))).infos, { title: 'C', duration: 180 });
  assert.equal(second.calls.read, 0, 'sans pochette : pas relu');
  const a = await t2.compute(element('/m/a.flac'));
  assert.ok(a.images.poster.data, 'pochette relue une fois pour la donner à Mire');
  const reads = second.calls.read;
  const b = await t2.compute(element('/m/b.flac'));
  assert.deepEqual(Object.keys(b.images.poster), ['id'], 'même pochette : déjà donnée');
  assert.equal(second.calls.read, reads, 'b : pas relu');

  files.set('/m/c.flac', { bytes: F.flac({ comments: [['TITLE', 'C modifié']] }), modified: 2 });
  assert.deepEqual((await t2.compute(element('/m/c.flac'))).infos, { title: 'C modifié', duration: 180 });
});

test('lecture refusée, fichier malformé, stockage en panne : rien, jamais d’erreur', async () => {
  const files = new Map([
    ['/m/refuse.mp3', { bytes: F.id3v2(3, [F.textFrame('TIT2', 'x')]), refuse: true }],
    ['/m/bad.m4a', { bytes: F.bytes(F.be32(1), 'ftyp', new Uint8Array(40)) }],
  ]);
  const ctx = fakeCtx(files);
  ctx.storage.get = async () => {
    throw new Error('panne');
  };
  ctx.storage.set = async () => {
    throw new Error('panne');
  };
  const tagger = createTagger(ctx);
  assert.equal(await tagger.compute(element('/m/refuse.mp3')), null);
  assert.equal(await tagger.compute(element('/m/bad.m4a')), null);
  assert.equal(await tagger.compute(null), null);
});

test('cache borné : les plus anciennes entrées partent', async () => {
  const storage = new Map();
  const ctx = fakeCtx(new Map(), storage);
  const cache = createCache(ctx.storage, { entries: 3, chars: 1e6, delay: 1e6 });
  for (const p of ['a', 'b', 'c', 'd']) await cache.set(p, 1, 1, { title: p }, null);
  await cache.flush();
  assert.deepEqual(Object.keys(storage.get('tags-v1').entries), ['b', 'c', 'd']);
  const small = createCache(ctx.storage, { entries: 100, chars: 120, delay: 1e6 });
  for (const p of ['e', 'f', 'g', 'h']) await small.set(p, 1, 1, { title: 'x'.repeat(20) }, null);
  await small.flush();
  assert.ok(JSON.stringify(storage.get('tags-v1')).length <= 120);
  assert.ok(Object.keys(storage.get('tags-v1').entries).includes('h'));
});
