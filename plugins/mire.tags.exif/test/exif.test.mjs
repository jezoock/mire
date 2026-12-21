import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraName, exifDate, LIMITS, parseTiff, readExif } from '../src/exif.mjs';
import { ascii, heic, indexOfText, jpeg, long, random, rational, reader, tiff } from './build.mjs';

// Positions fictives : un point au large (hémisphères sud et ouest pour vérifier les signes), aucune personne réelle.
const photo = ({ little = true, gps = true } = {}) =>
  tiff({
    little,
    ifd0: [ascii(0x010f, 'Canon'), ascii(0x0110, 'Canon EOS R6'), ascii(0x0132, '2024:08:01 10:00:00')],
    exif: [ascii(0x9003, '2024:07:14 15:03:22'), ascii(0x9004, '2024:07:14 15:03:23')],
    gps: gps
      ? [
          ascii(0x0001, 'S'),
          rational(0x0002, [
            [12, 1],
            [30, 1],
            [3600, 100],
          ]),
          ascii(0x0003, 'W'),
          rational(0x0004, [
            [45, 1],
            [15, 1],
            [0, 1],
          ]),
        ]
      : null,
  });

const read = (file, options) => readExif(reader(file).read, options);

test('JPEG : date de prise de vue, appareil ; position seulement si on la demande', async () => {
  const file = jpeg(photo());
  assert.deepEqual(await read(file), { taken: '2024-07-14T15:03:22', make: 'Canon', model: 'Canon EOS R6' });
  assert.deepEqual(await read(file, { position: true }), {
    taken: '2024-07-14T15:03:22',
    make: 'Canon',
    model: 'Canon EOS R6',
    latitude: -12.51,
    longitude: -45.25,
  });
  // Sans APP0, et en ordre d'octets « Motorola ».
  assert.equal((await read(jpeg(photo({ little: false }), { app0: false }), { position: true })).latitude, -12.51);
});

test('TIFF et HEIC (HEIF), AVIF', async () => {
  assert.equal((await read(photo({ little: false }))).taken, '2024-07-14T15:03:22');
  assert.deepEqual(await read(heic(photo()), { position: true }), await read(jpeg(photo()), { position: true }));
  assert.equal((await read(heic(photo(), { brand: 'avif' }))).model, 'Canon EOS R6');
  // Une autre famille ISO (vidéo MP4) n'est pas lue.
  assert.equal(await read(heic(photo(), { brand: 'isom', compatible: ['isom', 'mp41'] })), null);
});

test('lecture bornée : le début du fichier, puis seulement le nécessaire', async () => {
  const { read: r, calls } = reader(jpeg(photo()));
  await readExif(r);
  assert.deepEqual(calls, [[0, LIMITS.head]]);
  // Un segment APP1 qui dépasse le début lu est lu à part, sans dépasser 64 Kio.
  const padded = tiff({ ifd0: [ascii(0x010f, 'Canon'), ascii(0x0110, 'X'.repeat(30000))], exif: [ascii(0x9003, '2020:01:02 03:04:05')] });
  const big = reader(jpeg(padded));
  assert.equal((await readExif(big.read)).taken, '2020-01-02T03:04:05');
  assert.ok(big.calls.length <= LIMITS.reads && big.calls.every(([, length]) => length <= LIMITS.block));
  // Fichier vide, trop court, format inconnu.
  for (const f of [new Uint8Array(0), Uint8Array.from([0xff, 0xd8]), new TextEncoder().encode('GIF89a, pas une photo')]) assert.equal(await read(f), null);
});

test('dates : format EXIF, dates vides ou impossibles refusées', () => {
  assert.equal(exifDate('2024:07:14 15:03:22'), '2024-07-14T15:03:22');
  assert.equal(exifDate('2024-07-14T15:03'), '2024-07-14T15:03:00');
  for (const bad of [
    '0000:00:00 00:00:00',
    '2023:02:29 10:00:00',
    '2024:13:01 10:00:00',
    '2024:01:01 24:00:00',
    '1700:01:01 10:00:00',
    '    ',
    'hier',
    42,
    undefined,
  ])
    assert.equal(exifDate(bad), undefined, String(bad));
  assert.equal(exifDate('2024:02:29 10:00:00'), '2024-02-29T10:00:00');
});

