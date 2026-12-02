// Vérifications du modèle : `node --test test/`. Les catalogues se suivent, et chaque texte demandé existe.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fr from '../i18n/fr.json' with { type: 'json' };
import en from '../i18n/en.json' with { type: 'json' };
import { catalogsModule } from '../scripts/texts.mjs';

const leaves = (node, prefix = '') =>
  typeof node === 'object' && node !== null ? Object.entries(node).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k)) : [prefix];

describe('thème modèle', () => {
  it('ses catalogues français et anglais ont les mêmes clés', () => {
    assert.deepEqual(leaves(fr.messages).sort(), leaves(en.messages).sort());
  });

  it('web/catalogs.mjs est la copie à jour des catalogues (npm run texts)', () => {
    assert.equal(fs.readFileSync(new URL('../web/catalogs.mjs', import.meta.url), 'utf8'), catalogsModule());
  });

  it('chaque texte demandé par le code existe dans les deux catalogues', () => {
    const code = fs.readFileSync(new URL('../web/app.mjs', import.meta.url), 'utf8');
    for (const [, key] of code.matchAll(/\bt\('(\w+)'/g)) {
      assert.equal(typeof fr.messages.ui[key], 'string', `fr : ${key}`);
      assert.equal(typeof en.messages.ui[key], 'string', `en : ${key}`);
    }
  });

  it('le manifeste désigne une page d’entrée qui existe', () => {
    const manifest = JSON.parse(fs.readFileSync(new URL('../mire-plugin.json', import.meta.url), 'utf8'));
    for (const theme of manifest.contributes.themes) {
      assert.ok(fs.existsSync(new URL(`../${theme.entry}`, import.meta.url)), theme.entry);
      assert.ok(fs.existsSync(new URL(`../${theme.file}`, import.meta.url)), theme.file);
    }
  });
});
