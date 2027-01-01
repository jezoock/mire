// Copie d'un élément distant (P7-08) : moteur du gestionnaire de téléchargements, avec les règles réseau du plugin
// (`guarded-fetch.ts`). Le serveur est factice : aucun accès au réseau.
import '../i18n/french-default.ts';
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDownloads, type DownloadRecord } from '../../src/main/downloads/index.ts';
import type { ElementDownloaderDeps } from '../../src/main/downloads/element.ts';
import { createGuardedFetch, type GuardedFetchDeps } from '../../src/main/plugins/guarded-fetch.ts';
import { grantedPermissions } from '../../src/main/plugins/permissions.ts';
import { NO_LINKS } from '../security/links.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-element-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));
let n = 0;

const KEY = 'plugin:mire.podcasts|ep1';
const URL_1 = 'https://cdn.exemple.org/ep1';

async function until(cond: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('délai dépassé');
    await new Promise((r) => setTimeout(r, 5));
  }
}

interface Asked {
  url: string;
  headers: Record<string, string>;
}
type Route = (req: Asked, signal: AbortSignal) => Response;

const media = (body: BodyInit, headers: Record<string, string> = {}) => new Response(body, { headers: { 'content-type': 'audio/mpeg', ...headers } });

/** Réponse qui envoie `start`, puis attend (`finish`) ; coupée comme une vraie quand la requête est abandonnée. */
function slow(start: string, signal: AbortSignal, headers: Record<string, string> = {}) {
  let ctl!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      ctl = c;
      c.enqueue(new TextEncoder().encode(start));
      signal.addEventListener('abort', () => c.error(new Error('aborted')));
    },
  });
  return {
    res: media(body, headers),
    finish: (rest: string) => {
      ctl.enqueue(new TextEncoder().encode(rest));
      ctl.close();
    },
    cut: () => ctl.error(new Error('ECONNRESET')),
  };
}

interface Options {
  routes: Record<string, Route>;
  hosts?: string[];
  network?: Partial<GuardedFetchDeps>;
  deps?: Partial<ElementDownloaderDeps>;
  names?: Record<string, string>;
  dataDir?: string;
  library?: string;
  /** Hôtes acceptés par l'utilisateur (P7-08b) ; absent : le plugin ne déclare pas `downloadHosts`. */
  agreed?: string[];
}

function setup({ routes, hosts = ['cdn.exemple.org'], network = {}, deps = {}, names = {}, agreed, ...dirs }: Options) {
  const base = path.join(root, `essai-${++n}`);
  const dataDir = dirs.dataDir ?? path.join(base, 'data');
  const library = dirs.library ?? path.join(base, 'bib');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(library, { recursive: true });
  const asked: Asked[] = [];
  const copied: { key: string; url: string; file: string }[] = [];
  const finished: DownloadRecord[] = [];
  const guarded = createGuardedFetch(
    {
      lookup: async () => [{ address: '93.184.216.34' }],
      fetch: async (url, init) => {
        const req = { url, headers: (init?.headers ?? {}) as Record<string, string> };
        asked.push(req);
        const route = routes[url];
        if (!route) throw new TypeError('fetch failed');
        return route(req, init!.signal as AbortSignal);
      },
      ...network,
    },
    'mire.podcasts',
    grantedPermissions({ level: 'code', permissions: { hosts } }),
    agreed ? () => agreed : undefined,
  );
  const urls: Record<string, string> = { [KEY]: URL_1 };
  const downloads = createDownloads({
    dataDir,
    getConfig: () => ({ emulators: [] }),
    getSession: () => {
      throw new Error('la session des pages web ne sert pas aux copies');
    },
    extract: async () => {},
    shell: { openExternal: async () => {}, openPath: async () => '', showItemInFolder: () => {} },
    defaultDir: path.join(base, 'Téléchargements'),
    onChange: () => {},
    onFinished: (it) => finished.push({ ...it }),
    elements: {
      describe: (key) => {
        const url = urls[key] ?? (key.startsWith('https:') ? key : null);
        return url && guarded.access(new URL(url)) !== 'refused'
          ? { key, name: names[key] ?? 'Épisode 1', url, plugin: 'mire.podcasts', group: 'Radio' }
          : null;
      },
      open: (_plugin, url, init) => guarded.fetch(new URL(url), { method: 'GET', ...init }),
      roots: () => [library],
      onCopied: ({ key, url, file }) => copied.push({ key, url, file }),
      freeSpace: async () => null,
      ...deps,
    },
  });
  const dir = path.join(library, 'Mire', 'Radio');
  const files = () => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);
  const start = (key = KEY) => {
    const r = downloads.addElement(key);
    assert.ok(r.ok, JSON.stringify(r));
    return downloads.list().find((it) => it.id === r.id)!;
  };
  return { downloads, asked, copied, finished, dir, files, start, urls, dataDir, library };
}

