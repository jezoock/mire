// Pack de langue française (P5-08) : `plugins/mire.lang.fr/` est produit par `scripts/lang-pack.mjs` à partir de
// `packages/shared/src/i18n/locales/fr.json`. Le pack et le catalogue ne divergent pas, le pack est un plugin officiel
// valide, et le cœur en retient tous les textes.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { BUILTIN_CATALOGS, flattenMessages } from '@mire/shared/i18n';
import { FR } from './catalogs-fr.ts';
import { checkLanguagePacks } from '../../packages/plugin-sdk/src/i18n-tools.ts';
import { readPluginLanguage } from '../../src/main/plugins/languages.ts';
import { PACK_DIR, stalePackFiles } from '../../scripts/lang-pack.mjs';

const ROOT = path.join(import.meta.dirname, '..', '..');

describe('pack de langue française', () => {
  it('est à jour : son catalogue est fr.json, octet pour octet (sinon : npm run lang:pack)', () => {
    assert.deepEqual(stalePackFiles(), []);
    assert.equal(
      readFileSync(path.join(PACK_DIR, 'languages', 'fr.json'), 'utf8'),
      readFileSync(path.join(ROOT, 'packages/shared/src/i18n/locales/fr.json'), 'utf8'),
    );
  });

  it('est un plugin officiel valide qui traduit tous les textes de Mire', async () => {
    const r = await checkLanguagePacks(PACK_DIR, BUILTIN_CATALOGS.en!, { official: true });
    assert.deepEqual([...r.errors, ...r.warnings], []);
    const total = flattenMessages(BUILTIN_CATALOGS.en!.messages).leaves.size;
    assert.deepEqual(r.coverage, [{ code: 'fr', translated: total, total }]);
  });

  it('est lu par le cœur avec tous ses textes', () => {
    const data = JSON.parse(readFileSync(path.join(PACK_DIR, 'languages', 'fr.json'), 'utf8'));
    const l = readPluginLanguage({ pluginId: 'mire.lang.fr', kind: 'languages', id: 'fr', declaration: {}, data });
    assert.deepEqual(l?.catalog.messages, FR.messages);
  });
});
