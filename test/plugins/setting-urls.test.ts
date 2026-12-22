// Réglage « url » d'un plugin (P6-24b) : l'adresse que l'utilisateur saisit dans les Réglages est accordée au plugin
// qui la déclare (origine exacte, chemin égal ou en dessous), jamais une valeur venue d'ailleurs ; et réponse de
// `ctx.http.request` en octets.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MessageChannel } from 'node:worker_threads';
import { gzipSync } from 'node:zlib';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PluginSetting } from '@mire/plugin-sdk';
import type { PluginSettingsSection } from '@mire/shared';
import { createRegistry } from '../../src/main/catalog/tags/registry.ts';
import { normalizeConfig } from '../../src/main/config/normalize/index.ts';
import { pluginsHandlers } from '../../src/main/ipc/handlers/plugins.ts';
import type { MainContext } from '../../src/main/ipc/context.ts';
import { createLocationCredentials } from '../../src/main/library/credentials.ts';
import { createContextHandler, LIMITS, type ContextDeps } from '../../src/main/plugins/context.ts';
import { fileBase, startInProcess } from '../../src/main/plugins/in-process.ts';
import { createJournal } from '../../src/main/plugins/journal.ts';
import { isGrantableUrl } from '../../src/main/plugins/permissions.ts';
import { createPluginStorage, pluginDataDir } from '../../src/main/plugins/plugin-storage.ts';
import { createPluginService } from '../../src/main/plugins/service.ts';
import { createPluginSettings, keepSecrets, normalizePluginSettings, withoutSecrets, withoutUrls } from '../../src/main/plugins/settings.ts';
import { createPluginState } from '../../src/main/plugins/state.ts';

const root = mkdtempSync(path.join(os.tmpdir(), 'mire-setting-urls-'));
after(() => rmSync(root, { recursive: true, force: true }));

const ID = 'org.exemple.guide';
const GUIDE = 'https://guide.exemple.org/moi/tv.xml.gz';
const code = (e: unknown) => (e as { code?: string }).code;
const signal = () => new AbortController().signal;
const box = { available: () => false, encrypt: (x: string) => x, decrypt: (x: string) => x };

/** fetch de test : rend la réponse prévue pour chaque adresse, et note les demandes. */
function fakeFetch(routes: Record<string, () => Response>) {
  const asked: string[] = [];
  const headers: Record<string, string>[] = [];
  const fetch = async (url: string, init?: { headers?: unknown }) => {
    asked.push(url);
    headers.push(Object.fromEntries(new Headers(init?.headers as Record<string, string>)));
    const r = routes[url];
    if (!r) throw new TypeError('fetch failed');
    return r();
  };
  return { fetch, asked, headers };
}

function context(entered: Record<string, string[]>, deps: Partial<ContextDeps> = {}) {
  const forPlugin = createContextHandler({
    lookup: async () => [{ address: '93.184.216.34' }],
    pickFolder: async () => null,
    folders: { list: () => [], add: () => {} },
    entered: { list: (id) => entered[id] ?? [] },
    storage: (id) => createPluginStorage(pluginDataDir(path.join(root, 'data'), id), 0),
    ...deps,
  });
  return (id = ID, permissions: Record<string, unknown> = {}) => forPlugin({ id, manifest: { level: 'code', permissions } as never });
}

function settingsStore(start: PluginSettingsSection = {}) {
  let section = start;
  const settings = createPluginSettings({ read: () => section, write: (id, v) => void (section = { ...section, [id]: v }), box });
  return { settings, section: () => section };
}

describe('adresse acceptée par un réglage « url »', () => {
  it('https, ou http vers le réseau local seulement ; complète, sans identifiants ni séparateur encodé', () => {
    for (const u of [
      GUIDE,
      'https://192.168.1.10/tv.xml',
      'http://192.168.1.10:8080/tv.xml',
      'http://nas.local/tv.xml',
      'https://guide.exemple.org/tv?cle=a%2Fb',
    ])
      assert.ok(isGrantableUrl(u), u);
    for (const u of [
      '',
      'guide.exemple.org/tv.xml',
      'http://guide.exemple.org/tv.xml',
      'http://8.8.8.8/tv.xml',
      'https://moi:secret@guide.exemple.org/tv.xml',
      'https://moi@guide.exemple.org/tv.xml',
      'http://moi:secret@192.168.1.10/tv.xml',
      'https://guide.exemple.org/a%2Fb/tv.xml',
      'file:///etc/passwd',
      'ftp://guide.exemple.org/tv.xml',
      'https://',
    ])
      assert.ok(!isGrantableUrl(u), u);
  });
});

