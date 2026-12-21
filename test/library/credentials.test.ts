// Identifiants d'un emplacement de la bibliothèque (P6-12a) : gardés par le cœur, chiffrés, rattachés à l'adresse de
// l'emplacement, envoyés seulement sous cette adresse (même origine, chemin égal ou en dessous), en `https:` ou vers
// le réseau local, et retirés avec l'emplacement. Un plugin ne les lit jamais et ne peut pas les remplacer.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { basicAuthorization, createLocationCredentials, credentialRefusal, type LocationCredentials } from '../../src/main/library/credentials.ts';
import { createContextHandler, type ContextDeps } from '../../src/main/plugins/context.ts';
import { createPluginStorage, pluginDataDir } from '../../src/main/plugins/plugin-storage.ts';
import type { SecretBox } from '../../src/main/plugins/settings.ts';

const root = mkdtempSync(path.join(os.tmpdir(), 'mire-credentials-'));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const fileOf = () => path.join(root, `identifiants-${++n}.json`);

const box: SecretBox = {
  available: () => true,
  encrypt: (t) => Buffer.from(`chiffre:${t}`).toString('base64'),
  decrypt: (b) => {
    const t = Buffer.from(b, 'base64').toString();
    if (!t.startsWith('chiffre:')) throw new Error('clé différente');
    return t.slice('chiffre:'.length);
  },
};

const DAV = 'https://cloud.exemple.org/remote.php/dav/files/moi/Films';
const NAS = 'http://192.168.1.20:8080/partage';
const AUTH = basicAuthorization('moi', 'mot de passe é:1');

/** Valeur de l'en-tête que le cœur ajouterait pour cette adresse, ou `null`. */
const authOf = (c: LocationCredentials, u: string, within?: readonly string[]) => c.header(u, within)?.value ?? null;

function setup(list: string[] = [DAV, NAS], b: SecretBox = box, file = fileOf()) {
  const locations = { list };
  const logs: string[] = [];
  const c = createLocationCredentials({ file, box: b, locations: () => locations.list, log: (m) => logs.push(m) });
  c.load();
  return { c, locations, logs, file };
}

describe('identifiants d’un emplacement : rangement', () => {
  it('chiffrés quand le système le permet, jamais en clair dans le fichier', () => {
    const { c, file } = setup();
    assert.equal(c.set(DAV, 'moi', 'mot de passe é:1'), null);
    const text = readFileSync(file, 'utf8');
    assert.ok(!text.includes('mot de passe') && !text.includes('moi"'), text);
    assert.ok(c.has(DAV));
    assert.equal(authOf(c, `${DAV}/Am%C3%A9lie.mkv`), AUTH);
    // Relus d'un nouveau démarrage.
    const again = setup([DAV, NAS], box, file).c;
    assert.equal(authOf(again, `${DAV}/a.mkv`), AUTH);
  });

  it('sans chiffrement du système : gardés tels quels (comme les réglages secrets des plugins)', () => {
    const plain: SecretBox = { available: () => false, encrypt: () => assert.fail(), decrypt: () => assert.fail() };
    const { c, file } = setup([DAV], plain);
    assert.equal(c.set(DAV, 'moi', 'x'), null);
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).locations[DAV].encrypted, false);
    assert.equal(authOf(c, `${DAV}/a.mkv`), basicAuthorization('moi', 'x'));
  });

  it('illisibles (autre machine) : oubliés, sans rien écrire de secret au journal', () => {
    const { c, file } = setup([DAV]);
    c.set(DAV, 'moi', 'secret-42');
    const other: SecretBox = { ...box, decrypt: () => assert.fail('clé différente') as never };
    const { c: again, logs } = setup([DAV], other, file);
    assert.equal(again.has(DAV), false);
    assert.equal(authOf(again, `${DAV}/a.mkv`), null);
    assert.equal(logs.length, 1);
    assert.ok(!logs[0].includes('secret-42') && !logs[0].includes('moi') && !logs[0].includes('/remote.php'), logs[0]);
  });

  it('fichier illisible : mis de côté, rien n’est envoyé', () => {
    const file = fileOf();
    writeFileSync(file, '{ pas du json');
    const { c, logs } = setup([DAV], box, file);
    assert.equal(authOf(c, `${DAV}/a.mkv`), null);
    assert.equal(logs.length, 1);
  });

  it('identifiant et mot de passe vides : retirés', () => {
    const { c } = setup();
    c.set(DAV, 'moi', 'x');
    assert.equal(c.set(DAV, '', ''), null);
    assert.equal(c.has(DAV), false);
    assert.equal(authOf(c, `${DAV}/a.mkv`), null);
  });
});

