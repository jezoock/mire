// Consoles ajoutées par les plugins (P6-25a) : format du SDK (validation stricte, rappels de BIOS seulement), lecture
// par le cœur (console du cœur jamais remplacée, doublon entre plugins, extension déjà prise), référentiel ouvert
// (`systemById`, `guessSystem`, `gameSystems`), émulateur qui n'utilise qu'une console de plugin, plugin désactivé,
// tag automatique « Consoles » et dossier d'un plugin validé par le SDK.
import { afterEach, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { allSystems, guessSystem, pluginSystems, setPluginSystems, systemById, SYSTEMS } from '@mire/shared';
import { readSystemData } from '../../packages/plugin-sdk/src/systems.ts';
import { validatePluginDir } from '../../packages/plugin-sdk/src/validate-dir.ts';
import { biosReminders, readPluginSystems } from '../../src/main/plugins/systems.ts';
import type { ContributionEntry } from '../../src/main/plugins/registry.ts';
import { createPluginTaggers } from '../../src/main/plugins/taggers.ts';
import { readEmulatorData } from '../../src/main/store/catalog/read.ts';
import { createPluginService } from '../../src/main/plugins/service.ts';
import { createPluginState } from '../../src/main/plugins/state.ts';
import { createJournal } from '../../src/main/plugins/journal.ts';
import { createRegistry } from '../../src/main/catalog/tags/registry.ts';
import { gamesHandlers } from '../../src/main/ipc/handlers/games.ts';
import createTagger, { compute as computeConsole, readSystems } from '../../plugins/mire.tags.consoles/src/tagger.mjs';

type Any = any;

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-consoles-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));
afterEach(() => setPluginSystems([]));

const WS = { libretro: 'Bandai - WonderSwan', name: 'WonderSwan', extensions: ['.ws'], aliases: ['wonderswan'], bios: ['ws-bios.bin'] };
const entry = (data: unknown, pluginId = 'org.essai.consoles', id = 'ws'): ContributionEntry => ({
  pluginId,
  kind: 'systems',
  id,
  declaration: { id, file: `${id}.json` },
  data,
});

describe('format d’une console (SDK)', () => {
  it('lit une console complète, et une console réduite à son identifiant et son nom', () => {
    assert.deepEqual(readSystemData(WS), { system: WS, issues: [] });
    assert.deepEqual(readSystemData({ libretro: 'DOS', name: 'DOS' }).system, { libretro: 'DOS', name: 'DOS', extensions: [], aliases: [], bios: [] });
  });

  it('validation stricte : un champ inconnu ou invalide refuse la console entière', () => {
    const bad = (d: unknown) => readSystemData(d).system;
    assert.equal(bad(null), null);
    assert.equal(bad([]), null);
    // D-21 : jamais de fichier ni d'adresse de téléchargement.
    assert.equal(bad({ ...WS, biosUrl: 'https://exemple.org/bios.bin' }), null);
    assert.equal(bad({ ...WS, file: 'bios.bin' }), null);
    assert.equal(bad({ ...WS, bios: ['../bios.bin'] }), null);
    assert.equal(bad({ ...WS, bios: ['https://exemple.org/bios.bin'] }), null);
    assert.equal(bad({ ...WS, bios: 'bios.bin' }), null);
    assert.equal(bad({ ...WS, libretro: 'Bandai/WonderSwan' }), null);
    assert.equal(bad({ ...WS, libretro: ' WonderSwan' }), null);
    assert.equal(bad({ ...WS, libretro: 'x'.repeat(65) }), null);
    assert.equal(bad({ ...WS, name: '' }), null);
    assert.equal(bad({ ...WS, name: '<b>WS</b>' }), null);
    assert.equal(bad({ ...WS, extensions: ['ws'] }), null);
    assert.equal(bad({ ...WS, extensions: ['.WS'] }), null);
    assert.equal(bad({ ...WS, extensions: ['.ws', '.ws'] }), null);
    // Les mots sont des mots, jamais une expression régulière.
    assert.equal(bad({ ...WS, aliases: ['wonder(swan)?'] }), null);
    assert.equal(bad({ ...WS, aliases: Array.from({ length: 9 }, (_, i) => `mot${i}`) }), null);
    const { issues } = readSystemData({ ...WS, inconnu: 1, name: 3 });
    assert.deepEqual(issues.map((i) => [i.code, i.path]).sort(), [
      ['invalid-system', 'name'],
      ['unknown-field', 'inconnu'],
    ]);
  });
});

