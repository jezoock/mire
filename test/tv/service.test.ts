// Télévision (P5-06) : le service choisi est proposé aux sources des plugins (emplacement de type `tv`), ses chaînes
// entrent au catalogue et le service les y relit ; le flux d'une chaîne vient du catalogue, par sa clé. Avec une
// source de plugin factice (contrat du SDK) et le contexte réel des plugins sur un serveur HTTP local (127.0.0.1) :
// l'adresse de la liste est accordée au plugin qui la lit, réseau local compris, tant qu'elle reste configurée.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Config, TvService } from '@mire/shared';
import { createCatalog } from '../../src/main/catalog/index.ts';
import { tvLocations } from '../../src/main/tv/index.ts';
import { t } from '../../src/main/i18n/current.ts';
import { realTvSource, wireTv } from './plugin-tv.ts';

const LIST =
  '#EXTM3U\n#EXTINF:0,2 - Deux (HD)\nrtsp://127.0.0.1/2?flavour=hd\n#EXTINF:0,2 - Deux (SD)\nrtsp://127.0.0.1/2?flavour=sd\n#EXTINF:0,1 - Une\nhttp://box/1\n';

const server = createServer((req, res) => {
  if (req.url === '/tv/liste.m3u') res.writeHead(200).end(LIST);
  else if (req.url === '/tv/vide.m3u') res.writeHead(200).end('#EXTM3U\n');
  else res.writeHead(404).end('absent');
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
after(() => server.close());

// Textes du cœur dans la langue du processus principal (ceux du plugin : en français, langue de son contexte).
const fr = t;
const svc = (id: string, url: string, extra: Partial<TvService> = {}): TvService => ({ id, name: id.toUpperCase(), kind: 'playlist', url, ...extra });

/** Configuration en mémoire, avec les seules méthodes dont le service a besoin, et ses abonnés. */
function fakeConfig(services: TvService[], active: string) {
  let cfg = { tv: { services, active } } as Config;
  const listeners = new Set<() => void>();
  return {
    get: () => cfg,
    update(fn: (c: Config) => Config) {
      cfg = fn(cfg);
      for (const l of listeners) l();
      return cfg;
    },
    onChange: (l: () => void) => listeners.add(l),
  };
}

const newCatalog = () => createCatalog({ dir: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mire-tv-')), 'sources'), debounceMs: 0, onIgnored: () => {} });

/** Source factice : une chaîne par ligne `<numéro> <adresse>` de la liste, lue par `ctx.http` (contrat du SDK). */
const fakeSource =
  (keys: 'core' | 'own' = 'core') =>
  (ctx: Record<string, any>) => ({
    id: 'tv-m3u',
    tags: ['tv'],
    handles: (l: any) => l?.kinds?.includes('tv') && l.tv?.portal === false && typeof l.url === 'string',
    instance: (l: any) => l.url,
    async scan(l: any) {
      const text = await ctx.http.getText(l.url, {}).catch(() => null);
      if (typeof text !== 'string') throw new Error(`${l.tv.name} ne répond pas.`);
      return text
        .split('\n')
        .filter((x: string) => /^\d+ /.test(x))
        .map((x: string) => {
          const [n, url] = x.split(' ');
          return {
            key: keys === 'core' ? `tv:${l.tv.id}|${n}` : `chaine-${n}`,
            name: `Chaîne ${n}`,
            open: { kind: 'stream', url, variants: [{ label: 'HD', url }] },
            tags: ['tv'],
            infos: { channel: Number(n) },
            images: {},
          };
        });
    },
  });

describe('emplacement du service choisi', () => {
  it('seulement le service choisi : une liste (adresse ou chemin absolu) ou un portail en https', () => {
    const tv = (active: string, services: TvService[]) => tvLocations({ services, active }, 'linux');
    assert.deepEqual(tv('box', [svc('box', `${base}/tv/liste.m3u`), svc('autre', `${base}/x.m3u`)]), [
      {
        key: 'tv:box',
        location: {
          location: `${base}/tv/liste.m3u`,
          url: `${base}/tv/liste.m3u`,
          network: false,
          kinds: ['tv'],
          tv: { id: 'box', name: 'BOX', portal: false },
        },
      },
    ]);
    assert.deepEqual(tv('box', [svc('box', '/home/moi/tv.m3u')])[0].location.path, '/home/moi/tv.m3u');
    assert.deepEqual(tvLocations({ services: [svc('box', 'C:\\TV\\liste.m3u')], active: 'box' }, 'win32')[0].location.path, 'C:\\TV\\liste.m3u');
    assert.deepEqual(tv('sfr', [svc('sfr', 'https://tv.sfr.fr/', { kind: 'web' })])[0].location, {
      location: 'https://tv.sfr.fr/',
      url: 'https://tv.sfr.fr/',
      network: false,
      kinds: ['tv'],
      tv: { id: 'sfr', name: 'SFR', portal: true },
    });
    for (const [active, services] of [
      ['', [svc('box', `${base}/a.m3u`)]],
      ['box', [svc('box', `${base}/a.m3u`, { inactive: true })]],
      ['box', [svc('box', 'relatif.m3u')]],
      ['box', [svc('box', '')]],
      ['sfr', [svc('sfr', 'http://tv.sfr.fr/', { kind: 'web' })]],
      ['sfr', [svc('sfr', '/home/moi/portail.html', { kind: 'web' })]],
    ] as const)
      assert.deepEqual(tv(active, [...services]), [], `${active} ${JSON.stringify(services)}`);
  });
});

describe('chaînes du service choisi', () => {
  it('lues par la source du plugin : au catalogue sous la clé du cœur, rendues triées, flux rtsp accepté', async () => {
    const catalog = newCatalog();
    const config = fakeConfig([svc('box', `${base}/tv/liste.m3u`)], 'box');
    // Flux du réseau de la box sur l'hôte de la liste (127.0.0.1) ; celui d'un autre hôte est écarté.
    const lines = '1 http://box/1\n3 rtsp://127.0.0.1/3\n2 udp://127.0.0.1:1234/2\n4 rtsp://autre.example/4\n';
    const w = await wireTv({ config, catalog, createSource: fakeSource(), fetch: (async () => new Response(lines)) as never });
    const r = await w.tv.channels();
    assert.ok(r.ok && 'channels' in r, JSON.stringify(r));
    assert.deepEqual(
      r.channels.map((c) => [c.number, c.name, c.key]),
      [
        [1, 'Chaîne 1', 'tv:box|1'],
        [2, 'Chaîne 2', 'tv:box|2'],
        [3, 'Chaîne 3', 'tv:box|3'],
      ],
    );
    assert.deepEqual(catalog.element('tv:box|3')?.source, { plugin: 'mire.tv.m3u', instance: 'tv:box' });
    assert.deepEqual(await w.tv.watch('tv:box|3'), { ok: true, url: 'rtsp://127.0.0.1/3', title: '3. Chaîne 3' });
    assert.deepEqual(await w.tv.watch('tv:box|2'), { ok: true, url: 'udp://127.0.0.1:1234/2', title: '2. Chaîne 2' });
  });

  it('clé propre au plugin : préfixée, et un flux d’une source qui n’est pas la télévision reste en http(s)', async () => {
    const catalog = newCatalog();
    const config = fakeConfig([svc('box', `${base}/tv/liste.m3u`)], 'box');
    const w = await wireTv({ config, catalog, createSource: fakeSource('own'), fetch: (async () => new Response('1 http://box/1\n')) as never });
    const r = await w.tv.channels();
    assert.ok(r.ok && 'channels' in r);
    assert.deepEqual(
      r.channels.map((c) => c.key),
      ['plugin:mire.tv.m3u|chaine-1'],
    );
  });

  it('le code du plugin `mire.tv.m3u` : liste du réseau local accordée, variantes regroupées, HD préférée', async () => {
    const catalog = newCatalog();
    const config = fakeConfig([svc('box', `${base}/tv/liste.m3u`)], 'box');
    const w = await wireTv({ config, catalog, createSource: await realTvSource() });
    const r = await w.tv.channels();
    assert.ok(r.ok && 'channels' in r, JSON.stringify(r));
    assert.deepEqual(
      r.channels.map((c) => [c.number, c.name, c.key]),
      [
        [1, 'Une', 'tv:box|1'],
        [2, 'Deux', 'tv:box|2'],
      ],
    );
    const deux = catalog.element('tv:box|2')!;
    assert.ok(deux.open.kind === 'stream');
    assert.equal(deux.open.url, 'rtsp://127.0.0.1/2?flavour=hd');
    assert.deepEqual(
      deux.open.variants?.map((v) => v.label),
      ['HD', 'SD'],
    );
  });

  it('aucun service, aucun plugin, liste injoignable ou vide : un message à afficher', async () => {
    const none = await wireTv({ config: fakeConfig([], ''), catalog: newCatalog(), createSource: fakeSource() });
    assert.deepEqual(await none.tv.channels(), { ok: false, error: fr('tv.errors.noService') });
    assert.deepEqual(await none.tv.watch('tv:box|1'), { ok: false, error: fr('tv.errors.noService') });

    const sansPlugin = await wireTv({ config: fakeConfig([svc('box', `${base}/tv/liste.m3u`)], 'box'), catalog: newCatalog() });
    assert.deepEqual(await sansPlugin.tv.channels(), { ok: false, error: fr('tv.errors.noReader', { service: 'BOX' }) });

    const down = await wireTv({
      config: fakeConfig([svc('box', 'http://127.0.0.1:9/tv.m3u')], 'box'),
      catalog: newCatalog(),
      createSource: await realTvSource(),
    });
    const r = await down.tv.channels();
    assert.ok(!r.ok && /BOX ne répond pas/.test(r.error), JSON.stringify(r));

    const empty = await wireTv({ config: fakeConfig([svc('box', `${base}/tv/vide.m3u`)], 'box'), catalog: newCatalog(), createSource: await realTvSource() });
    assert.deepEqual(await empty.tv.channels(), { ok: false, error: 'La playlist ne contient aucune chaîne.' });
  });

  it('`watch` : seulement une chaîne du service choisi, désignée par sa clé', async () => {
    const catalog = newCatalog();
    const config = fakeConfig([svc('box', `${base}/tv/liste.m3u`), svc('autre', `${base}/tv/liste.m3u`)], 'box');
    const w = await wireTv({ config, catalog, createSource: await realTvSource() });
    await w.tv.channels();
    assert.equal((await w.tv.watch('tv:box|1')).ok, true);
    // Autre service choisi : ses chaînes ne sont pas encore lues, celles du précédent ont quitté le catalogue.
    config.update((c) => ({ ...c, tv: { ...c.tv, active: 'autre' } }));
    await w.bridges.idle();
    for (const key of ['tv:box|1', 'tv:autre|1', 42, null, '../x'])
      assert.deepEqual(await w.tv.watch(key), { ok: false, error: fr('tv.errors.channelGone') }, String(key));
    assert.equal(catalog.element('tv:box|1'), null);
    await w.tv.channels();
    assert.equal((await w.tv.watch('tv:autre|1')).ok, true);
  });

  it('plugin désactivé : ses chaînes quittent le catalogue', async () => {
    const catalog = newCatalog();
    const w = await wireTv({ config: fakeConfig([svc('box', `${base}/tv/liste.m3u`)], 'box'), catalog, createSource: await realTvSource() });
    await w.tv.channels();
    assert.ok(catalog.keys().length > 0);
    await w.setEnabled(false);
    assert.deepEqual(catalog.keys(), []);
    assert.deepEqual(await w.tv.channels(), { ok: false, error: fr('tv.errors.noReader', { service: 'BOX' }) });
  });

  it('portail web : élément du plugin `mire.tv.web` au catalogue, rendu à l’interface pour sa vue intégrée', async () => {
    const config = fakeConfig([svc('sfr', 'https://tv.sfr.fr/', { kind: 'web', name: 'SFR TV' })], 'sfr');
    const sans = await wireTv({ config, catalog: newCatalog() });
    assert.deepEqual(await sans.tv.channels(), { ok: false, error: fr('tv.errors.noReader', { service: 'SFR TV' }) });
    const catalog = newCatalog();
    const w = await wireTv({ config, catalog, pluginId: 'mire.tv.web', createSource: await realTvSource('mire.tv.web') });
    assert.deepEqual(await w.tv.channels(), { ok: true, web: { id: 'sfr', url: 'https://tv.sfr.fr/', name: 'SFR TV' } });
    const e = catalog.element('tv:sfr|https://tv.sfr.fr/')!;
    assert.deepEqual(
      [e.source, e.name, e.open, e.tags],
      [{ plugin: 'mire.tv.web', instance: 'tv:sfr' }, 'SFR TV', { kind: 'site', url: 'https://tv.sfr.fr/', site: 'tv:sfr' }, ['tv']],
    );
    // Un portail n'est pas une chaîne : `watch` le refuse.
    assert.deepEqual(await w.tv.watch('tv:sfr|https://tv.sfr.fr/'), { ok: false, error: fr('tv.errors.channelGone') });
  });
});
