// Service des plugins : découverte, activation, désactivation à chaud, registre, textes, tags automatiques, pannes
// (exception, délai, chien de garde, hôte planté), état mémorisé et journal. Le code des plugins tourne ici dans ce
// processus, relié par des ports de node:worker_threads : le canal et le runtime sont ceux de l'hôte isolé.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MessageChannel } from 'node:worker_threads';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Element } from '@mire/shared';
import { adaptPort, createChannel } from '../../src/main/plugins/channel.ts';
import { fileBase, startInProcess } from '../../src/main/plugins/in-process.ts';
import { createJournal } from '../../src/main/plugins/journal.ts';
import { createPluginService, type PluginServiceOptions, type RunnerEvents, type Runners } from '../../src/main/plugins/service.ts';
import { createPluginSettings } from '../../src/main/plugins/settings.ts';
import { createPluginState } from '../../src/main/plugins/state.ts';
import { createRegistry } from '../../src/main/catalog/tags/registry.ts';

const root = mkdtempSync(path.join(os.tmpdir(), 'mire-service-'));
after(() => rmSync(root, { recursive: true, force: true }));
const catalog = (code: string, messages: Record<string, unknown>) => JSON.stringify({ meta: { code, name: code, app: '1.0.0' }, messages });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let n = 0;

function write(dir: string, files: Record<string, string | object>) {
  for (const [rel, c] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), typeof c === 'string' ? c : JSON.stringify(c));
  }
}

function plugin(installed: string, id: string, level: string, contributes: object, files: Record<string, string>) {
  write(path.join(installed, id, '1.0.0'), {
    'mire-plugin.json': { id, version: '1.0.0', engines: { mire: '^1.0.0' }, level, contributes, i18n: 'i18n/' },
    'i18n/en.json': catalog('en', { plugin: { name: `${id} (en)` }, tags: { date: 'Dated' } }),
    'i18n/fr.json': catalog('fr', { plugin: { name: `${id} (fr)` }, tags: { date: 'Daté' } }),
    ...files,
  });
}

const TAGGER = `export default () => ({ id: 'annee', compute(e) { if (e.name === 'boom') throw new Error('panne voulue'); const m = /(\\d{4})/.exec(e.name); return m ? { tags: ['date'] } : null; }, hello(x) { return 'bonjour ' + x; }, attends() { return new Promise(() => {}); } });`;

function setup(extra: { hang?: boolean; settings?: ReturnType<typeof createPluginSettings>; bundled?: string; opts?: Partial<PluginServiceOptions> } = {}) {
  const base = path.join(root, `s${++n}`);
  const installed = path.join(base, 'plugins');
  plugin(installed, 'org.exemple.annees', 'code', { taggers: [{ id: 'annee', main: 'annee.mjs', tags: ['date'] }] }, { 'annee.mjs': TAGGER });
  plugin(installed, 'org.exemple.couleurs', 'data', { palettes: [{ id: 'nuit', file: 'nuit.json' }] }, { 'nuit.json': '{"accent":"#123"}' });
  write(path.join(installed, 'org.exemple.futur', '1.0.0'), {
    'mire-plugin.json': {
      id: 'org.exemple.futur',
      version: '1.0.0',
      engines: { mire: '>=2.0.0' },
      level: 'data',
      contributes: { palettes: [{ id: 'f', file: 'f.json' }] },
      i18n: 'i18n/',
    },
    'f.json': '{}',
    'i18n/en.json': catalog('en', { plugin: { name: 'Future' } }),
  });
  const texts = new Map<string, unknown>();
  const tagRegistry = createRegistry((k) => k);
  let taggersChanged = 0;
  const refreshed: string[] = [];
  let events!: RunnerEvents;
  const runner = (_p: unknown, endpoint: Parameters<Runners['isolated']>[1], timeout: number) => {
    if (!extra.hang) return Promise.resolve(startInProcess(endpoint, timeout, () => new MessageChannel()));
    // Hôte qui charge le plugin puis ne répond plus aux pings (boucle sans fin simulée).
    const { port1, port2 } = new MessageChannel();
    const other = createChannel(adaptPort(port2), { handle: (_t, m) => (m === 'ping' ? new Promise(() => {}) : []) });
    const channel = createChannel(adaptPort(port1), { timeout });
    return Promise.resolve({ channel, stop: () => (channel.close(), other.close()) });
  };
  const service = createPluginService({
    roots: { bundled: extra.bundled ?? null, installed },
    appVersion: '1.0.0',
    languages: ['fr', 'en'],
    state: createPluginState(path.join(installed, 'state.json')),
    journal: createJournal({ dir: path.join(installed, 'logs') }),
    tagRegistry,
    setTexts: (k, t) => (t ? texts.set(k, t) : texts.delete(k)),
    translate: (k, vars) => `${k} ${JSON.stringify(vars ?? {})}`,
    locale: () => 'fr',
    runners: (e) => {
      events = e;
      return { isolated: runner, inProcess: runner, base: (p) => fileBase(p.dir), shutdown: () => {} };
    },
    onTaggersChange: () => taggersChanged++,
    refresh: (keys) => refreshed.push(...keys),
    watchdog: { interval: 20, timeout: 60 },
    settings: extra.settings,
    ...extra.opts,
  });
  return { service, installed, texts, tagRegistry, refreshed, taggersChanged: () => taggersChanged, events: () => events };
}

