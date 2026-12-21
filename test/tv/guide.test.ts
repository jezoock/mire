// Programme de la télévision (P6-24a), service du cœur : chaînes de la liste ouverte seulement, ce que reçoit le plugin
// (ni clé, ni adresse de flux), relecture et choix entre plugins, cache court, sans plugin rien n'est demandé.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Element } from '@mire/shared';
import type { TvGuideChannel } from '@mire/plugin-sdk';
import { createTvGuide, GUIDE_CACHE, type GuideSource } from '../../src/main/tv/index.ts';

const MIN = 60000;
const T0 = Date.UTC(2026, 11, 15, 20, 0);

const channel = (key: string, name: string, infos: Record<string, unknown> = {}, instance = 'tv:freebox'): Element =>
  ({
    key,
    name,
    source: { plugin: 'mire.tv.m3u', instance },
    open: { kind: 'stream', url: `rtsp://mafreebox.freebox.fr/${encodeURIComponent(name)}?user=moi`, variants: [] },
    tags: ['tv'],
    infos: { channel: 1, ...infos },
    images: {},
    added: 0,
  }) as Element;

const ELEMENTS = new Map<string, Element>(
  [
    channel('tv:freebox|2', 'France 2', { tvgId: 'France2.fr' }),
    channel('tv:freebox|7', 'Arte'),
    channel('tv:freebox|http://box/ici', 'Ici'),
    channel('tv:orange|1', 'Ailleurs', {}, 'tv:orange'),
    { ...channel('web:site', 'Site'), open: { kind: 'site', url: 'https://exemple.org' } } as Element,
  ].map((e) => [e.key, e]),
);

/** Plugin factice : rend une émission par chaîne demandée, et note ce qu'il a reçu. */
function fakeSource(id: string, answer?: (channels: TvGuideChannel[]) => unknown) {
  const calls: TvGuideChannel[][] = [];
  const source: GuideSource = {
    id,
    async guide(channels) {
      calls.push(channels);
      return answer
        ? answer(channels)
        : { channels: channels.map((c) => ({ ref: c.ref, programmes: [{ title: `${id} : ${c.name}`, start: T0 - 10 * MIN, end: T0 + 20 * MIN }] })) };
    },
  };
  return { source, calls };
}

function setup(sources: GuideSource[], location: string | null = 'tv:freebox') {
  let now = T0;
  const logs: string[] = [];
  const guide = createTvGuide({
    element: (k) => ELEMENTS.get(k) ?? null,
    location: () => location,
    sources: () => sources,
    now: () => now,
    log: (m) => logs.push(m),
  });
  return { guide, logs, at: (t: number) => (now = t) };
}

