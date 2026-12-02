// Pack de box (P5-06) : un service de télévision lu par Mire (pack `tvService`, `src/main/plugins/tv-services.ts`),
// ouvert par le plugin `mire.tv.web` (dépendance installée avec lui, D-19) dans la vue web de Mire.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ID = 'mire.tv.molotov';
const dir = new URL('../', import.meta.url);
const lire = (rel) => JSON.parse(readFileSync(new URL(rel, dir), 'utf8'));

describe(ID, () => {
  const manifeste = lire('mire-plugin.json');
  const pack = lire('packs/molotov.json');

  it('est un plugin de données sans permission, en 1.0.0, qui dépend du portail web', () => {
    assert.equal(manifeste.id, ID);
    assert.equal(manifeste.version, '1.0.0');
    assert.equal(manifeste.level, 'data');
    assert.equal(manifeste.permissions, undefined);
    // Identifiant du service : celui que Mire lui donnait (continuité des réglages et des favoris).
    assert.deepEqual(manifeste.contributes, { packs: [{ id: 'molotov', file: 'packs/molotov.json' }] });
    assert.deepEqual(manifeste.dependencies, { 'mire.tv.web': '^1.0.0' });
  });

  it('décrit un portail web, en https', () => {
    assert.deepEqual(Object.keys(pack).sort(), ['kind', 'name', 'type', 'url']);
    assert.equal(pack.kind, 'tvService');
    assert.equal(pack.type, 'web');
    assert.ok(typeof pack.name === 'string' && pack.name && !/[<>]/.test(pack.name));
    const url = new URL(pack.url);
    assert.equal(url.protocol, 'https:');
    assert.ok(!url.username && !url.password);
  });

  it('a son nom et sa description en français et en anglais', () => {
    for (const lang of ['fr', 'en']) {
      const { plugin } = lire(`i18n/${lang}.json`).messages;
      assert.ok(plugin.name && plugin.description, lang);
    }
  });
});
