// Lecture des tags (P6-01) : petits fichiers fabriqués ici (ID3v2.2/2.3/2.4, ID3v1, FLAC, Ogg Vorbis, Opus, M4A),
// encodages, puis fichiers malformés et hostiles : jamais d'erreur imprévue, jamais plus de lectures que les bornes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from './fixtures.mjs';
import { readAudioTags, toInfos, numberOf, yearOf } from '../src/tags.mjs';
import { LIMITS, createReader, BoundsError } from '../src/reader.mjs';
import { genreList } from '../src/genres.mjs';
import { unsync } from '../src/id3.mjs';
import { clean, utf16 } from '../src/text.mjs';

const read = async (file) => {
  const source = F.memorySource(file);
  const tags = await readAudioTags(source);
  return { tags, infos: tags?.infos, cover: tags?.cover ?? null, stats: source.stats };
};

/** Les bornes de lecture d'un fichier sont tenues. */
const withinBounds = (stats) => {
  assert.ok(stats.reads <= LIMITS.reads, `${stats.reads} lectures`);
  assert.ok(stats.bytes <= LIMITS.total, `${stats.bytes} octets`);
};

test('ID3v2.3 : textes en Latin-1 et UTF-16 avec marque, piste « 1/14 », genre numéroté, durée TLEN, pochette', async () => {
  const cover = F.jpeg(5000);
  const file = F.id3v2(3, [
    F.textFrame('TIT2', 'One More Time', 1),
    F.textFrame('TPE1', 'Daft Punk', 0),
    F.textFrame('TALB', 'Discovery', 1),
    F.textFrame('TRCK', '1/14', 0),
    F.textFrame('TYER', '2001', 0),
    F.textFrame('TCON', '(52)Electro', 0),
    F.textFrame('TLEN', '320000', 0),
    F.apicFrame(F.jpeg(300, 9), { type: 4 }),
    F.apicFrame(cover),
  ]);
  const { infos, cover: got, stats } = await read(file);
  assert.deepEqual(infos, {
    title: 'One More Time',
    artist: 'Daft Punk',
    album: 'Discovery',
    track: 1,
    year: 2001,
    genres: ['Electronic', 'Electro'],
    duration: 320,
  });
  assert.deepEqual(got, cover, 'la pochette de face, pas l’image de dos');
  assert.equal(stats.reads, 1, 'un petit tag tient dans le début du fichier');
});

test('ID3v2.4 : UTF-8, UTF-16 gros-boutiste, valeurs multiples, artiste de l’album, date complète', async () => {
  const file = F.id3v2(4, [
    F.textFrame('TIT2', 'Été indien', 3),
    F.textFrame('TPE1', 'Joe Dassin\u0000Invité', 3),
    F.textFrame('TPE2', 'Compilation', 2),
    F.textFrame('TALB', 'Les années 70', 3),
    F.textFrame('TPOS', '2/2', 3),
    F.textFrame('TDRC', '1975-06-01', 3),
    F.textFrame('TCON', 'Chanson\u0000Pop', 3),
  ]);
  const { infos } = await read(file);
  assert.deepEqual(infos, {
    title: 'Été indien',
    artist: 'Compilation',
    trackArtist: 'Joe Dassin',
    album: 'Les années 70',
    disc: 2,
    year: 1975,
    genres: ['Chanson', 'Pop'],
  });
});