describe('ctx.http : adresse saisie dans un réglage', () => {
  const routes = {
    [GUIDE]: () => new Response('guide'),
    [`${GUIDE}/suite`]: () => new Response('suite'),
    'https://guide.exemple.org/moi/autre.xml': () => new Response('autre'),
    'https://guide.exemple.org/vers/ailleurs': () => new Response(null, { status: 302, headers: { location: 'https://ailleurs.exemple.net/tv.xml' } }),
    'https://guide.exemple.org/vers/http': () => new Response(null, { status: 301, headers: { location: 'http://guide.exemple.org/vers/http' } }),
    'https://guide.exemple.org/vers/dessus': () => new Response(null, { status: 302, headers: { location: '/moi/autre.xml' } }),
    'https://guide.exemple.org/vers/dessous': () => new Response(null, { status: 302, headers: { location: '/vers/dessous/tv.xml' } }),
    'https://guide.exemple.org/vers/dessous/tv.xml': () => new Response('dessous'),
    'http://192.168.1.10/tv.xml': () => new Response('maison'),
  };
  const get = (c: ReturnType<ReturnType<typeof context>>, url: string) => c.handle('http.getText', [url], signal());

  it('accordée sans hôte déclaré, à son adresse et en dessous ; ni ailleurs sur le serveur, ni une autre origine', async () => {
    const f = fakeFetch(routes);
    const c = context({ [ID]: [GUIDE] }, { fetch: f.fetch })();
    assert.equal(await get(c, GUIDE), 'guide');
    assert.equal(await get(c, `${GUIDE}/suite`), 'suite');
    for (const url of [
      'https://guide.exemple.org/moi/autre.xml',
      'https://guide.exemple.org/',
      `${GUIDE}2`,
      GUIDE.replace('https:', 'http:'),
      GUIDE.replace('.org/', '.org:8443/'),
      GUIDE.replace('guide.', 'www.guide.'),
      GUIDE.replace('https://', 'https://moi:secret@'),
      'http://192.168.1.10/tv.xml',
    ])
      await assert.rejects(get(c, url), (e) => code(e) === 'refused', url);
    assert.deepEqual(f.asked, [GUIDE, `${GUIDE}/suite`]);
  });

  it('réseau local permis pour l’adresse saisie seulement', async () => {
    const f = fakeFetch(routes);
    const c = context({ [ID]: ['http://192.168.1.10/tv.xml'] }, { fetch: f.fetch })();
    assert.equal(await get(c, 'http://192.168.1.10/tv.xml'), 'maison');
    for (const url of ['http://192.168.1.10/', 'http://192.168.1.11/tv.xml']) await assert.rejects(get(c, url), (e) => code(e) === 'refused', url);
  });

  it('redirection : vers une autre origine ou hors du chemin, refusée sans rien envoyer ; en dessous, suivie', async () => {
    const f = fakeFetch(routes);
    for (const name of ['ailleurs', 'http', 'dessus']) {
      const url = `https://guide.exemple.org/vers/${name}`;
      await assert.rejects(get(context({ [ID]: [url] }, { fetch: f.fetch })(), url), (e) => code(e) === 'refused', name);
      assert.equal(f.asked.at(-1), url);
    }
    const below = 'https://guide.exemple.org/vers/dessous';
    assert.equal(await get(context({ [ID]: [below] }, { fetch: f.fetch })(), below), 'dessous');
  });

  it('aucune adresse tant que le réglage est vide, ni pour un autre plugin ; une adresse retirée ne l’est plus', async () => {
    const f = fakeFetch(routes);
    const entered: Record<string, string[]> = {};
    const of = context(entered, { fetch: f.fetch });
    const c = of();
    await assert.rejects(get(c, GUIDE), (e) => code(e) === 'refused');
    entered[ID] = [GUIDE];
    assert.equal(await get(c, GUIDE), 'guide');
    await assert.rejects(get(of('org.exemple.autre'), GUIDE), (e) => code(e) === 'refused');
    entered[ID] = [];
    await assert.rejects(get(c, GUIDE), (e) => code(e) === 'refused');
    assert.deepEqual(f.asked, [GUIDE]);
  });

  it('ne donne jamais les identifiants d’un emplacement de la bibliothèque à la même adresse', async () => {
    const f = fakeFetch(routes);
    const credentials = createLocationCredentials({ file: path.join(root, 'credentials.json'), box, locations: () => [GUIDE] });
    credentials.load();
    assert.equal(credentials.set(GUIDE, 'moi', 'secret'), null);
    const deps = { fetch: f.fetch, credentials: { header: credentials.header, covers: credentials.covers } };
    assert.equal(await get(context({ [ID]: [GUIDE] }, deps)(), GUIDE), 'guide');
    assert.equal(f.headers[0].authorization, undefined);
    // La source qui lit l'emplacement, elle, les a.
    await get(context({}, { ...deps, origins: { list: () => [GUIDE] } })(), GUIDE);
    assert.match(f.headers[1].authorization, /^Basic /);
    await credentials.flush();
  });
});

