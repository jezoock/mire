// Ordre alphabétique de l'interface (src/renderer/domain/items.ts), repris d'app.js (P1-23).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { collator } from '../../../src/renderer/domain/items.ts';

describe('domain/items : collator', () => {
  it('compare les chiffres comme des nombres', () => {
    assert.deepEqual(['Épisode 10', 'Épisode 2', 'Épisode 1'].sort(collator.compare), ['Épisode 1', 'Épisode 2', 'Épisode 10']);
  });

  it('ignore les accents et la casse', () => {
    assert.equal(collator.compare('Été', 'ete'), 0);
    assert.ok(collator.compare('abricot', 'Zèbre') < 0);
  });
});