describe('jeux rangés en dossier (folderGame, P7-10)', () => {
  const folderGame = (v: unknown) => readSystemData({ ...WS, folderGame: v }).system?.folderGame;

  it('repères : noms, extensions et chemins ; l’émulateur reçoit le dossier sauf demande du fichier', () => {
    assert.deepEqual(folderGame({ markers: ['PS3_GAME/USRDIR/EBOOT.BIN', '.scummvm'] }), {
      markers: ['PS3_GAME/USRDIR/EBOOT.BIN', '.scummvm'],
      launch: 'folder',
    });
    assert.equal(folderGame({ markers: ['eboot.bin'], launch: 'file' })?.launch, 'file');
    const [ws] = readPluginSystems([entry({ ...WS, folderGame: { markers: ['eboot.bin'] } })]);
    assert.deepEqual(ws.folderGame, { markers: ['eboot.bin'], launch: 'folder' });
    assert.equal(readPluginSystems([entry(WS)])[0].folderGame, undefined);
  });

  it('une déclaration mal formée refuse la console entière', () => {
    for (const bad of [
      'eboot.bin',
      {},
      { markers: [] },
      { markers: 'eboot.bin' },
      { markers: Array.from({ length: 9 }, (_, i) => `f${i}`) },
      { markers: ['*.exe'] },
      { markers: ['../eboot.bin'] },
      { markers: ['/eboot.bin'] },
      { markers: ['a/b/c/d/e'] },
      { markers: ['eboot.bin', 'EBOOT.BIN'] },
      { markers: ['eboot.bin'], launch: 'exe' },
      { markers: ['eboot.bin'], profondeur: 3 },
    ]) {
      assert.equal(readSystemData({ ...WS, folderGame: bad }).system, null, JSON.stringify(bad));
    }
  });
});

