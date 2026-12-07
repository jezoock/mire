// Anciennes sources de la télévision du cœur (`tv-m3u`, `tv-web`, avant P5-06) : leurs éléments enregistrés quittent le
// catalogue ; chaînes et portails viennent désormais des sources des plugins, avec les mêmes clés.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ElementInput } from '@mire/plugin-sdk';
import { createCatalog } from '../../src/main/catalog/index.ts';
import { tvChannelKey } from '../../src/main/catalog/keys.ts';
import { syncFeeds } from '../../src/main/catalog/sync.ts';
import { tvConfigFeed } from '../../src/main/tv/element-sources.ts';

describe('anciennes sources du cœur', () => {
  it('leurs éléments enregistrés quittent le catalogue, ceux des plugins restent', () => {
    const catalog = createCatalog({ dir: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mire-tv-cat-')), 'sources'), debounceMs: 0, onIgnored: () => {} });
    const ch = (service: string, n: number): ElementInput => ({
      key: tvChannelKey(service, { number: n, urls: [] }),
      name: `Chaîne ${n}`,
      open: { kind: 'stream', url: `rtsp://box/${n}` },
      tags: ['tv'],
      infos: { channel: n },
      images: {},
    });
    const portal: ElementInput = {
      key: tvChannelKey('sfr', { number: null, urls: ['https://tv.sfr.fr/'] }),
      name: 'SFR TV',
      open: { kind: 'site', url: 'https://tv.sfr.fr/', site: 'tv:sfr' },
      tags: ['tv'],
      infos: {},
      images: {},
    };
    catalog.setSource({ plugin: 'tv-m3u', instance: 'freebox' }, [ch('freebox', 1)]);
    catalog.setSource({ plugin: 'tv-web', instance: 'sfr' }, [portal]);
    catalog.setSource({ plugin: 'mire.tv.m3u', instance: 'tv:freebox' }, [ch('freebox', 2)]);
    catalog.setSource({ plugin: 'mire.tv.web', instance: 'tv:molotov' }, [{ ...portal, key: 'tv:molotov|https://www.molotov.tv/' }]);
    syncFeeds(catalog, [tvConfigFeed()]);
    assert.deepEqual(catalog.keys().sort(), ['tv:freebox|2', 'tv:molotov|https://www.molotov.tv/']);
  });
});
