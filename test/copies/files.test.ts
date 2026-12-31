// Copies d'éléments distants (P7-08) : nom du fichier, extension, dossier, et liens entre un élément et sa copie.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KIND } from '@mire/shared';
import { createCopyLinks } from '../../src/main/copies/links.ts';
import { cleanName, copyExtension, copyFileName, mediaExtension, NAME_BYTES } from '../../src/main/copies/naming.ts';
import { copyFolder, copyRoots, firstFolder, staysInside } from '../../src/main/copies/place.ts';
import { NO_LINKS } from '../security/links.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-copies-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));
let n = 0;
const freshDir = () => {
  const dir = path.join(root, `essai-${++n}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

describe('extension d’une copie', () => {
  const U = 'https://a.test/ep/12';

  it('vient du type de contenu, même si l’adresse n’en dit rien ou ment', () => {
    assert.equal(copyExtension('audio/mpeg', [U]), '.mp3');
    assert.equal(copyExtension('Audio/MPEG; charset=binary', [U]), '.mp3');
    assert.equal(copyExtension('video/x-matroska', ['https://a.test/film.exe']), '.mkv');
    assert.equal(copyExtension('audio/mpeg', ['https://a.test/film.mkv']), '.mp3');
  });

  it('celle de l’adresse précise un type de la même nature, ou remplace un type qui ne dit rien', () => {
    assert.equal(copyExtension('audio/ogg', ['https://a.test/son.opus']), '.opus');
    assert.equal(copyExtension('application/octet-stream', ['https://a.test/film.MKV?jeton=1']), '.mkv');
    assert.equal(copyExtension(null, ['https://a.test/x', 'https://a.test/ep.mp3']), '.mp3');
    assert.equal(copyExtension('audio/x-inconnu', ['https://a.test/a.ape']), '.ape');
  });

  it('jamais un programme, une page, une archive, un SVG ni une liste', () => {
    for (const [type, url] of [
      ['application/octet-stream', 'https://a.test/setup.exe'],
      ['application/octet-stream', 'https://a.test/film.mkv.exe'],
      ['application/octet-stream', 'https://a.test/film.exe?f=a.mkv'],
      ['application/x-msdownload', 'https://a.test/film.mkv'],
      ['text/html; charset=utf-8', 'https://a.test/ep.mp3'],
      ['application/zip', 'https://a.test/ep.mp3'],
      ['image/svg+xml', 'https://a.test/a.svg'],
      ['application/vnd.apple.mpegurl', 'https://a.test/a.mp4'],
      ['audio/x-inconnu', 'https://a.test/a.sh'],
      ['', 'pas une adresse'],
    ])
      assert.equal(copyExtension(type, [url]), null, `${type} ${url}`);
    for (const ext of ['.exe', '.svg', '.m3u', '.part', '', '.constructor']) assert.equal(mediaExtension(`a${ext}`), null, ext);
  });
});

describe('nom d’une copie', () => {
  it('ni chemin, ni caractère interdit, ni nom réservé', () => {
    assert.equal(copyFileName('../../etc/passwd', '.mp3'), '_.._etc_passwd.mp3');
    assert.equal(copyFileName('..\\..\\Windows\\a', '.mp3'), '_.._Windows_a.mp3');
    assert.equal(copyFileName('/abs/a', '.mp3'), '_abs_a.mp3');
    assert.equal(copyFileName('C:\\a?*"<>|', '.mp3'), 'C__a______.mp3');
    assert.equal(copyFileName('.cache', '.mp3'), 'cache.mp3');
    assert.equal(copyFileName('Titre. . ', '.mp3'), 'Titre.mp3');
    assert.equal(copyFileName('CON', '.mp3'), '_CON.mp3');
    assert.equal(copyFileName('lpt1.x', '.mp3'), '_lpt1.x.mp3');
    for (const raw of ['', '..', ' . ', '\u0000', '\u202e']) assert.equal(copyFileName(raw, '.mp3'), 'Mire.mp3', JSON.stringify(raw));
  });

  it('un caractère de sens d’écriture ne cache pas l’extension ; retours à la ligne et accents décomposés', () => {
    assert.equal(copyFileName('film\u202e3pm.exe', '.mp3'), 'film 3pm.exe.mp3');
    assert.equal(copyFileName('Un\n  titre', '.mp3'), 'Un titre.mp3');
    assert.equal(cleanName('E\u0301te\u0301'), 'Été');
  });

  it('une extension connue n’est pas doublée ; numéro d’un nom déjà pris', () => {
    assert.equal(copyFileName('Film (2001).mkv', '.mkv'), 'Film (2001).mkv');
    assert.equal(copyFileName('Film (2001)', '.mkv', 3), 'Film (2001) (3).mkv');
    assert.equal(copyFileName('S01E02 - M. Smith', '.mp4'), 'S01E02 - M. Smith.mp4');
  });

  it('borné en octets, sans couper un caractère', () => {
    for (const c of ['a', 'é', '漢', '🎧']) {
      const name = cleanName(c.repeat(400));
      assert.ok(Buffer.byteLength(name) <= NAME_BYTES && Buffer.byteLength(name) > NAME_BYTES - 4, c);
      assert.equal(name, c.repeat([...name].length));
    }
  });
});

describe('dossier d’une copie', () => {
  const cfg = (...sources: [string, string][]) =>
    ({ library: { sources: sources.map(([kind, location], i) => ({ id: String(i), kind, location })) } }) as never;

  it('dossiers de cet ordinateur dans la bibliothèque, ceux du bon type d’abord', () => {
    const c = cfg(
      ['video', '/bib/Films'],
      ['audio', 'https://nas.local/musique/'],
      ['audio', '\\\\NAS\\Musique'],
      ['audio', 'smb://nas/musique'],
      ['audio', '/bib/listes/radios.m3u'],
      ['audio', 'relatif'],
      ['audio', '/bib/Musique'],
      ['video', '/bib/Musique'],
    );
    assert.deepEqual(copyRoots(c, 'audio', 'linux'), ['/bib/Musique', '/bib/Films']);
    assert.deepEqual(copyRoots(c, 'image', 'linux'), ['/bib/Films', '/bib/Musique']);
    assert.deepEqual(copyRoots(cfg(['audio', 'https://nas.local/']), 'audio', 'linux'), []);
  });

  it('un dossier absent est passé', async () => {
    const dir = freshDir();
    assert.equal(await firstFolder([path.join(dir, 'absent'), dir]), dir);
    assert.equal(await firstFolder([path.join(dir, 'absent')]), null);
  });

  it('créé sous Mire, puis la série ou l’album, dont le nom est nettoyé', async () => {
    const dir = freshDir();
    assert.equal(await copyFolder(dir, 'Radio: "Lab"'), path.join(dir, 'Mire', 'Radio_ _Lab_'));
    assert.equal(await copyFolder(dir, ''), path.join(dir, 'Mire'));
    assert.equal(await copyFolder(dir, '../../ailleurs'), path.join(dir, 'Mire', '_.._ailleurs'));
    fs.writeFileSync(path.join(dir, 'Mire', 'fichier'), '');
    await assert.rejects(copyFolder(dir, 'fichier'));
  });

  it('un lien placé dans la bibliothèque n’est pas suivi ; la bibliothèque peut en être un', { skip: NO_LINKS }, async () => {
    const dir = freshDir();
    const outside = freshDir();
    fs.symlinkSync(outside, path.join(dir, 'Mire'), 'dir');
    await assert.rejects(copyFolder(dir, 'Série'));
    fs.rmSync(path.join(dir, 'Mire'));
    fs.mkdirSync(path.join(dir, 'Mire'));
    fs.symlinkSync(outside, path.join(dir, 'Mire', 'Série'), 'dir');
    await assert.rejects(copyFolder(dir, 'Série'));
    assert.deepEqual(fs.readdirSync(outside), []);
    assert.equal(await staysInside(path.join(dir, 'Mire', 'Série'), dir), false);
    const link = path.join(freshDir(), 'bib');
    fs.symlinkSync(dir, link, 'dir');
    assert.equal(await copyFolder(link, 'Autre'), path.join(link, 'Mire', 'Autre'));
  });
});

describe('liens entre un élément et sa copie', () => {
  const at = (...p: string[]) => path.join(root, ...p);

  it('retrouvés par clé ou par adresse, après un redémarrage aussi ; une nouvelle copie remplace l’ancienne', () => {
    const file = path.join(freshDir(), 'copies.json');
    const links = createCopyLinks({ file, now: () => 5 });
    links.load();
    links.add('k1', 'https://A.test/a.mp3#t=1', at('a.mp3'));
    links.add('k2', 'https://a.test/b.mp3', at('b.mp3'));
    links.add('k1', 'https://a.test/a2.mp3', at('a2.mp3'));
    const again = createCopyLinks({ file });
    again.load();
    for (const l of [links, again]) {
      assert.equal(l.ofKey('k1')?.file, at('a2.mp3'));
      assert.equal(l.ofUrl('https://a.test:443/a2.mp3#x')?.key, 'k1');
      assert.equal(l.ofUrl('https://a.test/a.mp3'), null);
      assert.equal(l.list().length, 2);
    }
    again.remove(['k1', 'inconnu']);
    assert.equal(again.ofUrl('https://a.test/a2.mp3'), null);
  });

  it('un fichier modifié à la main : les entrées mal formées sont écartées', () => {
    const file = path.join(freshDir(), 'copies.json');
    const good = { key: 'k', url: 'https://a.test/a.mp3', file: at('a.mp3'), at: 1 };
    fs.writeFileSync(file, JSON.stringify({ version: 1, copies: [null, 3, { ...good, file: 'relatif.mp3' }, { ...good, key: '' }, good] }));
    const links = createCopyLinks({ file });
    links.load();
    assert.deepEqual(links.list(), [good]);
    fs.writeFileSync(file, '{"copies": 4}');
    links.load();
    assert.deepEqual(links.list(), []);
  });

  it('suivent un fichier ou un dossier déplacé par Mire', () => {
    const links = createCopyLinks({ file: path.join(freshDir(), 'copies.json') });
    links.load();
    links.add('k1', 'https://a.test/a.mp3', at('Mire', 'S', 'a.mp3'));
    links.add('k2', 'https://a.test/b.mp3', at('Mire', 'Sx', 'b.mp3'));
    links.movePath(at('Mire', 'S'), at('Podcasts'));
    assert.equal(links.ofKey('k1')?.file, at('Podcasts', 'a.mp3'));
    assert.equal(links.ofUrl('https://a.test/b.mp3')?.file, at('Mire', 'Sx', 'b.mp3'));
    links.movePath(at('Podcasts', 'a.mp3'), at('Podcasts', 'c.mp3'));
    assert.equal(links.ofKey('k1')?.file, at('Podcasts', 'c.mp3'));
  });
});

it('toutes les extensions d’une copie sont celles de la bibliothèque', () => {
  for (const ext of Object.keys(KIND)) assert.equal(mediaExtension(`a${ext}`), ext === '.svg' ? null : ext);
});
