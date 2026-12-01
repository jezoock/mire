// Packs de langue (P5-08) dans le SDK : lecture d'un catalogue contre la référence anglaise (clés inconnues, forme,
// variables, textes refusés, couverture), règles du manifeste (niveau `data`, catalogue JSON), dossier d'un pack, et
// outils `mire-plugin i18n init` et `i18n check`.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { emptyLanguageCatalog, readLanguageCatalog } from '../../packages/plugin-sdk/src/languages.ts';
import { checkLanguagePacks, initLanguagePack, readReference } from '../../packages/plugin-sdk/src/i18n-tools.ts';
import { validateManifest } from '../../packages/plugin-sdk/src/validate.ts';
import { validatePluginDir } from '../../packages/plugin-sdk/src/validate-dir.ts';

const root = mkdtempSync(path.join(os.tmpdir(), 'mire-lang-'));
after(() => rmSync(root, { recursive: true, force: true }));

const REFERENCE = {
  meta: { code: 'en', name: 'English', app: '1.2.0' },
  messages: {
    common: { ok: 'OK', cancel: 'Cancel' },
    library: { notFound: 'Folder not found: {path}', count: { one: '{count} file', other: '{count} files' } },
  },
};
const meta = { code: 'de', name: 'Deutsch', app: '1.2.0' };

describe('catalogue d’un pack', () => {
  it('garde les textes conformes et compte la couverture', () => {
    const r = readLanguageCatalog({ meta, messages: { common: { ok: 'OK', cancel: '' }, library: { notFound: 'Ordner fehlt: {path}' } } }, REFERENCE, 'de');
    assert.deepEqual(r.issues, []);
    assert.deepEqual(r.dropped, []);
    assert.equal(r.translated, 2);
    assert.equal(r.total, 4);
    assert.deepEqual(r.catalog?.messages, { common: { ok: 'OK' }, library: { notFound: 'Ordner fehlt: {path}' } });
  });

  it('écarte clés inconnues, variables différentes, forme différente et textes non sûrs', () => {
    const r = readLanguageCatalog(
      {
        meta,
        messages: {
          common: { ok: '<b>OK</b>', cancel: 'Abbrechen\u0007', extra: 'x' },
          library: { notFound: 'Ordner fehlt: {pfad}', count: 'Dateien' },
        },
      },
      REFERENCE,
      'de',
    );
    const reasons = Object.fromEntries(r.dropped.map((d) => [d.key, d.reason]));
    assert.deepEqual(reasons, {
      'common.ok': 'unsafe-text',
      'common.cancel': 'unsafe-text',
      'common.extra': 'unknown-key',
      'library.notFound': 'variables',
      'library.count': 'wrong-shape',
    });
    assert.equal(r.translated, 0);
    assert.deepEqual(r.catalog?.messages, {});
  });

  it('accepte les formes de pluriel de la langue (few, many) avec les mêmes variables', () => {
    const r = readLanguageCatalog(
      {
        meta: { ...meta, code: 'pl', name: 'Polski' },
        messages: { library: { count: { one: '{count} plik', few: '{count} pliki', other: '{count} plików' } } },
      },
      REFERENCE,
      'pl',
    );
    assert.equal(r.translated, 1);
  });

  it('refuse le pack entier si ses métadonnées ne conviennent pas', () => {
    const bad = [
      [{ ...meta, code: 'de_DE' }, 'invalid-language-code'],
      [{ ...meta, code: 'pt-br' }, 'invalid-language-code'],
      [{ ...meta, code: 'fr' }, 'language-id'],
      [{ ...meta, name: '' }, 'invalid-language-name'],
      [{ ...meta, name: '<i>Deutsch</i>' }, 'invalid-language-name'],
      [{ ...meta, app: 'récent' }, 'invalid-language-app'],
    ] as const;
    for (const [m, code] of bad) {
      const r = readLanguageCatalog({ meta: m, messages: {} }, REFERENCE, 'de');
      assert.equal(r.catalog, null, code);
      assert.deepEqual(
        r.issues.map((i) => i.code),
        [code],
      );
    }
    assert.equal(readLanguageCatalog('texte', REFERENCE).catalog, null);
    assert.equal(readLanguageCatalog({ meta: { code: 'pt-BR', name: 'Português', app: '1.0.0' }, messages: {} }, REFERENCE, 'pt-br').issues.length, 0);
  });

  it('pack vide : mêmes clés que la référence, textes vides, version de la référence', () => {
    const c = emptyLanguageCatalog(REFERENCE, 'de', 'Deutsch');
    assert.deepEqual(c, { meta, messages: { common: { ok: '', cancel: '' }, library: { notFound: '', count: { one: '', other: '' } } } });
  });
});