test('appareil : marque et modèle sans répétition', () => {
  assert.equal(cameraName('Canon', 'Canon EOS R6'), 'Canon EOS R6');
  assert.equal(cameraName('NIKON CORPORATION', 'NIKON D750'), 'NIKON D750');
  assert.equal(cameraName('Apple', 'iPhone 13'), 'Apple iPhone 13');
  assert.equal(cameraName(undefined, 'iPhone 13'), 'iPhone 13');
  assert.equal(cameraName('Apple', undefined), 'Apple');
  assert.equal(cameraName(undefined, undefined), undefined);
});

test('valeurs validées : position impossible, « 0, 0 », textes nettoyés et bornés', async () => {
  const gps = (lat, ref = 'N') =>
    tiff({
      ifd0: [ascii(0x010f, ' Sony\u0001\u0007 '), ascii(0x0110, 'Y'.repeat(200))],
      gps: [
        ascii(0x0001, ref),
        rational(0x0002, lat),
        ascii(0x0003, 'E'),
        rational(0x0004, [
          [1, 1],
          [0, 1],
          [0, 1],
        ]),
      ],
    });
  const zero = [
    [0, 1],
    [0, 1],
    [0, 1],
  ];
  const r = parseTiff(
    gps([
      [91, 1],
      [0, 1],
      [0, 1],
    ]),
    { position: true },
  );
  assert.equal(r.latitude, undefined);
  assert.equal(r.make, 'Sony');
  assert.equal(r.model.length, LIMITS.textKept);
  assert.equal(
    parseTiff(
      gps([
        [10, 0],
        [0, 1],
        [0, 1],
      ]),
      { position: true },
    ).latitude,
    undefined,
    'dénominateur nul',
  );
  assert.equal(
    parseTiff(
      gps(
        [
          [10, 1],
          [0, 1],
          [0, 1],
        ],
        'X',
      ),
      { position: true },
    ).latitude,
    undefined,
    'hémisphère inconnu',
  );
  assert.equal(
    parseTiff(
      gps([
        [10, 1],
        [75, 1],
        [0, 1],
      ]),
      { position: true },
    ).latitude,
    undefined,
    'minutes',
  );
  const nowhere = tiff({ gps: [ascii(0x0001, 'N'), rational(0x0002, zero), ascii(0x0003, 'E'), rational(0x0004, zero)] });
  assert.equal(parseTiff(nowhere, { position: true }), null);
  assert.equal(
    parseTiff(
      gps([
        [10, 1],
        [0, 1],
        [0, 1],
      ]),
      { position: true },
    ).latitude,
    10,
  );
});

test('répertoires en boucle, entrées en trop, décalages hors du fichier', async () => {
  // Le répertoire Exif désigne le répertoire principal : lu une seule fois.
  const loop = tiff({ ifd0: [ascii(0x010f, 'Canon')], exif: [ascii(0x9003, '2024:07:14 15:03:22')] });
  const dv = new DataView(loop.buffer);
  const n = dv.getUint16(8, true);
  for (let i = 0; i < n; i++) if (dv.getUint16(10 + i * 12, true) === 0x8769) dv.setUint32(10 + i * 12 + 8, 8, true);
  assert.deepEqual(parseTiff(loop), { make: 'Canon' });
  // 65 535 entrées annoncées : refusé sans les lire.
  const many = tiff({ ifd0: [ascii(0x010f, 'Canon')] });
  new DataView(many.buffer).setUint16(8, 65535, true);
  assert.equal(parseTiff(many), null);
  // Texte dont les données sont hors du bloc : ignoré.
  const outside = tiff({ ifd0: [ascii(0x010f, 'Canon EOS'), ascii(0x0110, 'R6')] });
  new DataView(outside.buffer).setUint32(8 + 2 + 8, 0xfffffff0, true);
  assert.deepEqual(parseTiff(outside), { model: 'R6' });
});

