// Politique d'accès, chemins réels (P7-02) : vrais liens symboliques dans un dossier temporaire, cache des racines.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAccessPolicy, REAL_ROOT_TTL } from '../../src/main/security/access-policy.ts';
import { NO_LINKS } from './links.ts';

const REFUSED = { ok: false, code: 'refused' };
const MISSING = { ok: false, code: 'missing' };

describe('realFile : liens symboliques', { skip: NO_LINKS }, () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mire-chemins-')));
  after(() => fs.rmSync(base, { recursive: true, force: true }));
  const at = (...p: string[]) => path.join(base, ...p);
  const file = (...p: string[]) => {
    fs.mkdirSync(path.dirname(at(...p)), { recursive: true });
    fs.writeFileSync(at(...p), p.join('/'));
    return at(...p);
  };
  const film = file('films', 'Alien.mkv');
  const music = file('musique', 'titre.mp3');
  const secret = file('prive', 'secret.txt');
  // Voisin dont le nom commence comme celui du dossier autorisé.
  const near = file('films-prives', 'x.mkv');
  fs.symlinkSync(secret, at('films', 'secret.mkv'), 'file');
  fs.symlinkSync(near, at('films', 'voisin.mkv'), 'file');
  fs.symlinkSync(at('prive'), at('films', 'sous-dossier'), 'dir');
  fs.symlinkSync(film, at('films', 'alias.mkv'), 'file');
  fs.symlinkSync(at('films', 'secret.mkv'), at('films', 'chaine.mkv'), 'file');
  fs.symlinkSync(music, at('films', 'musique.mp3'), 'file');
  fs.symlinkSync(at('nulle-part'), at('films', 'casse.mkv'), 'file');
  fs.symlinkSync(at('films', 'boucle.mkv'), at('films', 'boucle.mkv'), 'file');
  fs.symlinkSync(at('films'), at('lien-films'), 'dir');

  it('refuse un lien (fichier, dossier parent, lien vers un lien) qui sort des dossiers autorisés', async () => {
    const p = createAccessPolicy({ roots: () => [at('films')] });
    for (const f of ['secret.mkv', 'voisin.mkv', path.join('sous-dossier', 'secret.txt'), 'chaine.mkv', 'musique.mp3'])
      assert.deepEqual(await p.realFile(at('films', f)), REFUSED, f);
  });

  it('accepte un fichier ordinaire et un lien resté dans les dossiers autorisés ; rend le chemin réel', async () => {
    const p = createAccessPolicy({ roots: () => [at('films'), at('musique')] });
    assert.deepEqual(await p.realFile(film), { ok: true, path: film });
    assert.deepEqual(await p.realFile(at('films', 'alias.mkv')), { ok: true, path: film });
    assert.deepEqual(await p.realFile(at('films', 'musique.mp3')), { ok: true, path: music }, 'd’un dossier de la bibliothèque à un autre');
  });

  it('dossier de la bibliothèque qui est lui-même un lien : ses fichiers sont servis, ses liens vers l’extérieur non', async () => {
    const p = createAccessPolicy({ roots: () => [at('lien-films')] });
    assert.deepEqual(await p.realFile(at('lien-films', 'Alien.mkv')), { ok: true, path: film });
    assert.deepEqual(await p.realFile(at('lien-films', 'secret.mkv')), REFUSED);
    // Le chemin écrit reste vérifié : la cible du dossier n'est pas autorisée sous son vrai nom.
    assert.deepEqual(await p.realFile(film), REFUSED);
  });

  it('fichier absent, lien cassé, boucle : introuvable, sans exception ; hors des dossiers : refusé sans le lire', async () => {
    const p = createAccessPolicy({ roots: () => [at('films')] });
    for (const f of ['absent.mkv', 'casse.mkv', 'boucle.mkv', 'nul\0.mkv']) assert.deepEqual(await p.realFile(at('films', f)), MISSING, f);
    assert.deepEqual(await p.realFile(at('ailleurs', 'absent.mkv')), REFUSED);
    for (const v of [at('films'), `${at('films')}/../prive/secret.txt`, 'films/Alien.mkv', '', null, 42]) assert.deepEqual(await p.realFile(v), REFUSED);
  });

  it('fichier ouvert ou désigné un par un : servi, lien compris, mais seulement lui et par son chemin résolu', async () => {
    const link = at('films', 'secret.mkv');
    const opened = createAccessPolicy({ roots: () => [] });
    opened.allowFile(link);
    assert.deepEqual(await opened.realFile(link), { ok: true, path: link });
    assert.deepEqual(await opened.realFile(secret), REFUSED);
    // « sous-dossier/.. » : le système irait dans le dossier parent de la cible du lien.
    assert.deepEqual(await opened.realFile(`${at('films')}/sous-dossier/../secret.mkv`), { ok: true, path: link });
    const named = createAccessPolicy({ roots: () => [], files: () => [link] });
    assert.deepEqual(await named.realFile(link), { ok: true, path: link });
  });

  it('realInside : un fichier ouvert explicitement ne compte pas', async () => {
    const p = createAccessPolicy({ roots: () => [at('films')] });
    p.allowFile(at('films', 'secret.mkv'));
    assert.deepEqual(await p.realInside(at('films', 'secret.mkv'), [at('films')]), REFUSED);
    assert.deepEqual(await p.realInside(film, [at('films')]), { ok: true, path: film });
    assert.deepEqual(await p.realInside(film, []), REFUSED);
  });

  it('racine dont le lien change de cible : suivie sans redémarrer', async () => {
    fs.symlinkSync(at('films'), at('mobile'), 'dir');
    const p = createAccessPolicy({ roots: () => [at('mobile')] });
    assert.equal((await p.realFile(at('mobile', 'Alien.mkv'))).ok, true);
    fs.unlinkSync(at('mobile'));
    fs.symlinkSync(at('musique'), at('mobile'), 'dir');
    assert.deepEqual(await p.realFile(at('mobile', 'titre.mp3')), { ok: true, path: music });
  });
});

