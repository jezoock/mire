// Packs de langue (P5-08) dans le cœur : lecture des contributions `languages` (catalogue vérifié contre l'anglais,
// langue du cœur non remplaçable, premier pack d'une langue retenu), et service de langue : la langue d'un pack
// s'ajoute aux langues disponibles, un texte absent du pack s'affiche en anglais, retirer le pack ramène à l'anglais.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Config } from '@mire/shared';
import { normalizeConfig } from '../../src/main/config/index.ts';
import { createLanguageService } from '../../src/main/i18n/index.ts';
import { readPluginLanguage, readPluginLanguages } from '../../src/main/plugins/languages.ts';
import type { ContributionEntry } from '../../src/main/plugins/registry.ts';

const german = (messages: unknown = { common: { ok: 'Gut', cancel: 'Abbrechen' } }) => ({ meta: { code: 'de', name: 'Deutsch', app: '1.0.0' }, messages });

const entry = (data: unknown, pluginId = 'org.essai.lang.de', id = 'de'): ContributionEntry => ({
  pluginId,
  kind: 'languages',
  id,
  declaration: { id, file: `languages/${id}.json` },
  data,
});

describe('lecture des packs de langue', () => {
  it('rend la langue, son nom et les seuls textes conformes au catalogue anglais', () => {
    const l = readPluginLanguage(entry(german({ common: { ok: 'Gut', inconnu: 'x' }, library: { errors: { folderNotFound: 'Fehlt: {pfad}' } } })));
    assert.equal(l?.code, 'de');
    assert.equal(l?.name, 'Deutsch');
    assert.equal(l?.plugin, 'org.essai.lang.de');
    assert.deepEqual(l?.catalog.messages, { common: { ok: 'Gut' } });
  });

  it('écarte un catalogue invalide, une langue du cœur et un second pack de la même langue', () => {
    assert.equal(readPluginLanguage(entry({ meta: { code: 'de' }, messages: {} })), null);
    assert.equal(readPluginLanguage(entry(german(), 'org.essai', 'fr')), null);
    const english = { meta: { code: 'en', name: 'English', app: '1.0.0' }, messages: { common: { ok: 'Fine' } } };
    const list = readPluginLanguages([entry(english, 'org.essai.en', 'en'), entry(german()), entry(german({ common: { ok: 'Zweiter' } }), 'org.autre')]);
    assert.deepEqual(
      list.map((l) => [l.code, l.plugin]),
      [['de', 'org.essai.lang.de']],
    );
  });

  it('le français n’est plus une langue du cœur (P5-08c) : son pack est un pack comme un autre', () => {
    const french = { meta: { code: 'fr', name: 'Français', app: '1.0.0' }, messages: { common: { ok: 'Bien' } } };
    assert.deepEqual(
      readPluginLanguages([entry(french, 'mire.lang.fr', 'fr')]).map((l) => [l.code, l.plugin]),
      [['fr', 'mire.lang.fr']],
    );
  });
});

function setup(language: string) {
  let current = normalizeConfig({ ui: { language } });
  const listeners = new Set<(next: Config, previous: Config) => void>();
  const config = { get: () => current, onChange: (l: (next: Config, previous: Config) => void) => (listeners.add(l), () => listeners.delete(l)) };
  const service = createLanguageService({ config, systemLanguages: () => ['de-AT', 'en'] });
  const changes: string[] = [];
  service.onChange((s) => changes.push(s.language));
  const set = (next: string) => {
    const previous = current;
    current = normalizeConfig({ ui: { language: next } });
    for (const l of listeners) l(current, previous);
  };
  return { service, changes, set };
}

describe('service de langue et packs', () => {
  it('langue du système en pack : retenue dès que le pack est actif, repli anglais clé par clé, retour à l’anglais', () => {
    const { service, changes } = setup('auto');
    assert.equal(service.language(), 'en');
    const pack = readPluginLanguage(entry(german()))!;
    service.setLanguagePacks([pack]);
    assert.equal(service.language(), 'de');
    assert.deepEqual(changes, ['de']);
    assert.equal(service.t('common.ok'), 'Gut');
    // Absent du pack : l'anglais.
    assert.equal(service.t('common.close'), 'Close');
    assert.deepEqual(
      service.snapshot().available.map((l) => [l.code, l.name]),
      [
        ['en', 'English'],
        ['de', 'Deutsch'],
      ],
    );
    service.setLanguagePacks([]);
    assert.equal(service.language(), 'en');
    assert.deepEqual(changes, ['de', 'en']);
    assert.ok(!service.snapshot().available.some((l) => l.code === 'de'));
  });

  it('langue choisie dans les réglages : un pack mis à jour est relu, l’anglais du cœur garde son catalogue', () => {
    const { service, changes, set } = setup('en');
    service.setLanguagePacks([readPluginLanguage(entry(german()))!]);
    assert.equal(service.language(), 'en');
    set('de');
    assert.equal(service.t('common.cancel'), 'Abbrechen');
    service.setLanguagePacks([readPluginLanguage(entry(german({ common: { cancel: 'Zurück' } })))!]);
    assert.equal(service.t('common.cancel'), 'Zurück');
    assert.equal(service.t('common.ok'), 'OK');
    assert.deepEqual(changes, ['de', 'de']);
    // Un pack anglais ne remplace pas le catalogue anglais du cœur.
    service.setLanguagePacks([{ code: 'en', catalog: { meta: { code: 'en', name: 'Faux', app: '1.0.0' }, messages: { common: { ok: 'Faux' } } } }]);
    set('en');
    assert.equal(service.t('common.ok'), 'OK');
    assert.equal(service.t('common.cancel'), 'Cancel');
  });
});
