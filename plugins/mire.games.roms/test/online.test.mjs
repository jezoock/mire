// Sources en ligne d'une console (P5-14b, repris des tests du cœur de Mire : test/games/roms.test.ts et
// test/net/crawl.test.ts) : pages d'index parcourues sans sortir de l'adresse accordée, extensions de la console,
// disques cités par une liste .m3u en ligne masqués (chemin relatif ou adresse complète), jaquettes locales, clés
// `rom:<console>|<adresse>` du cœur, serveur injoignable (erreur au message affichable).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import createSource from '../src/source.mjs';
import { linksOf, crawl } from '../src/crawl.mjs';
import { m3uUrls } from '../src/playlists.mjs';
import { romKey, urlKey } from '../src/names.mjs';
import { TEXT_CATALOGS, translator } from '../src/texts.mjs';
import { fakeContext, fakeHttp, indexPage } from './helpers.mjs';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mire-games-roms-online-')));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const BASE = 'http://192.168.1.10:8080';
const SRC = `${BASE}/roms/ps1`;
const PAGES = {
  '/roms/ps1/': indexPage([
    'Jeu%20(Europe).sfc',
    'Liste.m3u',
    'Disque%201.cue',
    'Disque%202.cue',
    'Seul.cue',
    'notes.txt',
    'Sous/',
    '/roms/ps1-bis/X.sfc',
    'http://ailleurs.example/Y.sfc',
  ]),
  '/roms/ps1/Sous/': indexPage(['Autre.sfc', 'Seul.cue']),
  // Disque 1 par chemin relatif, disque 2 par adresse complète.
  '/roms/ps1/Liste.m3u': `#EXTM3U\nDisque 1.cue\n${SRC}/Disque%202.cue\n`,
};
const SYSTEM = 'Sony - PlayStation';
const at = (url, console = {}) => ({
  location: url,
  url,
  network: false,
  kinds: ['rom'],
  console: { id: 'ps1', system: SYSTEM, extensions: ['.sfc', '.cue', '.m3u'], ...console },
});

function context({ granted = [SRC], pages = PAGES, down = false, folders = [], locale = 'fr' } = {}) {
  const { http, asked } = fakeHttp({ granted, pages, down });
  const { ctx } = fakeContext(folders);
  return { ctx: { ...ctx, locale, http }, asked };
}

test('source en ligne : jeux aux extensions de la console, sous-dossiers, disques d’un .m3u masqués, tri, clés du cœur', async () => {
  const { ctx, asked } = context();
  const els = await createSource(ctx).scan(at(SRC));
  assert.deepEqual(
    els.map((e) => [e.name, e.open.path]),
    [
      ['Autre', `${SRC}/Sous/Autre.sfc`],
      ['Jeu', `${SRC}/Jeu%20(Europe).sfc`],
      ['Liste', `${SRC}/Liste.m3u`],
      ['Seul', `${SRC}/Seul.cue`],
      ['Seul', `${SRC}/Sous/Seul.cue`],
    ],
  );
  const jeu = els.find((e) => e.name === 'Jeu');
  assert.deepEqual(jeu, {
    key: `rom:ps1|${SRC}/Jeu%20(Europe).sfc`,
    name: 'Jeu',
    open: { kind: 'game', console: 'ps1', path: `${SRC}/Jeu%20(Europe).sfc` },
    tags: ['game'],
    infos: { system: SYSTEM },
    images: {},
  });
  // Rien hors de l'adresse accordée : ni l'autre dossier, ni l'autre hôte.
  assert.ok(asked.every((a) => a.url.startsWith(`${SRC}/`)));
  assert.deepEqual(asked.map((a) => new URL(a.url).pathname).sort(), ['/roms/ps1/', '/roms/ps1/Liste.m3u', '/roms/ps1/Sous/']);
});

test('jaquettes : dossier d’images de la console (accordé), au nom du fichier ou au nom nettoyé', async () => {
  const images = path.join(root, 'images');
  fs.mkdirSync(images, { recursive: true });
  fs.writeFileSync(path.join(images, 'Jeu (Europe).png'), 'x');
  fs.writeFileSync(path.join(images, 'Autre.jpg'), 'x');
  const { ctx } = context({ folders: [images] });
  const els = await createSource(ctx).scan(at(SRC, { images }));
  assert.equal(els.find((e) => e.name === 'Jeu').images.poster, path.join(images, 'Jeu (Europe).png'));
  assert.equal(els.find((e) => e.name === 'Autre').images.poster, path.join(images, 'Autre.jpg'));
});

