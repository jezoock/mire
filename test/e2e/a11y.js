'use strict';
/**
 * Accessibilité dans le test de bout en bout (P4-24b) : manques de l'arbre d'accessibilité de la page (règles de
 * test/a11y/ax-tree.js), décrits par leur balise et leurs attributs pour être retrouvés.
 */
const { axIssues } = require('../a11y/ax-tree');

const ATTRS = ['class', 'data-key', 'data-action', 'action', 'target', 'aria-label', 'title', 'type', 'tabindex'];

async function describe(cdp, backendNodeId) {
  try {
    const { node } = await cdp.send('DOM.describeNode', { backendNodeId });
    const attrs = [];
    for (let i = 0; i < (node.attributes ?? []).length; i += 2) {
      const [name, val] = [node.attributes[i], node.attributes[i + 1]];
      if (ATTRS.includes(name)) attrs.push(`${name}="${name === 'class' ? val.split(' ')[0] : val}"`);
    }
    return `<${node.localName}${attrs.length ? ` ${attrs.join(' ')}` : ''}>`;
  } catch {
    return '(nœud disparu)';
  }
}

/** Manques de la page affichée : liste de textes « règle : élément (rôle) ». */
async function auditPage(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    await cdp.send('Accessibility.enable');
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const out = [];
    for (const issue of axIssues(nodes)) out.push(`${issue.rule} : ${await describe(cdp, issue.backendDOMNodeId)} (rôle ${issue.role || 'aucun'})`);
    return [...new Set(out)];
  } finally {
    await cdp.detach();
  }
}

module.exports = { auditPage };