describe('consoles des plugins lues par le cœur', () => {
  it('une console d’un plugin est lue, avec ses mots, ses extensions et ses rappels de BIOS', () => {
    const [ws] = readPluginSystems([entry(WS)]);
    assert.equal(ws.id, 'Bandai - WonderSwan');
    assert.equal(ws.name, 'WonderSwan');
    assert.deepEqual(ws.extensions, ['.ws']);
    assert.deepEqual([ws.plugin, ws.contribution, ws.bios], ['org.essai.consoles', 'ws', ['ws-bios.bin']]);
    assert.ok(ws.aliases[0].pattern.test('Mon émulateur WonderSwan'));
    assert.ok(!ws.aliases[0].pattern.test('wonderswanx'));
  });

  it('refuse une console invalide ou qui remplacerait une console du cœur (sans distinction de casse)', () => {
    const logs: string[] = [];
    const log = (id: string, m: string) => logs.push(`${id} ${m}`);
    const list = readPluginSystems(
      [
        entry({ ...WS, en: 'trop' }, 'org.a', 'invalide'),
        entry({ libretro: 'Sony - PlayStation', name: 'Ma PlayStation', extensions: ['.psx'] }, 'org.a', 'ps1'),
        entry({ libretro: 'sony - playstation', name: 'PS' }, 'org.a', 'ps1b'),
      ],
      { log },
    );
    assert.deepEqual(list, []);
    assert.equal(logs.length, 3);
    assert.match(logs[0], /systems\/invalide refusée/);
    assert.match(logs[1], /console de Mire/);
    // La console du cœur est intacte.
    setPluginSystems(list);
    assert.equal(systemById('Sony - PlayStation')?.name, 'PlayStation');
  });

  it('doublon entre plugins : inclus et officiels d’abord, puis par identifiant de plugin ; une extension prise est retirée', () => {
    const logs: string[] = [];
    const entries = [
      entry({ ...WS, name: 'WS de Zed' }, 'org.zed', 'ws'),
      entry({ ...WS, name: 'WS d’Abel' }, 'org.abel', 'ws'),
      entry({ ...WS, name: 'WS officielle' }, 'org.officiel', 'ws'),
      entry({ libretro: 'Bandai - WonderSwan Color', name: 'WonderSwan Color', extensions: ['.ws', '.wsc', '.gb'] }, 'org.abel', 'wsc'),
    ];
    // Sans plugin de confiance : l'ordre des identifiants de plugin, quel que soit l'ordre d'activation.
    const plain = readPluginSystems(entries);
    assert.deepEqual(
      plain.map((s) => [s.id, s.name, s.extensions]),
      [
        ['Bandai - WonderSwan', 'WS d’Abel', ['.ws']],
        ['Bandai - WonderSwan Color', 'WonderSwan Color', ['.wsc']],
      ],
    );
    const trusted = readPluginSystems(entries, { trusted: (id) => id === 'org.officiel', log: (id, m) => logs.push(`${id} ${m}`) });
    assert.equal(trusted[0].name, 'WS officielle');
    assert.equal(logs.filter((l) => /déjà ajoutée par org\.officiel/.test(l)).length, 2);
    assert.ok(logs.some((l) => /extensions déjà prises.*\.ws, \.gb/.test(l)));
  });

  it('référentiel ouvert : après celles du cœur, reconnues par leur identifiant, leurs mots et leurs extensions ; retirées sans casser les jeux', () => {
    setPluginSystems(readPluginSystems([entry(WS)]));
    assert.deepEqual(
      allSystems().map((s) => s.id),
      [...SYSTEMS.map((s) => s.id), 'Bandai - WonderSwan'],
    );
    assert.equal(systemById('Bandai - WonderSwan')?.name, 'WonderSwan');
    // Reconnaissance d'une console (et donc de ses jeux) par l'extension d'une console de plugin, ou par un mot.
    assert.equal(guessSystem({ name: 'Mes jeux', path: '/emu/mednafen', extensions: ['.ws'] }), 'Bandai - WonderSwan');
    assert.equal(guessSystem({ name: 'WonderSwan', path: '' }), 'Bandai - WonderSwan');
    // Les expressions du cœur passent avant les mots d'un plugin.
    setPluginSystems(readPluginSystems([entry({ libretro: 'Essai - Console', name: 'Essai', aliases: ['snes'] })]));
    assert.equal(guessSystem({ name: 'snes', path: '' }), 'Nintendo - Super Nintendo Entertainment System');
    // Plugin retiré : la console sort du référentiel ; un jeu qui la porte la garde comme une console inconnue.
    setPluginSystems([]);
    assert.equal(systemById('Bandai - WonderSwan'), undefined);
    assert.equal(guessSystem({ name: 'Mes jeux', path: '', extensions: ['.ws'] }), '');
    assert.equal(guessSystem({ system: 'Bandai - WonderSwan', name: 'Mes jeux' }), 'Bandai - WonderSwan');
    assert.deepEqual(pluginSystems(), []);
  });

  it('sans plugin qui ajoute une console, le référentiel est celui du cœur', () => {
    assert.deepEqual(allSystems(), SYSTEMS);
    assert.deepEqual(readPluginSystems([]), []);
  });

  it('rappels de BIOS : noms attendus et texte du plugin, seulement pour les consoles de plugins', () => {
    setPluginSystems(readPluginSystems([entry(WS)]));
    const texts: Record<string, string> = { 'pluginTexts.org_essai_consoles.systems.ws.bios': 'À tirer de votre propre console.' };
    assert.deepEqual(
      biosReminders(['Bandai - WonderSwan', 'Sony - PlayStation'], (k) => texts[k] ?? k),
      {
        expected: ['ws-bios.bin'],
        hints: ['À tirer de votre propre console.'],
      },
    );
    assert.deepEqual(
      biosReminders(['Sony - PlayStation'], (k) => k),
      { expected: [], hints: [] },
    );
  });
});

// Émulateur qui ne gère qu'une console de plugin.
const MESEN = {
  kind: 'emulator',
  site: 'https://www.mesen.ca',
  source: { github: 'SourMesen/Mesen2', files: { windows: 'Mesen_*_Windows.zip', linux: 'Mesen_*_Linux.AppImage' } },
  program: { windows: 'Mesen.exe', linux: 'Mesen*.AppImage' },
  args: ['{rom}'],
  consoles: [{ id: 'ws', libretro: 'Bandai - WonderSwan', folder: 'WonderSwan', extensions: ['.ws'] }],
};