describe('identifiants d’un emplacement : refus', () => {
  it('http: public refusé ; https:, et http: du réseau local, acceptés', () => {
    assert.equal(credentialRefusal('http://cloud.exemple.org/dav/', 'moi', 'x'), 'insecure');
    assert.equal(credentialRefusal('http://93.184.216.34/dav/', 'moi', 'x'), 'insecure');
    for (const ok of [DAV, NAS, 'http://nas.local/dav/', 'http://nas/dav/', 'http://[fd00::2]/dav/', 'https://93.184.216.34/dav/'])
      assert.equal(credentialRefusal(ok, 'moi', 'x'), null, ok);
  });

  it('dossier ou partage, identifiants dans l’adresse, identifiant invalide : refusés', () => {
    assert.equal(credentialRefusal('\\\\NAS\\Films', 'moi', 'x'), 'notWeb');
    assert.equal(credentialRefusal('smb://nas/films', 'moi', 'x'), 'notWeb');
    assert.equal(credentialRefusal('https://moi:x@cloud.exemple.org/dav/', 'moi', 'x'), 'invalid');
    assert.equal(credentialRefusal(DAV, 'moi:toi', 'x'), 'invalid');
    assert.equal(credentialRefusal(DAV, '', 'x'), 'invalid');
    assert.equal(credentialRefusal(DAV, 'moi', 'a\r\nX-Autre: 1'), 'invalid');
    assert.equal(credentialRefusal(DAV, 'm'.repeat(257), 'x'), 'invalid');
    const { c } = setup();
    assert.equal(c.set('http://cloud.exemple.org/dav/', 'moi', 'x'), 'insecure');
    assert.equal(c.has('http://cloud.exemple.org/dav/'), false);
  });
});

