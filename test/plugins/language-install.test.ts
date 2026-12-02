// Pack de langue installé d'office (P5-08b) avec le dépôt de test signé, le vrai client des dépôts, le vrai hôte de
// plugins et le service de langue : installation et bascule de la langue, pas de connexion (nouvel essai au lancement
// suivant seulement), index ou paquet mal signé refusés, pack désinstallé ou désactivé jamais réinstallé, code de
// langue de base, aucun accès réseau quand la langue est déjà disponible.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AvailablePlugin } from '@mire/shared/ipc';
import type { Config } from '@mire/shared';
import { normalizeConfig } from '../../src/main/config/index.ts';
import { createLanguageService } from '../../src/main/i18n/index.ts';
import { createRegistry } from '../../src/main/catalog/tags/registry.ts';
import { createJournal } from '../../src/main/plugins/journal.ts';
import { createLanguageInstall, languageCovered, packIdsFor, wantedLanguages } from '../../src/main/plugins/language-install.ts';
import { createPluginService } from '../../src/main/plugins/service.ts';
import { createPluginState } from '../../src/main/plugins/state.ts';
import { createRepoClient } from '../../src/main/repos/client.ts';
import { createInstaller } from '../../src/main/repos/installer.ts';
import { createRepositories } from '../../src/main/repos/repositories.ts';
import { INDEX_URL, keys, tempDir, testRepo, type PluginSpec, type TestRepo } from '../repos/helpers.ts';

const pack = (code: string, name: string, ok: string, version = '1.0.0'): PluginSpec => ({
  id: `mire.lang.${code.toLowerCase()}`,
  version,
  language: { code, name, messages: { common: { ok } } },
});

/** Un lancement de Mire sur un dossier de données (relancé avec le même dossier) : hôte, dépôts, langue. */
async function launch(repo: TestRepo, { userData = tempDir('mire-lang-'), system = ['de-DE'], setting = 'auto' } = {}) {
  const installed = path.join(userData, 'plugins');
  fs.mkdirSync(installed, { recursive: true });
  const config: Config = normalizeConfig({ ui: { language: setting } });
  const language = createLanguageService({ config: { get: () => config, onChange: () => () => {} }, systemLanguages: () => system });
  const service = createPluginService({
    roots: { bundled: null, installed },
    appVersion: '1.0.0',
    languages: ['fr', 'en'],
    state: createPluginState(path.join(installed, 'state.json')),
    journal: createJournal({ dir: path.join(installed, 'logs') }),
    tagRegistry: createRegistry((k) => k),
    setTexts: () => {},
    translate: (k) => k,
    locale: () => 'en',
    runners: () => ({
      isolated: () => Promise.reject(new Error('pas de code ici')),
      inProcess: () => Promise.reject(new Error('pas de code ici')),
      base: () => '',
      shutdown: () => {},
    }),
    onTaggersChange: () => {},
    refresh: () => {},
    watchdog: { interval: 0, timeout: 0 },
  });
  const repos = createRepoClient({
    repositories: createRepositories({
      cacheDir: path.join(userData, 'repos'),
      repositories: () => [{ id: 'official', index: INDEX_URL, publicKey: repo.publicKey, official: true }],
      fetch: repo.fetch,
      log: () => {},
    }),
    installer: createInstaller({ pluginsDir: installed, fetch: repo.fetch }),
    plugins: service,
    appVersion: '1.0.0',
    locale: () => 'en',
    translate: (k) => k,
    log: () => {},
  });
  const logs: string[] = [];
  const li = createLanguageInstall({
    file: path.join(installed, 'language-install.json'),
    config: { get: () => config },
    systemLanguages: () => system,
    available: () => language.snapshot().available.map((l) => l.code),
    plugins: service,
    repos,
    log: (m) => logs.push(m),
  });
  service.onContributionsChange((kinds) => {
    if (!kinds.includes('languages')) return;
    language.setLanguagePacks(service.languagePacks());
    li.observe();
  });
  await service.start();
  language.setLanguagePacks(service.languagePacks());
  repo.requests.length = 0;
  const ids = () => service.list().map((p) => p.id);
  return { userData, service, repos, language, li, logs, ids };
}

