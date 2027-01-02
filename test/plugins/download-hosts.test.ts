// Accord de l'utilisateur pour télécharger un élément depuis un hôte non déclaré (P7-08b) : par plugin et par hôte,
// seulement pour un plugin qui le déclare, gardé dans l'état des plugins, retirable, et sans effet sur `ctx.http`.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MessageChannel } from 'node:worker_threads';
import { createRegistry } from '../../src/main/catalog/tags/registry.ts';
import { pluginsHandlers } from '../../src/main/ipc/handlers/plugins.ts';
import type { MainContext } from '../../src/main/ipc/context.ts';
import { createContextHandler } from '../../src/main/plugins/context.ts';
import { createGuardedFetch } from '../../src/main/plugins/guarded-fetch.ts';
import { fileBase, startInProcess } from '../../src/main/plugins/in-process.ts';
import { createJournal } from '../../src/main/plugins/journal.ts';
import { consentHost, grantedPermissions, isConsentHost } from '../../src/main/plugins/permissions.ts';
import { createPluginService } from '../../src/main/plugins/service.ts';
import { createPluginState, DOWNLOAD_HOSTS_MAX, normalizeState } from '../../src/main/plugins/state.ts';

const root = mkdtempSync(path.join(os.tmpdir(), 'mire-download-hosts-'));
after(() => rmSync(root, { recursive: true, force: true }));
const signal = () => new AbortController().signal;
const code = (e: unknown) => (e as { code?: string }).code;

describe('hôte qu’un accord peut porter', () => {
  it('un nom Internet exact, en https:', () => {
    assert.equal(consentHost(new URL('https://CDN.Exemple.org./a?b')), 'cdn.exemple.org');
    for (const u of [
      'http://cdn.exemple.org/',
      'https://moi@cdn.exemple.org/',
      'https://10.0.0.1/',
      'https://8.8.8.8/',
      'https://[::1]/',
      'https://localhost/',
      'https://box.lan/',
      'https://intranet/',
    ])
      assert.equal(consentHost(new URL(u)), null, u);
    for (const h of ['*.exemple.org', '', 'exemple', 'a b.org', 'CDN.exemple.org', null, 4]) assert.equal(isConsentHost(h), false, String(h));
  });

  it('la permission compte dès le niveau code, et seulement si elle vaut oui', () => {
    const of = (level: 'data' | 'code' | 'privileged', downloadHosts: unknown) =>
      grantedPermissions({ level, permissions: { downloadHosts } as never }).downloadHosts;
    assert.deepEqual([of('code', true), of('privileged', true), of('data', true), of('code', 'oui'), of('code', undefined)], [true, true, false, false, false]);
  });
});

describe('requêtes au nom d’un plugin', () => {
  const seen: [string, string | undefined][] = [];
  const deps = {
    lookup: async () => [{ address: '93.184.216.34' }],
    fetch: async (url: string, init?: RequestInit) => {
      seen.push([url, (init?.headers as Record<string, string>).authorization]);
      return new Response('ok');
    },
  };
  const granted = grantedPermissions({ level: 'code', permissions: { hosts: ['api.exemple.org'], downloadHosts: true } });
  const get = (g: ReturnType<typeof createGuardedFetch>, u: string) => g.fetch(new URL(u), { method: 'GET', headers: {}, signal: signal() });

  it('déclaré, accepté, à demander ou refusé', () => {
    const agreed = ['media.test'];
    const g = createGuardedFetch(deps, 'a.b', granted, () => agreed);
    const of = (u: string) => g.access(new URL(u));
    assert.deepEqual(
      ['https://api.exemple.org/', 'https://media.test/a', 'https://autre.test/', 'https://sous.media.test/', 'http://media.test/', 'https://192.168.1.1/'].map(
        of,
      ),
      ['allowed', 'allowed', 'ask', 'ask', 'refused', 'refused'],
    );
    agreed.length = 0;
    assert.equal(of('https://media.test/a'), 'ask');
    assert.equal(createGuardedFetch(deps, 'a.b', granted).access(new URL('https://media.test/a')), 'refused');
  });

  it('ctx.http n’y gagne rien', async () => {
    const ctx = createContextHandler({ ...deps, pickFolder: async () => null, folders: { list: () => [], add: () => {} }, storage: () => null as never })({
      id: 'a.b',
      manifest: { level: 'code', permissions: { hosts: ['api.exemple.org'], downloadHosts: true } } as never,
    });
    await assert.rejects(ctx.handle('http.getText', ['https://media.test/a'], signal()), (e) => code(e) === 'refused');
    assert.deepEqual(seen, []);
  });

  it('un plugin qui a le réseau local ne le gagne pas par un hôte accepté ; aucun identifiant ne part', async () => {
    const local = grantedPermissions({ level: 'privileged', permissions: { localNetwork: true, downloadHosts: true } });
    const nas = createGuardedFetch({ ...deps, lookup: async () => [{ address: '192.168.1.9' }] }, 'a.b', local, () => ['media.test']);
    await assert.rejects(get(nas, 'https://media.test/a'), (e) => code(e) === 'refused' && (e as { ask?: boolean }).ask === false);
    assert.deepEqual(seen, []);
    // Emplacement protégé au même hôte, sous un autre chemin.
    const header = { name: 'Authorization', value: 'Basic xyz', methods: ['GET'] };
    const g = createGuardedFetch(
      { ...deps, origins: { list: () => ['https://media.test/prive'] }, credentials: { header: () => header, covers: () => true } },
      'a.b',
      granted,
      () => ['media.test'],
    );
    await get(g, 'https://media.test/public/a');
    assert.deepEqual(seen, [['https://media.test/public/a', undefined]]);
  });
});