describe('émulateur qui n’utilise qu’une console de plugin', () => {
  const identity = { id: 'mesen', name: 'Mesen', texts: { desc: 'd', bios: 'b' } };

  it('ignoré tant que la console est inconnue, lu dès qu’un plugin l’ajoute', () => {
    assert.equal(readEmulatorData(identity, MESEN), null);
    setPluginSystems(readPluginSystems([entry(WS)]));
    const emu = readEmulatorData(identity, MESEN)!;
    assert.deepEqual(
      emu.systems.map((s) => [s.id, s.name, s.libretro, s.ext]),
      [['ws', 'WonderSwan', 'Bandai - WonderSwan', ['.ws']]],
    );
  });
});

function writeTree(dir: string, files: Record<string, unknown>) {
  for (const [rel, c] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), typeof c === 'string' ? c : JSON.stringify(c));
  }
}

/** Plugin de données : une console (et, au choix, un émulateur qui l'utilise). */
function consolePlugin(dir: string, id: string, withEmulator: boolean) {
  const catalog = (code: string) => ({
    meta: { code, name: code, app: '1.0.0' },
    messages: { plugin: { name: 'Essai' }, apps: { mesen: { name: 'Mesen', description: 'Émulateur', bios: '' } }, systems: { ws: { bios: 'Rappel' } } },
  });
  writeTree(dir, {
    'mire-plugin.json': {
      id,
      version: '1.0.0',
      engines: { mire: '^1.0.0' },
      level: 'data',
      contributes: { systems: [{ id: 'ws', file: 'systems/ws.json' }], ...(withEmulator ? { apps: [{ id: 'mesen', file: 'mesen.json' }] } : {}) },
      i18n: 'i18n/',
    },
    'systems/ws.json': WS,
    'mesen.json': MESEN,
    'i18n/en.json': catalog('en'),
    'i18n/fr.json': catalog('fr'),
  });
}

function pluginService(name: string) {
  const bundled = path.join(root, name, 'resources', 'plugins');
  const installed = path.join(root, name, 'userData', 'plugins');
  fs.mkdirSync(bundled, { recursive: true });
  fs.mkdirSync(installed, { recursive: true });
  const s = createPluginService({
    roots: { bundled, installed },
    appVersion: '1.0.0',
    languages: ['fr', 'en'],
    state: createPluginState(path.join(installed, 'state.json')),
    journal: createJournal({ dir: path.join(installed, 'logs') }),
    tagRegistry: createRegistry((k) => k),
    setTexts: () => {},
    translate: (k) => k,
    locale: () => 'fr',
    runners: () => ({
      isolated: () => Promise.reject(new Error('aucun code ici')),
      inProcess: () => Promise.reject(new Error('aucun code ici')),
      base: () => '',
      shutdown: () => {},
    }),
    onTaggersChange: () => {},
    refresh: () => {},
    watchdog: { interval: 0, timeout: 0 },
  });
  return { s, bundled, installed };
}

/** Méthode `gameSystems` de l'IPC, telle que l'interface l'appelle. */
const gameSystemsHandler = (): (() => Any[]) => gamesHandlers({ games: {} } as Any).gameSystems as Any;

describe('consoles dans le service des plugins', () => {
  it('plugin activé : sa console et son émulateur arrivent ; désactivé : ils partent, le reste ne bouge pas', async () => {
    const { s, bundled } = pluginService('service');
    consolePlugin(path.join(bundled, 'org.essai.consoles'), 'org.essai.consoles', true);
    await s.start();
    assert.deepEqual(
      pluginSystems().map((x) => [x.id, x.plugin]),
      [['Bandai - WonderSwan', 'org.essai.consoles']],
    );
    assert.deepEqual(
      s.emulators().map((e) => [e.id, e.systems.map((x) => x.libretro)]),
      [['mesen', ['Bandai - WonderSwan']]],
    );
    const systems = gameSystemsHandler()();
    assert.deepEqual(systems.at(-1), { id: 'Bandai - WonderSwan', name: 'WonderSwan', plugin: 'org.essai.consoles' });
    assert.equal(systems.length, SYSTEMS.length + 1);

    await s.setEnabled('org.essai.consoles', false);
    assert.deepEqual(pluginSystems(), []);
    assert.deepEqual(s.emulators(), []);
    assert.deepEqual(
      gameSystemsHandler()(),
      SYSTEMS.map(({ id, name }) => ({ id, name })),
    );
    await s.stop();
  });

  it('console d’un plugin installé hors du dépôt officiel : gardée (des données), mais après celle d’un plugin inclus', async () => {
    const { s, bundled, installed } = pluginService('origines');
    consolePlugin(path.join(installed, 'aaa.essai', '1.0.0'), 'aaa.essai', false);
    consolePlugin(path.join(bundled, 'zzz.inclus'), 'zzz.inclus', false);
    await s.start();
    await s.setEnabled('aaa.essai', true);
    assert.deepEqual(
      pluginSystems().map((x) => x.plugin),
      ['zzz.inclus'],
    );
    await s.setEnabled('zzz.inclus', false);
    assert.deepEqual(
      pluginSystems().map((x) => x.plugin),
      ['aaa.essai'],
    );
    await s.stop();
  });
});