describe('pack de langue installé au premier lancement', () => {
  it('installe le pack de la langue du système depuis le dépôt officiel et bascule la langue', async () => {
    const repo = testRepo([pack('de', 'Deutsch', 'Gut'), pack('it', 'Italiano', 'Bene')]);
    const m = await launch(repo);
    assert.equal(m.language.language(), 'en');
    await m.li.start();
    assert.deepEqual(m.ids(), ['mire.lang.de']);
    assert.equal(m.service.list()[0].repository, 'official');
    assert.equal(m.language.language(), 'de');
    assert.equal(m.language.t('common.ok'), 'Gut');
    // Un seul essai par lancement : un second appel ne fait rien.
    const before = repo.requests.length;
    await m.li.start();
    assert.equal(repo.requests.length, before);
  });

  it('prend la langue choisie dans les réglages avant celle du système', async () => {
    const repo = testRepo([pack('de', 'Deutsch', 'Gut'), pack('it', 'Italiano', 'Bene')]);
    const m = await launch(repo, { setting: 'it' });
    await m.li.start();
    assert.deepEqual(m.ids(), ['mire.lang.it']);
    assert.equal(m.language.language(), 'it');
  });

  it('cherche le code exact, puis la langue de base', async () => {
    const both = testRepo([pack('pt-BR', 'Português (Brasil)', 'OK'), pack('pt', 'Português', 'OK')]);
    const a = await launch(both, { system: ['pt-BR'] });
    await a.li.start();
    assert.deepEqual(a.ids(), ['mire.lang.pt-br']);
    const base = testRepo([pack('pt', 'Português', 'OK')]);
    const b = await launch(base, { system: ['pt-BR'] });
    await b.li.start();
    assert.deepEqual(b.ids(), ['mire.lang.pt']);
    assert.equal(b.language.language(), 'pt');
  });

  it('sans connexion : rien d’installé ni d’affiché, nouvel essai au lancement suivant seulement', async () => {
    const repo = testRepo([pack('de', 'Deutsch', 'Gut')]);
    repo.offline = true;
    const first = await launch(repo);
    await first.li.start();
    assert.deepEqual(first.ids(), []);
    assert.equal(first.language.language(), 'en');
    assert.ok(first.logs.some((l) => l.includes('injoignable')));
    repo.offline = false;
    await first.li.start();
    assert.deepEqual(first.ids(), [], 'pas de nouvel essai dans la même session');
    await first.li.flush();
    const next = await launch(repo, { userData: first.userData });
    await next.li.start();
    assert.deepEqual(next.ids(), ['mire.lang.de']);
  });

  it('refuse un index signé par une autre clé et un paquet altéré', async () => {
    const repo = testRepo([pack('de', 'Deutsch', 'Gut')]);
    repo.publish([pack('de', 'Deutsch', 'Gut')], { sign: keys().privateKey });
    const m = await launch(repo);
    await m.li.start();
    assert.deepEqual(m.ids(), []);
    assert.equal(m.language.language(), 'en');

    const altered = testRepo([pack('de', 'Deutsch', 'Gut')]);
    const url = altered.index.plugins[0].versions[0].package.url;
    const bytes = Buffer.from(altered.files.get(url)!);
    bytes[bytes.length - 20] ^= 0xff;
    altered.files.set(url, bytes);
    const n = await launch(altered);
    await n.li.start();
    assert.deepEqual(n.ids(), []);
    assert.ok(n.logs.some((l) => l.includes('impossible')));
    assert.ok(!fs.existsSync(path.join(n.userData, 'plugins', 'mire.lang.de')));
  });

  it('ne réinstalle jamais un pack désinstallé ou désactivé', async () => {
    const repo = testRepo([pack('de', 'Deutsch', 'Gut')]);
    const m = await launch(repo);
    await m.li.start();
    assert.deepEqual(m.ids(), ['mire.lang.de']);
    await m.service.uninstall('mire.lang.de', { keepData: false });
    assert.equal(m.language.language(), 'en');
    await m.li.flush();
    const next = await launch(repo, { userData: m.userData });
    await next.li.start();
    assert.deepEqual(next.ids(), []);
    assert.deepEqual(repo.requests, [], 'aucun accès au dépôt');

    const other = await launch(repo);
    await other.li.start();
    await other.service.setEnabled('mire.lang.de', false);
    await other.service.uninstall('mire.lang.de', { keepData: false });
    await other.li.flush();
    const after = await launch(repo, { userData: other.userData });
    await after.li.start();
    assert.deepEqual(after.ids(), []);
    const saved = JSON.parse(fs.readFileSync(path.join(other.userData, 'plugins', 'language-install.json'), 'utf8'));
    assert.deepEqual(saved.declined, ['mire.lang.de']);
  });

  it('n’accède pas au dépôt quand la langue est déjà disponible', async () => {
    const repo = testRepo([pack('de', 'Deutsch', 'Gut')]);
    for (const system of [['en-US'], ['en-GB'], []]) {
      const m = await launch(repo, { system });
      await m.li.start();
      assert.deepEqual(m.ids(), []);
      assert.deepEqual(repo.requests, [], system.join());
    }
  });
});

