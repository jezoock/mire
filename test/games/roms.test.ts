// Jeux de console (P1-20) : liste (erreurs), lancement avec un faux lanceur et un faux gestionnaire de
// téléchargements (aucun programme réel n'est lancé, aucun accès hors de la machine) ; copie locale d'un jeu en ligne
// limitée aux sources en ligne de la console (P5-14b). Les jeux des dossiers et des sources en ligne sont lus par le
// plugin inclus `mire.games.roms` (ses tests, dans `plugins/mire.games.roms/test/` ; branché au cœur dans
// `rom-locations.test.ts`).
import '../i18n/french-default.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConfigService } from '../../src/main/config/index.ts';
import { listRoms } from '../../src/main/games/roms/list.ts';
import { downloadGame } from '../../src/main/games/roms/download.ts';
import { launchRom } from '../../src/main/games/roms/launch.ts';
import { createAccessPolicy } from '../../src/main/security/access-policy.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-jeux-roms-'));
const write = (rel: string, text = 'x') => {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

function makeDeps(emulators: unknown[], extra: Record<string, unknown> = {}) {
  const config = createConfigService({ file: path.join(root, `config-${Math.random().toString(36).slice(2)}.json`) });
  config.replace({ emulators });
  return { config, ...extra } as never;
}

test('downloadGame : seulement une adresse sous une source en ligne de cette console ; jeu sur disque : fichiers de la même source', async () => {
  const src = 'http://192.168.1.10:8080/roms/ps1';
  const emu = { id: 'ps1', name: 'PS1', path: 'ps1', romsDir: path.join(root, 'dl'), sources: [src, path.join(root, 'local')], extensions: ['cue', 'bin'] };
  const other = { id: 'snes', name: 'SNES', path: 'snes', romsDir: path.join(root, 'dl2'), sources: ['https://ailleurs.example/snes/'], extensions: ['sfc'] };
  const added: unknown[][] = [];
  const texts: Record<string, string> = {
    [`${src}/Jeu.cue`]: `FILE "Jeu.bin" BINARY\nFILE "../../autre/Piste.bin" BINARY\n`,
    // Un .m3u peut citer un disque par adresse complète : hors de la source, il n'est pas téléchargé.
    [`${src}/Multi.m3u`]: `Multi 1.cue\nhttp://192.168.1.10:8080/roms/ps1-bis/Multi%202.cue\n`,
  };
  const downloads = {
    addUrl: (url: string, opts: unknown) => (added.push([url, opts]), { ok: true }),
    fetchText: async (url: string) => texts[url] ?? '',
  };
  const deps = makeDeps([emu, other], { downloads: () => downloads });
  const refused = [
    'https://pirate.example/roms/ps1/Jeu.sfc', // autre origine
    'https://192.168.1.10:8080/roms/ps1/Jeu.sfc', // autre schéma
    'http://192.168.1.10:8081/roms/ps1/Jeu.sfc', // autre port
    'http://192.168.1.10:8080/roms/ps1-bis/Jeu.sfc', // chemin voisin
    'http://192.168.1.10:8080/roms/Jeu.sfc', // au-dessus
    'http://192.168.1.10:8080/roms/ps1/..%2fJeu.sfc', // séparateur encodé
    'http://moi:secret@192.168.1.10:8080/roms/ps1/Jeu.sfc', // identifiants
    'https://ailleurs.example/snes/Jeu.sfc', // source d'une autre console
    path.join(root, 'local', 'Jeu.cue'), // pas une adresse
    'file:///etc/passwd',
    '',
  ];
  for (const url of refused) {
    const r = (await downloadGame(deps, 'ps1', url)) as { ok: boolean; error?: string };
    assert.equal(r.ok, false, url);
    assert.match(String(r.error), /ne fait pas partie des sources en ligne de PS1|isn’t one of the online sources of PS1/, url);
  }
  assert.deepEqual(added, []);

  const one = await downloadGame(deps, 'ps1', `${src}/Sous/Jeu%20(Europe).bin`);
  assert.equal(one.ok, true);
  assert.deepEqual(added.shift(), [`${src}/Sous/Jeu%20(Europe).bin`, { console: 'ps1' }]);

  const cue = (await downloadGame(deps, 'ps1', `${src}/Jeu.cue`)) as { ok: boolean; count: number; total: number };
  assert.deepEqual([cue.ok, cue.count, cue.total], [true, 2, 2]);
  assert.deepEqual(
    added.splice(0).map((a) => a[0]),
    [`${src}/Jeu.cue`, `${src}/Jeu.bin`],
  );
  const m3u = (await downloadGame(deps, 'ps1', `${src}/Multi.m3u`)) as { ok: boolean; total: number };
  assert.deepEqual(
    added.splice(0).map((a) => a[0]),
    [`${src}/Multi.m3u`, `${src}/Multi%201.cue`],
  );
  assert.equal(m3u.total, 2);
});

test('listRoms : console inconnue, sans dossier, ou dossiers tous inaccessibles', async () => {
  const deps = makeDeps([
    { id: 'vide', name: 'Vide', path: 'x', sources: [] },
    { id: 'absent', name: 'Absent', path: 'x', sources: [path.join(root, 'nulle-part')] },
  ]);
  assert.match(((await listRoms(deps, 'inconnue')) as { error: string }).error, /n’existe plus/);
  assert.match(((await listRoms(deps, 'vide')) as { error: string }).error, /Aucun dossier de jeux indiqué pour Vide/);
  assert.equal((await listRoms(deps, 'absent')).ok, false);
});

function launchDeps(emu: Record<string, unknown>, allowed: string[] = []) {
  const calls: unknown[] = [];
  const notes: unknown[] = [];
  const cacheDir = path.join(root, 'cache');
  const fetchToCache = async (url: string, file: string, opts: { onProgress?: (r: number, t: number) => void } = {}) => {
    calls.push(['fetchToCache', url, file]);
    opts.onProgress?.(5, 10);
    if (url.includes('annule')) return { ok: false, cancelled: true, error: 'Téléchargement annulé.' };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'rom');
    return { ok: true, file };
  };
  const fetchText = async (url: string) => (calls.push(['fetchText', url]), 'FILE "Jeu (Piste 1).bin" BINARY\nFILE "Jeu (Piste 2).bin" BINARY\n');
  const launcher = {
    launchProcess: async (...args: unknown[]) => (calls.push(['launchProcess', ...args]), { ok: true }),
    openTarget: async () => ({ ok: false }),
  };
  const config = createConfigService({ file: path.join(root, `config-${Math.random().toString(36).slice(2)}.json`) });
  config.replace({ emulators: [emu] });
  const deps = {
    config,
    access: createAccessPolicy({ roots: () => allowed }),
    launcher,
    downloads: () => ({ fetchToCache, fetchText }),
    romCacheDir: () => cacheDir,
    toUi: (channel: string, payload: unknown) => notes.push([channel, payload]),
  } as never;
  return { deps, calls, notes, cacheDir };
}