const settled = (it: DownloadRecord) => until(() => ['done', 'error', 'paused', 'interrupted'].includes(it.state));

describe('copie d’un élément distant', () => {
  it('rangée dans la bibliothèque sous un nom propre, reliée à son élément, annoncée comme un téléchargement', async () => {
    const s = setup({ routes: { [URL_1]: () => media('contenu', { 'content-length': '7' }) }, names: { [KEY]: '../Épisode : 1' } });
    const it = s.start();
    await settled(it);
    const file = path.join(s.dir, '_Épisode _ 1.mp3');
    assert.equal(it.error, '');
    assert.equal(fs.readFileSync(file, 'utf8'), 'contenu');
    assert.deepEqual(s.files(), ['_Épisode _ 1.mp3']);
    assert.deepEqual(s.copied, [{ key: KEY, url: URL_1, file }]);
    assert.deepEqual([it.state, it.kind, it.file, it.received, it.total, it.installers], ['done', 'element', file, 7, 7, []]);
    assert.equal(s.finished.length, 1);
    assert.equal(s.asked[0].headers['accept-encoding'], 'identity');
    assert.equal(s.asked[0].headers.range, undefined);
  });

  it('un nom déjà pris n’est jamais remplacé', async () => {
    const s = setup({ routes: { [URL_1]: () => media('neuf') } });
    fs.mkdirSync(s.dir, { recursive: true });
    fs.writeFileSync(path.join(s.dir, 'Épisode 1.mp3'), 'ancien');
    await settled(s.start());
    assert.deepEqual(s.files(), ['Épisode 1 (2).mp3', 'Épisode 1.mp3']);
    assert.equal(fs.readFileSync(path.join(s.dir, 'Épisode 1.mp3'), 'utf8'), 'ancien');
  });

  it('une seule copie à la fois par élément', async () => {
    let end!: () => void;
    const s = setup({
      routes: {
        [URL_1]: (_req, signal) => {
          const r = slow('a', signal);
          end = () => r.finish('b');
          return r.res;
        },
      },
    });
    const it = s.start();
    assert.deepEqual(s.downloads.addElement(KEY), { ok: true, id: it.id, duplicate: true });
    await until(() => it.state === 'downloading');
    assert.equal(s.downloads.elementActive(KEY)?.id, it.id);
    end();
    await settled(it);
    assert.equal(s.asked.length, 1);
    assert.equal(s.downloads.elementActive(KEY), null);
  });
});

describe('copie : hôtes du plugin', () => {
  const to = (location: string) => () => new Response(null, { status: 302, headers: { location } });

  it('redirection suivie vers un hôte déclaré', async () => {
    const s = setup({
      hosts: ['cdn.exemple.org', '*.media.test'],
      routes: { [URL_1]: to('https://a.media.test/x.mp3'), 'https://a.media.test/x.mp3': () => media('ok') },
    });
    await settled(s.start());
    assert.deepEqual(s.files(), ['Épisode 1.mp3']);
  });

  it('hôte non déclaré, réseau local ou identifiants dans l’adresse, à la première adresse ou après une redirection : rien n’est demandé', async () => {
    for (const bad of [
      'https://ailleurs.test/x.mp3',
      'http://192.168.1.1/x.mp3',
      'http://localhost/x.mp3',
      'https://moi:x@cdn.exemple.org/x.mp3',
      'file:///etc/passwd',
    ]) {
      const s = setup({ routes: { [URL_1]: to(bad), [bad]: () => media('volé') } });
      const it = s.start();
      await settled(it);
      assert.equal(it.state, 'error', bad);
      assert.match(it.error, /n’a pas le droit de joindre/);
      assert.deepEqual(
        s.asked.map((a) => a.url),
        [URL_1],
      );
      assert.deepEqual(s.files(), []);
      s.urls[KEY] = bad;
      assert.equal(s.downloads.addElement(KEY).ok, false, bad);
    }
  });

  it('un hôte déclaré qui mène au réseau local est refusé', async () => {
    const s = setup({ routes: { [URL_1]: () => media('x') }, network: { lookup: async () => [{ address: '192.168.1.1' }] } });
    const it = s.start();
    await settled(it);
    assert.match(it.error, /cdn\.exemple\.org/);
    assert.deepEqual(s.asked, []);
  });

  it('emplacement protégé : l’en-tête du cœur sous son adresse, jamais après une redirection ailleurs', async () => {
    const nas = 'http://192.168.1.10/dav';
    const header = { name: 'Authorization', value: 'Basic xyz', methods: ['GET'] };
    const s = setup({
      hosts: ['cdn.exemple.org'],
      network: {
        origins: { list: () => [nas] },
        credentials: { header: (u) => (u.href.startsWith(`${nas}/`) ? header : null), covers: (u) => u.href.startsWith(`${nas}/`) },
      },
      routes: { [`${nas}/a.mp3`]: to('https://cdn.exemple.org/a.mp3'), 'https://cdn.exemple.org/a.mp3': () => media('ok') },
    });
    s.urls[KEY] = `${nas}/a.mp3`;
    await settled(s.start());
    assert.deepEqual(
      s.asked.map((a) => a.headers.authorization),
      ['Basic xyz', undefined],
    );
    assert.deepEqual(s.files(), ['Épisode 1.mp3']);
  });
});

