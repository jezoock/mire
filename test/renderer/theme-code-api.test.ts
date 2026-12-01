// API des thèmes avec code (P4-27a) : client du SDK et aiguilleur de l'interface, reliés par un vrai MessageChannel.
// Poignée de main (version acceptée, refusée), chaque méthode de lecture, arguments refusés, identifiants opaques,
// événements, bornes.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { connect, ThemeApiError, type ThemeClient, type ThemePortLike, type ThemeWindowLike } from '../../packages/plugin-sdk/src/theme-client.ts';
import { THEME_LIMITS, THEME_METHODS_V1 } from '../../packages/plugin-sdk/src/theme-api.ts';
import { serveThemePort, type PortLike, type ThemeApiSource, type ThemeConnection } from '../../src/renderer/themes/code/dispatcher.ts';
import type { Element } from '../../packages/shared/src/index.ts';

const film = (key: string, name: string, extra: Partial<Element> = {}): Element => ({
  key,
  source: { plugin: 'mire.local', instance: '/home/moi/Films' },
  name,
  open: { kind: 'file', path: key.slice('local:'.length) },
  tags: ['video', 'film'],
  infos: { year: 1902, folder: '/home/moi/Films', title: 'Le Voyage', genres: ['Fantastique', 'C:\\secret'], server: 'nas', note: '/etc/passwd' },
  images: { poster: '/home/moi/Films/affiche.jpg' },
  added: 1000,
  ...extra,
});
const VOYAGE = film('local:/home/moi/Films/voyage.mkv', 'Le Voyage dans la Lune');
const AMELIE = film('local:/home/moi/Films/amelie.mkv', 'Amélie');

type Listener = () => void;

// Ports encore ouverts à la fin (délai dépassé, refus) : fermés pour que le test se termine.
const opened: ThemeConnection[] = [];
after(() => opened.forEach((c) => c.close()));

/** `window.api` factice : ce que l'aiguilleur peut appeler, avec les appels reçus. */
function fakeApi() {
  const calls: unknown[][] = [];
  const listeners: Record<string, Set<Listener>> = { pages: new Set(), lists: new Set(), language: new Set() };
  const sub = (k: string) => (cb: Listener) => {
    listeners[k].add(cb);
    return () => void listeners[k].delete(cb);
  };
  const api = {
    pagesList: async () => [
      { id: 'movies', name: { key: 'pages.movies' }, icon: 'film', require: ['video'], menu: { pinned: true, order: 2 } },
      { id: 'perso', name: 'Ma page', require: [] },
    ],
    catalogPage: async (page: string, path: unknown[] = [], cursor: string | null = null) => {
      calls.push(['catalogPage', page, path, cursor]);
      if (page === 'casse') return { ok: false, error: 'boom' };
      if (page !== 'movies') return null;
      if (!path.length)
        return {
          page,
          path,
          total: 2,
          next: null,
          kind: 'groups',
          info: 'folder',
          groups: [{ value: '/home/moi/Films', name: 'Films', count: 2, poster: '/x.jpg' }],
        };
      return { page, path, total: 2, next: 'c2', kind: 'elements', elements: [VOYAGE, { ...AMELIE, unavailable: true }] };
    },
    catalogElement: async (key: string) => {
      calls.push(['catalogElement', key]);
      return [VOYAGE, AMELIE].find((e) => e.key === key) ?? null;
    },
    tagsList: async () => [{ id: 'video', name: 'Vidéo', origin: 'core', count: 2 }],
    listsList: async () => [{ id: 'favoris', name: { key: 'lists.favorites' }, count: 1 }],
    catalogSearch: async (query: string, options: unknown) => {
      calls.push(['catalogSearch', query, options]);
      return { query, total: 1, groups: [{ page: 'movies', name: 'Films', total: 1, elements: [AMELIE] }] };
    },
    onPagesChange: sub('pages'),
    onListsChange: sub('lists'),
    onLanguageChange: sub('language'),
  } as unknown as ThemeApiSource;
  return { api, calls, listeners };
}

/**
 * Fenêtre factice du thème : son parent joue le rôle du cadre de Mire (un `ready` reçu crée le canal, sert un port et
 * transfère l'autre). `fromParent` : la source des messages remis au thème.
 */
function themeWindow(api: ThemeApiSource, { otherSource = false } = {}) {
  const handlers = new Set<(e: { source: unknown; data: unknown; ports: readonly ThemePortLike[] }) => void>();
  const connections: ThemeConnection[] = [];
  const win: ThemeWindowLike = {
    parent: {
      postMessage(data) {
        if ((data as Record<string, unknown>)?.['mire-theme'] !== 'ready') return;
        const channel = new MessageChannel();
        const conn = serveThemePort(channel.port1 as unknown as PortLike, {
          api,
          text: (n) => (typeof n === 'string' ? n : `«${n.key}»`),
          language: () => 'fr',
        });
        connections.push(conn);
        opened.push(conn);
        const ev = { source: otherSource ? {} : win.parent, data: { 'mire-theme': 'port' }, ports: [channel.port2 as unknown as ThemePortLike] };
        queueMicrotask(() => handlers.forEach((h) => h(ev)));
      },
    },
    addEventListener: (_t, h) => void handlers.add(h),
    removeEventListener: (_t, h) => void handlers.delete(h),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  };
  return { win, connections };
}

