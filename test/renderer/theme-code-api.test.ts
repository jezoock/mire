// API des thèmes avec code (P4-27a, P4-27b) : client du SDK et aiguilleur de l'interface, reliés par un vrai
// MessageChannel. Poignée de main (versions 1 et 2, refus), chaque méthode de lecture, les actions et les entrées de la
// version 2, arguments et messages refusés, identifiants opaques, événements, bornes.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { connect, ThemeApiError, type ThemeClient, type ThemePortLike, type ThemeWindowLike } from '../../packages/plugin-sdk/src/theme-client.ts';
import { THEME_EVENTS_V2, THEME_LIMITS, THEME_METHODS_V1, THEME_METHODS_V2 } from '../../packages/plugin-sdk/src/theme-api.ts';
import type { ThemeInput, ThemePlaybackState } from '../../packages/plugin-sdk/src/theme-api.ts';
import {
  serveThemePort,
  type DispatcherDeps,
  type PortLike,
  type ThemeActionsSource,
  type ThemeApiSource,
  type ThemeResourcesSource,
  type ThemeConnection,
} from '../../src/renderer/themes/code/dispatcher.ts';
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

/** Actions factices (contrôleurs de l'interface) : les appels reçus, le thème affiché ou non, la lecture. */
function fakeActions() {
  const calls: unknown[][] = [];
  const playbackListeners = new Set<Listener>();
  const state = { active: true, userActive: true, playing: null as ThemePlaybackState | null };
  const actions: ThemeActionsSource = {
    active: () => state.active,
    userActive: () => state.userActive,
    open: async (key) => {
      calls.push(['open', key]);
      return true;
    },
    edit: async (key) => {
      calls.push(['edit', key]);
      return true;
    },
    screen: (name) => void calls.push(['screen', name]),
    playback: () => state.playing ?? { kind: null, playing: false, position: 0, duration: null, volume: 0.9, title: null },
    control: (command, value) => {
      calls.push(['control', command, value]);
      return !!state.playing;
    },
    onPlaybackChange: (l) => {
      playbackListeners.add(l);
      return () => void playbackListeners.delete(l);
    },
  };
  return { actions, calls, state, playbackListeners };
}

/** Ressources factices d'un thème : stockage en mémoire, réglages, adresses d'images. */
function fakeResources() {
  const state = { text: null as string | null, writes: 0, settings: { couleur: 'rose', grand: true } as Record<string, unknown>, imageCalls: [] as unknown[] };
  const resources: ThemeResourcesSource = {
    storage: {
      read: () => state.text,
      write: (t) => {
        state.text = t;
        state.writes++;
      },
    },
    settings: async () => ({ ...(state.settings as Record<string, string | boolean>) }),
    images: async (refs) => {
      state.imageCalls.push(refs);
      return refs.map((r) => (r.field === 'poster' ? `mire-theme://neon/_core/image/${'a'.repeat(32)}` : null));
    },
  };
  return { resources, state };
}

/**
 * Fenêtre factice du thème : son parent joue le rôle du cadre de Mire (un `ready` reçu crée le canal, sert un port et
 * transfère l'autre). `fromParent` : la source des messages remis au thème.
 */