describe('copie : hôtes acceptés par l’utilisateur (P7-08b)', () => {
  const to = (location: string) => () => new Response(null, { status: 302, headers: { location } });

  it('redirection vers un nouvel hôte : arrêtée avant toute demande, l’hôte nommé ; reprise une fois accepté, hôte par hôte', async () => {
    const agreed: string[] = [];
    const s = setup({
      agreed,
      routes: { [URL_1]: to('https://mesure.test/x'), 'https://mesure.test/x': to('https://media.test/x.mp3'), 'https://media.test/x.mp3': () => media('ok') },
    });
    for (const host of ['mesure.test', 'media.test']) {
      const it = s.start();
      await settled(it);
      assert.deepEqual([it.state, it.askHost, s.downloads.elementAsk(KEY)], ['error', host, host]);
      assert.match(it.error, new RegExp(`accepter le site ${host.replace('.', '\\.')}`));
      assert.ok(!s.asked.some((a) => a.url.includes(host)));
      agreed.push(host);
    }
    const it = s.start();
    assert.equal(it.askHost, '');
    await settled(it);
    assert.equal(it.state, 'done');
    assert.equal(s.downloads.elementAsk(KEY), null);
    assert.deepEqual(s.files(), ['Épisode 1.mp3']);
  });

  it('jamais à accepter : réseau local, adresse IP, http:, identifiants', async () => {
    for (const bad of [
      'https://192.168.1.1/x.mp3',
      'https://8.8.8.8/x.mp3',
      'https://localhost/x.mp3',
      'https://nas.local/x.mp3',
      'http://media.test/x.mp3',
      'https://moi:x@media.test/x.mp3',
    ]) {
      const s = setup({ agreed: ['media.test', 'localhost', 'nas.local', '192.168.1.1', '8.8.8.8'], routes: { [URL_1]: to(bad), [bad]: () => media('volé') } });
      const it = s.start();
      await settled(it);
      assert.deepEqual([it.state, it.askHost], ['error', ''], bad);
      assert.match(it.error, /n’a pas le droit de joindre/);
      assert.equal(s.asked.length, 1);
    }
  });

  it('un hôte accepté qui mène au réseau local reste refusé', async () => {
    const s = setup({
      agreed: ['media.test'],
      network: { lookup: async (h) => [{ address: h === 'media.test' ? '127.0.0.1' : '93.184.216.34' }] },
      routes: { [URL_1]: to('https://media.test/x.mp3'), 'https://media.test/x.mp3': () => media('volé') },
    });
    const it = s.start();
    await settled(it);
    assert.deepEqual([it.state, it.askHost, s.asked.length], ['error', '', 1]);
  });
});