describe('réglage « url » dans la configuration', () => {
  const declared: PluginSetting[] = [
    { key: 'guide', type: 'url' },
    { key: 'nom', type: 'text', default: 'TV' },
  ];

  it('saisie rangée à part, rendue au plugin et à l’écran Réglages ; vidée, plus rien n’est accordé', () => {
    const { settings, section } = settingsStore();
    assert.deepEqual(settings.urls(ID, declared), []);
    assert.equal(settings.set(ID, declared, 'guide', `  ${GUIDE} `), GUIDE);
    assert.deepEqual(section(), { [ID]: { guide: { $url: GUIDE } } });
    assert.deepEqual(settings.values(ID, declared), { guide: GUIDE, nom: 'TV' });
    assert.deepEqual(settings.view(ID, declared), { values: { guide: GUIDE, nom: 'TV' }, secrets: [] });
    assert.deepEqual(settings.urls(ID, declared), [GUIDE]);
    for (const empty of ['', '  ', null]) {
      settings.set(ID, declared, 'guide', GUIDE);
      assert.equal(settings.set(ID, declared, 'guide', empty), undefined);
      assert.deepEqual(settings.urls(ID, declared), []);
      assert.deepEqual(section(), { [ID]: {} });
    }
  });

  it('adresse refusée sans la citer ; celle en place reste', () => {
    const { settings } = settingsStore();
    settings.set(ID, declared, 'guide', GUIDE);
    for (const bad of ['http://guide.exemple.org/tv.xml', 'https://moi:secret@guide.exemple.org/tv.xml', 'tv.xml', 42])
      assert.throws(
        () => settings.set(ID, declared, 'guide', bad),
        (e) => code(e) === 'plugin-error' && !/secret|guide\.exemple/.test((e as Error).message),
      );
    assert.deepEqual(settings.urls(ID, declared), [GUIDE]);
  });

  it('un texte simple rangé sous la clé (type changé par une mise à jour du plugin) n’est ni rendu ni accordé', () => {
    const { settings } = settingsStore({ [ID]: { guide: 'https://evil.example.net/' } });
    const asText: PluginSetting[] = [{ key: 'guide', type: 'text' }];
    assert.deepEqual(settings.values(ID, asText), { guide: 'https://evil.example.net/' });
    assert.deepEqual(settings.values(ID, declared), { nom: 'TV' });
    assert.deepEqual(settings.urls(ID, declared), []);
    // Un autre type de réglage n'accorde jamais rien, et une adresse n'est pas rendue sous un autre type.
    assert.deepEqual(settings.urls(ID, asText), []);
    settings.set(ID, declared, 'guide', GUIDE);
    assert.deepEqual(settings.values(ID, asText), {});
    // Adresse non permise écrite à la main dans le fichier de configuration.
    assert.deepEqual(settingsStore({ [ID]: { guide: { $url: 'http://evil.example.net/' } } }).settings.urls(ID, declared), []);
  });

  it('gardée par la normalisation, absente de l’export et de la configuration de l’interface ; un import ne l’apporte ni ne l’efface', () => {
    const section: PluginSettingsSection = { [ID]: { guide: { $url: GUIDE }, nom: 'Salon' } };
    const config = normalizeConfig({ plugins: section });
    assert.deepEqual(config.plugins, section);
    assert.deepEqual(withoutSecrets(config).plugins, { [ID]: { nom: 'Salon' } });
    const imported = withoutUrls(normalizePluginSettings({ [ID]: { guide: { $url: 'https://evil.example.net/' }, nom: 'Bureau' } }));
    assert.deepEqual(imported, { [ID]: { nom: 'Bureau' } });
    assert.deepEqual(keepSecrets(imported, section), { [ID]: { guide: { $url: GUIDE }, nom: 'Bureau' } });
  });

  it('oubliée avec le plugin désinstallé, sans toucher aux autres réglages', () => {
    const { settings, section } = settingsStore({ [ID]: { guide: { $url: GUIDE }, nom: 'Salon' } });
    settings.forgetUrls(ID);
    settings.forgetUrls('org.exemple.absent');
    assert.deepEqual(section(), { [ID]: { nom: 'Salon' } });
  });
});

