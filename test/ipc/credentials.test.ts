// Identifiants d'un emplacement côté IPC (P6-12a) : rangés par le processus principal, jamais rendus à l'interface (elle
// sait seulement qu'il y en a), utilisés pour vérifier l'adresse (PROPFIND pour un stockage WebDAV) et pour les
// sous-titres en ligne.
import { after, afterEach, describe, it } from 'node:test';
import '../i18n/french-default.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConfigService } from '../../src/main/config/service.ts';
import { configForUi } from '../../src/main/ipc/handlers/config.ts';
import { libraryHandlers } from '../../src/main/ipc/handlers/library.ts';
import type { MainContext } from '../../src/main/ipc/context.ts';
import { basicAuthorization, createLocationCredentials } from '../../src/main/library/credentials.ts';
import { findSubtitles } from '../../src/main/library/subtitles.ts';
import type { SecretBox } from '../../src/main/plugins/settings.ts';

const tmp = mkdtempSync(path.join(os.tmpdir(), 'mire-ipc-credentials-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const DAV = 'https://cloud.exemple.org/remote.php/dav/files/moi/Films';
const WEB = 'https://serveur.exemple.org/musique/';
const box: SecretBox = { available: () => true, encrypt: (t) => Buffer.from(t).toString('base64'), decrypt: (b) => Buffer.from(b, 'base64').toString() };

function setup() {
  const configFile = path.join(tmp, `config-${Math.random().toString(36).slice(2)}.json`);
  const config = createConfigService({ file: configFile });
  config.replace({
    library: {
      sources: [
        { id: 'a', kind: 'video', location: DAV, protocol: 'webdav' },
        { id: 'b', kind: 'audio', location: WEB },
      ],
    },
  } as never);
  const file = path.join(tmp, `identifiants-${Math.random().toString(36).slice(2)}.json`);
  const credentials = createLocationCredentials({ file, box, locations: () => config.get().library.sources.map((s) => s.location) });
  credentials.load();
  const ctx = { config, credentials } as unknown as MainContext;
  return { ctx, config, credentials, configFile, h: libraryHandlers(ctx) };
}

type Seen = { url: string; method: string; headers: Record<string, string>; redirect?: string };
function fakeFetch(answer: (url: string) => Response) {
  const seen: Seen[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    seen.push({ url, method: String(init.method ?? 'GET'), headers: Object.fromEntries(new Headers(init.headers).entries()), redirect: init.redirect });
    return answer(url);
  }) as typeof fetch;
  return seen;
}

describe('librarySetCredentials', () => {
  it('range les identifiants ; la configuration rendue dit seulement qu’il y en a', () => {
    const { h, ctx, configFile } = setup();
    assert.deepEqual(h.librarySetCredentials(DAV, 'moi', 'secret-42'), { ok: true });
    const ui = configForUi(ctx.config.get(), ctx.credentials);
    assert.deepEqual(
      ui.library.sources.map((s) => [s.id, s.credentials ?? false]),
      [
        ['a', true],
        ['b', false],
      ],
    );
    const text = JSON.stringify(ui);
    assert.ok(!text.includes('secret-42') && !text.includes(basicAuthorization('moi', 'secret-42').slice(6)));
    // Rien dans la configuration enregistrée ; renvoyée par l'interface avec `credentials`, elle ne le garde pas.
    const saved = () => readFileSync(configFile, 'utf8');
    assert.ok(!saved().includes('secret-42') && !saved().includes('"credentials"'));
    ctx.config.replace(ui);
    assert.equal(ctx.config.get().library.sources[0].credentials, undefined);
    assert.ok(!saved().includes('"credentials"'));
    assert.ok(ctx.credentials.has(DAV));
  });

  it('refus en texte affichable : http:// public, dossier, arguments invalides', () => {
    const { h } = setup();
    for (const [args, re] of [
      [['http://cloud.exemple.org/dav/', 'moi', 'x'], /https:\/\//],
      [['/home/moi/Films', 'moi', 'x'], /adresse web/],
      [[DAV, 'moi:toi', 'x'], /« : »/],
      [[DAV, 42, 'x'], /ne peut pas être utilisé/],
    ] as const) {
      const r = h.librarySetCredentials(...(args as unknown as [string, string, string]));
      assert.equal(r.ok, false);
      assert.match(r.error!, re);
    }
  });
});

describe('checkLocation avec identifiants (P6-12a)', () => {
  it('stockage WebDAV : PROPFIND de profondeur 0, avec les identifiants, sans suivre de redirection', async () => {
    const { h } = setup();
    h.librarySetCredentials(DAV, 'moi', 'x');
    const seen = fakeFetch(() => new Response('', { status: 207 }));
    assert.deepEqual(await h.checkLocation(DAV), { ok: true, error: null });
    assert.deepEqual(
      seen.map((s) => [s.method, s.headers.depth, s.headers.authorization, s.redirect]),
      [['PROPFIND', '0', basicAuthorization('moi', 'x'), 'manual']],
    );
  });

  it('serveur web sans identifiants : GET comme avant ; 401 : il en faut', async () => {
    const { h } = setup();
    const seen = fakeFetch(() => new Response('', { status: 401 }));
    const r = await h.checkLocation(WEB);
    assert.equal(r.ok, false);
    assert.match(r.error!, /demande un identifiant/);
    assert.deepEqual(
      seen.map((s) => [s.method, s.headers.authorization, s.redirect]),
      [['GET', undefined, undefined]],
    );
  });

  it('identifiants refusés par le serveur : dit tel quel', async () => {
    const { h } = setup();
    h.librarySetCredentials(WEB, 'moi', 'faux');
    fakeFetch(() => new Response('', { status: 401 }));
    assert.match((await h.checkLocation(WEB)).error!, /refuse l’identifiant/);
  });
});

describe('sous-titres en ligne d’un emplacement protégé (P6-12a)', () => {
  it('lus avec les identifiants, sans suivre de redirection ; ailleurs, sans', async () => {
    const { credentials } = setup();
    credentials.set(DAV, 'moi', 'x');
    const video = `${DAV}/film.mkv`;
    const remote = new Map([
      [
        video,
        [
          { url: `${DAV}/film.fr.srt`, name: 'film.fr.srt', base: 'film' },
          { url: 'https://ailleurs.exemple.org/film.en.vtt', name: 'film.en.vtt', base: 'film' },
        ],
      ],
    ]);
    const seen = fakeFetch((url) => new Response(url.endsWith('.srt') ? '1\n00:00:01,000 --> 00:00:02,000\nBonjour\n' : 'WEBVTT\n'));
    const subs = await findSubtitles(video, { remote, isAllowed: () => false, authorization: (u) => credentials.authorization(u) });
    assert.equal(subs.length, 2);
    assert.deepEqual(
      seen.map((s) => [s.headers.authorization ?? null, s.redirect ?? null]),
      [
        [basicAuthorization('moi', 'x'), 'manual'],
        [null, null],
      ],
    );
  });
});
