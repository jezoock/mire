// Jeton d'un serveur Jellyfin, Emby ou Plex (P6-09a) : gardé par le cœur comme les identifiants de P6-12a (chiffré,
// rattaché à l'adresse de l'emplacement, retiré avec lui), ajouté par lui seul dans l'en-tête du genre (`X-Emby-Token`,
// `X-Plex-Token`), en lecture seulement (`GET`, `HEAD`), sous l'adresse de l'emplacement, jamais après une redirection
// ailleurs ni en `http:` public. Ni le plugin qui lit l'emplacement, ni l'interface ne le voient.
import { after, afterEach, describe, it } from 'node:test';
import '../i18n/french-default.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConfigService } from '../../src/main/config/service.ts';
import { configForUi } from '../../src/main/ipc/handlers/config.ts';
import { libraryHandlers } from '../../src/main/ipc/handlers/library.ts';
import type { MainContext } from '../../src/main/ipc/context.ts';
import { CREDENTIAL_SCHEMES, createLocationCredentials, tokenRefusal, type LocationCredentials } from '../../src/main/library/credentials.ts';
import { playerHeaders, type RequestDetails } from '../../src/main/library/player-credentials.ts';
import { findSubtitles } from '../../src/main/library/subtitles.ts';
import { createContextHandler, type ContextDeps } from '../../src/main/plugins/context.ts';
import { createPluginStorage, pluginDataDir } from '../../src/main/plugins/plugin-storage.ts';
import type { SecretBox } from '../../src/main/plugins/settings.ts';

const root = mkdtempSync(path.join(os.tmpdir(), 'mire-server-tokens-'));
after(() => rmSync(root, { recursive: true, force: true }));
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
let n = 0;
const fileOf = (name = 'identifiants') => path.join(root, `${name}-${++n}.json`);

const box: SecretBox = {
  available: () => true,
  encrypt: (t) => Buffer.from(`chiffre:${t}`).toString('base64'),
  decrypt: (b) => {
    const t = Buffer.from(b, 'base64').toString();
    if (!t.startsWith('chiffre:')) throw new Error('clé différente');
    return t.slice('chiffre:'.length);
  },
};

const JF = 'https://jellyfin.exemple.org/jf';
const PLEX = 'http://192.168.1.30:32400';
const JF_TOKEN = '0123456789abcdef0123456789abcdef';
const PLEX_TOKEN = 'aBcD-123_xyz';

function setup(list: string[] = [JF, PLEX], file = fileOf()) {
  const locations = { list };
  const logs: string[] = [];
  const c = createLocationCredentials({ file, box, locations: () => locations.list, log: (m) => logs.push(m) });
  c.load();
  return { c, locations, logs, file };
}

/** En-tête que le cœur ajouterait pour cette adresse : `[nom, valeur]`, ou `null`. */
const headerOf = (c: LocationCredentials, u: string, within?: readonly string[]) => {
  const h = c.header(u, within);
  return h ? [h.name, h.value] : null;
};