test('ID3v2.4 : cadre désynchronisé et en-tête étendu ; ID3v2.3 désynchronisé en entier', async () => {
  const cover = F.bytes([0xff, 0xd8, 0xff, 0xe0, 0xff, 0x00, 0x12]);
  // Désynchronisation : chaque FF suivi de 00 ou d'un octet ≥ E0 reçoit un 00.
  const unsynced = F.bytes(
    [0, ...'image/jpeg'].map((c) => (typeof c === 'string' ? c.charCodeAt(0) : c)),
    [0, 3, 0],
    [0xff, 0x00, 0xd8, 0xff, 0x00, 0xe0, 0xff, 0x00, 0x00, 0x12],
  );
  const v24 = F.id3v2(4, [F.textFrame('TIT2', 'Titre'), ['APIC', unsynced]], { frameFlags: 0x0002 });
  const r24 = await read(v24);
  assert.equal(r24.infos.title, 'Titre');
  assert.deepEqual(r24.cover, cover);

  // En-tête étendu (2.4 : sa taille synchsafe le compte en entier) entre l'en-tête et les cadres.
  const ext = F.bytes(F.synchsafe(6), [1, 0]);
  const text = F.bytes([3], 'Avec en-tête étendu');
  const frames = F.bytes('TIT2', F.synchsafe(text.length), [0, 0], text);
  const withExt = F.bytes('ID3', [4, 0, 0x40], F.synchsafe(ext.length + frames.length), ext, frames);
  assert.equal((await read(withExt)).infos.title, 'Avec en-tête étendu');
  // 2.3 : sa taille ne compte pas son propre champ.
  const ext3 = F.bytes(F.be32(6), new Uint8Array(6));
  const frames3 = F.bytes('TIT2', F.be32(7), [0, 0], [0], 'Ancien');
  assert.equal((await read(F.bytes('ID3', [3, 0, 0x40], F.synchsafe(ext3.length + frames3.length), ext3, frames3))).infos.title, 'Ancien');

  assert.deepEqual(unsync(F.bytes([0xff, 0x00, 0xfb, 1, 0xff])), F.bytes([0xff, 0xfb, 1, 0xff]));
});

test('ID3v2.2 : identifiants de trois lettres et image PIC', async () => {
  const { infos, cover } = await read(F.id3v2(2, [F.textFrame('TT2', 'Ancien', 0), F.textFrame('TP1', 'Groupe', 0), F.apicFrame(F.jpeg(100), { v22: true })]));
  assert.deepEqual(infos, { title: 'Ancien', artist: 'Groupe' });
  assert.equal(cover.length, 100);
});

test('ID3v1.1 seul, et en complément d’un ID3v2 incomplet (l’ID3v2 l’emporte)', async () => {
  const v1 = F.id3v1({ title: 'Titre v1', artist: 'Artiste é', album: 'Album v1', year: '1987', track: 5, genre: 17 });
  assert.deepEqual((await read(F.bytes(new Uint8Array(500), v1))).infos, {
    title: 'Titre v1',
    artist: 'Artiste é',
    album: 'Album v1',
    track: 5,
    year: 1987,
    genres: ['Rock'],
  });
  const both = F.id3v2(3, [F.textFrame('TIT2', 'Titre v2', 0)], { v1 });
  const { infos } = await read(both);
  assert.equal(infos.title, 'Titre v2');
  assert.equal(infos.album, 'Album v1');
});

test('FLAC : commentaires Vorbis, artiste de l’album, plusieurs genres, durée STREAMINFO, pochette de face', async () => {
  const front = F.jpeg(200, 2);
  const file = F.flac({
    comments: [
      ['TITLE', 'Titre'],
      ['ARTIST', 'Artiste'],
      ['ALBUMARTIST', 'Artiste de l’album'],
      ['ALBUM', 'Album'],
      ['TRACKNUMBER', '03'],
      ['DISCNUMBER', '1/2'],
      ['DATE', '2010-01-01'],
      ['GENRE', 'Jazz'],
      ['genre', 'Blues'],
    ],
    pictures: [
      { data: F.jpeg(300), type: 4 },
      { data: front, type: 3 },
    ],
  });
  const { infos, cover } = await read(file);
  assert.deepEqual(infos, {
    title: 'Titre',
    artist: 'Artiste de l’album',
    trackArtist: 'Artiste',
    album: 'Album',
    track: 3,
    disc: 1,
    year: 2010,
    genres: ['Jazz', 'Blues'],
    duration: 180,
  });
  assert.deepEqual(cover, front);
  // Même fichier précédé d'un tag ID3v2 : les blocs FLAC sont lus après lui.
  const prefixed = F.bytes(F.id3v2(3, [F.textFrame('TIT2', 'Par ID3', 0)], { after: [] }), file);
  const p = await read(prefixed);
  assert.equal(p.infos.title, 'Par ID3');
  assert.equal(p.infos.album, 'Album');
});

