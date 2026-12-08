// Extensions des vues web des plugins (P5-17), avec un plugin factice : ce que le plugin reçoit (session réduite,
// détails de requête copiés), ce qui est gardé de ce qu'il rend, erreurs sans effet sur les pages, plugin désactivé
// qui n'est plus appelé, plugin réactivé rebranché sans redémarrage.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BEFORE_PAGE_MAX } from '../../src/main/web/plugin-extensions.ts';
import { createPluginExtensions, createWebExtensions, pluginRequestDetails, pluginResponse } from '../../src/main/web/index.ts';

type Any = any;

function fakeSession() {
  const listeners: Record<string, Any> = {};
  return {
    listeners,
    webRequest: {
      onBeforeRequest: (l: Any) => (listeners.onBeforeRequest = l),
      onBeforeSendHeaders: (l: Any) => (listeners.onBeforeSendHeaders = l),
      onHeadersReceived: (l: Any) => (listeners.onHeadersReceived = l),
    },
    registerPreloadScript: () => assert.fail('aucun préchargement pour un plugin'),
  };
}

const send = (ses: ReturnType<typeof fakeSession>, event: string, details: Any) => new Promise<Any>((resolve) => ses.listeners[event](details, resolve));

describe('extensions des vues web des plugins', () => {
  test('détails copiés : champs du SDK seulement, jamais la page ni le cadre d’Electron', () => {
    const webContents = { executeJavaScript() {} };
    const d = pluginRequestDetails({
      id: 7,
      url: 'https://exemple.org/a.js',
      method: 'GET',
      resourceType: 'script',
      referrer: 'https://exemple.org/',
      webContentsId: 3,
      frameId: 'x',
      webContents,
      frame: {},
      uploadData: [{ bytes: Buffer.from('secret') }],
      requestHeaders: { Accept: '*/*' },
      responseHeaders: { 'set-cookie': ['a'], bad: 'pas une liste' },
    });
    assert.deepEqual(d, {
      id: 7,
      url: 'https://exemple.org/a.js',
      method: 'GET',
      resourceType: 'script',
      referrer: 'https://exemple.org/',
      webContentsId: 3,
      requestHeaders: { Accept: '*/*' },
    });
  });

  test('réponse vérifiée : annulation, redirection http(s) ou data, en-têtes faits de textes', () => {
    assert.deepEqual(pluginResponse({ cancel: true, redirectURL: 'https://x/' }), { cancel: true });
    assert.deepEqual(pluginResponse({ redirectURL: 'data:text/javascript,' }), { redirectURL: 'data:text/javascript,' });
    for (const url of ['file:///etc/passwd', 'media://x', 'javascript:alert(1)', 'mire-plugin://x/'])
      assert.equal(pluginResponse({ redirectURL: url }), undefined);
    assert.equal(pluginResponse({ cancel: 'oui' }), undefined);
    assert.equal(pluginResponse({ requestHeaders: { 'User-Agent': 42 } }), undefined);
    assert.deepEqual(pluginResponse({ requestHeaders: { 'User-Agent': 'UA' }, statusLine: 'HTTP/1.1 200 OK' }), {
      requestHeaders: { 'User-Agent': 'UA' },
      statusLine: 'HTTP/1.1 200 OK',
    });
    assert.equal(pluginResponse('cancel'), undefined);
    assert.equal(pluginResponse(null), undefined);
  });

  test('le plugin ne reçoit que la session réduite, figée', () => {
    let given: Any = null;
    const plugins = createPluginExtensions({ nativeUserAgent: 'UA-Electron', pageUrl: (id) => (id === 1 ? 'https://site/' : '') });
    const host = createWebExtensions(plugins.sync([{ pluginId: 'mire.p', id: 'e', instance: { id: 'e', attach: (s: Any) => (given = s), detach() {} } }]));
    host.attach(fakeSession());
    assert.deepEqual(Object.keys(given).sort(), ['nativeUserAgent', 'pageUrl']);
    assert.ok(Object.isFrozen(given));
    assert.equal(given.pageUrl(1), 'https://site/');
    assert.equal(given.pageUrl('1'), '');
    assert.equal(given.nativeUserAgent, 'UA-Electron');
  });

  test('un plugin en erreur ou qui rend n’importe quoi ne change rien aux pages', async () => {
    const logs: string[] = [];
    const plugins = createPluginExtensions({ nativeUserAgent: 'UA', pageUrl: () => '', log: (m) => logs.push(m) });
    const instance = {
      id: 'e',
      attach() {},
      detach() {},
      webRequest: { onBeforeRequest: () => ({ redirectURL: 'file:///secret' }), onHeadersReceived: () => Promise.reject(new Error('panne')) },
      beforePageScript: () => 42,
      guardNavigation: () => {
        throw new Error('panne');
      },
      blockedCount: () => -3,
      activeOn: () => 'oui',
    };
    const host = createWebExtensions(plugins.sync([{ pluginId: 'mire.p', id: 'e', instance }]));
    const ses = fakeSession();
    host.attach(ses);
    assert.deepEqual(await send(ses, 'onBeforeRequest', { url: 'https://site/' }), {});
    assert.deepEqual(await send(ses, 'onHeadersReceived', { url: 'https://site/' }), {});
    assert.equal(host.beforePageScript('https://site/'), '');
    assert.equal(host.guardNavigation('https://site/b', 'https://site/'), false);
    assert.equal(host.blockedCount(1), 0);
    assert.equal(host.activeOn('https://site/'), false);
    assert.ok(logs.some((l) => /mire\.p\/e \(guardNavigation\) : panne/.test(l)));
  });

  test('plugin désactivé : plus appelé ; réactivé : rebranché aussitôt, sans redémarrage', async () => {
    const calls: string[] = [];
    const make = (name: string) => ({
      id: 'e',
      attach: () => calls.push(`attach ${name}`),
      detach: () => calls.push(`detach ${name}`),
      webRequest: { onBeforeRequest: () => ({ cancel: true }) },
      guardNavigation: () => true,
    });
    const plugins = createPluginExtensions({ nativeUserAgent: 'UA', pageUrl: () => '' });
    const host = createWebExtensions(plugins.sync([{ pluginId: 'mire.p', id: 'e', instance: make('v1') }]));
    const ses = fakeSession();
    host.attach(ses);
    assert.deepEqual(await send(ses, 'onBeforeRequest', { url: 'https://pub/' }), { cancel: true });
    assert.deepEqual(plugins.sync([]), []);
    assert.deepEqual(await send(ses, 'onBeforeRequest', { url: 'https://pub/' }), {});
    assert.equal(host.guardNavigation('https://pub/', 'https://site/'), false);
    // Même contribution, nouvelle instance (plugin réactivé ou mis à jour) : aucun relais en plus.
    assert.deepEqual(plugins.sync([{ pluginId: 'mire.p', id: 'e', instance: make('v2') }]), []);
    assert.equal(host.guardNavigation('https://pub/', 'https://site/'), true);
    assert.deepEqual(calls, ['attach v1', 'detach v1', 'attach v2']);
    // Contribution sans attach ni detach : ignorée.
    assert.deepEqual(plugins.sync([{ pluginId: 'mire.q', id: 'f', instance: { id: 'f' } }]), []);
  });

  test('un plugin dont le branchement échoue reste sans effet', async () => {
    const plugins = createPluginExtensions({ nativeUserAgent: 'UA', pageUrl: () => '', log: () => {} });
    const instance = {
      id: 'e',
      attach: () => {
        throw new Error('panne');
      },
      detach() {},
      guardNavigation: () => true,
    };
    const host = createWebExtensions(plugins.sync([{ pluginId: 'mire.p', id: 'e', instance }]));
    host.attach(fakeSession());
    assert.equal(host.guardNavigation('https://pub/', 'https://site/'), false);
  });

  test('masquage et bouclier (P5-17b) : seulement si le plugin actif les déclare ; réponses vérifiées', async () => {
    const logs: string[] = [];
    const seen: Any[] = [];
    const plugins = createPluginExtensions({ nativeUserAgent: 'UA', pageUrl: () => '', log: (m) => logs.push(m) });
    let on = true;
    const instance = {
      id: 'e',
      attach() {},
      detach() {},
      cosmetics: (p: Any) => (seen.push(p), { css: '.pub{display:none!important}', autre: 'ignoré' }),
      toggleSite: async () => (on = !on),
    };
    const host = createWebExtensions(plugins.sync([{ pluginId: 'mire.p', id: 'e', instance }]));
    host.attach(fakeSession());
    assert.equal(host.wantsCosmetics(), true);
    assert.equal(host.togglesSite(), true);
    const page = { url: 'https://site/', first: true, classes: [], ids: [], hrefs: [] };
    assert.equal(await host.cosmetics(page), '.pub{display:none!important}');
    assert.deepEqual(seen, [page]);
    assert.equal(await host.toggleSite('https://site/'), false);
    assert.equal(await host.toggleSite('https://site/'), true);
    // Réponses mal formées ou en erreur : rien.
    instance.cosmetics = () => ({ css: 'x'.repeat(256 * 1024 + 1), autre: '' });
    assert.equal(await host.cosmetics(page), '');
    instance.cosmetics = () => {
      throw new Error('panne');
    };
    assert.equal(await host.cosmetics(page), '');
    instance.toggleSite = async () => 'oui' as never;
    assert.equal(await host.toggleSite('https://site/'), false);
    assert.ok(logs.some((l) => /mire\.p\/e \(cosmetics\) : panne/.test(l)));
    // Plugin désactivé : plus de relevé demandé aux pages, plus de bouclier.
    plugins.sync([]);
    assert.equal(host.wantsCosmetics(), false);
    assert.equal(host.togglesSite(), false);
    assert.equal(await host.cosmetics(page), '');
    // Un plugin sans ces crochets n'en a pas non plus.
    plugins.sync([{ pluginId: 'mire.p', id: 'e', instance: { id: 'e', attach() {}, detach() {} } }]);
    assert.equal(host.wantsCosmetics(), false);
    assert.equal(host.togglesSite(), false);
  });

  test('script d’avant-page borné : au-delà, rien n’est exécuté', () => {
    const logs: string[] = [];
    const plugins = createPluginExtensions({ nativeUserAgent: 'UA', pageUrl: () => '', log: (m) => logs.push(m) });
    let code = 'x();';
    const host = createWebExtensions(
      plugins.sync([{ pluginId: 'mire.p', id: 'e', instance: { id: 'e', attach() {}, detach() {}, beforePageScript: () => code } }]),
    );
    host.attach(fakeSession());
    assert.equal(host.beforePageScript('https://site/'), 'try {\nx();\n} catch (e) {}');
    code = 'x'.repeat(BEFORE_PAGE_MAX + 1);
    assert.equal(host.beforePageScript('https://site/'), '');
    assert.ok(logs.some((l) => /beforePageScript/.test(l)));
  });
});