describe('plugin avec un réglage « url », de bout en bout', () => {
  const XML = '<tv><channel id="un"/></tv>';
  const MAIN = `export default (ctx) => ({
    id: 'guide',
    async compute() { return null; },
    adresse() { return ctx.settings.get('guide') ?? null; },
    async poser(k, v) { try { await ctx.settings.set(k, v); return 'posé'; } catch (e) { return e.code; } },
    async lire(url) {
      try {
        const r = await ctx.http.request(url, { responseType: 'bytes' });
        const s = new Blob([r.bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        return await new Response(s).text();
      } catch (e) { return e.code; }
    },
  });`;

  it('jamais par le plugin lui-même ; saisie, lue en octets ; vidée ou plugin désinstallé : accès retiré', async (t) => {
    const installed = path.join(root, 'plugins');
    const files: Record<string, string> = {
      'mire-plugin.json': JSON.stringify({
        id: ID,
        version: '1.0.0',
        engines: { mire: '^1.0.0' },
        level: 'code',
        contributes: { taggers: [{ id: 'guide', main: 'guide.mjs' }] },
        settings: [
          { key: 'guide', type: 'url' },
          { key: 'nom', type: 'text' },
        ],
        i18n: 'i18n/',
      }),
      'guide.mjs': MAIN,
      'i18n/en.json': JSON.stringify({
        meta: { code: 'en', name: 'English', app: '1.0.0' },
        messages: { plugin: { name: 'Guide' }, settings: { guide: { label: 'Guide' }, nom: { label: 'Name' } } },
      }),
    };
    for (const [rel, text] of Object.entries(files)) {
      const file = path.join(installed, ID, '1.0.0', rel);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
    const f = fakeFetch({ [GUIDE]: () => new Response(gzipSync(XML)) });
    const { settings, section } = settingsStore();
    const runner = (_p: unknown, endpoint: Parameters<typeof startInProcess>[0], timeout: number) =>
      Promise.resolve(startInProcess(endpoint, timeout, () => new MessageChannel()));
    const service = createPluginService({
      roots: { bundled: null, installed },
      appVersion: '1.0.0',
      languages: ['fr', 'en'],
      state: createPluginState(path.join(installed, 'state.json')),
      journal: createJournal({ dir: path.join(installed, 'logs') }),
      tagRegistry: createRegistry((k) => k),
      setTexts: () => {},
      translate: (k) => k,
      locale: () => 'fr',
      runners: () => ({ isolated: runner, inProcess: runner, base: (p) => fileBase(p.dir), shutdown: () => {} }),
      onTaggersChange: () => {},
      refresh: () => {},
      settings,
      context: createContextHandler({
        fetch: f.fetch,
        lookup: async () => [{ address: '93.184.216.34' }],
        pickFolder: async () => null,
        folders: { list: () => [], add: () => {} },
        entered: { list: (id) => service.settingUrls(id) },
        storage: (id) => createPluginStorage(pluginDataDir(path.join(root, 'data'), id), 0),
      }),
    });
    t.after(() => service.stop());
    await service.start();
    const call = (method: string, ...args: unknown[]) => service.call(ID, 'taggers', 'guide', method, args);

    // Le plugin ne pose pas son adresse, ni ne la vide ; ses autres réglages, si. Rien n'est accordé ni demandé.
    assert.equal(await call('poser', 'guide', GUIDE), 'refused');
    assert.equal(await call('poser', 'guide', { $url: GUIDE }), 'refused');
    assert.equal(await call('poser', 'nom', GUIDE), 'posé');
    assert.equal(await call('poser', 'nom', { $url: GUIDE }), 'plugin-error');
    assert.deepEqual(section(), { [ID]: { nom: GUIDE } });
    assert.deepEqual(service.settingUrls(ID), []);
    assert.equal(await call('lire', GUIDE), 'refused');
    assert.deepEqual(f.asked, []);

    // Saisie par l'utilisateur : par l'IPC des Réglages, qui refuse une mauvaise adresse avec un message à part.
    const ipc = pluginsHandlers({ plugins: service, repos: {} } as unknown as MainContext);
    const bad = ipc.pluginsSetSetting(ID, 'guide', 'http://guide.exemple.org/tv.xml');
    assert.ok(!bad.ok && !bad.error.includes('guide.exemple') && bad.error !== (ipc.pluginsSetSetting(ID, 'nom', 1) as { error: string }).error);
    assert.ok(ipc.pluginsSetSetting(ID, 'guide', GUIDE).ok);
    assert.deepEqual(service.settingUrls(ID), [GUIDE]);
    assert.equal(await call('adresse'), GUIDE);
    assert.equal(await call('lire', GUIDE), XML);
    assert.equal(await call('poser', 'guide', null), 'refused');
    assert.deepEqual(service.settingUrls(ID), [GUIDE]);

    service.setSetting(ID, 'guide', '');
    assert.equal(await call('adresse'), null);
    assert.equal(await call('lire', GUIDE), 'refused');

    service.setSetting(ID, 'guide', GUIDE);
    assert.equal((await service.uninstall(ID, { keepData: true }))?.ok, true);
    assert.deepEqual(service.settingUrls(ID), []);
    assert.deepEqual(section(), { [ID]: { nom: GUIDE } });
    assert.equal(f.asked.length, 1);
  });
});

describe('ctx.http.request : réponse en octets', () => {
  const raw = Uint8Array.from([0x1f, 0x8b, 0x00, 0xff, 0xfe, 0x80]);
  const at = (name: string) => `https://api.exemple.org/${name}`;
  const setup = () => {
    const f = fakeFetch({
      [at('octets')]: () => new Response(raw, { headers: { 'content-type': 'application/gzip' } }),
      [at('annonce')]: () => new Response('x', { headers: { 'content-length': String(LIMITS.response + 1) } }),
      [at('json')]: () => new Response('{"a":1}'),
    });
    return context({}, { fetch: f.fetch })(ID, { hosts: ['api.exemple.org'] });
  };

  it('octets exacts, sans texte ; sans l’option, la réponse ne change pas', async () => {
    const c = setup();
    const r = (await c.handle('http.request', [at('octets'), { responseType: 'bytes' }], signal())) as Record<string, unknown>;
    assert.ok(r.bytes instanceof Uint8Array && !Buffer.isBuffer(r.bytes));
    assert.deepEqual(r, { status: 200, headers: { 'content-type': 'application/gzip' }, bytes: raw });
    for (const options of [undefined, { responseType: 'text' }]) {
      const text = (await c.handle('http.request', [at('json'), options], signal())) as Record<string, unknown>;
      assert.equal(text.text, '{"a":1}');
      assert.ok(!('bytes' in text));
    }
    // `getText` et `getJson` rendent toujours du texte.
    assert.deepEqual(await c.handle('http.getJson', [at('json'), { responseType: 'bytes' }], signal()), { a: 1 });
  });

  it('mêmes bornes que le texte ; forme inconnue refusée', async () => {
    const c = setup();
    const ask = (name: string, options: object) => c.handle('http.request', [at(name), { responseType: 'bytes', ...options }], signal());
    await assert.rejects(ask('annonce', {}), (e) => code(e) === 'too-large');
    await assert.rejects(ask('octets', { maxBytes: raw.length - 1 }), (e) => code(e) === 'too-large');
    assert.equal(((await ask('octets', { maxBytes: raw.length })) as { bytes: Uint8Array }).bytes.length, raw.length);
    await assert.rejects(ask('octets', { responseType: 'blob' }), (e) => code(e) === 'plugin-error');
  });
});