test('Opus : commentaires sur plusieurs pages, pochette en base64 (METADATA_BLOCK_PICTURE), durée moins la pré-lecture', async () => {
  const cover = F.jpeg(70000);
  const file = F.opus(
    [
      ['TITLE', 'Opus'],
      ['ARTIST', 'Quelqu’un'],
      ['METADATA_BLOCK_PICTURE', F.base64(F.pictureBlock(cover))],
    ],
    { perPage: 20 },
  );
  const { infos, cover: got, stats } = await read(file);
  assert.deepEqual(infos, { title: 'Opus', artist: 'Quelqu’un', duration: 200 });
  assert.deepEqual(got, cover);
  withinBounds(stats);
});

test('Ogg Vorbis : commentaires et durée', async () => {
  const { infos } = await read(
    F.oggVorbis([
      ['TITLE', 'Vorbis'],
      ['ALBUM', 'Album'],
      ['TRACKNUMBER', '2'],
    ]),
  );
  assert.deepEqual(infos, { title: 'Vorbis', album: 'Album', track: 2, duration: 60 });
});

test('M4A : atomes ©nam, ©ART, aART, ©alb, trkn, disk, gnre, ©day, covr ; moov après le son ; meta sans version (QuickTime)', async () => {
  const cover = F.png(900);
  const file = F.m4a([
    F.textItem('©nam', 'Titre MP4'),
    F.textItem('©ART', 'Artiste'),
    F.textItem('aART', 'artiste'),
    F.textItem('©alb', 'Album'),
    F.atom('trkn', F.dataAtom(0, F.bytes([0, 0, 0, 7, 0, 12, 0, 0]))),
    F.atom('disk', F.dataAtom(0, F.bytes([0, 0, 0, 1, 0, 2]))),
    F.atom('gnre', F.dataAtom(0, F.bytes([0, 18]))),
    F.textItem('©day', '2005-03-01T00:00:00Z'),
    F.atom('covr', F.dataAtom(14, cover)),
  ]);
  const { infos, cover: got, stats } = await read(file);
  // Même artiste à la casse près : pas d'artiste du morceau en plus.
  assert.deepEqual(infos, { title: 'Titre MP4', artist: 'artiste', album: 'Album', track: 7, disc: 1, year: 2005, genres: ['Rock'], duration: 240 });
  assert.deepEqual(got, cover);
  assert.ok(stats.reads <= 3, 'le son n’est pas lu : seuls les en-têtes et moov');
  assert.ok(stats.bytes < 200 * 1024 + LIMITS.head);
  assert.equal((await read(F.m4a([F.textItem('©nam', 'QuickTime')], { qtMeta: true }))).infos.title, 'QuickTime');
});

test('format inconnu ou fichier vide : rien', async () => {
  assert.equal((await read(F.bytes('RIFF', new Uint8Array(300)))).tags, null);
  assert.equal((await read(new Uint8Array(0))).tags, null);
  assert.equal((await read(F.bytes('ID3'))).tags, null);
});

// ------------------------------------------------------------------------------------------------- fichiers hostiles

test('ID3v2 : taille annoncée mensongère, cadres plus grands que le tag, identifiants illisibles : borné, sans erreur', async () => {
  // Tag annoncé à 256 Mio sur un fichier de quelques centaines d'octets.
  const huge = await read(F.id3v2(4, [F.textFrame('TIT2', 'Titre')], { size: 0x0fffffff }));
  assert.equal(huge.infos.title, 'Titre');
  withinBounds(huge.stats);
  // Cadre qui annonce plus que ce qui reste.
  const liar = F.id3v2(3, [F.textFrame('TIT2', 'Bon'), ['TALB', F.bytes([0], 'x')]]);
  liar.set([0x7f, 0xff, 0xff, 0xff], 10 + 10 + 1 + 3 + 4); // taille du second cadre
  assert.equal((await read(liar)).infos.title, 'Bon');
  // Taille synchsafe invalide (bit de poids fort) : pas un tag.
  const bad = F.bytes('ID3', [3, 0, 0], [0x80, 0, 0, 0], new Uint8Array(100));
  assert.equal((await read(bad)).tags, null);
  // Mille cadres vides : le nombre de cadres parcourus est borné.
  const many = F.id3v2(3, Array.from({ length: 2000 }, () => ['TXXX', F.bytes([0, 0])]).concat([F.textFrame('TIT2', 'Trop loin')]));
  const r = await read(many);
  assert.equal(r.infos.title, undefined);
});