async function connected(): Promise<{ mire: ThemeClient; fake: ReturnType<typeof fakeApi>; connections: ThemeConnection[] }> {
  const fake = fakeApi();
  const { win, connections } = themeWindow(fake.api);
  const mire = await connect({ window: win });
  return { mire, fake, connections };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'ok';
  } catch (err) {
    return (err as ThemeApiError).code;
  }
};

describe('API des thèmes : poignée de main', () => {
  it('sert la version 1 avec ses méthodes et événements', async () => {
    const { mire, connections } = await connected();
    assert.equal(mire.version, 1);
    assert.deepEqual(mire.methods, [...THEME_METHODS_V1]);
    assert.deepEqual(mire.events, ['pages.changed', 'lists.changed', 'language.changed']);
    assert.equal(connections[0].version, 1);
    mire.close();
  });

  it('refuse une version inconnue et ferme le port', async () => {
    const fake = fakeApi();
    const { win, connections } = themeWindow(fake.api);
    assert.equal(await code(connect({ window: win, versions: [2, 7] })), 'version');
    assert.equal(connections[0].version, null);
  });

  it('refuse un échange qui ne commence pas par hello', async () => {
    const fake = fakeApi();
    const channel = new MessageChannel();
    const conn = serveThemePort(channel.port1 as unknown as PortLike, { api: fake.api, text: String, language: () => 'fr' });
    const reply = new Promise((resolve) => (channel.port2.onmessage = (e) => resolve(e.data)));
    channel.port2.postMessage({ type: 'call', id: 1, method: 'tags.list', args: [] });
    assert.deepEqual(await reply, { type: 'refused', code: 'protocol' });
    assert.equal(conn.version, null);
    channel.port2.close();
  });

  it('ignore un port qui ne vient pas du parent (délai dépassé)', async () => {
    const fake = fakeApi();
    const { win } = themeWindow(fake.api, { otherSource: true });
    assert.equal(await code(connect({ window: win, timeout: 50 })), 'timeout');
  });
});

describe('API des thèmes : méthodes de lecture', () => {
  it('app.info, pages.list, tags.list, lists.list', async () => {
    const { mire } = await connected();
    assert.deepEqual(await mire.app.info(), { apiVersion: 1, language: 'fr' });
    assert.deepEqual(await mire.pages.list(), [
      { id: 'movies', name: '«pages.movies»', icon: 'film', pinned: true, order: 2 },
      { id: 'perso', name: 'Ma page', pinned: false },
    ]);
    assert.deepEqual(await mire.tags.list(), [{ id: 'video', name: 'Vidéo', count: 2 }]);
    assert.deepEqual(await mire.lists.list(), [{ id: 'favoris', name: '«lists.favorites»', count: 1 }]);
    mire.close();
  });

  it('pages.level : regroupements par identifiant opaque, éléments sans chemin, curseur relayé', async () => {
    const { mire, fake } = await connected();
    const top = await mire.pages.level('movies');
    assert.ok(top && top.kind === 'groups');
    assert.equal(top.groups.length, 1);
    const [group] = top.groups;
    assert.match(group.ref, /^g[0-9a-f]{32}$/);
    assert.deepEqual({ ...group, ref: '' }, { ref: '', name: 'Films', count: 2 });
    const inner = await mire.pages.level('movies', group.ref, 'c1');
    assert.ok(inner && inner.kind === 'elements');
    assert.equal(inner.next, 'c2');
    assert.deepEqual(fake.calls.at(-1), ['catalogPage', 'movies', ['/home/moi/Films'], 'c1']);
    const [voyage, amelie] = inner.elements;
    assert.match(voyage.id, /^e[0-9a-f]{32}$/);
    assert.deepEqual(
      { ...voyage, id: '' },
      {
        id: '',
        name: 'Le Voyage dans la Lune',
        kind: 'file',
        tags: ['video', 'film'],
        infos: { year: 1902, title: 'Le Voyage', genres: ['Fantastique'] },
        added: 1000,
      },
    );
    assert.equal(amelie.unavailable, true);
    // Rien de ce que reçoit le thème ne contient un chemin.
    assert.doesNotMatch(JSON.stringify(inner), /home|secret|passwd|nas/);
    // Le même élément garde le même identifiant ; un regroupement d'une autre page ne répond pas.
    const again = await mire.pages.level('movies', group.ref);
    assert.ok(again?.kind === 'elements');
    assert.equal(again.elements[0].id, voyage.id);
    assert.equal(await mire.pages.level('series', group.ref), null);
    assert.equal(await mire.pages.level('inconnue'), null);
    mire.close();
  });

  it('elements.get : par identifiant opaque seulement (une clé du catalogue ne répond pas)', async () => {
    const { mire, fake } = await connected();
    const top = await mire.pages.level('movies');
    assert.ok(top?.kind === 'groups');
    const level = await mire.pages.level('movies', top.groups[0].ref);
    assert.ok(level?.kind === 'elements');
    const id = level.elements[1].id;
    const e = await mire.elements.get(id);
    assert.equal(e?.name, 'Amélie');
    assert.equal(e?.id, id);
    const before = fake.calls.length;
    assert.equal(await mire.elements.get(AMELIE.key), null);
    assert.equal(await mire.elements.get('e' + '0'.repeat(32)), null);
    assert.equal(fake.calls.length, before, 'aucune clé inventée ne parvient au catalogue');
    mire.close();
  });

  it('search : requête et limite vérifiées, éléments filtrés', async () => {
    const { mire, fake } = await connected();
    const r = await mire.search('amé', { limit: 5 });
    assert.equal(r.total, 1);
    assert.equal(r.groups[0].elements[0].name, 'Amélie');
    assert.deepEqual(fake.calls.at(-1), ['catalogSearch', 'amé', { limit: 5 }]);
    assert.deepEqual((await mire.search('')).groups.length, 1);
    mire.close();
  });

  it('une erreur du processus principal devient « failed »', async () => {
    const { mire } = await connected();
    assert.equal(await code(mire.pages.level('casse')), 'failed');
    mire.close();
  });
});