describe('copie : réponses et bornes', () => {
  async function fails(options: Options, message: RegExp) {
    const s = setup(options);
    const it = s.start();
    await settled(it);
    assert.equal(it.state, 'error');
    assert.match(it.error, message);
    assert.deepEqual(s.copied, []);
    assert.deepEqual(
      s.files().filter((f) => !f.endsWith('.part')),
      [],
    );
    return { ...s, it };
  }

  it('page, programme ou archive à la place d’un média : rien n’est écrit', async () => {
    for (const type of ['text/html', 'application/x-msdownload', 'application/zip', 'application/octet-stream', '']) {
      const s = await fails({ routes: { [URL_1]: () => new Response('MZ', { headers: { 'content-type': type } }) } }, /rien n’a été gardé/);
      assert.deepEqual(s.files(), []);
      assert.ok(!fs.existsSync(path.join(s.library, 'Mire')));
    }
  });

  it('code d’erreur, hôte injoignable, réponse vide', async () => {
    await fails({ routes: { [URL_1]: () => new Response('', { status: 404 }) } }, /code 404/);
    await fails({ routes: {} }, /interrompu/);
    await fails({ routes: { [URL_1]: () => media('') } }, /interrompu/);
  });

  it('trop gros, taille annoncée ou découverte en route', async () => {
    const limits = { bytes: 10 };
    const announced = await fails({ routes: { [URL_1]: () => media('x', { 'content-length': '11' }) }, deps: { limits } }, /trop gros/);
    assert.deepEqual(announced.files(), []);
    const found = await fails({ routes: { [URL_1]: () => media('x'.repeat(11)) }, deps: { limits } }, /trop gros/);
    assert.deepEqual(found.files(), []);
  });

  it('pas assez de place, ou aucun dossier dans la bibliothèque', async () => {
    await fails(
      { routes: { [URL_1]: () => media('abc', { 'content-length': '3' }) }, deps: { freeSpace: async () => 5, limits: { reserve: 3 } } },
      /assez de place/,
    );
    const s = await fails({ routes: { [URL_1]: () => media('abc') }, deps: { roots: () => [] } }, /Aucun dossier/);
    assert.deepEqual(s.asked, []);
  });

  it('plus court qu’annoncé : ce n’est pas une copie', async () => {
    await fails({ routes: { [URL_1]: () => media('abc', { 'content-length': '10' }) } }, /interrompu/);
  });

  it('serveur muet : la copie est coupée', async () => {
    await fails({ routes: { [URL_1]: (_r, signal) => slow('abc', signal).res }, deps: { limits: { silence: 30 } } }, /interrompu/);
  });

  it('deux copies en même temps, les autres attendent ; file bornée', async () => {
    const ends: (() => void)[] = [];
    const urls = [1, 2, 3, 4].map((i) => `https://cdn.exemple.org/${i}.mp3`);
    const s = setup({
      routes: Object.fromEntries(
        urls.map((u) => [
          u,
          (_r: Asked, signal: AbortSignal) => {
            const r = slow('a', signal);
            ends.push(() => r.finish('b'));
            return r.res;
          },
        ]),
      ),
      names: Object.fromEntries(urls.map((u, i) => [u, `E${i + 1}`])),
      deps: { limits: { queued: 3 } },
    });
    const its = urls.slice(0, 3).map((u) => s.start(u));
    const r = s.downloads.addElement(urls[3]);
    assert.ok(!r.ok && /Trop de téléchargements/.test(r.error));
    await until(() => ends.length === 2);
    assert.equal(its[2].state, 'waiting');
    ends[0]();
    await until(() => ends.length === 3);
    ends[1]();
    ends[2]();
    await until(() => its.every((it) => it.state === 'done'));
    assert.deepEqual(s.files(), ['E1.mp3', 'E2.mp3', 'E3.mp3']);
  });
});