describe('choix du pack', () => {
  const offer = (id: string, extra: Partial<AvailablePlugin> = {}) =>
    ({ id, official: true, conflict: false, level: 'data', version: '1.0.0', contributes: ['languages'], ...extra }) as AvailablePlugin;

  function fake(offers: AvailablePlugin[]) {
    const asked: string[] = [];
    const li = createLanguageInstall({
      file: path.join(tempDir('mire-lang-'), 'state.json'),
      config: { get: () => ({ ui: { language: 'auto' } }) },
      systemLanguages: () => ['de'],
      available: () => ['en', 'fr'],
      plugins: { list: () => [] },
      repos: {
        refresh: async () => [{ official: true, checkedAt: 1, error: null } as never],
        available: () => offers,
        installOfficial: async (id) => (asked.push(id), { ok: true, plugins: [] }),
      },
      log: () => {},
    });
    return { li, asked };
  }

  it('n’installe d’office qu’un pack `mire.lang.*` officiel de niveau `data` qui contribue des langues', async () => {
    for (const bad of [
      offer('mire.lang.de', { level: 'code' }),
      offer('mire.lang.de', { official: false }),
      offer('mire.lang.de', { contributes: ['packs'] }),
      offer('mire.lang.de', { version: null }),
      offer('mire.lang.de', { conflict: true }),
    ]) {
      const { li, asked } = fake([bad]);
      await li.start();
      assert.deepEqual(asked, [], JSON.stringify(bad));
    }
    const { li, asked } = fake([offer('mire.lang.de')]);
    await li.start();
    assert.deepEqual(asked, ['mire.lang.de']);
  });

  it('langues voulues, langue couverte, identifiants cherchés', () => {
    assert.deepEqual(wantedLanguages('auto', ['de-at', 'en']), ['de-AT']);
    assert.deepEqual(wantedLanguages('it', ['de']), ['it', 'de']);
    assert.deepEqual(wantedLanguages('auto', []), []);
    assert.ok(languageCovered('fr-CA', ['en', 'fr']));
    assert.ok(languageCovered('pt', ['en', 'pt-BR']));
    assert.ok(!languageCovered('de', ['en', 'fr']));
    assert.deepEqual(packIdsFor('pt-BR'), ['mire.lang.pt-br', 'mire.lang.pt']);
    assert.deepEqual(packIdsFor('de'), ['mire.lang.de']);
  });
});