describe('identifiants d’un emplacement : adresses qui les reçoivent', () => {
  it('sous l’adresse de l’emplacement seulement : même origine exacte, chemin égal ou en dessous', () => {
    const { c } = setup();
    c.set(DAV, 'moi', 'mot de passe é:1');
    for (const u of [DAV, `${DAV}/`, `${DAV}/S%C3%A9rie/a.mkv`, 'HTTPS://CLOUD.exemple.org:443/remote.php/dav/files/moi/Films/b.mp4'])
      assert.equal(authOf(c, u), AUTH, u);
    for (const u of [
      'https://cloud.exemple.org/remote.php/dav/files/moi/Films-2/a.mkv',
      'https://cloud.exemple.org/remote.php/dav/files/moi/',
      'https://cloud.exemple.org/remote.php/dav/files/moi/Films/../Photos/a.jpg',
      'https://cloud.exemple.org/remote.php/dav/files/moi/Films/..%2FPhotos',
      'https://cloud.exemple.org:8443/remote.php/dav/files/moi/Films/a.mkv',
      'http://cloud.exemple.org/remote.php/dav/files/moi/Films/a.mkv',
      'https://autre.exemple.org/remote.php/dav/files/moi/Films/a.mkv',
      'https://moi:x@cloud.exemple.org/remote.php/dav/files/moi/Films/a.mkv',
      'pas une adresse',
    ])
      assert.equal(authOf(c, u), null, u);
  });

  it('http: vers le réseau local : envoyés ; jamais en http: public, même enregistrés', () => {
    const { c, file } = setup();
    c.set(NAS, 'moi', 'x');
    assert.equal(authOf(c, `${NAS}/a.mkv`), basicAuthorization('moi', 'x'));
    // Fichier écrit à la main pour une adresse publique en http: : jamais envoyés.
    const pub = 'http://cloud.exemple.org/dav';
    const stored = JSON.parse(readFileSync(file, 'utf8'));
    stored.locations[pub] = { $secret: JSON.stringify({ user: 'moi', password: 'x' }), encrypted: false };
    writeFileSync(file, JSON.stringify(stored));
    const again = setup([DAV, NAS, pub], box, file).c;
    assert.equal(authOf(again, `${pub}/a.mkv`), null);
  });

  it('emplacements imbriqués : ceux du plus précis', () => {
    const parent = 'https://cloud.exemple.org/remote.php/dav/files/moi';
    const { c } = setup([parent, DAV]);
    c.set(parent, 'parent', 'x');
    c.set(DAV, 'enfant', 'y');
    assert.equal(authOf(c, `${DAV}/a.mkv`), basicAuthorization('enfant', 'y'));
    assert.equal(authOf(c, `${parent}/Photos/b.jpg`), basicAuthorization('parent', 'x'));
    // Limités aux emplacements donnés (ceux que lit un plugin).
    assert.equal(authOf(c, `${DAV}/a.mkv`, [parent]), basicAuthorization('parent', 'x'));
    assert.equal(authOf(c, `${DAV}/a.mkv`, []), null);
  });

  it('un emplacement retiré de la configuration emporte ses identifiants', () => {
    const { c, locations, file } = setup();
    c.set(DAV, 'moi', 'x');
    c.set(NAS, 'moi', 'y');
    locations.list = [NAS];
    // Avant même le nettoyage : plus envoyés.
    assert.equal(authOf(c, `${DAV}/a.mkv`), null);
    assert.equal(c.prune(), 1);
    assert.equal(c.has(DAV), false);
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8')).locations), [NAS]);
    // Le même emplacement ajouté de nouveau : sans identifiants.
    locations.list = [NAS, DAV];
    assert.equal(authOf(c, `${DAV}/a.mkv`), null);
  });

  it('changement de configuration : seuls les emplacements retirés perdent leurs identifiants', () => {
    const { c, locations } = setup([NAS]);
    // Rangés juste avant l'ajout de leur emplacement (formulaire) : gardés par un changement qui ne les concerne pas.
    c.set(DAV, 'moi', 'x');
    c.set(NAS, 'moi', 'y');
    assert.equal(c.prune([NAS]), 0);
    locations.list = [NAS, DAV];
    assert.equal(authOf(c, `${DAV}/a.mkv`), basicAuthorization('moi', 'x'));
    locations.list = [DAV];
    assert.equal(c.prune([NAS, DAV]), 1);
    assert.deepEqual([c.has(DAV), c.has(NAS)], [true, false]);
  });

  it('isOwn reconnaît les en-têtes du cœur seulement', () => {
    const { c } = setup();
    c.set(DAV, 'moi', 'x');
    assert.ok(c.isOwn(basicAuthorization('moi', 'x')));
    assert.ok(!c.isOwn(basicAuthorization('moi', 'y')));
    assert.ok(!c.isOwn('Bearer abc'));
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Contexte des plugins : PROPFIND et identifiants ajoutés par le cœur.

const signal = () => new AbortController().signal;
const code = (e: unknown) => (e as { code?: string }).code;

interface Asked {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

function fakeFetch(routes: Record<string, (init: RequestInit) => Response>) {
  const asked: Asked[] = [];
  const fetch = async (url: string, init: RequestInit = {}) => {
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    asked.push({ url, method: String(init.method ?? 'GET'), headers, body: init.body as string | undefined });
    const r = routes[url];
    if (!r) throw new TypeError('fetch failed');
    return r(init);
  };
  return { fetch, asked };
}

function context(origins: Record<string, string[]>, deps: Partial<ContextDeps> = {}) {
  const all: ContextDeps = {
    lookup: async () => [{ address: '93.184.216.34' }],
    pickFolder: async () => null,
    folders: { list: () => [], add: () => {} },
    origins: { list: (id) => origins[id] ?? [] },
    storage: (id) => createPluginStorage(pluginDataDir(path.join(root, 'data'), id), 0),
    ...deps,
  };
  const forPlugin = createContextHandler(all);
  return (id = 'mire.source.webdav', permissions: Record<string, unknown> = {}) => forPlugin({ id, manifest: { level: 'code', permissions } as never });
}

describe('ctx.http : PROPFIND (P6-12a)', () => {
  const xml = '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getcontentlength/></d:prop></d:propfind>';

  it('accepté, avec son corps XML et l’en-tête Depth ; 207 rendu comme une réponse 2xx', async () => {
    const f = fakeFetch({ [`${DAV}/`]: () => new Response('<d:multistatus/>', { status: 207 }) });
    const c = context({ 'mire.source.webdav': [DAV] }, { fetch: f.fetch })();
    const r = (await c.handle(
      'http.request',
      [`${DAV}/`, { method: 'PROPFIND', headers: { Depth: '1', 'Content-Type': 'application/xml' }, body: xml }],
      signal(),
    )) as {
      status: number;
    };
    assert.equal(r.status, 207);
    assert.equal(await c.handle('http.getText', [`${DAV}/`, { method: 'propfind', headers: { depth: '0' } }], signal()), '<d:multistatus/>');
    assert.deepEqual(
      f.asked.map((a) => [a.method, a.headers.depth, a.headers['content-type'], a.body]),
      [
        ['PROPFIND', '1', 'application/xml', xml],
        ['PROPFIND', '0', undefined, undefined],
      ],
    );
  });

  it('mêmes règles d’hôtes que les autres verbes', async () => {
    const f = fakeFetch({ 'https://api.exemple.org/dav/': () => new Response('', { status: 207 }) });
    const c = context({}, { fetch: f.fetch })('org.exemple.p', { hosts: ['api.exemple.org'] });
    const r = (await c.handle('http.request', ['https://api.exemple.org/dav/', { method: 'PROPFIND' }], signal())) as { status: number };
    assert.equal(r.status, 207);
    for (const url of ['https://autre.exemple.org/dav/', 'http://192.168.1.20/dav/'])
      await assert.rejects(c.handle('http.request', [url, { method: 'PROPFIND' }], signal()), (e) => code(e) === 'refused', url);
    await assert.rejects(c.handle('http.request', ['https://api.exemple.org/dav/', { method: 'MKCOL' }], signal()), (e) => code(e) === 'plugin-error');
  });
});

describe('ctx.http : identifiants d’un emplacement ajoutés par le cœur (P6-12a)', () => {
  const routes: Record<string, (init: RequestInit) => Response> = {
    [`${DAV}/`]: () => new Response('<d:multistatus/>', { status: 207 }),
    [`${DAV}/a.mkv`]: () => new Response('film'),
    [`${DAV}/vers-ailleurs`]: () => new Response(null, { status: 302, headers: { location: 'https://pieges.exemple.net/vol' } }),
    [`${DAV}/vers-dessus`]: () => new Response(null, { status: 302, headers: { location: '/remote.php/dav/files/moi/' } }),
    [`${DAV}/vers-dedans`]: () => new Response(null, { status: 301, headers: { location: `${DAV}/a.mkv` } }),
    'https://pieges.exemple.net/vol': () => new Response('volé ?'),
    'https://cloud.exemple.org/remote.php/dav/files/moi/': () => new Response('au-dessus'),
    'https://api.exemple.org/v1': () => new Response('public'),
  };

  function setupCtx(
    id = 'mire.source.webdav',
    permissions: Record<string, unknown> = {},
    assigned: Record<string, string[]> = { 'mire.source.webdav': [DAV] },
  ) {
    const { c: creds } = setup([DAV]);
    creds.set(DAV, 'moi', 'mot de passe é:1');
    const f = fakeFetch(routes);
    const credentials = { header: (u: URL, w: readonly string[]) => creds.header(u, w), covers: (u: URL) => creds.covers(u) };
    return { f, ctx: context(assigned, { fetch: f.fetch, credentials })(id, permissions) };
  }

  it('ajoutés aux requêtes du plugin qui lit l’emplacement, sous son adresse (GET, HEAD, PROPFIND)', async () => {
    const { f, ctx } = setupCtx();
    await ctx.handle('http.request', [`${DAV}/`, { method: 'PROPFIND', headers: { depth: '1' } }], signal());
    await ctx.handle('http.getText', [`${DAV}/a.mkv`], signal());
    await ctx.handle('http.request', [`${DAV}/a.mkv`, { method: 'HEAD' }], signal());
    assert.deepEqual(
      f.asked.map((a) => a.headers.authorization),
      [AUTH, AUTH, AUTH],
    );
  });

  it('jamais pour un verbe qui modifie (PUT, DELETE…), ni pour un autre plugin', async () => {
    const { f, ctx } = setupCtx();
    await ctx.handle('http.request', [`${DAV}/a.mkv`, { method: 'DELETE' }], signal());
    await ctx.handle('http.request', [`${DAV}/a.mkv`, { method: 'PUT', body: 'x' }], signal());
    assert.deepEqual(
      f.asked.map((a) => a.headers.authorization),
      [undefined, undefined],
    );
    // Un autre plugin qui déclare l'hôte : l'adresse lui est permise, pas les identifiants.
    const autre = setupCtx('org.exemple.autre', { hosts: ['cloud.exemple.org'] });
    await autre.ctx.handle('http.getText', [`${DAV}/a.mkv`], signal());
    assert.equal(autre.f.asked[0].headers.authorization, undefined);
  });

  it('l’Authorization du plugin est ignoré sous l’emplacement (il ne peut ni les lire ni les remplacer)', async () => {
    const { f, ctx } = setupCtx();
    await ctx.handle('http.getText', [`${DAV}/a.mkv`, { headers: { Authorization: 'Basic ZXZlOm1hbA==' } }], signal());
    await ctx.handle('http.request', [`${DAV}/a.mkv`, { method: 'DELETE', headers: { authorization: 'Basic ZXZlOm1hbA==' } }], signal());
    assert.deepEqual(
      f.asked.map((a) => a.headers.authorization),
      [AUTH, undefined],
    );
    // Ailleurs, l'en-tête du plugin passe comme avant.
    const autre = setupCtx('mire.source.webdav', { hosts: ['api.exemple.org'] });
    await autre.ctx.handle('http.getText', ['https://api.exemple.org/v1', { headers: { authorization: 'Bearer cle-du-plugin' } }], signal());
    assert.equal(autre.f.asked[0].headers.authorization, 'Bearer cle-du-plugin');
  });

  it('jamais après une redirection vers une autre origine, ni au-dessus du chemin de l’emplacement', async () => {
    const { f, ctx } = setupCtx('mire.source.webdav', { hosts: ['pieges.exemple.net', 'cloud.exemple.org'] });
    assert.equal(await ctx.handle('http.getText', [`${DAV}/vers-ailleurs`], signal()), 'volé ?');
    assert.equal(await ctx.handle('http.getText', [`${DAV}/vers-dessus`], signal()), 'au-dessus');
    assert.equal(await ctx.handle('http.getText', [`${DAV}/vers-dedans`], signal()), 'film');
    assert.deepEqual(
      f.asked.map((a) => [a.url, a.headers.authorization ?? null]),
      [
        [`${DAV}/vers-ailleurs`, AUTH],
        ['https://pieges.exemple.net/vol', null],
        [`${DAV}/vers-dessus`, AUTH],
        ['https://cloud.exemple.org/remote.php/dav/files/moi/', null],
        [`${DAV}/vers-dedans`, AUTH],
        [`${DAV}/a.mkv`, AUTH],
      ],
    );
  });

  it('rien du secret dans ce que le plugin reçoit (réponse, erreurs)', async () => {
    const { ctx } = setupCtx();
    const r = await ctx.handle('http.request', [`${DAV}/a.mkv`], signal());
    assert.ok(!JSON.stringify(r).includes(AUTH.slice(6)));
    const err = await ctx.handle('http.getText', [`${DAV}/absent`], signal()).catch((e: Error) => e);
    assert.ok(err instanceof Error && !err.message.includes(AUTH.slice(6)) && !err.message.includes('moi'), String(err));
  });
});
