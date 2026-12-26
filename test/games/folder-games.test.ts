// Jeux rangés en dossier (P7-10) : recherche des fichiers repères, parcours d'une source (`ctx.files.walk` avec
// `folderMarkers`) sur une arborescence d'essai, pont des sources, liste des jeux d'une console, lancement par le
// dossier ou par le fichier repère, suppression et téléchargement d'un marque-page.
import '../i18n/french-default.ts';
import { after, afterEach, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FileEntry, FilePath, WalkOptions } from '@mire/plugin-sdk';
import { setPluginSystems, type Emulator } from '@mire/shared';
import { createCatalog } from '../../src/main/catalog/index.ts';
import { romKey } from '../../src/main/catalog/keys.ts';
import { createConfigService } from '../../src/main/config/index.ts';
import { identifyGameFile } from '../../src/main/games/bookmarks.ts';
import { deleteGame } from '../../src/main/games/delete.ts';
import { folderMarkerIn, folderMarkersOf } from '../../src/main/games/folder-games.ts';
import { launchRom } from '../../src/main/games/roms/launch.ts';
import { pluginRoms } from '../../src/main/games/roms/list.ts';
import { romLocations } from '../../src/main/games/roms/locations.ts';
import { checkElements, keepReal } from '../../src/main/plugins/bridges.ts';
import { createContextHandler } from '../../src/main/plugins/context.ts';
import { createPluginStorage } from '../../src/main/plugins/plugin-storage.ts';
import { readPluginSystems } from '../../src/main/plugins/systems.ts';
import { createAccessPolicy } from '../../src/main/security/access-policy.ts';

type Any = any;

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mire-jeux-dossier-')));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const at = (...parts: string[]) => path.join(root, ...parts);
function touch(rel: string) {
  fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
  fs.writeFileSync(at(rel), 'x');
  return at(rel);
}

const PS3 = 'Sony - PlayStation 3';
const MARKERS = ['PS3_GAME/USRDIR/EBOOT.BIN', 'eboot.bin', '.scummvm'];
const system = (folderGame: unknown, extensions: string[] = ['.iso']) =>
  readPluginSystems([
    { pluginId: 'org.essai', kind: 'systems', id: 'ps3', declaration: { id: 'ps3' }, data: { libretro: PS3, name: 'PS3', extensions, folderGame } },
  ]);
const setSystem = (launch: 'folder' | 'file') => setPluginSystems(system({ markers: MARKERS, launch }));
afterEach(() => setPluginSystems([]));

const emu = (id: string, extra: Partial<Emulator> = {}) =>
  ({
    id,
    name: id,
    path: `/emu/${id}`,
    args: ['--no-gui', '{rom}'],
    sources: [],
    romsDir: at('jeux'),
    extensions: ['.iso'],
    system: PS3,
    ...extra,
  }) as Emulator;

before(() => {
  touch('jeux/Demon Souls/PS3_GAME/USRDIR/EBOOT.BIN');
  touch('jeux/Demon Souls/PS3_GAME/ICON0.PNG');
  touch('jeux/Demon Souls/disc.iso');
  touch('jeux/Dr. Mario v1.2/EBOOT.bin');
  touch('jeux/Dr. Mario v1.2/data/niveau.iso');
  touch('jeux/Aventure/Monkey/monkey.SCUMMVM');
  touch('jeux/Aventure/Monkey/monkey.000');
  touch('jeux/Seul.iso');
  // Un repère à la racine de la console ne fait pas d'elle un jeu.
  touch('jeux/eboot.bin');
  // Ni un dossier sans le fichier au bout du chemin.
  touch('jeux/Vide/PS3_GAME/autre.iso');
});

/** Parcours tel qu'un plugin le demande, par le contexte réel des plugins. */
async function walk(options: WalkOptions): Promise<FileEntry[]> {
  const forPlugin = createContextHandler({
    pickFolder: async () => null,
    folders: { list: () => [at('jeux')], add: () => {} },
    origins: { list: () => [] },
    storage: () => createPluginStorage(at('.aucun'), 0),
  });
  const manifest = { id: 'org.essai', permissions: { folders: true } } as Any;
  const found = await forPlugin({ id: manifest.id, manifest }).handle('files.walk', [at('jeux'), options], new AbortController().signal);
  return found as FileEntry[];
}

