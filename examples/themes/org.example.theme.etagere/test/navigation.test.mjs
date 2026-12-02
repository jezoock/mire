// Logique du thème Étagère, sans DOM ni Mire : `node --test test/`.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fr from '../i18n/fr.json' with { type: 'json' };
import en from '../i18n/en.json' with { type: 'json' };
import { catalogsModule } from '../scripts/texts.mjs';
import { format, keyAction, lookup, needsMore, padAction, pickLanguage, route, step } from '../web/navigation.mjs';

const leaves = (node, prefix = '') =>
  typeof node === 'object' && node !== null ? Object.entries(node).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k)) : [prefix];

describe('entrées', () => {
  it('le clavier et la manette donnent les mêmes actions', () => {
    assert.equal(keyAction('ArrowLeft'), padAction({ button: 'left' }));
    assert.equal(keyAction('Enter'), padAction({ button: 'a' }));
    assert.equal(keyAction('Escape'), padAction({ button: 'b' }));
    assert.equal(keyAction('x'), null);
    assert.equal(padAction({ button: 'lt' }), null);
  });

  it('valider et revenir ne se répètent pas quand le bouton est maintenu ; les flèches, si', () => {
    assert.equal(padAction({ button: 'a', repeat: true }), null);
    assert.equal(padAction({ button: 'b', repeat: true }), null);
    assert.equal(padAction({ button: 'right', repeat: true }), 'right');
  });
});

describe('déplacements', () => {
  it('step reste dans la liste', () => {
    assert.equal(step(0, -1, 5), 0);
    assert.equal(step(4, 1, 5), 4);
    assert.equal(step(2, 1, 5), 3);
    assert.equal(step(0, 1, 0), -1);
  });

  it('needsMore demande la tranche suivante à l’approche de la fin, et seulement s’il y en a une', () => {
    assert.equal(needsMore(0, 100, 'c1'), false);
    assert.equal(needsMore(92, 100, 'c1'), true);
    assert.equal(needsMore(99, 100, null), false);
  });

  it('route : l’index choisit une page, la droite entre dans l’étagère', () => {
    const ctx = { index: 0, count: 3, depth: 0 };
    assert.deepEqual(route('index', 'down', ctx), { type: 'page', delta: 1 });
    assert.deepEqual(route('index', 'right', ctx), { type: 'to-shelf' });
    assert.equal(route('index', 'right', { ...ctx, count: 0 }), null, 'rien à parcourir : le focus reste sur l’index');
    assert.equal(route('index', 'back', ctx), null);
  });

  it('route : l’étagère avance, valide, remonte et rend la main à l’index', () => {
    assert.deepEqual(route('shelf', 'right', { index: 1, count: 3, depth: 0 }), { type: 'card', delta: 1 });
    assert.deepEqual(route('shelf', 'left', { index: 1, count: 3, depth: 0 }), { type: 'card', delta: -1 });
    assert.deepEqual(route('shelf', 'left', { index: 0, count: 3, depth: 0 }), { type: 'to-index' });
    assert.deepEqual(route('shelf', 'ok', { index: 1, count: 3, depth: 0 }), { type: 'activate' });
    assert.deepEqual(route('shelf', 'back', { index: 1, count: 3, depth: 2 }), { type: 'up-level' });
    assert.deepEqual(route('shelf', 'back', { index: 1, count: 3, depth: 0 }), { type: 'to-index' });
    assert.equal(route('shelf', 'up', { index: 1, count: 3, depth: 0 }), null);
  });
});

describe('textes', () => {
  it('format remplace les variables, et laisse celles qui manquent', () => {
    assert.equal(format('{a} sur {b}', { a: 2, b: 5 }), '2 sur 5');
    assert.equal(format('Ouverture de {name}…'), 'Ouverture de {name}…');
  });

  it('pickLanguage prend la langue de Mire, sinon l’anglais', () => {
    assert.equal(pickLanguage('fr-CA', ['fr', 'en']), 'fr');
    assert.equal(pickLanguage('de', ['fr', 'en']), 'en');
  });

  it('lookup suit les points et rend la clé si elle manque', () => {
    assert.equal(lookup({ kind: { game: 'Jeu' } }, 'kind.game'), 'Jeu');
    assert.equal(lookup({ kind: { game: 'Jeu' } }, 'kind.autre'), 'kind.autre');
    assert.equal(lookup({ kind: { game: 'Jeu' } }, 'kind'), 'kind');
  });

  it('les catalogues français et anglais ont les mêmes clés, avec les mêmes variables', () => {
    assert.deepEqual(leaves(fr.messages).sort(), leaves(en.messages).sort());
    const vars = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of leaves(fr.messages.ui)) assert.deepEqual(vars(lookup(fr.messages.ui, key)), vars(lookup(en.messages.ui, key)), key);
  });

  it('web/catalogs.mjs est la copie à jour des catalogues (npm run texts)', () => {
    assert.equal(fs.readFileSync(new URL('../web/catalogs.mjs', import.meta.url), 'utf8'), catalogsModule());
  });

  it('chaque texte demandé par le code existe', () => {
    const code = fs.readFileSync(new URL('../web/app.mjs', import.meta.url), 'utf8');
    const keys = new Set([...code.matchAll(/\bt\('([\w.]+)'/g)].map((m) => m[1]));
    for (const kind of ['file', 'site', 'game', 'program', 'stream']) keys.add(`kind.${kind}`);
    for (const key of keys) assert.notEqual(lookup(fr.messages.ui, key), key, `fr : ${key}`);
    for (const key of keys) assert.notEqual(lookup(en.messages.ui, key), key, `en : ${key}`);
  });
});
