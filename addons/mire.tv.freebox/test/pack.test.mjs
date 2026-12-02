// Pack de box (P5-06) : un service de télévision lu par Mire (pack `tvService`, `src/main/plugins/tv-services.ts`),
// dont les chaînes viennent du plugin `mire.tv.m3u` (dépendance installée avec lui, D-19).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ID = 'mire.tv.freebox';
const dir = new URL('../', import.meta.url);
const lire = (rel) => JSON.parse(readFileSync(new URL(rel, dir), 'utf8'));

describe(ID, () => {
  const manifeste = lire('mire-plugin.json');
  const pack = lire('packs/freebox.json');

  it('est un plugin de données sans permission, en 1.0.0, qui dépend de la liste M3U', () => {
    assert.equal(manifeste.id, ID);
    assert.equal(manifeste.version, '1.0.0');
    assert.equal(manifeste.level, 'data');
    assert.equal(manifeste.permissions, undefined);
    assert.deepEqual(manifeste.contributes, { packs: [{ id: 'freebox', file: 'packs/freebox.json' }] });
    assert.deepEqual(manifeste.dependencies, { 'mire.tv.m3u': '^1.0.0' });
  });

  it('décrit une liste de chaînes, à une adresse que Mire accepte', () => {
    assert.deepEqual(Object.keys(pack).sort(), ['kind', 'name', 'type', 'url', ...(pack.localNetwork === undefined ? [] : ['localNetwork'])].sort());
    assert.equal(pack.kind, 'tvService');
    assert.equal(pack.type, 'playlist');
    assert.ok(typeof pack.name === 'string' && pack.name && !/[<>]/.test(pack.name));
    const url = new URL(pack.url);
    assert.ok(!url.username && !url.password);
    // `http:` seulement pour une liste sur le réseau de la box, déclarée comme telle.
    assert.ok(url.protocol === 'https:' || (url.protocol === 'http:' && pack.localNetwork === true), pack.url);
    assert.match(url.pathname, /\.m3u8?$/);
  });

  it('a son nom et sa description en français et en anglais', () => {
    for (const lang of ['fr', 'en']) {
      const { plugin } = lire(`i18n/${lang}.json`).messages;
      assert.ok(plugin.name && plugin.description, lang);
    }
  });
});