describe('copie interrompue', () => {
  /** Serveur qui s'arrête après « abc », puis sait reprendre (`resumed`). */
  function flaky(headers: Record<string, string>, resumed: (req: Asked) => Response) {
    let first = true;
    let cut!: () => void;
    const route: Route = (req, signal) => {
      if (!first) return resumed(req);
      first = false;
      const r = slow('abc', signal, { 'content-length': '6', ...headers });
      cut = r.cut;
      return r.res;
    };
    return { route, cut: () => cut() };
  }
  const part = (s: ReturnType<typeof setup>) => s.files().filter((f) => f.endsWith('.part'));
  const reached = (s: ReturnType<typeof setup>, size: number) => until(() => part(s).length === 1 && fs.statSync(path.join(s.dir, part(s)[0])).size === size);

  it('connexion coupée : seul un fichier provisoire reste, et la reprise le complète', async () => {
    const f = flaky({ etag: '"v1"' }, () => new Response('def', { status: 206, headers: { 'content-type': 'audio/mpeg', 'content-range': 'bytes 3-5/6' } }));
    const s = setup({ routes: { [URL_1]: f.route } });
    const it = s.start();
    await reached(s, 3);
    f.cut();
    await settled(it);
    assert.equal(it.state, 'error');
    assert.deepEqual([part(s).length, s.files().length, s.copied.length], [1, 1, 0]);
    await s.downloads.resume(it.id);
    await until(() => it.state === 'done');
    assert.deepEqual([s.asked[1].headers.range, s.asked[1].headers['if-range']], ['bytes=3-', '"v1"']);
    assert.equal(fs.readFileSync(it.file as string, 'utf8'), 'abcdef');
    assert.deepEqual(s.files(), ['Épisode 1.mp3']);
  });

  it('pause puis reprise ; un fichier changé entre-temps est repris du début', async () => {
    const f = flaky({ etag: '"v1"' }, () => media('nouveau', { 'content-length': '7', etag: '"v2"' }));
    const s = setup({ routes: { [URL_1]: f.route } });
    const it = s.start();
    await reached(s, 3);
    await s.downloads.pause(it.id);
    await until(() => it.state === 'paused' && s.downloads.elementActive(KEY) === it);
    await new Promise((r) => setTimeout(r, 10));
    await s.downloads.resume(it.id);
    await until(() => it.state === 'done');
    assert.equal(fs.readFileSync(it.file as string, 'utf8'), 'nouveau');
    assert.deepEqual(s.files(), ['Épisode 1.mp3']);
  });

  it('reprise impossible à vérifier, mauvaise plage ou refus du serveur : tout est repris du début', async () => {
    const whole = () => media('abcdef', { 'content-length': '6' });
    for (const [headers, answer] of [
      [{}, whole],
      [{ etag: 'W/"faible"' }, whole],
      [{ etag: '"v1"' }, (r: Asked) => (r.headers.range ? new Response('zz', { status: 206, headers: { 'content-range': 'bytes 0-1/6' } }) : whole())],
      [{ etag: '"v1"' }, (r: Asked) => (r.headers.range ? new Response('', { status: 416 }) : whole())],
    ] as [Record<string, string>, (r: Asked) => Response][]) {
      const f = flaky(headers, answer);
      const s = setup({ routes: { [URL_1]: f.route } });
      const it = s.start();
      await reached(s, 3);
      f.cut();
      await settled(it);
      await s.downloads.resume(it.id);
      await until(() => it.state === 'done');
      assert.equal(s.asked.at(-1)?.headers.range, undefined);
      assert.equal(fs.readFileSync(it.file as string, 'utf8'), 'abcdef');
    }
  });

  it('annulée, ou retirée de la liste : le fichier provisoire est effacé', async () => {
    const f = flaky({ etag: '"v1"' }, () => media('x'));
    const s = setup({ routes: { [URL_1]: f.route } });
    const it = s.start();
    await reached(s, 3);
    await s.downloads.cancel(it.id);
    assert.equal(it.state, 'cancelled');
    assert.deepEqual(s.files(), []);

    const g = flaky({ etag: '"v1"' }, () => media('x'));
    const s2 = setup({ routes: { [URL_1]: g.route } });
    const it2 = s2.start();
    await reached(s2, 3);
    g.cut();
    await settled(it2);
    await new Promise((r) => setTimeout(r, 10));
    s2.downloads.remove(it2.id);
    await until(() => s2.files().length === 0);
    assert.deepEqual(s2.downloads.list(), []);
  });

  it('Mire fermé pendant la copie : « interrompu », repris après le redémarrage', async () => {
    const f = flaky({ etag: '"v1"' }, () => new Response('def', { status: 206, headers: { 'content-type': 'audio/mpeg', 'content-range': 'bytes 3-5/6' } }));
    const s = setup({ routes: { [URL_1]: f.route } });
    s.start();
    await reached(s, 3);
    await s.downloads.stop();
    await s.downloads.flush();
    const again = setup({ routes: { [URL_1]: f.route }, dataDir: s.dataDir, library: s.library });
    await again.downloads.start();
    const [it] = again.downloads.list();
    assert.equal(it.state, 'interrupted');
    await again.downloads.resume(it.id);
    await until(() => it.state === 'done');
    assert.equal(fs.readFileSync(it.file as string, 'utf8'), 'abcdef');
  });

  it('un fichier provisoire remplacé par un lien, ou une fiche modifiée à la main, n’écrit rien ailleurs', { skip: NO_LINKS }, async () => {
    const f = flaky({ etag: '"v1"' }, () => media('abcdef', { 'content-length': '6' }));
    const s = setup({ routes: { [URL_1]: f.route } });
    const outside = path.join(s.library, '..', 'ailleurs.txt');
    fs.writeFileSync(outside, 'intact');
    const it = s.start();
    await reached(s, 3);
    f.cut();
    await settled(it);
    const file = path.join(s.dir, part(s)[0]);
    fs.rmSync(file);
    fs.symlinkSync(outside, file);
    await s.downloads.resume(it.id);
    await until(() => it.state === 'done');
    assert.equal(fs.readFileSync(outside, 'utf8'), 'intact');
    Object.assign(it, { state: 'error', part: outside });
    s.downloads.remove(it.id);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(fs.readFileSync(outside, 'utf8'), 'intact');
  });
});