test('pochette plus grosse que la borne : laissée, le reste est lu', async () => {
  const big = F.id3v2(3, [F.textFrame('TIT2', 'Avec grosse image'), F.apicFrame(F.jpeg(LIMITS.cover + 10))]);
  const { infos, cover, stats } = await read(big);
  assert.equal(infos.title, 'Avec grosse image');
  assert.equal(cover, null);
  withinBounds(stats);
});

test('FLAC : longueurs de blocs mensongères, boucle de blocs, commentaires au nombre absurde : borné, sans erreur', async () => {
  const lying = F.flac({
    blocks: [
      [0, F.streamInfo()],
      [4, F.vorbisComments([['TITLE', 'Ok']])],
    ],
  });
  // Le bloc de commentaires annonce 16 Mio.
  lying.set([0x84, 0xff, 0xff, 0xff], 4 + 4 + 34);
  const r = await read(lying);
  withinBounds(r.stats);
  // Soixante-dix blocs vides qui ne se disent jamais « derniers ».
  const blocks = Array.from({ length: 70 }, () => [1, new Uint8Array(0)]);
  const endless = F.bytes('fLaC', ...blocks.map(([t]) => F.bytes([t, 0, 0, 0])), new Uint8Array(10));
  withinBounds((await read(endless)).stats);
  // 4 milliards de commentaires annoncés.
  const comments = F.vorbisComments([['TITLE', 'Un']]);
  comments.set([0xff, 0xff, 0xff, 0xff], 4 + 9);
  const many = await read(F.flac({ blocks: [[4, comments]] }));
  assert.equal(many.infos.title, 'Un');
  // Commentaire qui annonce plus que le bloc.
  const longer = F.vorbisComments([
    ['TITLE', 'Deux'],
    ['ALBUM', 'Trois'],
  ]);
  longer.set([0xff, 0xff, 0xff, 0x7f], 4 + 9 + 4 + 4 + 10);
  assert.deepEqual((await read(F.flac({ blocks: [[4, longer]] }))).infos, { title: 'Deux' });
  // Image dont la taille annoncée déborde.
  const pic = F.pictureBlock(F.jpeg(50));
  pic.set([0x7f, 0xff, 0xff, 0xff], pic.length - 50 - 4);
  assert.equal((await read(F.flac({ blocks: [[6, pic]] }))).cover, null);
});

test('MP4 : atome de taille 64 bits géante, taille plus petite que l’en-tête, atome sans fin : borné, sans erreur', async () => {
  const ftyp = F.atom('ftyp', 'M4A ', F.be32(0));
  const huge = F.bytes(ftyp, F.be32(1), 'mdat', F.be32(0x001fffff), F.be32(0xffffffff), new Uint8Array(32));
  const r1 = await read(huge);
  assert.deepEqual(r1.infos, {});
  withinBounds(r1.stats);
  const tiny = F.bytes(ftyp, F.be32(4), 'moov', new Uint8Array(32));
  assert.deepEqual((await read(tiny)).infos, {});
  // `moov` dont un enfant prend « jusqu'à la fin » (taille 0) puis des milliers d'atomes vides.
  const zero = F.bytes(ftyp, F.atom('moov', F.be32(0), 'udta', new Uint8Array(16)));
  assert.deepEqual((await read(zero)).infos, {});
  const flat = F.bytes(ftyp, ...Array.from({ length: 3000 }, () => F.atom('free')));
  withinBounds((await read(flat)).stats);
  // Élément ilst dont l'atome data annonce une taille absurde.
  const item = F.atom('©nam', F.be32(0x7fffffff), 'data', F.be32(1), F.be32(0), 'Titre');
  assert.equal((await read(F.m4a([item]))).infos.title, 'Titre');
});