describe('programme TV : service du cœur', () => {
  it('sans plugin de programme : rien n’est demandé, rien n’est affiché', async () => {
    const { guide } = setup([]);
    assert.deepEqual(await guide.request(['tv:freebox|2']), { available: false, programmes: {} });
  });

  it('ne donne au plugin que le repère, le tvg-id et le nom : ni clé, ni adresse de flux', async () => {
    const { source, calls } = fakeSource('a/epg');
    const { guide } = setup([source]);
    const r = await guide.request(['tv:freebox|2', 'tv:freebox|7', 'tv:freebox|http://box/ici']);
    assert.equal(r.available, true);
    assert.deepEqual(calls, [
      [
        { ref: '0', tvgId: 'France2.fr', name: 'France 2' },
        { ref: '1', tvgId: '', name: 'Arte' },
        { ref: '2', tvgId: '', name: 'Ici' },
      ],
    ]);
    const sent = JSON.stringify(calls);
    for (const secret of ['rtsp:', 'mafreebox', 'user=moi', 'tv:freebox', 'http://box']) assert.equal(sent.includes(secret), false, secret);
    assert.deepEqual(Object.keys(r.programmes), ['tv:freebox|2', 'tv:freebox|7', 'tv:freebox|http://box/ici']);
    assert.equal(r.programmes['tv:freebox|2']![0]!.title, 'a/epg : France 2');
  });

  it('seulement les chaînes du service choisi, chacune une fois, 200 au plus', async () => {
    const { source, calls } = fakeSource('a/epg');
    const { guide } = setup([source]);
    const keys = ['tv:orange|1', 'web:site', 'inconnue', 42, 'tv:freebox|7', 'tv:freebox|7'];
    const r = await guide.request(keys);
    assert.deepEqual(
      calls[0]!.map((c) => c.name),
      ['Arte'],
    );
    assert.deepEqual(Object.keys(r.programmes), ['tv:freebox|7']);
    assert.deepEqual((await setup([source], null).guide.request(['tv:freebox|7'])).programmes, {});
    assert.deepEqual((await guide.request('tv:freebox|7' as unknown)).programmes, {});
  });

  it('garde en cache, puis redemande après la durée du cache ou la fin des émissions connues', async () => {
    const { source, calls } = fakeSource('a/epg');
    const { guide, at } = setup([source]);
    await guide.request(['tv:freebox|7']);
    await guide.request(['tv:freebox|7']);
    assert.equal(calls.length, 1);
    at(T0 + 21 * MIN); // dernière émission connue finie
    assert.deepEqual((await guide.request(['tv:freebox|7'])).programmes, {});
    assert.equal(calls.length, 2);
    // Une chaîne sans programme est gardée pour la durée du cache.
    const empty = fakeSource('b/epg', () => ({ channels: [] }));
    const second = setup([empty.source]);
    await second.guide.request(['tv:freebox|7']);
    second.at(T0 + GUIDE_CACHE.ttl - 1);
    await second.guide.request(['tv:freebox|7']);
    assert.equal(empty.calls.length, 1);
    second.at(T0 + GUIDE_CACHE.ttl);
    await second.guide.request(['tv:freebox|7']);
    assert.equal(empty.calls.length, 2);
  });

  it('ne demande que les chaînes qui manquent, et une seule fois à la fois', async () => {
    const { source, calls } = fakeSource('a/epg');
    const { guide } = setup([source]);
    await Promise.all([guide.request(['tv:freebox|7']), guide.request(['tv:freebox|7'])]);
    await guide.request(['tv:freebox|7', 'tv:freebox|2']);
    assert.deepEqual(
      calls.map((c) => c.map((x) => x.name)),
      [['Arte'], ['France 2']],
    );
  });

  it('plusieurs plugins : pour chaque chaîne, le premier (par identifiant) qui en connaît le programme', async () => {
    const onlyArte = fakeSource('a/epg', (chs) => ({
      channels: chs.filter((c) => c.name === 'Arte').map((c) => ({ ref: c.ref, programmes: [{ title: 'A', start: T0, end: T0 + MIN }] })),
    }));
    const all = fakeSource('b/epg');
    const { guide } = setup([all.source, onlyArte.source]);
    const r = await guide.request(['tv:freebox|7', 'tv:freebox|2']);
    assert.equal(r.programmes['tv:freebox|7']![0]!.title, 'A');
    assert.equal(r.programmes['tv:freebox|2']![0]!.title, 'b/epg : France 2');
  });

  it('relit la réponse : chaîne non demandée et émission invalide écartées, échec et panne au journal', async () => {
    const odd = fakeSource('a/epg', () => ({
      channels: [
        { ref: '5', programmes: [{ title: 'Intrus', start: T0, end: T0 + MIN }] },
        {
          ref: '0',
          programmes: [
            { title: '<b>Gras</b>', start: T0, end: T0 + MIN },
            { title: 'Mal datée', start: 'maintenant', end: T0 },
          ],
        },
      ],
    }));
    const failing = fakeSource('b/epg', () => ({ failure: 'Guide injoignable' }));
    const broken: GuideSource = { id: 'c/epg', guide: () => Promise.reject(new Error('timeout')) };
    const { guide, logs } = setup([odd.source, failing.source, broken]);
    const r = await guide.request(['tv:freebox|7']);
    assert.deepEqual(r.programmes, { 'tv:freebox|7': [{ title: '<b>Gras</b>', start: T0, end: T0 + MIN }] });
    assert.ok(logs.some((l) => l.includes('b/epg') && l.includes('Guide injoignable')));
    assert.ok(logs.some((l) => l.includes('c/epg') && l.includes('timeout')));
  });

  it('aucun plugin n’a répondu : nouvel essai après un court délai', async () => {
    const failing = fakeSource('a/epg', () => ({ failure: 'Hors ligne' }));
    const { guide, at } = setup([failing.source]);
    await guide.request(['tv:freebox|7']);
    at(T0 + GUIDE_CACHE.failureTtl);
    await guide.request(['tv:freebox|7']);
    assert.equal(failing.calls.length, 2);
  });

  it('les plugins de programme changent : le cache est vidé', async () => {
    const a = fakeSource('a/epg');
    const b = fakeSource('b/epg');
    const sources = [a.source];
    const guide = createTvGuide({ element: (k) => ELEMENTS.get(k) ?? null, location: () => 'tv:freebox', sources: () => sources, now: () => T0 });
    await guide.request(['tv:freebox|7']);
    sources.splice(0, 1, b.source);
    const r = await guide.request(['tv:freebox|7']);
    assert.equal(r.programmes['tv:freebox|7']![0]!.title, 'b/epg : Arte');
  });
});