const statuses = (s: ReturnType<typeof setup>['service']) => Object.fromEntries(s.list().map((p) => [p.id, p.status]));
const el = (key: string, name: string) => ({ key, name, tags: [], infos: {} }) as unknown as Element;

describe('service des plugins', () => {
  const opened: { service: { stop(): Promise<void> } }[] = [];
  after(() => Promise.all(opened.map((o) => o.service.stop())));

  it('ctx.settings.set (P5-17b) : réglage déclaré du plugin lui-même, valeur vérifiée, vue aussitôt par get et onChange', async () => {
    let section: Record<string, Record<string, unknown>> = {};
    const settings = createPluginSettings({
      read: () => section as never,
      write: (id, values) => void (section = { ...section, [id]: values }),
      box: { available: () => false, encrypt: (x) => x, decrypt: (x) => x },
    });
    const t = setup({ settings });
    opened.push(t);
    const code = `export default (ctx) => { const vus = []; ctx.settings.onChange((k) => vus.push(k));
      return { id: 'annee', compute() { return null; }, async poser(k, v) { await ctx.settings.set(k, v); return [ctx.settings.get(k), [...vus]]; } }; };`;
    write(path.join(t.installed, 'org.exemple.reglages', '1.0.0'), {
      'mire-plugin.json': {
        id: 'org.exemple.reglages',
        version: '1.0.0',
        engines: { mire: '^1.0.0' },
        level: 'code',
        contributes: { taggers: [{ id: 'annee', main: 'r.mjs' }] },
        settings: [
          { key: 'sites', type: 'list', default: [] },
          { key: 'actif', type: 'toggle', default: true },
        ],
        i18n: 'i18n/',
      },
      'r.mjs': code,
      'i18n/en.json': catalog('en', { plugin: { name: 'Settings' }, settings: { sites: { label: 'Sites' }, actif: { label: 'On' } } }),
    });
    await t.service.start();
    const poser = (k: unknown, v: unknown) => t.service.call('org.exemple.reglages', 'taggers', 'annee', 'poser', [k, v]);
    assert.deepEqual(await poser('sites', ['a.example']), [['a.example'], ['sites']]);
    assert.deepEqual(section['org.exemple.reglages'], { sites: ['a.example'] });
    assert.deepEqual(await poser('actif', null), [true, ['sites', 'actif']]);
    // Réglage non déclaré, valeur d'un autre type, clé mal formée : refusés, rien n'est écrit.
    for (const [k, v] of [
      ['autre', 'x'],
      ['actif', 'oui'],
      ['sites', [1]],
      [42, true],
    ])
      await assert.rejects(poser(k, v));
    assert.deepEqual(section, { 'org.exemple.reglages': { sites: ['a.example'] } });
  });

  it('active les plugins valides, refuse les autres, branche contributions, textes et tags', async () => {
    const t = setup();
    opened.push(t);
    await t.service.start();
    assert.deepEqual(statuses(t.service), { 'org.exemple.annees': 'active', 'org.exemple.couleurs': 'active', 'org.exemple.futur': 'refused' });
    const info = Object.fromEntries(t.service.list().map((p) => [p.id, p]));
    assert.equal(info['org.exemple.annees'].name, 'org.exemple.annees (fr)');
    assert.match(info['org.exemple.futur'].message!, /plugins\.refused\.engine.*>=2\.0\.0/);
    assert.deepEqual(t.service.contributions('palettes')[0].data, { accent: '#123' });
    assert.deepEqual([...t.texts.keys()].sort(), ['org_exemple_annees', 'org_exemple_couleurs']);
    assert.equal(t.tagRegistry.isPluginTag('date'), true);
    assert.equal(t.taggersChanged(), 1);
    // « Même API par messages » : appel d'une méthode de la contribution.
    assert.equal(await t.service.call('org.exemple.annees', 'taggers', 'annee', 'hello', ['toi']), 'bonjour toi');
    // Tags automatiques : calculés par lots, puis les éléments sont recalculés.
    const [c] = t.service.taggerContributors();
    assert.equal(c.compute(el('k1', 'Film 1999')), null);
    await wait(30);
    assert.deepEqual(t.refreshed, ['k1']);
    assert.deepEqual(c.compute(el('k1', 'Film 1999')), { tags: ['date'], infos: {} });
    assert.match(readFileSync(path.join(t.installed, 'logs', 'org.exemple.annees.log'), 'utf8'), /INFO Activé : taggers\/annee/);
  });

  it('tag automatique qui lit les fichiers (P6-01) : seulement inclus ou officiel avec « folders » ; fichiers prêtés le temps du lot', async () => {
    const bundled = path.join(root, `inclus${++n}`);
    const READER = `export default () => ({ id: 'lit', async compute(e) { await new Promise((r) => setTimeout(r, 40)); return { infos: { titre: e.name }, images: { poster: { id: 'c1', data: new Uint8Array([0xff, 0xd8, 0xff]) } } }; } });`;
    const reading = { taggers: [{ id: 'lit', main: 'lit.mjs', reads: ['audio'], infos: { titre: { type: 'text' } } }] };
    const manifest = (id: string) => ({
      id,
      version: '1.0.0',
      engines: { mire: '^1.0.0' },
      level: 'code',
      contributes: reading,
      permissions: { folders: true },
      i18n: 'i18n/',
    });
    const texts = (name: string) => ({
      'i18n/fr.json': catalog('fr', { plugin: { name }, infos: { titre: 'Titre' } }),
      'i18n/en.json': catalog('en', { plugin: { name }, infos: { titre: 'Title' } }),
    });
    write(path.join(bundled, 'mire.lit'), { 'mire-plugin.json': manifest('mire.lit'), 'lit.mjs': READER, ...texts('Lit') });
    const saved: string[] = [];
    const t = setup({
      bundled,
      opts: {
        saveTaggerImage: async (id, image) => (saved.push(`${id}:${image.id}`), `/img/${image.id}.jpg`),
        lendable: async (f) => f.startsWith('/m/'),
      },
    });
    write(path.join(t.installed, 'org.exemple.lit', '1.0.0'), {
      'mire-plugin.json': manifest('org.exemple.lit'),
      'lit.mjs': READER,
      ...texts('Lit aussi'),
    });
    opened.push(t);
    await t.service.start();
    const contributors = t.service.taggerContributors();
    assert.deepEqual(
      contributors.map((c) => c.id),
      ['mire.lit/lit', 'org.exemple.annees/annee', 'org.exemple.lit/lit'],
      'celui qui lit les fichiers d’abord ; le plugin local ne lit pas',
    );
    const song = { key: 'local:/m/a.mp3', name: 'a', open: { kind: 'file', path: '/m/a.mp3' }, tags: ['audio'], infos: {} } as unknown as Element;
    const web = { key: 'remote:x', name: 'b', open: { kind: 'file', path: 'https://exemple.org/b.mp3' }, tags: ['audio'], infos: {} } as unknown as Element;
    for (const c of contributors) {
      c.compute(song);
      c.compute(web);
    }
    await wait(15);
    assert.deepEqual(t.service.lentFiles('mire.lit'), ['/m/a.mp3'], 'fichiers locaux seulement, le temps du lot');
    assert.deepEqual(t.service.lentFiles('org.exemple.lit'), [], 'plugin local : rien de prêté');
    await wait(150);
    assert.deepEqual(t.service.lentFiles('mire.lit'), []);
    assert.deepEqual(saved, ['mire.lit:c1', 'mire.lit:c1'], 'une par élément du lot');
    assert.deepEqual(contributors[0].compute(song), { tags: [], infos: { titre: 'a' }, images: { poster: '/img/c1.jpg' } });
    assert.deepEqual(contributors[2].compute(song), { tags: [], infos: { titre: 'a' } }, 'plugin local : ni prêt ni pochette');
  });

  it('rend les dépendances déclarées par le manifeste (Centre, P4-19)', async () => {
    const t = setup();
    opened.push(t);
    write(path.join(t.installed, 'org.exemple.suite', '1.0.0'), {
      'mire-plugin.json': {
        id: 'org.exemple.suite',
        version: '1.0.0',
        engines: { mire: '^1.0.0' },
        level: 'data',
        contributes: { palettes: [{ id: 's', file: 's.json' }] },
        dependencies: { 'org.exemple.couleurs': '^1.0.0' },
        i18n: 'i18n/',
      },
      's.json': '{}',
      'i18n/en.json': catalog('en', { plugin: { name: 'Suite' } }),
    });
    await t.service.start();
    const info = Object.fromEntries(t.service.list().map((p) => [p.id, p]));
    assert.equal(info['org.exemple.suite'].status, 'active', String(info['org.exemple.suite'].message));
    assert.deepEqual(info['org.exemple.suite'].dependencies, { 'org.exemple.couleurs': '^1.0.0' });
    assert.deepEqual(info['org.exemple.annees'].dependencies, {});
  });

  it('fournisseurs d’infos des plugins actifs (P4-20) : identifiant, nom du plugin, natures', async () => {
    const t = setup();
    opened.push(t);
    plugin(
      t.installed,
      'org.exemple.films',
      'code',
      {
        metadata: [
          { id: 'infos', main: 'infos.mjs', kinds: ['video', 'album'] },
          { id: 'guide', main: 'guide.mjs', kinds: ['tv'] },
        ],
      },
      {
        'infos.mjs': "export default () => ({ id: 'infos', collect() { return []; }, scrape() { return null; } });",
        // Programme de la télévision (P6-24a) : pas de fiches, absent de l'ordre des fournisseurs.
        'guide.mjs': "export default () => ({ id: 'guide', kinds: ['tv'], async guide() { return { channels: [] }; } });",
      },
    );
    await t.service.start();
    assert.equal(statuses(t.service)['org.exemple.films'], 'active', t.service.list().find((p) => p.id === 'org.exemple.films')?.message ?? '');
    assert.deepEqual(t.service.metadataProviders(), [
      { id: 'org.exemple.films/infos', plugin: 'org.exemple.films', name: 'org.exemple.films (fr)', kinds: ['video', 'album'] },
    ]);
    await t.service.setEnabled('org.exemple.films', false);
    assert.deepEqual(t.service.metadataProviders(), []);
  });

  it('désactive et réactive à chaud ; l’état est mémorisé', async () => {
    const t = setup();
    opened.push(t);
    await t.service.start();
    const off = await t.service.setEnabled('org.exemple.annees', false);
    assert.equal(off?.status, 'disabled');
    assert.equal(t.tagRegistry.isPluginTag('date'), false);
    assert.equal(t.texts.has('org_exemple_annees'), false);
    assert.deepEqual(t.service.taggerContributors(), []);
    await t.service.stop();
    const state = JSON.parse(readFileSync(path.join(t.installed, 'state.json'), 'utf8'));
    assert.deepEqual(state.plugins['org.exemple.annees'], { enabled: false });
    // Relancé : le plugin reste désactivé, puis se réactive à la demande.
    const again = setup();
    opened.push(again);
    rmSync(again.installed, { recursive: true });
    const { cpSync } = await import('node:fs');
    cpSync(t.installed, again.installed, { recursive: true });
    await again.service.start();
    assert.equal(statuses(again.service)['org.exemple.annees'], 'disabled');
    assert.equal((await again.service.setEnabled('org.exemple.annees', true))?.status, 'active');
    assert.equal(await again.service.setEnabled('org.exemple.inconnu', true), null);
  });

  it('désactive un plugin qui lève une exception, avec un message clair', async () => {
    const t = setup();
    opened.push(t);
    await t.service.start();
    const [c] = t.service.taggerContributors();
    c.compute(el('k', 'boom'));
    await wait(30);
    const p = t.service.list().find((x) => x.id === 'org.exemple.annees')!;
    assert.equal(p.status, 'fault');
    assert.equal(p.enabled, false);
    assert.match(p.message!, /plugins\.faults\.exception.*panne voulue/);
    assert.equal(t.tagRegistry.isPluginTag('date'), false);
    assert.equal(t.taggersChanged(), 2);
    assert.match(readFileSync(path.join(t.installed, 'logs', 'org.exemple.annees.log'), 'utf8'), /ERROR plugins\.faults\.exception/);
    // Les autres continuent.
    assert.equal(statuses(t.service)['org.exemple.couleurs'], 'active');
  });

  it('exception attendue (`keepOnPluginError`, analyse d’un emplacement injoignable) : relancée, le plugin reste actif', async () => {
    const t = setup();
    opened.push(t);
    await t.service.start();
    await assert.rejects(t.service.call('org.exemple.annees', 'taggers', 'annee', 'compute', [el('k', 'boom')], { keepOnPluginError: true }), /panne voulue/);
    await wait(30);
    assert.equal(statuses(t.service)['org.exemple.annees'], 'active');
    // Sans l'option : une panne.
    await assert.rejects(t.service.call('org.exemple.annees', 'taggers', 'annee', 'compute', [el('k', 'boom')]), /panne voulue/);
    await wait(30);
    assert.equal(statuses(t.service)['org.exemple.annees'], 'fault');
  });

  it('`keepOnPluginError` ne couvre pas un délai dépassé : le plugin est désactivé', async () => {
    const t = setup();
    opened.push(t);
    await t.service.start();
    await assert.rejects(t.service.call('org.exemple.annees', 'taggers', 'annee', 'attends', [], { timeout: 50, keepOnPluginError: true }));
    await wait(30);
    const p = t.service.list().find((x) => x.id === 'org.exemple.annees')!;
    assert.equal(p.status, 'fault');
    assert.match(p.message!, /plugins\.faults\.timeout/);
  });

  it('chien de garde : un plugin qui ne répond plus est désactivé', async () => {
    const t = setup({ hang: true });
    opened.push(t);
    await t.service.start();
    await wait(200);
    const p = t.service.list().find((x) => x.id === 'org.exemple.annees')!;
    assert.equal(p.status, 'fault');
    assert.match(p.message!, /plugins\.faults\.timeout/);
  });

  it('hôte planté : le plugin qui travaillait est désactivé, les autres redémarrent', async () => {
    const t = setup();
    opened.push(t);
    plugin(t.installed, 'org.exemple.autre', 'code', { taggers: [{ id: 'annee', main: 'annee.mjs', tags: ['date'] }] }, { 'annee.mjs': TAGGER });
    await t.service.start();
    // Requête en cours pour « annees » au moment du plantage.
    const pending = t.service.call('org.exemple.annees', 'taggers', 'annee', 'hello', ['x']);
    t.events().hostGone(['org.exemple.annees', 'org.exemple.autre'], 'Plugin host gone (crashed).');
    await pending.catch(() => {});
    await wait(30);
    const s = statuses(t.service);
    assert.equal(s['org.exemple.annees'], 'fault');
    assert.equal(s['org.exemple.autre'], 'active');
  });
});