test('JPEG malformés : remplissage sans fin, longueurs nulles, pas d’APP1', async () => {
  const fill = new Uint8Array(LIMITS.head * 2).fill(0xff);
  fill[1] = 0xd8;
  const { read: r, calls } = reader(fill);
  assert.equal(await readExif(r), null);
  assert.ok(calls.length <= LIMITS.reads);
  assert.equal(await read(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8])), null);
  assert.equal(await read(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 2, 3, 4, 5, 6, 7, 8])), null);
  // Segments qui s'enchaînent loin dans le fichier : on abandonne au-delà des bornes, sans lire tout le fichier.
  const far = new Uint8Array(3 * 1024 * 1024);
  far.set([0xff, 0xd8]);
  for (let at = 2; at + 4 < far.length; at += 65000) far.set([0xff, 0xe2, 65000 >> 8, (65000 - 2) & 255], at);
  const farReader = reader(far);
  assert.equal(await readExif(farReader.read), null);
  assert.ok(farReader.calls.length <= LIMITS.reads);
});

test('HEIC malformés : tailles de boîtes, éléments hors du fichier', async () => {
  const good = heic(photo());
  const meta = indexOfText(good, 'meta');
  const big = good.slice();
  new DataView(big.buffer).setUint32(meta - 4, 0x7fffffff);
  assert.equal(await read(big), null, 'boîte meta trop grande');
  const tiny = good.slice();
  new DataView(tiny.buffer).setUint32(meta - 4, 3);
  assert.equal(await read(tiny), null, 'boîte plus petite que son en-tête');
  // Élément Exif annoncé au-delà de la fin du fichier : rien ; coupé en route : ce qui reste lisible.
  const exifSize = 4 + 6 + photo().length;
  assert.equal(await read(good.subarray(0, good.length - exifSize)), null);
  assert.equal((await read(good.subarray(0, good.length - 40), { position: true })).taken, '2024-07-14T15:03:22');
});

test('fichiers abîmés au hasard : jamais d’exception, jamais plus de lectures que les bornes', async () => {
  const rnd = random(20261215);
  const samples = [jpeg(photo()), heic(photo()), photo({ little: false })];
  let checked = 0;
  for (const base of samples) {
    // Tronqués à chaque longueur.
    for (let len = 0; len <= base.length; len += 3) {
      const { read: r, calls } = reader(base.subarray(0, len));
      await readExif(r, { position: true });
      assert.ok(calls.length <= LIMITS.reads);
      checked++;
    }
    // Octets changés au hasard.
    for (let i = 0; i < 400; i++) {
      const f = base.slice();
      const flips = 1 + Math.floor(rnd() * 6);
      for (let k = 0; k < flips; k++) f[Math.floor(rnd() * f.length)] = Math.floor(rnd() * 256);
      const { read: r, calls } = reader(f);
      const out = await readExif(r, { position: true });
      assert.ok(out === null || typeof out === 'object');
      assert.ok(calls.length <= LIMITS.reads && calls.every(([o, l]) => o >= 0 && l > 0 && l <= LIMITS.block));
      checked++;
    }
  }
  assert.ok(checked > 1000);
});

test('une erreur de lecture (fichier absent, refusé) est transmise, pas avalée par le lecteur', async () => {
  await assert.rejects(
    readExif(async () => {
      throw new Error('File not found.');
    }),
    /File not found/,
  );
});

test('le répertoire GPS n’est pas ouvert sans le réglage', () => {
  const t = photo();
  const parsed = parseTiff(t);
  assert.equal(parsed.latitude, undefined);
  // Même un répertoire GPS malformé ne change rien quand la position n'est pas lue.
  assert.deepEqual(parseTiff(tiff({ ifd0: [ascii(0x010f, 'Canon'), long(0x8825, 0xffffffff)] })), { make: 'Canon' });
});