function themeWindow(
  api: ThemeApiSource,
  {
    otherSource = false,
    actions = fakeActions().actions,
    log,
    now,
    resources = fakeResources().resources,
  }: {
    otherSource?: boolean;
    actions?: ThemeActionsSource;
    log?: DispatcherDeps['log'];
    now?: () => number;
    resources?: ThemeResourcesSource;
  } = {},
) {
  const handlers = new Set<(e: { source: unknown; data: unknown; ports: readonly ThemePortLike[] }) => void>();
  const connections: ThemeConnection[] = [];
  const win: ThemeWindowLike = {
    parent: {
      postMessage(data) {
        if ((data as Record<string, unknown>)?.['mire-theme'] !== 'ready') return;
        const channel = new MessageChannel();
        const conn = serveThemePort(channel.port1 as unknown as PortLike, {
          api,
          actions,
          resources,
          text: (n) => (typeof n === 'string' ? n : `«${n.key}»`),
          language: () => 'fr',
          log: log ?? (() => {}),
          ...(now ? { now } : {}),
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

async function connected({ versions }: { versions?: number[] } = {}) {
  const fake = fakeApi();
  const acts = fakeActions();
  const logs: string[] = [];
  const clock = { now: 1_000_000 };
  const res = fakeResources();
  const { win, connections } = themeWindow(fake.api, { actions: acts.actions, log: (r) => logs.push(r), now: () => clock.now, resources: res.resources });
  const mire: ThemeClient = await connect({ window: win, ...(versions ? { versions } : {}) });
  return { mire, fake, acts, res, logs, clock, connections };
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
  it('sert la version 2 (actions et entrées) à un client qui la parle', async () => {
    const { mire, connections } = await connected();
    assert.equal(mire.version, 2);
    assert.deepEqual(mire.methods, [...THEME_METHODS_V2]);
    assert.deepEqual(mire.events, [...THEME_EVENTS_V2]);
    assert.equal(connections[0].version, 2);
    mire.close();
  });

  it('sert la version 1 avec ses méthodes et événements', async () => {
    const { mire, connections } = await connected({ versions: [1] });
    assert.equal(mire.version, 1);
    assert.deepEqual(mire.methods, [...THEME_METHODS_V1]);
    assert.deepEqual(mire.events, ['pages.changed', 'lists.changed', 'language.changed']);
    assert.equal(connections[0].version, 1);
    mire.close();
  });

  it('refuse une version inconnue et ferme le port', async () => {
    const fake = fakeApi();
    const { win, connections } = themeWindow(fake.api);
    assert.equal(await code(connect({ window: win, versions: [3, 7] })), 'version');
    assert.equal(connections[0].version, null);
  });

  it('refuse un échange qui ne commence pas par hello', async () => {
    const fake = fakeApi();
    const channel = new MessageChannel();
    const conn = serveThemePort(channel.port1 as unknown as PortLike, {
      api: fake.api,
      actions: fakeActions().actions,
      resources: fakeResources().resources,
      text: String,
      language: () => 'fr',
      log: () => {},
    });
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
    assert.deepEqual(await mire.app.info(), { apiVersion: 2, language: 'fr' });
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
        images: { poster: `mire-theme://neon/_core/image/${'a'.repeat(32)}` },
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
    for (const m of ['configGet', 'catalogSetTags', 'files.read', 'settings.set', 'config.get', 'storage.clear', '__proto__', 'constructor', 'toString']) {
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

/** Identifiant opaque des deux films de la page « movies ». */
async function filmIds(mire: ThemeClient): Promise<string[]> {
  const top = await mire.pages.level('movies');
  assert.ok(top?.kind === 'groups');
  const level = await mire.pages.level('movies', top.groups[0].ref);
  assert.ok(level?.kind === 'elements');
  return level.elements.map((e) => e.id);
}

const tick = () => new Promise((r) => setTimeout(r, 20));

describe('API des thèmes, version 2 : actions', () => {
  it('elements.open et elements.edit : par identifiant opaque, la clé du catalogue parvient aux contrôleurs', async () => {
    const { mire, acts } = await connected();
    const [voyage] = await filmIds(mire);
    assert.equal(await mire.elements.open(voyage), true);
    assert.equal(await mire.elements.edit(voyage), true);
    assert.deepEqual(acts.calls, [
      ['open', VOYAGE.key],
      ['edit', VOYAGE.key],
    ]);
    // Une clé du catalogue, ou un identifiant inconnu, n'ouvre rien.
    assert.equal(await mire.elements.open(VOYAGE.key), false);
    assert.equal(await mire.elements.open('e' + '0'.repeat(32)), false);
    assert.equal(acts.calls.length, 2);
    mire.close();
  });

  it('screens.open : les seuls écrans du cœur permis', async () => {
    const { mire, acts } = await connected();
    for (const s of ['settings', 'centre', 'search', 'explorer'] as const) assert.equal(await mire.screens.open(s), true);
    assert.deepEqual(
      acts.calls.map((c) => c[1]),
      ['settings', 'centre', 'search', 'explorer'],
    );
    for (const s of ['plugins', 'web', 'Settings', '__proto__']) assert.equal(await code(mire.call('screens.open', s)), 'invalid-args', s);
    assert.equal(acts.calls.length, 4);
    mire.close();
  });

  it('playback : état et commandes vérifiées (pause, reprise, avance, volume)', async () => {
    const { mire, acts } = await connected();
    assert.deepEqual(await mire.playback.state(), { kind: null, playing: false, position: 0, duration: null, volume: 0.9, title: null });
    assert.equal(await mire.playback.pause(), false, 'rien n’est lu');
    acts.state.playing = { kind: 'video', playing: true, position: 12, duration: 360, volume: 0.5, title: 'Démonstration' };
    assert.deepEqual(await mire.playback.state(), acts.state.playing);
    assert.equal(await mire.playback.pause(), true);
    assert.equal(await mire.playback.resume(), true);
    assert.equal(await mire.playback.seek(-30), true);
    assert.equal(await mire.playback.volume(0.25), true);
    assert.equal(await mire.playback.control('next'), true);
    assert.deepEqual(acts.calls.slice(1), [
      ['control', 'pause', null],
      ['control', 'resume', null],
      ['control', 'seek', -30],
      ['control', 'volume', 0.25],
      ['control', 'next', null],
    ]);
    mire.close();
  });

  it('arguments des actions refusés : types, bornes, nombre', async () => {
    const { mire, acts } = await connected();
    const refused = [
      mire.call('elements.open'),
      mire.call('elements.open', 42),
      mire.call('elements.open', { key: VOYAGE.key }),
      mire.call('elements.open', 'x'.repeat(THEME_LIMITS.id + 1)),
      mire.call('elements.open', 'e1', 'de trop'),
      mire.call('elements.edit', null),
      mire.call('screens.open'),
      mire.call('playback.control', 'rewind'),
      mire.call('playback.control', 'seek'),
      mire.call('playback.control', 'seek', '10'),
      mire.call('playback.control', 'seek', Number.NaN),
      mire.call('playback.control', 'seek', THEME_LIMITS.seek + 1),
      mire.call('playback.control', 'volume', 1.5),
      mire.call('playback.control', 'volume', -0.1),
      mire.call('playback.control', 'pause', 3),
      mire.call('playback.state', 'x'),
    ];
    for (const [i, p] of refused.entries()) assert.equal(await code(p), 'invalid-args', String(i));
    assert.equal(acts.calls.length, 0);
    mire.close();
  });

  it('refuse les actions quand le thème n’est pas affiché (inactive), pas la lecture de l’état', async () => {
    const { mire, acts } = await connected();
    const [voyage] = await filmIds(mire);
    acts.state.active = false;
    assert.equal(await code(mire.elements.open(voyage)), 'inactive');
    assert.equal(await code(mire.elements.edit(voyage)), 'inactive');
    assert.equal(await code(mire.screens.open('settings')), 'inactive');
    assert.equal(await code(mire.playback.pause()), 'inactive');
    assert.equal(await code(mire.playback.state()), 'ok');
    assert.equal(acts.calls.length, 0);
    mire.close();
  });

  it('un client de la version 1 n’a ni les actions ni les événements de la version 2', async () => {
    const { mire, acts, connections } = await connected({ versions: [1] });
    const [voyage] = await filmIds(mire);
    assert.equal(await code(mire.call('elements.open', voyage)), 'unknown-method');
    assert.equal(await code(mire.call('playback.state')), 'unknown-method');
    assert.equal(acts.calls.length, 0);
    assert.equal(acts.playbackListeners.size, 0);
    assert.equal(connections[0].input({ device: 'pad', button: 'a', repeat: false }), false);
    mire.close();
  });
});

describe('API des thèmes, version 2 : entrée récente de l’utilisateur', () => {
  it('ouvrir un élément, son éditeur ou un écran demande une entrée récente (no-input sinon)', async () => {
    const { mire, acts, clock, connections } = await connected();
    const [voyage] = await filmIds(mire);
    acts.state.userActive = false;
    assert.equal(await code(mire.elements.open(voyage)), 'no-input');
    assert.equal(await code(mire.elements.edit(voyage)), 'no-input');
    assert.equal(await code(mire.screens.open('settings')), 'no-input');
    // Piloter la lecture ou la lire n'en demande pas.
    assert.equal(await code(mire.playback.pause()), 'ok');
    assert.deepEqual(acts.calls, [['control', 'pause', null]]);
    // Un bouton de la manette transmis par Mire : permis pendant THEME_LIMITS.inputWindow, puis refusé de nouveau.
    connections[0].input({ device: 'pad', button: 'a', repeat: false });
    clock.now += THEME_LIMITS.inputWindow;
    assert.equal(await mire.elements.open(voyage), true);
    clock.now += 1;
    assert.equal(await code(mire.elements.open(voyage)), 'no-input');
    // Une touche transmise compte aussi ; une entrée refusée (bouton réservé) ne compte pas.
    connections[0].input({ device: 'pad', button: 'select' as never, repeat: false });
    assert.equal(await code(mire.screens.open('centre')), 'no-input');
    connections[0].input({ device: 'key', key: 'Enter' });
    assert.equal(await mire.screens.open('centre'), true);
    // L'activation par l'utilisateur du navigateur (clic ou touche dans le cadre) suffit.
    clock.now += 10_000;
    acts.state.userActive = true;
    assert.equal(await mire.elements.edit(voyage), true);
    mire.close();
  });

  it('un thème caché est refusé (inactive) avant toute question d’entrée', async () => {
    const { mire, acts } = await connected();
    const [voyage] = await filmIds(mire);
    acts.state.active = false;
    acts.state.userActive = false;
    assert.equal(await code(mire.elements.open(voyage)), 'inactive');
    mire.close();
  });
});

describe('API des thèmes, version 2 : événements et entrées', () => {
  it('relaie les changements de lecture, l’affichage du thème et les entrées', async () => {
    const { mire, acts, connections } = await connected();
    const seen: unknown[] = [];
    mire.on('playback.changed', () => seen.push('playback'));
    mire.on('view.changed', (v) => seen.push(v));
    mire.on('input', (i) => seen.push(i));
    acts.playbackListeners.forEach((l) => l());
    connections[0].view(false);
    assert.equal(connections[0].input({ device: 'pad', button: 'a', repeat: false }), true);
    assert.equal(connections[0].input({ device: 'pad', button: 'down', repeat: true }), true);
    assert.equal(connections[0].input({ device: 'key', key: 'ArrowLeft' }), true);
    assert.equal(connections[0].input({ device: 'key', key: 'é' }), true);
    await tick();
    assert.deepEqual(seen, [
      'playback',
      { visible: false },
      { device: 'pad', button: 'a', repeat: false },
      { device: 'pad', button: 'down', repeat: true },
      { device: 'key', key: 'ArrowLeft' },
      { device: 'key', key: 'é' },
    ]);
    connections[0].close();
    assert.equal(acts.playbackListeners.size, 0, 'désabonné à la fermeture');
    mire.close();
  });

  it('ne transmet jamais les boutons réservés au cœur ni une entrée mal formée', async () => {
    const { mire, connections } = await connected();
    const seen: unknown[] = [];
    mire.on('input', (i) => seen.push(i));
    const bad = [
      { device: 'pad', button: 'select', repeat: false },
      { device: 'pad', button: 'home', repeat: false },
      { device: 'pad', button: 'a' },
      { device: 'key', key: '' },
      { device: 'key', key: 'x'.repeat(33) },
      { device: 'key', key: '\u0007' },
      { device: 'mouse', x: 1 },
    ] as unknown as ThemeInput[];
    for (const i of bad) assert.equal(connections[0].input(i), false, JSON.stringify(i));
    await tick();
    assert.deepEqual(seen, []);
    mire.close();
  });
});

describe('API des thèmes : messages mal formés', () => {
  it('ignorés (ou refusés pour un appel) et signalés une fois par raison', async () => {
    const { mire, logs } = await connected();
    for (let n = 0; n < 3; n++) {
      assert.equal(await code(mire.call('inconnue' as never)), 'unknown-method');
      assert.equal(await code(mire.call('screens.open', 'web')), 'invalid-args');
    }
    assert.deepEqual(logs, ['unknown-method:inconnue', 'invalid-args:screens.open']);
    mire.close();
  });

  it('un message d’un type inconnu, sans identifiant ou qui n’est pas un objet est ignoré et signalé une fois', async () => {
    const fake = fakeApi();
    const logs: string[] = [];
    const channel = new MessageChannel();
    const conn = serveThemePort(channel.port1 as unknown as PortLike, {
      api: fake.api,
      actions: fakeActions().actions,
      resources: fakeResources().resources,
      text: String,
      language: () => 'fr',
      log: (r) => logs.push(r),
    });
    opened.push(conn);
    const replies: unknown[] = [];
    channel.port2.onmessage = (e) => replies.push(e.data);
    channel.port2.postMessage({ type: 'hello', versions: [2] });
    await tick();
    for (let n = 0; n < 2; n++) {
      channel.port2.postMessage({ type: 'event', name: 'input' });
      channel.port2.postMessage({ type: 'call', id: -1, method: 'tags.list', args: [] });
      channel.port2.postMessage('texte');
      channel.port2.postMessage([1, 2]);
    }
    await tick();
    assert.deepEqual(
      replies.map((r) => (r as { type: string }).type),
      ['welcome'],
    );
    assert.deepEqual(logs, ['type:event', 'call-id', 'shape']);
    assert.equal(conn.version, 2);
    channel.port2.close();
  });
});

describe('API des thèmes, version 2 : ressources', () => {
  it('images : adresses du cœur demandées en une fois par clé et champ, jamais un chemin ; aucune en version 1', async () => {
    const { mire, res } = await connected();
    const top = await mire.pages.level('movies');
    assert.ok(top?.kind === 'groups');
    const level = await mire.pages.level('movies', top.groups[0].ref);
    assert.ok(level?.kind === 'elements');
    assert.deepEqual(res.state.imageCalls.at(-1), [
      { key: VOYAGE.key, field: 'poster' },
      { key: AMELIE.key, field: 'poster' },
    ]);
    assert.match(level.elements[0].images?.poster ?? '', /^mire-theme:\/\/neon\/_core\/image\/[0-9a-f]{32}$/);
    const one = await mire.elements.get(level.elements[0].id);
    assert.equal(one?.images?.poster, level.elements[0].images?.poster);
    mire.close();
    const v1 = await connected({ versions: [1] });
    const top1 = await v1.mire.pages.level('movies');
    assert.ok(top1?.kind === 'groups');
    const l1 = await v1.mire.pages.level('movies', top1.groups[0].ref);
    assert.ok(l1?.kind === 'elements');
    assert.equal(l1.elements[0].images, undefined);
    assert.equal(v1.res.state.imageCalls.length, 0);
    v1.mire.close();
  });

  it('une adresse qui n’est pas du cœur est écartée', async () => {
    const { mire, res } = await connected();
    res.resources.images = async (refs) => refs.map(() => 'media://home/moi/affiche.jpg');
    const top = await mire.pages.level('movies');
    assert.ok(top?.kind === 'groups');
    const level = await mire.pages.level('movies', top.groups[0].ref);
    assert.ok(level?.kind === 'elements');
    assert.equal(level.elements[0].images, undefined);
    mire.close();
  });

  it('stockage : lire, écrire, retirer, lister ; valeurs JSON seulement ; quota', async () => {
    const { mire, res } = await connected();
    const call = <T>(m: string, ...a: unknown[]) => mire.call<T>(m as never, ...a);
    assert.equal(await call('storage.get', 'absent'), null);
    assert.equal(await call('storage.set', 'page', { id: 'movies', rang: 2, vu: [true, null, 'x'] }), true);
    assert.deepEqual(await call('storage.get', 'page'), { id: 'movies', rang: 2, vu: [true, null, 'x'] });
    assert.equal(await call('storage.set', '__proto__', 1), true);
    assert.deepEqual(await call('storage.keys'), ['page', '__proto__']);
    assert.equal(await call('storage.get', 'toString'), null);
    assert.deepEqual(JSON.parse(res.state.text!), { page: { id: 'movies', rang: 2, vu: [true, null, 'x'] }, ['__proto__']: 1 });
    assert.equal(await call('storage.remove', 'page'), true);
    assert.equal(await call('storage.remove', 'page'), false);
    assert.deepEqual(await call('storage.keys'), ['__proto__']);
    const refused = [
      call('storage.get', ''),
      call('storage.get', 'x'.repeat(THEME_LIMITS.storageKey + 1)),
      call('storage.set', 'a'),
      call('storage.set', 'a', Number.NaN),
      call('storage.set', 'a', new Map()),
      call('storage.set', 'a', new Date(0)),
      call('storage.set', 'a', JSON.parse('['.repeat(40) + ']'.repeat(40))),
      call('storage.set', 42, 'v'),
    ];
    for (const [i, p] of refused.entries()) assert.equal(await code(p), 'invalid-args', String(i));
    const writes = res.state.writes;
    // Quota : un message est borné à 64 Kio ; plusieurs valeurs finissent par dépasser le stockage.
    const big = 'x'.repeat(60 * 1024);
    let quota = 'ok';
    for (let n = 0; n < 12 && quota === 'ok'; n++) quota = await code(call('storage.set', `gros${n}`, big));
    assert.equal(quota, 'quota');
    assert.ok(res.state.text!.length <= THEME_LIMITS.storage);
    assert.ok(res.state.writes > writes);
    mire.close();
  });

  it('stockage illisible ou corrompu : repart vide', async () => {
    const { mire, res } = await connected();
    res.state.text = '{pas du json';
    assert.deepEqual(await mire.call('storage.keys' as never), []);
    mire.close();
  });

  it('réglages : ceux que le plugin du thème déclare', async () => {
    const { mire } = await connected();
    assert.deepEqual(await mire.call('settings.get' as never), { couleur: 'rose', grand: true });
    assert.equal(await code(mire.call('settings.get' as never, 'x')), 'invalid-args');
    mire.close();
  });
});