describe('accords gardés', () => {
  function write(dir: string, id: string, permissions?: object) {
    const catalog = (c: string) => JSON.stringify({ meta: { code: c, name: c, app: '1.0.0' }, messages: { plugin: { name: id } } });
    const files: Record<string, string> = {
      'mire-plugin.json': JSON.stringify({
        id,
        version: '1.0.0',
        engines: { mire: '^1.0.0' },
        level: 'code',
        contributes: { taggers: [{ id: 'rien', main: 'rien.mjs' }] },
        ...(permissions ? { permissions } : {}),
        i18n: 'i18n/',
      }),
      'rien.mjs': `export default () => ({ id: 'rien', compute: () => null });`,
      'i18n/en.json': catalog('en'),
      'i18n/fr.json': catalog('fr'),
    };
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      writeFileSync(path.join(dir, rel), text);
    }
  }
  const ASKS = 'org.exemple.demande';
  const SILENT = 'org.exemple.muet';

  async function open(t: { after(fn: () => unknown): void }, installed: string) {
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
    });
    t.after(() => service.stop());
    await service.start();
    return { service, ipc: pluginsHandlers({ plugins: service, repos: {} } as unknown as MainContext) };
  }

  it('par plugin, après un redémarrage aussi ; retiré dans les réglages ; oublié à la désinstallation', async (t) => {
    const installed = path.join(root, 'p1');
    write(path.join(installed, ASKS, '1.0.0'), ASKS, { downloadHosts: true });
    write(path.join(installed, SILENT, '1.0.0'), SILENT);
    const a = await open(t, installed);
    assert.deepEqual([a.service.downloadHosts(ASKS), a.service.downloadHosts(SILENT), a.service.downloadHosts('x.y')], [[], null, null]);
    assert.equal(a.service.allowDownloadHost(ASKS, 'media.test'), true);
    for (const host of ['*.test', '10.0.0.1', 'localhost', '']) assert.equal(a.service.allowDownloadHost(ASKS, host), false, host);
    assert.equal(a.service.allowDownloadHost(SILENT, 'media.test'), false);
    await a.service.stop();

    const b = await open(t, installed);
    assert.deepEqual(b.service.downloadHosts(ASKS), ['media.test']);
    assert.deepEqual(
      b.service.settingsList().map((p) => [p.id, p.downloadHosts]),
      [[ASKS, ['media.test']]],
    );
    // Désactivé : plus aucun accord ne sert, mais il peut encore être retiré.
    await b.service.setEnabled(ASKS, false);
    assert.equal(b.service.downloadHosts(ASKS), null);
    assert.equal(b.ipc.pluginsForgetDownloadHost(ASKS, 'autre.test'), false);
    assert.equal(b.ipc.pluginsForgetDownloadHost(SILENT, 'media.test'), false);
    assert.equal(b.ipc.pluginsForgetDownloadHost(3 as never, 'media.test'), false);
    assert.equal(b.ipc.pluginsForgetDownloadHost(ASKS, 'media.test'), true);
    assert.deepEqual(b.service.settingsList(), []);
    await b.service.setEnabled(ASKS, true);
    b.service.allowDownloadHost(ASKS, 'media.test');
    await b.service.uninstall(ASKS, { keepData: true });
    write(path.join(installed, ASKS, '1.0.0'), ASKS, { downloadHosts: true });
    await b.service.reload([ASKS]);
    assert.deepEqual(b.service.downloadHosts(ASKS), []);
  });

  it('état : gardé avec les autres accords, borné, et relu sans rien de mal formé', () => {
    const state = createPluginState(path.join(root, 'state.json'));
    state.setDownloadHosts('a.b', ['media.test', 'media.test', '*.test', '127.0.0.1']);
    state.addFolder('a.b', path.join(root, 'd'));
    state.setPlayback('a.b', true);
    state.setEnabled('a.b', false);
    state.removeFolder('a.b', path.join(root, 'd'));
    assert.deepEqual(state.get('a.b'), { enabled: false, downloadHosts: ['media.test'], playback: true });
    state.setDownloadHosts(
      'a.b',
      Array.from({ length: DOWNLOAD_HOSTS_MAX + 5 }, (_, i) => `h${i}.test`),
    );
    assert.deepEqual([state.downloadHosts('a.b').length, state.downloadHosts('a.b')[0]], [DOWNLOAD_HOSTS_MAX, 'h5.test']);
    assert.deepEqual(
      normalizeState({
        plugins: { a: { enabled: true, downloadHosts: 'x.test' }, b: { enabled: true, downloadHosts: ['x.test', '*.x.test', 3, 'localhost'] } },
      }).plugins,
      {
        a: { enabled: true },
        b: { enabled: true, downloadHosts: ['x.test'] },
      },
    );
  });
});
