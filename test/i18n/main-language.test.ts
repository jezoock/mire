// P1-29 : textes du processus principal en français et en anglais. Langue des fiches : réglage `language` des plugins
// mire.tmdb (P5-15) et mire.steam (P5-16), testés dans mire-addons.
import { afterEach, describe, it, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Config } from '@mire/shared';
import { BUILTIN_CATALOGS, flattenMessages } from '@mire/shared/i18n';
import { FR, frenchTranslator } from './catalogs-fr.ts';
import { DEFAULT_CONFIG, migrate, normalizeConfig } from '../../src/main/config/index.ts';
import { builtinTranslator, createLanguageService, currentLanguage, t, useLanguage } from '../../src/main/i18n/index.ts';
import { locationError } from '../../src/main/library/location.ts';
import { readEmulatorData } from '../../src/main/store/catalog/index.ts';
import { createStore } from '../../src/main/store/index.ts';

const ROOT = path.join(import.meta.dirname, '..', '..');
const english = () => useLanguage(builtinTranslator('en'));
const french = () => useLanguage(frenchTranslator());
afterEach(() => useLanguage(null));

const KEYS = {
  fr: new Set(flattenMessages(FR.messages).leaves.keys()),
  en: new Set(flattenMessages(BUILTIN_CATALOGS.en.messages).leaves.keys()),
};

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? sources(p) : e.name.endsWith('.ts') ? [p] : [];
  });
}

