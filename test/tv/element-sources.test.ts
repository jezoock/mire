// Télévision → éléments : portail d'un service web (`tv-web`, P2-03) ; les chaînes de l'ancienne source du cœur
// (`tv-m3u`, avant P5-06) quittent le catalogue : elles viennent désormais de la source d'un plugin.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Config, TvService } from '@mire/shared';
import { createCatalog } from '../../src/main/catalog/index.ts';
import { tvChannelKey } from '../../src/main/catalog/keys.ts';
import { syncFeeds } from '../../src/main/catalog/sync.ts';
import { tvConfigFeed, tvWebSource } from '../../src/main/tv/element-sources.ts';
import { normalizeConfig } from '../../src/main/config/index.ts';
import { resolveWebEntry } from '../../src/main/lib/web-entry.ts';
import { createTv } from '../../src/main/tv/index.ts';

const BOX: TvService = { id: 'freebox', name: 'Freebox', kind: 'playlist', url: 'http://box/tv.m3u' };
const PORTAL: TvService = { id: 'sfr', name: 'SFR TV', kind: 'web', url: 'https://tv.sfr.fr/' };

function setup(active: string, services: TvService[] = [BOX, PORTAL]) {
  const catalog = createCatalog({ dir: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mire-tv-cat-')), 'sources'), debounceMs: 0, onIgnored: () => {} });
  const cfg = { tv: { services, active } } as unknown as Config;
  return { catalog, cfg };
}

describe('ancienne source des chaînes (`tv-m3u`)', () => {
  it('ses éléments enregistrés quittent le catalogue, ceux d’un plugin restent', () => {
    const { catalog, cfg } = setup('freebox');
    const ch = (n: number) => ({
      key: tvChannelKey('freebox', { number: n, urls: [] }),
      name: `Chaîne ${n}`,
      open: { kind: 'stream' as const, url: `rtsp://box/${n}` },
      tags: ['tv'],
      infos: { channel: n },
      images: {},
    });
    catalog.setSource({ plugin: 'tv-m3u', instance: 'freebox' }, [ch(1)]);
    catalog.setSource({ plugin: 'mire.tv.m3u', instance: 'tv:freebox' }, [ch(2)]);
    syncFeeds(catalog, [tvConfigFeed(cfg)]);
    assert.deepEqual(catalog.keys(), ['tv:freebox|2']);
  });
});

describe('portail web → élément (`tv-web`)', () => {
  it('le service choisi, s’il est web, est un élément ouvert comme un site', async () => {
    const { catalog, cfg } = setup('sfr');
    syncFeeds(catalog, [tvConfigFeed(cfg)]);
    const key = tvChannelKey('sfr', { number: null, urls: ['https://tv.sfr.fr/'] });
    const e = catalog.element(key)!;
    assert.deepEqual(
      [e.source, e.name, e.open, e.tags],
      [{ plugin: 'tv-web', instance: 'sfr' }, 'SFR TV', { kind: 'site', url: 'https://tv.sfr.fr/', site: 'tv:sfr' }, ['tv']],
    );
    assert.deepEqual(
      (await tvWebSource.scan(PORTAL)).map((x) => x.key),
      [key],
    );
    syncFeeds(catalog, [tvConfigFeed({ ...cfg, tv: { ...cfg.tv, active: '' } })]);
    assert.deepEqual(catalog.keys(), []);
  });

  it('un portail dont le pack est absent n’est pas proposé', () => {
    const { catalog, cfg } = setup('sfr', [{ ...PORTAL, inactive: true }]);
    syncFeeds(catalog, [tvConfigFeed(cfg)]);
    assert.deepEqual(catalog.keys(), []);
  });
});

describe('portails SFR, B.tv et Molotov jusqu’à P5-06b', () => {
  it('nouvelle installation : proposés d’office, ouverts comme avant (élément du cœur, vue web, chaînes de l’interface)', async () => {
    const cfg0 = normalizeConfig({});
    assert.deepEqual(
      cfg0.tv.services.map((s) => [s.id, s.kind, s.url]),
      [
        ['sfr', 'web', 'https://tv.sfr.fr/'],
        ['bouygues', 'web', 'https://www.bouyguestelecom.fr/tv-direct/'],
        ['molotov', 'web', 'https://www.molotov.tv/'],
      ],
    );
    for (const svc of cfg0.tv.services) {
      const cfg = { ...cfg0, tv: { ...cfg0.tv, active: svc.id } };
      const { catalog } = setup(svc.id, cfg.tv.services);
      syncFeeds(catalog, [tvConfigFeed(cfg)]);
      const e = catalog.element(tvChannelKey(svc.id, { number: null, urls: [svc.url] }))!;
      assert.deepEqual([e.source.plugin, e.open], ['tv-web', { kind: 'site', url: svc.url, site: `tv:${svc.id}` }]);
      assert.equal(resolveWebEntry(`tv:${svc.id}`, cfg).entry?.url, svc.url);
      // Aucun plugin n'est demandé pour un portail : l'interface reçoit son adresse, comme avant.
      const tv = createTv({
        config: { get: () => cfg, update: () => cfg } as never,
        catalog,
        readers: { ready: async () => {}, claimed: () => false, rescan: async () => {}, failure: () => null },
      });
      assert.deepEqual(await tv.channels(), { ok: true, web: { id: svc.id, url: svc.url, name: svc.name } });
    }
  });
});