test('console sans extensions : tous les fichiers des pages', async () => {
  const { ctx } = context();
  const els = await createSource(ctx).scan(at(SRC, { extensions: [] }));
  assert.ok(els.some((e) => e.open.path === `${SRC}/notes.txt`));
});

test('serveur injoignable, code d’erreur, renvoi ailleurs : erreur au message affichable (fr, en)', async () => {
  await assert.rejects(createSource(context({ down: true }).ctx).scan(at(SRC)), { message: 'adresse inaccessible (serveur injoignable)' });
  await assert.rejects(createSource(context({ pages: { '/roms/ps1/': { status: 500 } } }).ctx).scan(at(SRC)), {
    message: 'adresse inaccessible (le serveur a répondu avec le code 500)',
  });
  await assert.rejects(createSource(context({ pages: { '/roms/ps1/': { refused: true } }, locale: 'en' }).ctx).scan(at(SRC)), {
    message: "can't open this address (the server sends you to another address)",
  });
});

test('une page suivante inaccessible est passée ; une liste illisible ne cache rien', async () => {
  const pages = { ...PAGES, '/roms/ps1/Sous/': { status: 500 }, '/roms/ps1/Liste.m3u': { status: 404 } };
  const els = await createSource(context({ pages }).ctx).scan(at(SRC));
  assert.deepEqual(
    els.map((e) => e.open.path.slice(SRC.length)),
    ['/Disque%201.cue', '/Disque%202.cue', '/Jeu%20(Europe).sfc', '/Liste.m3u', '/Seul.cue'],
  );
});

test('parcours : liens hors du dossier de départ écartés, sous-dossiers suivis une fois, nombre de pages borné', async () => {
  const base = new URL(`${SRC}/`);
  const { dirs, files } = linksOf(indexPage(['a.sfc', 'b/', '../', '/roms/', 'http://ailleurs/c.sfc', `${SRC}/d.sfc`, '/roms/ps1-bis/e.sfc']), base.href, base);
  assert.deepEqual(dirs, [`${SRC}/b/`]);
  assert.deepEqual(
    files.map((u) => u.href),
    [`${SRC}/a.sfc`, `${SRC}/d.sfc`],
  );
  const pages = {};
  for (let i = 0; i < 10; i++) pages[`/roms/ps1/${'a/'.repeat(i)}`] = indexPage(['a/', 'a/']);
  const { http, asked } = fakeHttp({ granted: [SRC], pages });
  const seen = [];
  await crawl(http, SRC, (dirUrl) => seen.push(dirUrl), { t: translator('fr'), maxPages: 4 });
  assert.equal(seen.length, 4);
  assert.equal(asked.length, 4);
});

test('liste .m3u en ligne : chemins relatifs encodés, adresses complètes, chemins dangereux ignorés', () => {
  assert.deepEqual(
    m3uUrls('#EXTM3U\n"Disque 1.cue"\nSous/Disque 2.cue\n../x.cue\nhttp://autre/y.cue\n', `${SRC}/Liste.m3u`).map((u) => u.href),
    [`${SRC}/Disque%201.cue`, `${SRC}/Sous/Disque%202.cue`, 'http://autre/y.cue'],
  );
});

test('clés : adresse normalisée comme dans le cœur (`normalizeUrl`)', () => {
  assert.equal(romKey('ps1', `${SRC}/Jeu%20(Europe).sfc#x`), `rom:ps1|${SRC}/Jeu%20(Europe).sfc`);
  assert.equal(romKey('a|b', 'HTTP://NAS.local:80/Jeu.sfc'), 'rom:a%7Cb|http://nas.local/Jeu.sfc');
  assert.equal(urlKey('pas une adresse'), 'pas une adresse');
});

test('textes : ceux de la section `source` des catalogues du plugin', () => {
  for (const lang of ['fr', 'en']) {
    const catalog = JSON.parse(fs.readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), 'utf8'));
    assert.deepEqual(catalog.messages.source, TEXT_CATALOGS[lang], lang);
  }
  assert.equal(translator('fr-BE')('status', { status: '403' }), 'le serveur a répondu avec le code 403');
  assert.equal(translator('de')('unreachable'), 'server unreachable');
});