describe('clés employées par le processus principal', () => {
  it('chaque clé écrite en toutes lettres existe en français et en anglais', () => {
    const used = new Set<string>();
    for (const file of sources(path.join(ROOT, 'src', 'main'))) {
      for (const m of fs.readFileSync(file, 'utf8').matchAll(/\bt\('([\w.]+)'/g)) used.add(m[1]);
    }
    assert.ok(used.size > 100, `${used.size} clés`);
    for (const key of used) for (const code of ['fr', 'en'] as const) assert.ok(KEYS[code].has(key), `${key} absente en ${code}`);
  });

  it('plus de textes d’émulateurs dans le cœur : ils sont dans leurs plugins (P5-19)', () => {
    for (const code of ['fr', 'en'] as const) {
      assert.deepEqual(
        [...KEYS[code]].filter((k) => /^store\.(emulators|bios)\./.test(k)),
        [],
        code,
      );
    }
  });
});

describe('langue des textes', () => {
  it('sans service branché : anglais (P5-08c) ; avec le service : la langue de l’interface, suivie à chaud', () => {
    assert.equal(currentLanguage(), 'en');
    assert.equal(locationError('/films', {}), 'Folder not found: /films');
    let current = normalizeConfig({ ui: { language: 'en' } });
    const listeners = new Set<(next: Config, previous: Config) => void>();
    const config = {
      get: () => current,
      onChange: (l: (next: Config, previous: Config) => void) => (listeners.add(l), () => listeners.delete(l)),
    };
    // Le français vient d'un pack : le service reçoit ici son catalogue, comme `setLanguagePacks` le fait avec le pack actif.
    const service = createLanguageService({ config, systemLanguages: () => ['fr-FR'] });
    useLanguage(service);
    assert.equal(locationError('/films', {}), 'Folder not found: /films');
    service.setLanguagePacks([{ code: 'fr', catalog: FR }]);
    const previous = current;
    current = normalizeConfig({ ui: { language: 'fr' } });
    for (const l of listeners) l(current, previous);
    assert.equal(locationError('/films', {}), 'Dossier introuvable : /films');
  });

  it('dossier introuvable et partage réseau, dans les deux langues', () => {
    french();
    assert.match(locationError('//nas/films', { network: true }), /^Partage réseau inaccessible : \/\/nas\/films\. Vérifiez/);
    english();
    assert.equal(locationError('/films', {}), 'Folder not found: /films');
    assert.match(locationError('//nas/films', { network: true }), /^Network share unavailable: \/\/nas\/films\. Check/);
  });

  it('les textes français du catalogue sont ceux d’avant (échantillon)', () => {
    french();
    assert.equal(t('net.errors.unreachable', { host: 'exemple.fr' }), 'Impossible de joindre exemple.fr. Vérifiez la connexion Internet.');
    assert.equal(t('games.romProgress', { name: 'Jeu.cue', index: '2', total: '3' }), 'Jeu.cue (fichier 2 sur 3)');
    assert.equal(t('store.basedOn', { author: 'andwn', original: 'Daisuke Amaya' }), 'andwn, d’après Daisuke Amaya');
  });

  // Jeu libre d'un plugin factice (P5-07) : adapté d'un autre jeu ; texte de présentation désigné par sa clé.
  const GAME = {
    id: 'cavestory',
    name: 'Cave Story',
    system: 'md',
    author: 'andwn',
    basedOn: 'Daisuke Amaya',
    url: 'https://x.example/c.gen',
    file: 'c.gen',
    descKey: 'store.errors.unknownGame',
  };
  // Émulateur lu comme celui d'un plugin, avec un texte du cœur pour présentation.
  const EMU = readEmulatorData(
    { id: 'alpha', name: 'Alpha', texts: { desc: 'store.errors.unknownEmulator', bios: 'store.errors.unknownEmulator' } },
    {
      kind: 'emulator',
      site: 'https://alpha.example',
      source: { github: 'alpha/alpha', files: { linux: 'Alpha.AppImage' } },
      program: { linux: 'Alpha.AppImage' },
      args: ['{rom}'],
      consoles: [{ id: 'ps1', libretro: 'Sony - PlayStation', folder: 'PlayStation', extensions: ['.cue'] }],
    },
  )!;
  it('boutique : descriptions, auteur et rappel des BIOS dans la langue de l’interface', (tc: TestContext) => {
    const dir = fs.mkdtempSync(path.join(ROOT, 'node_modules', '.mire-boutique-'));
    tc.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const store = createStore({
      dataDir: dir,
      defaultRomsRoot: dir,
      getConfig: () => DEFAULT_CONFIG,
      saveConfig: () => {},
      extract: async () => {},
      emulators: () => [EMU],
      freeGames: () => [GAME],
    } as never);
    french();
    const fr = store.catalog();
    assert.equal(fr.emulators[0].desc, 'Émulateur inconnu.');
    assert.equal(fr.games.find((g: { id: string }) => g.id === 'cavestory')?.author, 'andwn, d’après Daisuke Amaya');
    english();
    const en = store.catalog();
    assert.equal(en.emulators[0].desc, 'Unknown emulator.');
    assert.equal(en.games.find((g: { id: string }) => g.id === 'cavestory')?.author, 'andwn, based on Daisuke Amaya');
    assert.ok(!('basedOn' in en.games[0]));
  });
});

describe('search.language : migration v8, puis réglage du plugin mire.steam (P5-16)', () => {
  // Le cœur ne lit plus ce réglage : il reste tel quel dans le fichier tant qu'aucun plugin ne l'a repris.
  const migrated = (raw: Record<string, unknown>): Record<string, any> => migrate(raw).config as Record<string, any>;
  const language = (raw: Record<string, unknown>) => migrated(raw).search?.language;

  it('fr-FR (l’ancienne valeur par défaut) devient vide : les fiches suivent l’interface', () => {
    assert.equal('search' in DEFAULT_CONFIG, false);
    assert.equal(language({ version: 7, search: { language: 'fr-FR' } }), '');
    assert.equal(language({ version: 3, search: { tmdbToken: 'x', language: 'fr-FR' } }), '');
    assert.equal(language({ version: 7 }), undefined);
  });

  it('une autre langue, écrite à la main, est conservée ; une configuration v8 n’est pas migrée par la v8', () => {
    assert.equal(language({ version: 7, search: { language: 'nl-BE' } }), 'nl-BE');
    assert.equal(language({ version: 8, search: { language: 'fr-FR' } }), 'fr-FR');
  });

  it('avec des jeux PC : la langue part dans le réglage du plugin Steam', () => {
    const c = migrated({ version: 7, search: { language: 'nl-BE' }, games: [{ name: 'Ys', path: 'C:/ys.exe' }] });
    assert.deepEqual(c.plugins['mire.steam'], { language: 'nl-BE' });
    assert.deepEqual(c.search, {});
    assert.equal('search' in normalizeConfig(migrate({ version: 7, games: [{ name: 'Ys', path: 'C:/ys.exe' }] }).config), false);
  });

  it('installation existante : ui.language passe à fr (v7), les fiches suivent l’interface', () => {
    const config = normalizeConfig(migrate({ version: 6, search: { language: 'fr-FR' } }).config);
    assert.equal(config.ui.language, 'fr');
    assert.equal(language({ version: 6, search: { language: 'fr-FR' } }), '');
  });
});