const summary = (list: Array<FilePath>) =>
  list.map((f) => `${f.folder ? 'dossier ' : ''}${path.relative(at('jeux'), f.path).split(path.sep).join('/')}`).sort();

describe('parcours d’un dossier de console', () => {
  it('un dossier qui a un repère est rendu à la place de son contenu, extensions ou non', async () => {
    const expected = ['Seul.iso', 'Vide/PS3_GAME/autre.iso', 'dossier Aventure/Monkey', 'dossier Demon Souls', 'dossier Dr. Mario v1.2'];
    const found = await walk({ extensions: ['iso'], folderMarkers: MARKERS });
    assert.deepEqual(summary(found), expected);
    const game = found.find((f) => f.folder)!;
    assert.equal(game.size, 0);
    assert.ok(game.modified > 0);
    assert.deepEqual(summary(await walk({ extensions: ['iso'], folderMarkers: MARKERS, details: false })), expected);
  });

  it('sans repère (ou repères mal formés), les fichiers sont listés comme avant', async () => {
    const all = ['Demon Souls/disc.iso', 'Dr. Mario v1.2/data/niveau.iso', 'Seul.iso', 'Vide/PS3_GAME/autre.iso'];
    assert.deepEqual(summary(await walk({ extensions: ['iso'] })), all);
    assert.deepEqual(summary(await walk({ extensions: ['iso'], folderMarkers: ['../eboot.bin', 'a//b', 3 as Any] })), all);
  });

  it('au-delà de la profondeur demandée, rien n’est cherché ; les fichiers cachés ne sont pas des repères', async () => {
    assert.deepEqual(summary(await walk({ extensions: ['iso'], folderMarkers: MARKERS, depth: 1 })), [
      'Seul.iso',
      'dossier Demon Souls',
      'dossier Dr. Mario v1.2',
    ]);
    touch('cache/Jeu/.scummvm');
    assert.equal(await folderMarkerIn(at('cache', 'Jeu'), ['.scummvm']), null);
  });

  it('un lien symbolique n’est pas un repère', async (t) => {
    fs.mkdirSync(at('liens', 'Jeu'), { recursive: true });
    try {
      fs.symlinkSync(touch('ailleurs/PS3_GAME/USRDIR/EBOOT.BIN'), at('liens', 'Jeu', 'eboot.bin'));
      fs.symlinkSync(at('ailleurs', 'PS3_GAME'), at('liens', 'Jeu', 'PS3_GAME'), 'dir');
    } catch {
      t.skip('liens symboliques impossibles ici');
      return;
    }
    assert.equal(await folderMarkerIn(at('liens', 'Jeu'), MARKERS), null);
  });

  it('repères d’un plugin : bornés et vérifiés', () => {
    assert.deepEqual(folderMarkersOf(['eboot.bin', '.scummvm', '', '/etc/passwd', 'a/../b', 'a/b/c/d/e', '*.exe']), ['eboot.bin', '.scummvm']);
    assert.equal(folderMarkersOf(Array.from({ length: 20 }, (_, i) => `f${i}`)).length, 8);
    assert.deepEqual(folderMarkersOf('eboot.bin'), []);
  });
});

