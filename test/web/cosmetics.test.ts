// Masquage d'après la page (P5-17b), avec une page et un cadre factices : relevé vérifié, adresse lue sur le cadre,
// émetteur limité aux vues web de Mire et à leur cadre principal, débit borné, CSS borné et inséré seulement dans le
// cadre qui l'a demandé, s'il montre toujours la même page.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { COSMETIC_LIMITS, COSMETICS_CHANNEL, cosmeticCss, cosmeticPage, createRateLimit, setupCosmetics, setupWebSession } from '../../src/main/web/index.ts';

type Any = any;

const SES = { storagePath: '/donnees/Partitions/web' };

function page({ session = SES as unknown, url = 'https://site.example/' } = {}) {
  const inserted: Any[] = [];
  const frame = { url, processId: 4, routingId: 1, isDestroyed: () => false };
  const wc = {
    session,
    mainFrame: frame as unknown,
    destroyed: false,
    getURL: () => frame.url,
    isDestroyed: () => wc.destroyed,
    insertCSS: async (css: string, o: unknown) => void inserted.push([css, o]),
  };
  return { wc, frame, inserted };
}

function setup(css: (p: Any) => string | Promise<string> = () => '.pub{display:none!important}', rateLimit?: (k: string) => boolean) {
  const handlers: Record<string, (event: Any, payload: unknown) => void> = {};
  const seen: Any[] = [];
  setupCosmetics({
    ipcMain: { on: (ch, l) => void (handlers[ch] = l) },
    session: SES,
    cosmetics: async (p) => (seen.push(p), css(p)),
    rateLimit,
    log: () => {},
  });
  const send = async (event: Any, payload: unknown) => {
    handlers[COSMETICS_CHANNEL](event, payload);
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { send, seen };
}

const relevé = { first: false, classes: ['pub'], ids: ['banniere'], hrefs: ['https://regie.example/'] };

describe('relevé de la page', () => {
  test('vérifié : types, nombre et longueur des textes ; adresse du cadre seulement http(s)', () => {
    assert.deepEqual(cosmeticPage('https://a/', { first: true }), { url: 'https://a/', first: true, classes: [], ids: [], hrefs: [] });
    assert.deepEqual(cosmeticPage('https://a/', relevé), { url: 'https://a/', ...relevé });
    for (const bad of [
      null,
      'texte',
      { classes: [] },
      { first: 'oui' },
      { first: false, classes: 'pub' },
      { first: false, ids: [42] },
      { first: false, ids: [''] },
      { first: false, classes: ['x'.repeat(COSMETIC_LIMITS.name + 1)] },
      { first: false, hrefs: ['x'.repeat(COSMETIC_LIMITS.href + 1)] },
      { first: false, classes: Array.from({ length: COSMETIC_LIMITS.items + 1 }, (_, i) => `c${i}`) },
    ])
      assert.equal(cosmeticPage('https://a/', bad), null, JSON.stringify(bad)?.slice(0, 60));
    for (const url of ['file:///etc/', 'mire-plugin://x/', 'about:blank', '']) assert.equal(cosmeticPage(url, relevé), null);
  });

  test('CSS d’une extension : un texte borné, sinon rien', () => {
    assert.equal(cosmeticCss({ css: 'a{}' }), 'a{}');
    assert.equal(cosmeticCss({ css: 'x'.repeat(COSMETIC_LIMITS.css + 1) }), '');
    assert.equal(cosmeticCss({ css: 42 }), '');
    assert.equal(cosmeticCss('a{}'), '');
    assert.equal(cosmeticCss(undefined), '');
  });

  test('débit par cadre, sur une fenêtre de temps', () => {
    let now = 0;
    const allow = createRateLimit(2, 1000, () => now);
    assert.deepEqual([allow('a'), allow('a'), allow('a'), allow('b')], [true, true, false, true]);
    now = 1000;
    assert.equal(allow('a'), true);
  });
});

describe('canal du masquage', () => {
  test('vue web de Mire, cadre principal : CSS inséré dans ce cadre, adresse lue sur le cadre', async () => {
    const { send, seen } = setup();
    const p = page();
    await send({ sender: p.wc, senderFrame: p.frame }, { ...relevé, url: 'https://ailleurs.example/' });
    assert.deepEqual(seen, [{ url: 'https://site.example/', ...relevé }]);
    assert.deepEqual(p.inserted, [['.pub{display:none!important}', { cssOrigin: 'user' }]]);
  });

  test('fenêtre de Mire, cadre secondaire, relevé mal formé, page fermée : rien n’est fait', async () => {
    const { send, seen } = setup();
    const main = page({ session: { storagePath: '/donnees' } });
    await send({ sender: main.wc, senderFrame: main.frame }, relevé);
    const sub = page();
    await send({ sender: sub.wc, senderFrame: { ...sub.frame, routingId: 2 } }, relevé);
    const bad = page();
    await send({ sender: bad.wc, senderFrame: bad.frame }, { first: false, classes: [1] });
    await send({ sender: undefined, senderFrame: bad.frame }, relevé);
    await send({ sender: bad.wc, senderFrame: null }, relevé);
    assert.deepEqual(seen, []);
    assert.deepEqual([main.inserted, sub.inserted, bad.inserted], [[], [], []]);
  });

  test('CSS vide ou trop gros, page changée ou fermée entre-temps : rien n’est inséré', async () => {
    let answer = '';
    const p = page();
    const { send } = setup(() => answer);
    await send({ sender: p.wc, senderFrame: p.frame }, relevé);
    answer = 'x'.repeat(COSMETIC_LIMITS.css + 1);
    await send({ sender: p.wc, senderFrame: p.frame }, relevé);
    const moved = page();
    const { send: sendMoved } = setup(() => {
      moved.frame.url = 'https://autre.example/';
      return 'a{}';
    });
    await sendMoved({ sender: moved.wc, senderFrame: moved.frame }, relevé);
    const closed = page();
    const { send: sendClosed } = setup(() => {
      closed.wc.destroyed = true;
      return 'a{}';
    });
    await sendClosed({ sender: closed.wc, senderFrame: closed.frame }, relevé);
    assert.deepEqual([p.inserted, moved.inserted, closed.inserted], [[], [], []]);
  });

  test('au-delà du débit d’un cadre, les relevés sont ignorés', async () => {
    const p = page();
    const { send, seen } = setup(undefined, createRateLimit(2, 60_000));
    for (let i = 0; i < 5; i++) await send({ sender: p.wc, senderFrame: p.frame }, relevé);
    assert.equal(seen.length, 2);
  });

  test('canal d’avant-page : script et relevé demandé seulement si une extension masque ; rien pour la fenêtre de Mire', () => {
    const ipc: Record<string, (event: Any, ...a: unknown[]) => void> = {};
    let wants = false;
    const session = {
      ...SES,
      on() {},
      setPermissionRequestHandler() {},
      setPermissionCheckHandler() {},
      registerPreloadScript() {},
      webRequest: { onBeforeRequest() {}, onBeforeSendHeaders() {}, onHeadersReceived() {} },
    };
    setupWebSession({
      session: session as never,
      ipcMain: { on: (ch, l) => void (ipc[ch] = l) },
      preloadPath: '/web-preload.js',
      onDownload() {},
      takeMagnet: () => false,
      permissions: { handles: (_p): _p is never => false, request() {}, check: () => false },
      extensions: { attach() {}, beforePageScript: () => 'code();', wantsCosmetics: () => wants, cosmetics: async () => '' },
    });
    const ask = (sender: unknown) => {
      const event: Any = { sender };
      ipc['mire:before-page'](event, 'https://site.example/');
      return event.returnValue;
    };
    const view = page({ session });
    assert.deepEqual(ask(view.wc), { script: 'code();', cosmetics: false });
    wants = true;
    assert.deepEqual(ask(view.wc), { script: 'code();', cosmetics: true });
    assert.deepEqual(ask(page({ session: { storagePath: '/donnees' } }).wc), { script: '', cosmetics: false });
    assert.equal(typeof ipc[COSMETICS_CHANNEL], 'function');
  });
});