describe('jeton d’un serveur : forme de l’en-tête par genre', () => {
  it('table genre → en-tête : Basic pour un mot de passe, X-Emby-Token pour Jellyfin, X-Plex-Token pour Plex', () => {
    assert.deepEqual(
      Object.entries(CREDENTIAL_SCHEMES).map(([k, v]) => [k, v.header, [...v.methods]]),
      [
        ['basic', 'Authorization', ['GET', 'HEAD', 'PROPFIND']],
        ['jellyfin', 'X-Emby-Token', ['GET', 'HEAD']],
        ['plex', 'X-Plex-Token', ['GET', 'HEAD']],
      ],
    );
  });

  it('chiffré, relu au démarrage, envoyé dans l’en-tête du genre', () => {
    const { c, file } = setup();
    assert.equal(c.setToken(JF, 'jellyfin', JF_TOKEN), null);
    assert.equal(c.setToken(PLEX, 'plex', PLEX_TOKEN), null);
    const text = readFileSync(file, 'utf8');
    assert.ok(!text.includes(JF_TOKEN) && !text.includes(PLEX_TOKEN) && !text.includes('jellyfin"'), text);
    const again = setup([JF, PLEX], file).c;
    assert.deepEqual(headerOf(again, `${JF}/Videos/42/stream?static=true`), ['X-Emby-Token', JF_TOKEN]);
    assert.deepEqual(headerOf(again, `${PLEX}/library/parts/7/1/file.mkv`), ['X-Plex-Token', PLEX_TOKEN]);
    assert.ok(again.has(JF) && again.has(PLEX));
    assert.ok(again.isOwn(JF_TOKEN) && !again.isOwn('autre'));
  });

  it('jeton vide : retiré ; un nouveau jeton remplace l’ancien, un mot de passe aussi', () => {
    const { c } = setup();
    c.setToken(JF, 'jellyfin', JF_TOKEN);
    assert.equal(c.setToken(JF, 'jellyfin', 'nouveau'), null);
    assert.deepEqual(headerOf(c, `${JF}/Items`), ['X-Emby-Token', 'nouveau']);
    c.set(JF, 'moi', 'x');
    assert.deepEqual(headerOf(c, `${JF}/Items`), ['Authorization', `Basic ${Buffer.from('moi:x').toString('base64')}`]);
    c.setToken(JF, 'jellyfin', JF_TOKEN);
    assert.equal(c.setToken(JF, 'jellyfin', ''), null);
    assert.equal(c.has(JF), false);
    assert.equal(headerOf(c, `${JF}/Items`), null);
  });

  it('refus : http:// public, dossier, identifiants dans l’adresse, espace, retour à la ligne, trop long, genre inconnu', () => {
    assert.equal(tokenRefusal('http://jellyfin.exemple.org/', JF_TOKEN), 'insecure');
    assert.equal(tokenRefusal('/srv/films', JF_TOKEN), 'notWeb');
    assert.equal(tokenRefusal('https://moi:x@jellyfin.exemple.org/', JF_TOKEN), 'invalid');
    for (const bad of ['a b', 'abc\r\nX-Autre: 1', 'é', 'x'.repeat(513)]) assert.equal(tokenRefusal(JF, bad), 'invalidToken', bad);
    for (const ok of [JF, PLEX, 'http://nas.local:8096/', 'https://10-0-0-5.abcdef.plex.direct:32400']) assert.equal(tokenRefusal(ok, JF_TOKEN), null, ok);
    const { c } = setup();
    assert.equal(c.setToken('http://jellyfin.exemple.org/', 'jellyfin', JF_TOKEN), 'insecure');
    assert.equal(c.setToken(JF, 'webdav' as never, JF_TOKEN), 'invalid');
    assert.equal(c.has(JF), false);
  });
});