describe('tag automatique « Consoles » et consoles des plugins', () => {
  const game = (p: string) => ({
    key: 'rom:x',
    source: { plugin: 'roms', instance: 'x' },
    name: 'x',
    open: { kind: 'game', path: p },
    tags: ['game'],
    infos: {},
    images: {},
    added: 0,
  });

  it('reconnaît une ROM par l’extension d’une console de plugin reçue par l’événement `systems`', () => {
    let listener: ((p: unknown) => void) | null = null;
    const ctx = { events: { on: (name: string, l: (p: unknown) => void) => (name === 'systems' ? (listener = l) : null) } };
    const tagger = createTagger(ctx);
    assert.equal(tagger.compute(game('/roms/Klonoa.ws')), null);
    listener!({ systems: [{ id: 'Bandai - WonderSwan', extensions: ['.ws'] }] });
    assert.deepEqual(tagger.compute(game('/roms/Klonoa.ws')), { infos: { system: 'Bandai - WonderSwan' } });
    // Les extensions de Mire passent avant.
    listener!({ systems: [{ id: 'Faux - Game Boy', extensions: ['.gb'] }] });
    assert.deepEqual(tagger.compute(game('/roms/Tetris.gb')), { infos: { system: 'Nintendo - Game Boy' } });
    assert.equal(tagger.compute(game('/roms/Klonoa.ws')), null);
  });

  it('ignore un événement mal formé', () => {
    assert.deepEqual(readSystems(null), []);
    assert.deepEqual(
      readSystems({
        systems: [
          { id: 3, extensions: ['.ws'] },
          { id: 'X', extensions: ['ws'] },
        ],
      }),
      [],
    );
    assert.equal(computeConsole(game('/roms/Klonoa.ws')), null);
  });

  it('le pont des tags automatiques recalcule seulement les jeux quand le référentiel change', async () => {
    const refreshed: string[][] = [];
    const taggers = createPluginTaggers({ refresh: (keys) => refreshed.push(keys.map(String)), onError: () => {} });
    taggers.add({ pluginId: 'p', id: 't', tags: [], infos: { system: { type: 'text' } }, computeBatch: async (els) => els.map(() => null) });
    const [c] = taggers.contributors();
    const video = { ...game('/v.mkv'), key: 'local:v', open: { kind: 'file', path: '/v.mkv' } };
    c.compute(game('/roms/a.ws') as Any);
    c.compute(video as Any);
    await new Promise((r) => setTimeout(r, 10));
    refreshed.length = 0;
    taggers.refreshGames();
    assert.deepEqual(refreshed, [['rom:x']]);
  });
});

describe('dossier d’un plugin validé par le SDK', () => {
  it('console valide acceptée ; console invalide ou en double signalée', async () => {
    const ok = path.join(root, 'sdk-ok');
    consolePlugin(ok, 'org.essai.sdk', false);
    assert.deepEqual((await validatePluginDir(ok)).issues, []);
    const bad = path.join(root, 'sdk-bad');
    consolePlugin(bad, 'org.essai.sdk', false);
    const m = JSON.parse(fs.readFileSync(path.join(bad, 'mire-plugin.json'), 'utf8'));
    m.contributes.systems.push({ id: 'ws2', file: 'systems/ws2.json' }, { id: 'ws3', file: 'systems/ws3.json' });
    writeTree(bad, { 'mire-plugin.json': m, 'systems/ws2.json': WS, 'systems/ws3.json': { ...WS, libretro: 'Autre', bios: ['https://x/y'] } });
    const issues = (await validatePluginDir(bad)).issues.map((i) => [i.code, i.path]);
    assert.deepEqual(issues, [
      ['duplicate-system', 'systems/ws2.json#libretro'],
      ['invalid-system', 'systems/ws3.json#bios[0]'],
    ]);
  });
});