describe('API des thèmes : refus', () => {
  it('méthode inconnue ou hors de la liste (écriture, fichiers, réglages)', async () => {
    const { mire, fake } = await connected();
    for (const m of ['configGet', 'catalogSetTags', 'files.read', 'settings.get', '__proto__', 'constructor', 'toString']) {
      assert.equal(await code(mire.call(m as never)), 'unknown-method', m);
    }
    assert.equal(fake.calls.length, 0);
    mire.close();
  });

  it('arguments refusés : types, bornes, tailles, nombre', async () => {
    const { mire, fake } = await connected();
    const refused = [
      mire.call('pages.level', 42),
      mire.call('pages.level', ''),
      mire.call('pages.level', 'x'.repeat(THEME_LIMITS.id + 1)),
      mire.call('pages.level', 'movies', 7),
      mire.call('pages.level', 'movies', null, { cursor: 1 }),
      mire.call('pages.level', 'movies', null, null, 'de trop'),
      mire.call('elements.get', { key: 'local:/etc/passwd' }),
      mire.call('elements.get'),
      mire.call('search', 42),
      mire.call('search', 'x'.repeat(THEME_LIMITS.query + 1)),
      mire.call('search', 'a', { limit: 0 }),
      mire.call('search', 'a', { limit: THEME_LIMITS.searchLimit + 1 }),
      mire.call('search', 'a', { limit: 1.5 }),
      mire.call('search', 'a', { limit: 5, sources: ['x'] }),
      mire.call('search', 'a', []),
      mire.call('tags.list', 'x'),
    ];
    for (const [i, p] of refused.entries()) assert.equal(await code(p), 'invalid-args', String(i));
    assert.equal(fake.calls.length, 0);
    mire.close();
  });

  it('message trop gros, trop d’appels en cours', async () => {
    const { mire } = await connected();
    assert.equal(await code(mire.call('search', 'x'.repeat(THEME_LIMITS.message))), 'too-large');
    mire.close();
    const fake = fakeApi();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    (fake.api as { tagsList: unknown }).tagsList = async () => {
      await gate;
      return [];
    };
    const { win } = themeWindow(fake.api);
    const slow = await connect({ window: win });
    const calls = Array.from({ length: THEME_LIMITS.pending + 2 }, () => code(slow.tags.list()));
    await new Promise((r) => setTimeout(r, 20));
    release();
    const codes = await Promise.all(calls);
    assert.equal(codes.filter((c) => c === 'ok').length, THEME_LIMITS.pending);
    assert.equal(codes.filter((c) => c === 'busy').length, 2);
    slow.close();
  });
});

describe('API des thèmes : événements', () => {
  it('relaie les changements de pages, de listes et de langue, puis se désabonne à la fermeture', async () => {
    const { mire, fake, connections } = await connected();
    const seen: string[] = [];
    const off = mire.on('pages.changed', () => seen.push('pages'));
    mire.on('lists.changed', () => seen.push('lists'));
    mire.on('language.changed', () => seen.push('language'));
    for (const k of ['pages', 'lists', 'language']) fake.listeners[k].forEach((l) => l());
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(seen, ['pages', 'lists', 'language']);
    off();
    fake.listeners.pages.forEach((l) => l());
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(seen.length, 3);
    connections[0].close();
    assert.equal(fake.listeners.pages.size + fake.listeners.lists.size + fake.listeners.language.size, 0);
    mire.close();
  });
});
