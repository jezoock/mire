// Chaînes d'une liste M3U : reprise des tests du fournisseur « playlist » du cœur de Mire (test/tv/element-sources.test.ts
// et test/tv/service.test.ts, avant P5-06) : une chaîne par numéro avec ses variantes, flux HD préféré, clés
// `tv:<service>|…`, liste illisible ; contrat attendu par le cœur (emplacement de type `tv`, P5-06).
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import createSource, { LIST_TIMEOUT, MAX_BYTES, MAX_ITEMS } from '../src/source.mjs';
import { channelElements, channelKey } from '../src/elements.mjs';
import { groupChannels } from '../src/channels.mjs';
import { parseM3U } from '../src/parse.mjs';
import { TEXT_CATALOGS } from '../src/texts.mjs';
import { fakeContext, service, tree } from './helpers.mjs';

const read = (rel) => JSON.parse(readFileSync(path.join(import.meta.dirname, '..', rel), 'utf8'));
const manifest = read('mire-plugin.json');
const freebox = readFileSync(new URL('./fixtures/freebox.m3u', import.meta.url), 'utf8');

const LIST = 'http://mafreebox.freebox.fr/freeboxtv/playlist.m3u';
const NO_NUMBER = '#EXTM3U\n#EXTINF:0 tvg-logo="https://l/a.png",Chaîne locale\nhttp://flux/b\n#EXTINF:0,Chaîne locale (HD)\nhttp://flux/a\n';

describe('manifeste et contrat', () => {
  it('code limité, `folders` pour une liste de cet ordinateur, ni hôte ni réseau local', () => {
    assert.equal(manifest.id, 'mire.tv.m3u');
    assert.equal(manifest.version, '1.0.0');
    assert.equal(manifest.level, 'code');
    assert.deepEqual(manifest.permissions, { folders: true });
    assert.deepEqual(manifest.contributes, { sources: [{ id: 'tv-m3u', main: 'src/source.mjs' }] });
  });

  it('prend le service choisi quand c’est une liste (en ligne ou de cet ordinateur), jamais un portail ni la bibliothèque', () => {
    const s = createSource(fakeContext().ctx);
    assert.equal(s.id, 'tv-m3u');
    assert.deepEqual(s.tags, ['tv']);
    for (const l of [service('freebox', LIST), service('orange', 'https://lafibre.info/tv.m3u'), service('maison', '/home/moi/chaines.m3u')])
      assert.ok(s.handles(l), JSON.stringify(l));
    for (const l of [
      service('sfr', 'https://tv.sfr.fr/', { portal: true }),
      service('freebox', LIST, { kinds: ['video'] }),
      { location: LIST, url: LIST, network: false, kinds: ['video'] },
      { ...service('nas', '//nas/tv.m3u'), network: true },
      { ...service('x', LIST), tv: { id: '', name: 'x', portal: false } },
      null,
    ])
      assert.ok(!s.handles(l), JSON.stringify(l));
    assert.equal(s.instance(service('freebox', LIST)), LIST);
  });
});

describe('scan', () => {
  it('une chaîne par numéro, flux HD d’abord, toutes les variantes nommées, clés du cœur', async () => {
    const { ctx, asked } = fakeContext({ urls: [LIST], lists: { [LIST]: freebox } });
    const out = await createSource(ctx).scan(service('freebox', LIST, { name: 'Freebox TV' }));
    assert.deepEqual(asked, [{ url: LIST, options: { timeout: LIST_TIMEOUT, maxBytes: MAX_BYTES } }]);
    assert.deepEqual(
      out.map((e) => e.key),
      ['tv:freebox|2', 'tv:freebox|3', 'tv:freebox|5', 'tv:freebox|7', 'tv:freebox|999'],
    );
    const fr2 = out[0];
    assert.deepEqual([fr2.name, fr2.tags, fr2.infos, fr2.images], ['France 2', ['tv'], { channel: 2 }, {}]);
    assert.equal(fr2.open.kind, 'stream');
    assert.match(fr2.open.url, /^rtsp:.*flavour=hd$/);
    assert.deepEqual(
      fr2.open.variants.map((v) => v.label),
      ['HD', 'standard', 'bas débit'],
    );
    // Arte : la HD vient en second dans la liste, elle est quand même choisie ; France 5 : variante sans libellé.
    assert.match(out[3].open.url, /flavour=hd$/);
    assert.deepEqual(out[2].open.variants, [{ label: 'France 5', url: out[2].open.url }]);
  });

  it('sans numéro : clé d’après la plus petite adresse ; logo en ligne gardé', () => {
    const [e] = channelElements('freebox', groupChannels(parseM3U(NO_NUMBER)), MAX_ITEMS);
    assert.equal(e.key, 'tv:freebox|http://flux/a');
    assert.deepEqual(e.images, { logo: 'https://l/a.png' });
    assert.equal(channelKey('a|b', 3, []), 'tv:a%7Cb|3');
  });

  it('flux d’un autre genre écartés ; chaîne sans flux lisible omise ; deux chaînes de même clé : la première', () => {
    const text = '#EXTM3U\n#EXTINF:0,1 - Une\nfile:///etc/passwd\n#EXTINF:0,2 - Deux\nudp://@239.0.0.2:1234\n#EXTINF:0 tvg-chno="2",Autre deux\nhttp://x/2\n';
    const out = channelElements('box', groupChannels(parseM3U(text)), MAX_ITEMS);
    assert.deepEqual(
      out.map((e) => [e.key, e.name, e.open.url]),
      [['tv:box|2', 'Deux', 'udp://@239.0.0.2:1234']],
    );
    assert.equal(channelElements('box', groupChannels(parseM3U(freebox)), 2).length, 2);
  });

  it('liste de cet ordinateur : lue par `files`, avec la même borne', async () => {
    const t = tree({ 'tv/chaines.m3u': freebox });
    after(t.remove);
    const { ctx, asked } = fakeContext({ folders: [path.join(t.root, 'tv')] });
    const out = await createSource(ctx).scan(service('maison', t.at('tv/chaines.m3u')));
    assert.equal(out.length, 5);
    assert.deepEqual(asked, [{ path: t.at('tv/chaines.m3u'), options: { maxBytes: MAX_BYTES } }]);
  });

  it('liste injoignable, absente ou vide : erreur au message affichable', async () => {
    const svc = service('freebox', LIST, { name: 'Freebox TV' });
    for (const opts of [{ urls: [LIST], down: true }, { urls: [LIST] }, { urls: [] }]) {
      const s = createSource(fakeContext(opts).ctx);
      await assert.rejects(s.scan(svc), { message: TEXT_CATALOGS.fr.unavailable.replace('{service}', 'Freebox TV') });
    }
    const empty = createSource(fakeContext({ urls: [LIST], lists: { [LIST]: '#EXTM3U\n' }, locale: 'en' }).ctx);
    await assert.rejects(empty.scan(svc), { message: TEXT_CATALOGS.en.noChannels });
    assert.deepEqual(await empty.scan(service('sfr', 'https://tv.sfr.fr/', { portal: true })), []);
  });
});

describe('textes', () => {
  it('ceux du code sont ceux des catalogues', () => {
    for (const lang of ['fr', 'en']) {
      const messages = { ...read(`i18n/${lang}.json`).messages.source };
      delete messages.name;
      assert.deepEqual(messages, TEXT_CATALOGS[lang]);
    }
  });
});
