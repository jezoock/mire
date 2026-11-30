'use strict';
// Règles de l'audit de l'arbre d'accessibilité (P4-24b), sur des nœuds tels que les donne Chromium.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { axIssues } = require('./ax-tree');

const node = (role, name, { focusable = false, ignored = false, id = 1 } = {}) => ({
  nodeId: String(id),
  ignored,
  role: { type: 'role', value: role },
  name: name === undefined ? undefined : { type: 'computedString', value: name },
  properties: focusable ? [{ name: 'focusable', value: { type: 'booleanOrUndefined', value: true } }] : [],
  backendDOMNodeId: id,
});

describe('axIssues', () => {
  it('un bouton nommé, un texte, la racine du document : rien à signaler', () => {
    const nodes = [node('RootWebArea', 'Mire', { focusable: true }), node('button', 'Films', { focusable: true }), node('StaticText', 'Films')];
    assert.deepEqual(axIssues(nodes), []);
  });

  it('focalisable sans rôle, ou sans nom', () => {
    const issues = axIssues([node('generic', '', { focusable: true, id: 7 }), node('button', '  ', { focusable: true, id: 8 })]);
    assert.deepEqual(
      issues.map((i) => [i.rule, i.backendDOMNodeId]),
      [
        ['role', 7],
        ['name', 8],
      ],
    );
  });

  it('une boîte sans titre est signalée, même sans focus', () => {
    assert.deepEqual(
      axIssues([node('dialog', ''), node('alertdialog', 'Supprimer ?')]).map((i) => i.rule),
      ['dialog'],
    );
  });

  it('les nœuds ignorés (cachés) ne comptent pas', () => {
    assert.deepEqual(axIssues([node('generic', '', { focusable: true, ignored: true }), node('dialog', '', { ignored: true })]), []);
  });
});