describe('manifeste d’un pack', () => {
  const manifest = (level: string, file = 'languages/de.json') => ({
    id: 'org.essai.lang.de',
    version: '1.0.0',
    engines: { mire: '^1.0.0' },
    level,
    contributes: { languages: [{ id: 'de', file }] },
    i18n: 'i18n/',
  });

  it('niveau data seulement, catalogue JSON', () => {
    assert.ok(validateManifest(manifest('data')).ok);
    assert.deepEqual(
      validateManifest(manifest('code')).issues.map((i) => i.code),
      ['language-not-data'],
    );
    assert.deepEqual(
      validateManifest(manifest('data', 'languages/de.html')).issues.map((i) => i.code),
      ['invalid-path'],
    );
  });
});

describe('outils mire-plugin i18n', () => {
  it('init crée un pack valide mais vide ; une fois traduit, check le valide et donne sa couverture', async () => {
    const dir = await initLanguagePack({ code: 'de', dir: path.join(root, 'de'), reference: REFERENCE });
    const m = JSON.parse(readFileSync(path.join(dir, 'mire-plugin.json'), 'utf8'));
    assert.deepEqual(m.contributes, { languages: [{ id: 'de', file: 'languages/de.json' }] });
    assert.equal(m.level, 'data');
    assert.equal(m.engines.mire, '^1.2.0');
    const catalog = JSON.parse(readFileSync(path.join(dir, 'languages', 'de.json'), 'utf8'));
    assert.equal(catalog.meta.name, 'Deutsch');
    assert.deepEqual(
      (await validatePluginDir(dir)).issues.map((i) => i.code),
      ['empty-language'],
    );
    catalog.messages.common.ok = 'OK';
    catalog.messages.library.notFound = 'Ordner fehlt: {pfad}';
    catalog.messages.unbekannt = 'x';
    writeFileSync(path.join(dir, 'languages', 'de.json'), JSON.stringify(catalog));
    const r = await checkLanguagePacks(dir, REFERENCE);
    assert.equal(r.ok, false);
    assert.deepEqual(r.errors, ['languages/de.json#messages.library.notFound : variables différentes de l’anglais']);
    assert.deepEqual(r.warnings, ['languages/de.json#messages.unbekannt : clé inconnue de Mire (ignorée)']);
    assert.deepEqual(r.coverage, [{ code: 'de', translated: 1, total: 4 }]);
    catalog.messages.library.notFound = 'Ordner fehlt: {path}';
    writeFileSync(path.join(dir, 'languages', 'de.json'), JSON.stringify(catalog));
    assert.equal((await checkLanguagePacks(dir, REFERENCE)).ok, true);
  });

  it('init refuse un code invalide ou un dossier qui contient déjà un plugin', async () => {
    await assert.rejects(initLanguagePack({ code: 'xx_yy!', dir: path.join(root, 'x'), reference: REFERENCE }), /Code de langue invalide/);
    await initLanguagePack({ code: 'pt-BR', dir: path.join(root, 'pt'), reference: REFERENCE });
    await assert.rejects(initLanguagePack({ code: 'pt-BR', dir: path.join(root, 'pt'), reference: REFERENCE }), /déjà un plugin/);
  });

  it('la référence par défaut est le catalogue anglais de Mire', async () => {
    const ref = await readReference();
    assert.equal(ref.meta.code, 'en');
    assert.ok(Object.keys(ref.messages).includes('common'));
  });
});