test('launchRom : jeu local autorisé lancé par l’émulateur avec ses arguments ; jeu hors des dossiers refusé', async () => {
  const rom = write('lance/Jeu.sfc');
  const emu = { id: 'snes', name: 'SNES', path: path.join(root, 'emu', 'snes.exe'), args: ['-f', '{rom}'], sources: [path.join(root, 'lance')] };
  const { deps, calls } = launchDeps(emu, [path.join(root, 'lance')]);
  assert.deepEqual(await launchRom(deps, 'snes', rom), { ok: true });
  assert.match((await launchRom(deps, 'snes', write('ailleurs/Jeu.sfc'))).error!, /ne se trouve pas dans les dossiers/);
  assert.match((await launchRom(deps, 'inconnue', rom)).error!, /n’existe plus/);
  assert.deepEqual(calls, [['launchProcess', emu.path, ['-f', rom], { cwd: path.join(root, 'emu'), hideWhileRunning: true }]]);
});

test('launchRom : jeu en ligne copié dans le cache par le gestionnaire de téléchargements, une seule fois', async () => {
  const emu = { id: 'snes', name: 'Super NES', path: 'snes', sources: ['https://roms.test/snes'] };
  const { deps, calls, notes, cacheDir } = launchDeps(emu);
  const url = 'https://roms.test/snes/Jeu%20(Europe).sfc';
  const target = path.join(cacheDir, 'super-nes', 'Jeu (Europe).sfc');
  assert.deepEqual(await launchRom(deps, 'snes', url), { ok: true });
  assert.deepEqual(calls, [
    ['fetchToCache', url, target],
    ['launchProcess', 'snes', [target], { cwd: undefined, hideWhileRunning: true }],
  ]);
  assert.deepEqual(notes, [
    ['rom-progress', { name: 'Jeu (Europe).sfc', phase: 'download' }],
    ['rom-progress', { name: 'Jeu (Europe).sfc', phase: 'download', received: 5, total: 10 }],
    ['rom-progress', { name: 'Jeu (Europe).sfc', phase: 'done' }],
  ]);
  // Déjà dans le cache : lancé sans retéléchargement.
  calls.length = 0;
  assert.deepEqual(await launchRom(deps, 'snes', url), { ok: true });
  assert.deepEqual(
    calls.map((c) => (c as unknown[])[0]),
    ['launchProcess'],
  );
  // Une adresse qui ne vient pas d'une source de la console est refusée.
  assert.match((await launchRom(deps, 'snes', 'https://ailleurs.test/snes/Jeu.sfc')).error!, /ne provient pas/);
  assert.match((await launchRom(deps, 'snes', 'https://roms.test/snesxx/Jeu.sfc')).error!, /ne provient pas/);
});

test('launchRom : jeu sur disque en ligne (index et pistes) ; annulation dans le Centre', async () => {
  const emu = { id: 'ps1', name: 'PS1', path: 'ps1', sources: ['https://roms.test/ps1/'] };
  const { deps, calls, cacheDir } = launchDeps(emu);
  write(path.join('cache', 'ps1', 'Jeu', 'Jeu (Piste 1).bin'));
  const r = await launchRom(deps, 'ps1', 'https://roms.test/ps1/Jeu.cue');
  assert.deepEqual(r, { ok: true });
  const folder = path.join(cacheDir, 'ps1', 'Jeu');
  assert.deepEqual(
    calls.filter((c) => (c as unknown[])[0] !== 'fetchText'),
    [
      ['fetchToCache', 'https://roms.test/ps1/Jeu.cue', path.join(folder, 'Jeu.cue')],
      ['fetchToCache', 'https://roms.test/ps1/Jeu%20(Piste%202).bin', path.join(folder, 'Jeu (Piste 2).bin')],
      ['launchProcess', 'ps1', [path.join(folder, 'Jeu.cue')], { cwd: undefined, hideWhileRunning: true }],
    ],
  );
  const cancelled = await launchRom(deps, 'ps1', 'https://roms.test/ps1/annule.sfc');
  assert.deepEqual(cancelled, { ok: false, error: 'Téléchargement annulé.' });
});