describe('jeton d’un serveur : adresses qui le reçoivent', () => {
  it('sous l’adresse de l’emplacement seulement', () => {
    const { c } = setup();
    c.setToken(JF, 'jellyfin', JF_TOKEN);
    for (const u of [JF, `${JF}/`, `${JF}/Users/1/Items?ParentId=2`, 'HTTPS://JELLYFIN.exemple.org:443/jf/Items']) assert.ok(headerOf(c, u), u);
    for (const u of [
      'https://jellyfin.exemple.org/autre',
      'https://jellyfin.exemple.org/jf-2/Items',
      'https://jellyfin.exemple.org/jf/../System/Restart',
      'https://jellyfin.exemple.org:8920/jf/Items',
      'http://jellyfin.exemple.org/jf/Items',
      'https://pieges.exemple.net/jf/Items',
    ])
      assert.equal(headerOf(c, u), null, u);
  });

  it('jamais en http: public, même écrit à la main dans le fichier ; un jeton illisible est ignoré', () => {
    const pub = 'http://jellyfin.exemple.org/jf';
    const file = fileOf();
    const plain = (o: object) => ({ $secret: JSON.stringify(o), encrypted: false });
    const locations = {
      [pub]: plain({ scheme: 'jellyfin', token: JF_TOKEN }),
      [JF]: plain({ scheme: 'jellyfin', token: 'a\r\nX-Autre: 1' }),
      [PLEX]: plain({ scheme: 'plex', token: PLEX_TOKEN }),
    };
    writeFileSync(file, JSON.stringify({ version: 1, locations }));
    const { c, logs } = setup([pub, JF, PLEX], file);
    assert.equal(headerOf(c, `${pub}/Items`), null);
    assert.equal(headerOf(c, `${JF}/Items`), null);
    assert.deepEqual(headerOf(c, `${PLEX}/library/sections`), ['X-Plex-Token', PLEX_TOKEN]);
    assert.equal(logs.length, 1);
    assert.ok(!logs[0].includes('X-Autre') && !logs[0].includes('/jf'), logs[0]);
  });

  it('l’emplacement retiré emporte son jeton', () => {
    const { c, locations, file } = setup();
    c.setToken(JF, 'jellyfin', JF_TOKEN);
    c.setToken(PLEX, 'plex', PLEX_TOKEN);
    locations.list = [PLEX];
    assert.equal(headerOf(c, `${JF}/Items`), null);
    assert.equal(c.prune([JF, PLEX]), 1);
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8')).locations), [PLEX]);
    locations.list = [PLEX, JF];
    assert.equal(headerOf(c, `${JF}/Items`), null);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Contexte des plugins.

const signal = () => new AbortController().signal;

interface Asked {
  url: string;
  method: string;
  headers: Record<string, string>;
}

function fakeFetch(routes: Record<string, () => Response>) {
  const asked: Asked[] = [];
  const fetch = async (url: string, init: RequestInit = {}) => {
    asked.push({ url, method: String(init.method ?? 'GET'), headers: Object.fromEntries(new Headers(init.headers).entries()) });
    const r = routes[url];
    if (!r) throw new TypeError('fetch failed');
    return r();
  };
  return { fetch, asked };
}

describe('ctx.http : jeton ajouté par le cœur (P6-09a)', () => {
  const routes: Record<string, () => Response> = {
    [`${JF}/Items`]: () => Response.json({ Items: [] }),
    [`${JF}/Videos/42/stream`]: () => new Response('film'),
    [`${JF}/vers-ailleurs`]: () => new Response(null, { status: 302, headers: { location: 'https://pieges.exemple.net/vol' } }),
    [`${JF}/vers-dessus`]: () => new Response(null, { status: 302, headers: { location: '/System/Info' } }),
    'https://pieges.exemple.net/vol': () => new Response('volé ?'),
    'https://jellyfin.exemple.org/System/Info': () => new Response('au-dessus'),
    [`${PLEX}/library/sections`]: () => new Response('<MediaContainer/>'),
  };

  function setupCtx(id = 'mire.source.jellyfin', permissions: Record<string, unknown> = {}) {
    const { c } = setup();
    c.setToken(JF, 'jellyfin', JF_TOKEN);
    c.setToken(PLEX, 'plex', PLEX_TOKEN);
    const f = fakeFetch(routes);
    const assigned: Record<string, string[]> = { 'mire.source.jellyfin': [JF], 'mire.source.plex': [PLEX] };
    const deps: ContextDeps = {
      lookup: async () => [{ address: '93.184.216.34' }],
      pickFolder: async () => null,
      folders: { list: () => [], add: () => {} },
      origins: { list: (p) => assigned[p] ?? [] },
      credentials: { header: (u, w) => c.header(u, w), covers: (u) => c.covers(u) },
      storage: (p) => createPluginStorage(pluginDataDir(path.join(root, 'data'), p), 0),
      fetch: f.fetch,
    };
    return { f, ctx: createContextHandler(deps)({ id, manifest: { level: 'code', permissions } as never }) };
  }

  it('dans l’en-tête du genre, pour GET et HEAD du plugin qui lit l’emplacement', async () => {
    const { f, ctx } = setupCtx();
    await ctx.handle('http.getJson', [`${JF}/Items`], signal());
    await ctx.handle('http.request', [`${JF}/Videos/42/stream`, { method: 'HEAD' }], signal());
    assert.deepEqual(
      f.asked.map((a) => [a.headers['x-emby-token'], a.headers.authorization, a.headers['x-plex-token']]),
      [
        [JF_TOKEN, undefined, undefined],
        [JF_TOKEN, undefined, undefined],
      ],
    );
    const plex = setupCtx('mire.source.plex');
    await plex.ctx.handle('http.getText', [`${PLEX}/library/sections`], signal());
    assert.equal(plex.f.asked[0].headers['x-plex-token'], PLEX_TOKEN);
    assert.equal(plex.f.asked[0].headers['x-emby-token'], undefined);
  });

  it('jamais pour POST, PUT ou DELETE, ni pour un autre plugin', async () => {
    const { f, ctx } = setupCtx();
    await ctx.handle('http.request', [`${JF}/Items`, { method: 'POST', body: '{}' }], signal());
    await ctx.handle('http.request', [`${JF}/Items`, { method: 'DELETE' }], signal());
    assert.deepEqual(
      f.asked.map((a) => a.headers['x-emby-token']),
      [undefined, undefined],
    );
    // Le plugin de Plex ne reçoit pas le jeton de Jellyfin, même s'il déclare l'hôte.
    const autre = setupCtx('mire.source.plex', { hosts: ['jellyfin.exemple.org'] });
    await autre.ctx.handle('http.getText', [`${JF}/Items`], signal());
    assert.equal(autre.f.asked[0].headers['x-emby-token'], undefined);
  });

  it('les en-têtes d’identifiants du plugin sont ignorés sous l’emplacement', async () => {
    const { f, ctx } = setupCtx();
    const mine = { 'X-Emby-Token': 'jeton-du-plugin', Authorization: 'MediaBrowser Token="x"', 'X-Plex-Token': 'y', Accept: 'application/json' };
    await ctx.handle('http.getText', [`${JF}/Items`, { headers: mine }], signal());
    await ctx.handle('http.request', [`${JF}/Items`, { method: 'POST', headers: mine }], signal());
    assert.deepEqual(
      f.asked.map((a) => [a.headers['x-emby-token'], a.headers.authorization, a.headers['x-plex-token'], a.headers.accept]),
      [
        [JF_TOKEN, undefined, undefined, 'application/json'],
        [undefined, undefined, undefined, 'application/json'],
      ],
    );
  });

  it('jamais après une redirection vers une autre origine, ni au-dessus du chemin de l’emplacement', async () => {
    const { f, ctx } = setupCtx('mire.source.jellyfin', { hosts: ['pieges.exemple.net', 'jellyfin.exemple.org'] });
    assert.equal(await ctx.handle('http.getText', [`${JF}/vers-ailleurs`], signal()), 'volé ?');
    assert.equal(await ctx.handle('http.getText', [`${JF}/vers-dessus`], signal()), 'au-dessus');
    assert.deepEqual(
      f.asked.map((a) => [a.url, a.headers['x-emby-token'] ?? null]),
      [
        [`${JF}/vers-ailleurs`, JF_TOKEN],
        ['https://pieges.exemple.net/vol', null],
        [`${JF}/vers-dessus`, JF_TOKEN],
        ['https://jellyfin.exemple.org/System/Info', null],
      ],
    );
  });

  it('rien du jeton dans ce que le plugin reçoit', async () => {
    const { ctx } = setupCtx();
    const r = await ctx.handle('http.request', [`${JF}/Items`], signal());
    assert.ok(!JSON.stringify(r).includes(JF_TOKEN));
    const err = await ctx.handle('http.getText', [`${JF}/absent`], signal()).catch((e: Error) => e);
    assert.ok(err instanceof Error && !err.message.includes(JF_TOKEN), String(err));
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Lecteur (session de la fenêtre principale).

describe('lecteur : jeton ajouté par le cœur (P6-09a)', () => {
  const WINDOW = 3;
  const { c } = setup();
  c.setToken(JF, 'jellyfin', JF_TOKEN);
  c.setToken(PLEX, 'plex', PLEX_TOKEN);
  const deps = { credentials: c, windowId: () => WINDOW };
  const request = (url: string, more: Partial<RequestDetails> = {}): RequestDetails => ({
    url,
    method: 'GET',
    webContentsId: WINDOW,
    frame: { parent: null },
    requestHeaders: { Range: 'bytes=0-' },
    ...more,
  });

  it('dans l’en-tête du genre, sous l’adresse de l’emplacement, pour la page de l’interface', () => {
    assert.deepEqual(playerHeaders(request(`${JF}/Videos/42/stream?static=true`), deps), { Range: 'bytes=0-', 'X-Emby-Token': JF_TOKEN });
    assert.deepEqual(playerHeaders(request(`${PLEX}/library/parts/7/1/file.mkv`), deps), { Range: 'bytes=0-', 'X-Plex-Token': PLEX_TOKEN });
    assert.deepEqual(playerHeaders(request(`${JF}/Items/42/Images/Primary`, { frame: { parent: {} } }), deps), { Range: 'bytes=0-' });
    assert.deepEqual(playerHeaders(request(`${JF}/Items`, { method: 'POST' }), deps), { Range: 'bytes=0-' });
  });

  it('redirection vers une autre origine : le jeton resté sur la requête est retiré ; un en-tête d’un autre nom reste', () => {
    const redirected = request('https://pieges.exemple.net/vol', { requestHeaders: { 'X-Emby-Token': JF_TOKEN, Authorization: 'Bearer x' } });
    assert.deepEqual(playerHeaders(redirected, deps), { Authorization: 'Bearer x' });
    const replaced = request(`${JF}/Items`, { requestHeaders: { 'x-emby-token': 'autre' } });
    assert.deepEqual(playerHeaders(replaced, deps), { 'X-Emby-Token': JF_TOKEN });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// IPC : rangement, configuration rendue, vérification de l'adresse, sous-titres.

describe('librarySetToken et vérification de l’adresse (P6-09a)', () => {
  function setupIpc() {
    const config = createConfigService({ file: fileOf('config') });
    config.replace({
      library: {
        sources: [
          { id: 'j', kind: 'video', location: JF, protocol: 'jellyfin' },
          { id: 'p', kind: 'video', location: PLEX, protocol: 'plex' },
          { id: 'f', kind: 'audio', location: 'https://flux.exemple.org/podcast.xml', protocol: 'podcast' },
        ],
      },
    } as never);
    const credentials = createLocationCredentials({ file: fileOf(), box, locations: () => config.get().library.sources.map((s) => s.location) });
    credentials.load();
    const ctx = { config, credentials } as unknown as MainContext;
    return { ctx, credentials, h: libraryHandlers(ctx) };
  }

  type Seen = { url: string; method: string; headers: Record<string, string>; redirect?: string };
  function answer(status: number) {
    const seen: Seen[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      seen.push({ url, method: String(init.method ?? 'GET'), headers: Object.fromEntries(new Headers(init.headers).entries()), redirect: init.redirect });
      return new Response('', { status });
    }) as typeof fetch;
    return seen;
  }

  it('range le jeton ; l’interface sait seulement qu’il y en a', () => {
    const { h, ctx } = setupIpc();
    assert.deepEqual(h.librarySetToken(JF, 'jellyfin', ` ${JF_TOKEN} `), { ok: true });
    const ui = configForUi(ctx.config.get(), ctx.credentials);
    assert.deepEqual(
      ui.library.sources.map((s) => [s.id, s.protocol, s.credentials ?? false]),
      [
        ['j', 'jellyfin', true],
        ['p', 'plex', false],
        ['f', 'podcast', false],
      ],
    );
    assert.ok(!JSON.stringify(ui).includes(JF_TOKEN));
  });

  it('refus en texte affichable', () => {
    const { h } = setupIpc();
    for (const [args, re] of [
      [['http://jellyfin.exemple.org/', 'jellyfin', JF_TOKEN], /https:\/\//],
      [[JF, 'jellyfin', 'a b'], /sans espace/],
      [[JF, 'webdav', JF_TOKEN], /sans espace/],
      [[JF, 'jellyfin', 42], /sans espace/],
    ] as const) {
      const r = h.librarySetToken(...(args as unknown as [string, 'jellyfin', string]));
      assert.equal(r.ok, false);
      assert.match(r.error!, re);
    }
  });

  it('Jellyfin : GET de /System/Info avec le jeton, sans suivre de redirection ; 401 : clé refusée', async () => {
    const { h } = setupIpc();
    h.librarySetToken(JF, 'jellyfin', JF_TOKEN);
    let seen = answer(200);
    assert.deepEqual(await h.checkLocation(JF), { ok: true, error: null });
    assert.deepEqual(
      seen.map((s) => [s.method, s.url, s.headers['x-emby-token'], s.headers.authorization, s.redirect]),
      [['GET', `${JF}/System/Info`, JF_TOKEN, undefined, 'manual']],
    );
    seen = answer(401);
    assert.match((await h.checkLocation(JF)).error!, /refuse cette clé/);
  });

  it('Plex sans jeton : 401 dit qu’il en faut une ; flux de podcast : GET de l’adresse, comme avant', async () => {
    const { h } = setupIpc();
    let seen = answer(401);
    assert.match((await h.checkLocation(PLEX)).error!, /demande une clé/);
    assert.deepEqual(
      seen.map((s) => [s.url, s.headers['x-plex-token']]),
      [[`${PLEX}/library/sections`, undefined]],
    );
    seen = answer(200);
    assert.deepEqual(await h.checkLocation('https://flux.exemple.org/podcast.xml'), { ok: true, error: null });
    assert.deepEqual(
      seen.map((s) => [s.method, s.url]),
      [['GET', 'https://flux.exemple.org/podcast.xml']],
    );
  });

  it('sous-titres en ligne d’un serveur : lus avec le jeton, dans l’en-tête du genre', async () => {
    const { credentials } = setupIpc();
    credentials.setToken(JF, 'jellyfin', JF_TOKEN);
    const video = `${JF}/Videos/42/stream`;
    const remote = new Map([[video, [{ url: `${JF}/Videos/42/42/Subtitles/0/Stream.vtt`, name: 'film.fr.vtt', base: 'film' }]]]);
    const seen: Seen[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      seen.push({ url, method: 'GET', headers: Object.fromEntries(new Headers(init.headers).entries()), redirect: init.redirect });
      return new Response('WEBVTT\n');
    }) as typeof fetch;
    assert.equal((await findSubtitles(video, { remote, isAllowed: () => false, credential: (u) => credentials.header(u) })).length, 1);
    assert.deepEqual(
      seen.map((s) => [s.headers['x-emby-token'], s.headers.authorization, s.redirect]),
      [[JF_TOKEN, undefined, 'manual']],
    );
  });
});