test('Ogg : paquet de commentaires interminable, pages d’un autre flux, en-tête tronqué : borné, sans erreur', async () => {
  // Un paquet qui ne finit jamais (segments de 255 sur des centaines de pages).
  const pages = [];
  const head = F.bytes('OpusHead', [1, 2, 0, 0], F.le32(48000), [0, 0, 0]);
  const seg = new Uint8Array(255 * 255).fill(0x41);
  const page = (segs, data, type) => F.bytes('OggS', [0, type], new Uint8Array(8), F.le32(7), F.le32(0), F.le32(0), [segs.length], segs, data);
  pages.push(page([head.length], head, 2));
  for (let i = 0; i < 200; i++) pages.push(page(new Array(255).fill(255), seg, i ? 1 : 0));
  const r = await read(F.bytes(...pages));
  assert.equal(r.tags, null);
  withinBounds(r.stats);
  // Tronqué juste après l'en-tête de page.
  assert.equal((await read(F.opus([['TITLE', 'x']]).subarray(0, 40))).tags, null);
});

test('octets au hasard : jamais d’erreur, toujours dans les bornes', async () => {
  let seed = 42;
  const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const starts = [F.bytes('ID3', [3, 0, 0]), F.bytes('ID3', [4, 0, 0x40]), F.bytes('fLaC'), F.bytes('OggS', [0]), F.bytes(F.be32(24), 'ftyp')];
  for (let i = 0; i < 300; i++) {
    const body = Uint8Array.from({ length: 64 + Math.floor(rand() * 4000) }, () => Math.floor(rand() * 256));
    const file = F.bytes(starts[i % starts.length], body);
    const { stats } = await read(file);
    withinBounds(stats);
  }
});

test('lecteur borné : budget de lectures et d’octets', async () => {
  const reader = createReader(F.memorySource(new Uint8Array(1024 * 1024)), { ...LIMITS, head: 16, reads: 3, total: 1000, window: 64 });
  await reader.init();
  await reader.bytes(100, 10);
  await reader.bytes(500, 10);
  await assert.rejects(() => reader.bytes(5000, 10), BoundsError);
  await assert.rejects(() => reader.bytes(-1, 10), BoundsError);
  assert.equal((await reader.bytes(5_000_000, 10)).length, 0, 'au-delà de la fin : rien, sans lecture');
});

// ------------------------------------------------------------------------------------------------------- valeurs

test('valeurs : numéros, années, genres, textes nettoyés et bornés', () => {
  assert.equal(numberOf('03/12'), 3);
  assert.equal(numberOf('0'), null);
  assert.equal(numberOf('1000'), null);
  assert.equal(numberOf('A1'), null);
  assert.equal(yearOf('2001-05-12'), 2001);
  assert.equal(yearOf('12345'), null);
  assert.equal(yearOf('0999'), null);
  assert.deepEqual(genreList(['(17)(RX)Rock', '((Parenthèse', '13', 'Pop; Rock', '(999)']), ['Rock', 'Remix', '(Parenthèse', 'Pop']);
  assert.equal(clean('  a\u0001b\u0000c﻿  '), 'a b c');
  assert.equal(clean('x'.repeat(1000)).length, LIMITS.value);
  assert.equal(utf16(F.bytes([0xfe, 0xff, 0, 0x41, 0xff, 0xfe, 0x42, 0])), 'AB', 'marque d’ordre des octets devant chaque valeur');
  assert.equal(utf16(F.bytes([0x41, 0, 0x42])), 'A', 'octet seul à la fin ignoré');
  assert.deepEqual(toInfos({ artist: ['Seul'] }), { artist: 'Seul' });
  assert.deepEqual(toInfos({ length: ['abc'], duration: [Infinity] }), {});
});