describe('du dossier à la liste des jeux et au lancement', () => {
  it('les emplacements d’une console portent les repères de sa console', () => {
    setSystem('folder');
    assert.deepEqual(romLocations([emu('rpcs3')])[0].location.console?.folderMarkers, MARKERS);
    setPluginSystems([]);
    assert.equal(romLocations([emu('rpcs3')])[0].location.console?.folderMarkers, undefined);
  });

  it('le pont garde le jeu en dossier et sa clé ; il est nommé d’après le dossier entier', async () => {
    const dir = at('jeux', 'Dr. Mario v1.2');
    const raw = [
      { key: romKey('rpcs3', dir), name: 'Dr. Mario v1.2', open: { kind: 'game', console: 'rpcs3', path: dir, folder: true }, tags: ['game'], infos: {} },
    ];
    const written = checkElements('org.essai', 'code', [at('jeux')], raw, process.platform, { consoles: new Set(['rpcs3']) });
    const real = await keepReal(written.elements, 'code', [at('jeux')]);
    assert.equal(written.dropped + real.dropped, 0);
    assert.deepEqual(real.elements[0].open, { kind: 'game', console: 'rpcs3', path: dir, folder: true });
    assert.equal(real.elements[0].key, romKey('rpcs3', dir));

    const catalog = createCatalog({ dir: at('catalogue') });
    const key = romLocations([emu('rpcs3')])[0].key;
    const source = { plugin: 'org.essai', instance: key };
    const { roms, errors } = await pluginRoms(
      { rescan: async () => void catalog.setSource(source, real.elements), claimed: () => true, catalog },
      emu('rpcs3'),
      [at('jeux')],
    );
    assert.deepEqual(errors, []);
    assert.deepEqual(
      roms.map((r) => [r.name, r.displayName, r.path]),
      [['Dr. Mario v1.2', 'Dr. Mario v1.2', dir]],
    );
  });

  function deps(emulators: Emulator[]) {
    const config = createConfigService({ file: at(`config-${Math.random().toString(36).slice(2)}.json`) });
    config.replace({ emulators });
    const launched: string[][] = [];
    const launcher = { launchProcess: async (_exe: string, args: string[]) => (launched.push(args), { ok: true }) };
    const access = createAccessPolicy({ roots: () => [at('jeux')], files: () => [] });
    return { launched, deps: { config, access, launcher } as Any };
  }

  it('lancement : le dossier, ou le fichier repère que la console ou l’émulateur demande', async () => {
    const dir = at('jeux', 'Demon Souls');
    const eboot = path.join(dir, 'PS3_GAME', 'USRDIR', 'EBOOT.BIN');
    const emulators = [emu('rpcs3'), emu('par-dossier', { folderLaunch: 'folder' }), emu('par-fichier', { folderLaunch: 'file' })];
    const cases = [
      ['folder', 'rpcs3', dir],
      ['file', 'rpcs3', eboot],
      ['file', 'par-dossier', dir],
      ['folder', 'par-fichier', eboot],
    ] as const;
    for (const [launch, runner, expected] of cases) {
      setSystem(launch);
      const d = deps(emulators);
      assert.deepEqual(await launchRom(d.deps, 'rpcs3', dir, runner), { ok: true });
      assert.deepEqual(d.launched, [['--no-gui', expected]], `${launch} ${runner}`);
    }
    // Un fichier se lance tel quel, et un dossier sans console connue aussi.
    setSystem('file');
    const d = deps(emulators);
    await launchRom(d.deps, 'rpcs3', at('jeux', 'Seul.iso'));
    setPluginSystems([]);
    await launchRom(d.deps, 'rpcs3', dir);
    assert.deepEqual(d.launched, [
      ['--no-gui', at('jeux', 'Seul.iso')],
      ['--no-gui', dir],
    ]);
  });

  it('fichier repère demandé et disparu : message, rien n’est lancé', async () => {
    setSystem('file');
    fs.mkdirSync(at('jeux', 'Parti'), { recursive: true });
    const d = deps([emu('rpcs3')]);
    assert.deepEqual(await launchRom(d.deps, 'rpcs3', at('jeux', 'Parti')), {
      ok: false,
      error: 'Le fichier principal de ce jeu est introuvable dans son dossier.',
    });
    assert.deepEqual(d.launched, []);
  });

  it('un jeu en dossier ne se supprime pas depuis Mire : le dossier reste entier', async () => {
    setSystem('file');
    const d = deps([emu('rpcs3')]);
    const r = await deleteGame(d.deps, { kind: 'rom', consoleId: 'rpcs3', path: at('jeux', 'Demon Souls') });
    assert.equal(r.ok, false);
    assert.ok(fs.existsSync(at('jeux', 'Demon Souls', 'PS3_GAME', 'USRDIR', 'EBOOT.BIN')));
  });

  it('marque-page téléchargé : le dossier obtenu est le jeu', async () => {
    setSystem('file');
    const dir = at('jeux', 'Demon Souls');
    assert.equal(await identifyGameFile({ file: `${dir}.zip` } as Any, emu('rpcs3')), dir);
  });
});
