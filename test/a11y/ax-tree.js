'use strict';
/**
 * Audit de l'arbre d'accessibilité de Chromium (P4-24b), sans dépendance : les nœuds viennent du protocole de
 * Chromium (`Accessibility.getFullAXTree`). Règles vérifiées :
 * - chaque élément focalisable a un rôle (pas `generic`, `none` ni `presentation`) et un nom accessible ;
 * - chaque boîte (`dialog`, `alertdialog`) a un titre (nom accessible).
 */

const NO_ROLE = new Set(['', 'generic', 'none', 'presentation', 'GenericContainer', 'Unknown']);
const DIALOGS = new Set(['dialog', 'alertdialog']);
// La racine du document est focalisable : elle n'est pas une commande.
const CONTAINERS = new Set(['RootWebArea', 'WebArea']);

const value = (field) => (field && typeof field.value === 'string' ? field.value.trim() : field?.value);
const property = (node, name) => node.properties?.find((p) => p.name === name)?.value?.value;

/**
 * Manques d'un arbre : liste de { rule, role, name, backendDOMNodeId }. `rule` vaut `role` (focalisable sans rôle),
 * `name` (focalisable sans nom) ou `dialog` (boîte sans titre).
 */
function axIssues(nodes) {
  const issues = [];
  for (const node of nodes) {
    if (node.ignored) continue;
    const role = value(node.role) ?? '';
    const name = value(node.name) ?? '';
    const base = { role, name, backendDOMNodeId: node.backendDOMNodeId };
    if (DIALOGS.has(role) && !name) issues.push({ rule: 'dialog', ...base });
    if (!property(node, 'focusable') || CONTAINERS.has(role)) continue;
    if (NO_ROLE.has(role)) issues.push({ rule: 'role', ...base });
    else if (!name) issues.push({ rule: 'name', ...base });
  }
  return issues;
}

module.exports = { axIssues };