describe('realFile : cache des chemins réels des racines', () => {
  /** Politique sur un disque simulé : `links` donne le chemin réel de chaque chemin, `asked` les lectures faites. */
  function fake(roots: string[], links: Record<string, string | null> = {}) {
    const asked: string[] = [];
    let time = 0;
    const p = createAccessPolicy({
      roots: () => roots,
      platform: 'linux',
      now: () => time,
      realpath: async (f) => {
        asked.push(f);
        if (links[f] === null) throw new Error('ENOENT');
        return links[f] ?? f;
      },
    });
    return { p, asked, links, roots, later: (ms: number) => (time += ms), count: (f: string) => asked.filter((a) => a === f).length };
  }

  it('lecture par plages : la racine est lue une fois, une racine étrangère jamais', async () => {
    const d = fake(['/films', '/nas-eteint'], { '/nas-eteint': null });
    await Promise.all(Array.from({ length: 50 }, () => d.p.realFile('/films/a.mkv')));
    assert.equal(d.count('/films'), 1);
    assert.equal(d.count('/films/a.mkv'), 50);
    assert.equal(d.count('/nas-eteint'), 0);
  });

  it('un refus n’interroge pas à chaque fois une racine absente', async () => {
    const d = fake(['/films', '/nas-eteint'], { '/nas-eteint': null, '/films/x': '/etc/passwd' });
    for (let i = 0; i < 10; i++) assert.deepEqual(await d.p.realFile('/films/x'), REFUSED);
    assert.equal(d.count('/nas-eteint'), 1);
  });

  it('dossiers changés (`invalidate`) ou délai passé : relu', async () => {
    const d = fake(['/films', '/lien'], { '/lien': '/a', '/films/x': '/a/x' });
    assert.equal((await d.p.realFile('/films/x')).ok, true);
    d.links['/lien'] = '/b';
    d.later(REAL_ROOT_TTL);
    assert.deepEqual(await d.p.realFile('/films/x'), REFUSED, 'l’ancienne cible n’est plus autorisée');
    d.links['/films/x'] = '/b/x';
    assert.equal((await d.p.realFile('/films/x')).ok, true);
    d.links['/lien'] = '/c';
    d.p.invalidate();
    assert.deepEqual(await d.p.realFile('/films/x'), REFUSED);
    d.roots.splice(0, 1);
    d.p.invalidate();
    assert.deepEqual(await d.p.realFile('/films/y'), REFUSED);
  });

  it('disque absent puis rebranché : servi aussitôt', async () => {
    const d = fake(['/disque', '/films'], { '/disque': null, '/films/x': '/etc/passwd' });
    assert.deepEqual(await d.p.realFile('/films/x'), REFUSED);
    d.links['/disque'] = '/media/usb';
    d.links['/disque/a.mkv'] = '/media/usb/a.mkv';
    assert.deepEqual(await d.p.realFile('/disque/a.mkv'), { ok: true, path: '/media/usb/a.mkv' });
  });

  it('une racine relative n’autorise rien, même par son chemin réel', async () => {
    const d = fake(['/films', 'relatif'], { relatif: '/cwd/relatif', '/films/x': '/cwd/relatif/x' });
    assert.deepEqual(await d.p.realFile('/films/x'), REFUSED);
  });
});

describe('realFile sous Windows (disque simulé)', () => {
  const links: Record<string, string> = {
    'S:\\': 'D:\\Films',
    'S:\\Alien.mkv': 'D:\\Films\\Alien.mkv',
    'S:\\jonction\\x.txt': 'C:\\Users\\moi\\x.txt',
    'Z:\\Films': '\\\\NAS\\video\\Films',
    'Z:\\Films\\Alien.mkv': '\\\\nas\\video\\Films\\Alien.mkv',
    'Z:\\Films\\lien.mkv': '\\\\nas\\prive\\x.mkv',
  };
  const p = createAccessPolicy({ roots: () => ['S:\\', 'Z:\\Films'], platform: 'win32', realpath: async (f) => links[f] ?? f });

  it('lecteur `subst` et lecteur réseau : servis ; une jonction ou un lien vers ailleurs : refusé', async () => {
    assert.deepEqual(await p.realFile('S:\\Alien.mkv'), { ok: true, path: 'D:\\Films\\Alien.mkv' });
    assert.deepEqual(await p.realFile('S:\\jonction\\x.txt'), REFUSED);
    assert.deepEqual(await p.realFile('Z:\\Films\\Alien.mkv'), { ok: true, path: '\\\\nas\\video\\Films\\Alien.mkv' });
    assert.deepEqual(await p.realFile('Z:\\Films\\lien.mkv'), REFUSED);
  });

  it('realpath natif : un fichier ordinaire se lit', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-natif-'));
    try {
      fs.writeFileSync(path.join(dir, 'a.txt'), 'a');
      const native = createAccessPolicy({ roots: () => [dir] });
      assert.deepEqual(await native.realFile(path.join(dir, 'a.txt')), { ok: true, path: await fsp.realpath(path.join(dir, 'a.txt')) });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
