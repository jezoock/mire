// Consoles créées et mises à jour par la boutique (identifiant `store` = `<émulateur>:<système>`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readEmulatorData } from '../../src/main/store/catalog/read.ts';
import { consoleEntry, mergeConsoles, removeConsoles } from '../../src/main/store/consoles.ts';
import { pluginEmulators } from './emulator-fixtures.ts';

const duck = pluginEmulators().find((e) => e.id === 'duckstation')!;
const ps1 = duck.systems[0];

test('consoles : fiche d’une console de la boutique', () => {
  assert.deepEqual(consoleEntry(duck, ps1, '/emu/duck', ['-batch', '{rom}'], '/roms'), {
    name: 'PlayStation',
    path: '/emu/duck',
    args: ['-batch', '{rom}'],
    romsDir: path.join('/roms', 'PlayStation'),
    extensions: ps1.ext,
    system: 'Sony - PlayStation',
    store: 'duckstation:ps1',
  });
});

test('consoles : ajout, puis mise à jour qui garde le dossier de jeux et les réglages', () => {
  const other = { id: 'x', name: 'Autre', path: '/autre' };
  const first = mergeConsoles([other], [consoleEntry(duck, ps1, '/v1', [], '/roms')]);
  assert.equal(first.length, 2);
  const edited = [other, { ...first[1], id: 'ps1-id', romsDir: '/mes/jeux', banner: 'b.png' }];
  const second = mergeConsoles(edited, [consoleEntry(duck, ps1, '/v2', [], '/roms')]);
  assert.equal(second.length, 2);
  assert.equal(second[0], other);
  assert.deepEqual(second[1], { ...edited[1], path: '/v2', romsDir: '/mes/jeux' });
});

test('consoles : désinstallation de l’émulateur seulement', () => {
  const list = [{ store: 'duckstation:ps1' }, { store: 'retroarch:nes' }, { name: 'à la main' }];
  assert.deepEqual(removeConsoles(list, 'duckstation'), [{ store: 'retroarch:nes' }, { name: 'à la main' }]);
});

test('consoles : jeu en dossier, ce que l’émulateur reçoit suit ses données (P7-10)', () => {
  const read = (folderLaunch?: unknown) =>
    readEmulatorData(
      { id: 'essai', name: 'Essai', texts: { desc: 'd', bios: 'b' } },
      {
        kind: 'emulator',
        site: 'https://exemple.org',
        source: { github: 'a/b', files: { linux: 'essai.AppImage' } },
        program: { linux: 'essai.AppImage' },
        args: ['--path={rom}'],
        consoles: [{ id: 'ps1', libretro: 'Sony - PlayStation', folder: 'PS1', extensions: ['.chd'], folderLaunch }],
      },
    );
  const emu = read('folder')!;
  assert.equal(emu.systems[0].folderLaunch, 'folder');
  assert.equal(read()!.systems[0].folderLaunch, undefined);
  // Valeur inconnue : la console est ignorée, et avec elle un émulateur qui n'en a pas d'autre.
  assert.equal(read('exe'), null);
  const [entry] = mergeConsoles([], [consoleEntry(emu, emu.systems[0], '/v1', [], '/roms')]);
  assert.equal(entry.folderLaunch, 'folder');
  // Retiré des données de l'émulateur : la console ne le garde pas.
  const [updated] = mergeConsoles([entry], [consoleEntry(emu, read()!.systems[0], '/v2', [], '/roms')]);
  assert.equal('folderLaunch' in updated, false);
});
