// Assemblage des vues web (reprise de setupWebSession de l'ancien index.js) : extensions des plugins branchées sur la
// session, Widevine lancé, premier site en attente du démarrage des plugins ; compteur et repli des requêtes annulées
// (P5-17b), seulement dans une vue web de Mire.
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import type { createWebLayer as CreateWebLayer } from '../../src/main/web/setup.ts';

let createWebLayer: typeof CreateWebLayer;
before(async () => {
  // Hors d'Electron, le paquet « electron » ne sert qu'à trouver le moteur : on le remplace.
  const require = createRequire(import.meta.url);
  require.cache[require.resolve('electron')] = { id: 'electron', filename: 'electron', loaded: true, exports: {} } as never;
  ({ createWebLayer } = await import('../../src/main/web/setup.ts'));
});

function fakeSession() {
  const calls: string[] = [];
  const session = {
    calls,
    on: (event: string) => void calls.push(`on:${event}`),
    setPermissionRequestHandler: () => void calls.push('permissions'),
    setPermissionCheckHandler: () => void calls.push('vérifications'),
    registerPreloadScript: (s: { filePath?: string }) => void calls.push(`preload:${s.filePath ?? 'moteur'}`),
    unregisterPreloadScript: () => {},
    storagePath: '/donnees/Partitions/web',
    listeners: {} as Record<string, unknown>,
    webRequest: {
      onBeforeRequest: (l: unknown) => void (session.listeners.onBeforeRequest = l),
      onBeforeSendHeaders: (l: unknown) => void (session.listeners.onBeforeSendHeaders = l),
      onHeadersReceived: (l: unknown) => void (session.listeners.onHeadersReceived = l),
    },
  };
  return session;
}

type Contents = { getURL(): string; isDestroyed(): boolean; session?: unknown; insertCSS?: (css: string, o: unknown) => Promise<unknown> };

function setup({ widevine = Promise.resolve(), contents = {} }: { widevine?: Promise<unknown>; contents?: Record<number, Contents> } = {}) {
  const session = fakeSession();
  const config = { web: [] };
  let started = 0;
  const layer = createWebLayer({
    window: () => null,
    createView: () => {
      throw new Error('aucune vue dans ce test');
    },
    config: { get: () => config as never, update: () => config as never, replace: () => config as never },
    defaultRomSites: () => [],
    guessSystem: () => '',
    downloads: () => null,
    openInBrowser: async () => ({ ok: true }),
    toUi: () => {},
    components: {
      whenReady: () => {
        started++;
        return widevine;
      },
      status: () => ({}),
      WIDEVINE_CDM_ID: 'widevine',
    } as never,
    session: () => session as never,
    ipcMain: { on: () => {} },
    preloadPath: '/dist/preload/web-preload.js',
    pluginExtensions: { nativeUserAgent: 'Electron', contentsFromId: (id) => contents[id] ?? null },
    sites: { list: () => [], microphone: { get: () => undefined, set() {} } },
    drmTimeoutMs: 5,
    extensionsTimeoutMs: 5,
  });
  return { layer, session, started: () => started };
}

describe('createWebLayer', () => {
  it('avant le démarrage : ni session préparée ni Widevine', () => {
    const { session, started } = setup();
    assert.deepEqual(session.calls, []);
    assert.equal(started(), 0);
  });

  it('démarrage : session préparée, préchargement du cœur seul, Widevine lancé ; sans extension, aucun écouteur réseau', async () => {
    const { layer, session, started } = setup();
    layer.start();
    assert.equal(started(), 1);
    assert.deepEqual(session.calls, ['on:will-download', 'permissions', 'vérifications', 'preload:/dist/preload/web-preload.js']);
    assert.deepEqual(Object.keys(session.listeners), []);
  });

  it('extensions des plugins : branchées avant ou après le démarrage, sur la seule session des vues web (P5-17)', async () => {
    const view = { getURL: () => 'https://accounts.google.com/', isDestroyed: () => false, session: null as unknown };
    const mainWindow = { getURL: () => 'file:///dist/renderer/index.html', isDestroyed: () => false, session: { storagePath: '/donnees' } };
    const { layer, session } = setup({ contents: { 1: view, 2: mainWindow } });
    view.session = session;
    const seen: unknown[] = [];
    const ext = (id: string) => ({
      id,
      attach: (s: { pageUrl(id: number): string; nativeUserAgent: string }) => seen.push([id, Object.keys(s), s.pageUrl(1), s.pageUrl(2), s.pageUrl(3)]),
      detach() {},
    });
    assert.equal(layer.syncPluginExtensions([{ pluginId: 'mire.a', id: 'x', instance: ext('a') }]), 1);
    assert.deepEqual(seen, []);
    layer.start();
    // Branchée au démarrage : la session réduite, l'adresse d'une vue web, rien pour la fenêtre de Mire ni l'inconnue.
    assert.deepEqual(seen, [['a', ['pageUrl', 'nativeUserAgent'], 'https://accounts.google.com/', '', '']]);
    assert.equal(typeof session.listeners.onBeforeSendHeaders, 'function');
    // Après le démarrage : branchée aussitôt ; une contribution déjà connue n'est pas ajoutée deux fois.
    assert.equal(
      layer.syncPluginExtensions([
        { pluginId: 'mire.a', id: 'x', instance: ext('a') },
        { pluginId: 'mire.b', id: 'x', instance: ext('b') },
      ]),
      1,
    );
    assert.deepEqual(
      seen.map((x) => (x as string[])[0]),
      ['a', 'a', 'b'],
    );
  });

  it('requête annulée par une extension : élément replié dans la vue web, jamais dans la fenêtre de Mire', async () => {
    const css: Record<number, string[]> = { 1: [], 2: [] };
    const contents = (n: number, ses: unknown): Contents => ({
      getURL: () => 'https://site/',
      isDestroyed: () => false,
      session: ses,
      insertCSS: async (c) => void css[n].push(c),
    });
    const view = contents(1, null);
    const { layer, session } = setup({ contents: { 1: view, 2: contents(2, { storagePath: '/donnees' }) } });
    view.session = session;
    const cancel = { onBeforeRequest: (d: { url: string }) => (d.url.includes('pub') ? { cancel: true } : undefined) };
    layer.syncPluginExtensions([{ pluginId: 'mire.a', id: 'x', instance: { id: 'x', attach() {}, detach() {}, webRequest: cancel } }]);
    layer.start();
    const send = (details: object) =>
      new Promise((resolve) => (session.listeners.onBeforeRequest as (d: object, cb: (r: unknown) => void) => void)(details, resolve));
    assert.deepEqual(await send({ url: 'https://pub/a.png', resourceType: 'image', webContentsId: 1 }), { cancel: true });
    assert.deepEqual(await send({ url: 'https://pub/b.js', resourceType: 'script', webContentsId: 1 }), { cancel: true });
    assert.deepEqual(await send({ url: 'https://pub/c.png', resourceType: 'image', webContentsId: 2 }), { cancel: true });
    assert.deepEqual(await send({ url: 'https://site/d.png', resourceType: 'image', webContentsId: 1 }), {});
    await new Promise((resolve) => setTimeout(resolve, 350));
    assert.deepEqual(css[1], [
      'iframe[src="https://pub/a.png"],img[src="https://pub/a.png"],embed[src="https://pub/a.png"],object[data="https://pub/a.png"],video[src="https://pub/a.png"]{display:none!important}',
    ]);
    assert.deepEqual(css[2], []);
  });
});
