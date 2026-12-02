// Portail web d'un service de télévision : reprise des tests de la source `tv-web` du cœur de Mire
// (test/tv/element-sources.test.ts, avant P5-06) ; contrat attendu par le cœur (emplacement de type `tv`, P5-06).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import createSource, { portalKey } from '../src/source.mjs';

const read = (rel) => JSON.parse(readFileSync(path.join(import.meta.dirname, '..', rel), 'utf8'));
const manifest = read('mire-plugin.json');
const service = (id, url, { name = id, portal = true, kinds = ['tv'] } = {}) => ({ location: url, url, network: false, kinds, tv: { id, name, portal } });

describe('manifeste et contrat', () => {
  it('code limité, sans aucune permission (Mire ouvre lui-même la vue web)', () => {
    assert.equal(manifest.id, 'mire.tv.web');
    assert.equal(manifest.version, '1.0.0');
    assert.equal(manifest.level, 'code');
    assert.equal(manifest.permissions, undefined);
    assert.deepEqual(manifest.contributes, { sources: [{ id: 'tv-web', main: 'src/source.mjs' }] });
  });

  it('prend le service choisi quand c’est un portail en https, jamais une liste ni la bibliothèque', () => {
    const s = createSource();
    assert.equal(s.id, 'tv-web');
    assert.deepEqual(s.tags, ['tv']);
    assert.ok(s.handles(service('sfr', 'https://tv.sfr.fr/')));
    for (const l of [
      service('freebox', 'http://mafreebox.freebox.fr/freeboxtv/playlist.m3u', { portal: false }),
      service('sfr', 'http://tv.sfr.fr/'),
      service('sfr', 'https://tv.sfr.fr/', { kinds: ['video'] }),
      { location: 'https://tv.sfr.fr/', url: 'https://tv.sfr.fr/', network: false, kinds: ['video'] },
      { ...service('sfr', 'https://tv.sfr.fr/'), tv: { id: '', name: 'x', portal: true } },
      { ...service('sfr', 'https://tv.sfr.fr/'), url: undefined, path: '/tv.html' },
      null,
    ])
      assert.ok(!s.handles(l), JSON.stringify(l));
    assert.equal(s.instance(service('sfr', 'https://tv.sfr.fr/')), 'https://tv.sfr.fr/');
  });
});

describe('scan', () => {
  it('un seul élément, ouvert comme le site `tv:<service>`, sous la clé du cœur', async () => {
    const out = await createSource().scan(service('sfr', 'https://tv.sfr.fr/', { name: 'SFR TV' }));
    assert.deepEqual(out, [
      {
        key: 'tv:sfr|https://tv.sfr.fr/',
        name: 'SFR TV',
        open: { kind: 'site', url: 'https://tv.sfr.fr/', site: 'tv:sfr' },
        tags: ['tv'],
        infos: {},
        images: {},
      },
    ]);
    assert.equal(portalKey('a|b', 'https://x.example/#haut'), 'tv:a%7Cb|https://x.example/');
    assert.deepEqual(await createSource().scan(service('freebox', 'http://box/tv.m3u', { portal: false })), []);
  });
});
