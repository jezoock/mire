// Thèmes des plugins (P5-10) : lecture des contributions `themes` par le cœur (schéma de `theme.json`, identifiants
// réservés, textes du plugin, fichiers retirés), et le plugin inclus `mire.theme.mire` servi par le service des
// plugins, à côté d'un thème invalide ignoré et d'un fichier hors du dossier refusé.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readPluginTheme, readPluginThemes } from '../../src/main/plugins/themes.ts';
import type { ContributionEntry } from '../../src/main/plugins/registry.ts';
import { createJournal } from '../../src/main/plugins/journal.ts';
import { createPluginService } from '../../src/main/plugins/service.ts';
import { createPluginState } from '../../src/main/plugins/state.ts';
import { createRegistry } from '../../src/main/catalog/tags/registry.ts';

const PLUGIN_DIR = path.join(import.meta.dirname, '..', '..', 'plugins', 'mire.theme.mire');

const entry = (data: Record<string, unknown>, pluginId = 'org.essai.themes', id = String(data.id)): ContributionEntry => ({
  pluginId,
  kind: 'themes',
  id,
  declaration: { id, file: 'theme.json' },
  data: { format: 1, name: { key: `themes.${id}.name` }, ...data },
});

const quiet = () => {
  const logs: string[] = [];
  return { logs, log: (m: string) => void logs.push(m) };
};

describe('lecture d’un thème de plugin', () => {
  it('thème valide : nom et description en clés du plugin, mise en page gardée', () => {
    const t = readPluginTheme(entry({ id: 'sable', description: { key: 'themes.sable.description' }, page: { layout: 'rows' } }));
    assert.deepEqual(t, {
      plugin: 'org.essai.themes',
      theme: {
        format: 1,
        id: 'sable',
        name: { key: 'pluginTexts.org_essai_themes.themes.sable.name' },
        description: { key: 'pluginTexts.org_essai_themes.themes.sable.description' },
        page: { layout: 'rows' },
      },
    });
    // Un nom en clair reste tel quel (affiché comme du texte).
    assert.equal(readPluginTheme(entry({ id: 'sable', name: 'Sable' }))?.theme.name, 'Sable');
  });

  it('refuse un thème invalide, avec une entrée de journal', () => {
    const { logs, log } = quiet();
    for (const bad of [
      { id: 'sable', page: { layout: 'carrousel' } },
      { id: 'sable', style: 'body { color: red }' },
      { id: 'sable', format: 2 },
      { id: 'Sable' },
      { id: 'sable', name: { key: 'a b' } },
    ]) {
      assert.equal(readPluginTheme(entry(bad, 'org.essai.themes', 'sable'), log), null, JSON.stringify(bad));
    }
    // Identifiant différent de celui de la contribution, fichier illisible.
    assert.equal(readPluginTheme(entry({ id: 'dune' }, 'org.essai.themes', 'sable'), log), null);
    assert.equal(readPluginTheme({ ...entry({ id: 'sable' }), data: null }, log), null);
    assert.equal(logs.length, 7);
    assert.ok(logs.every((l) => l.includes('org.essai.themes') && l.includes('ignoré')));
    // Autre nature : rien.
    assert.equal(readPluginTheme({ ...entry({ id: 'sable' }), kind: 'palettes' }, log), null);
  });

  it('identifiants réservés : Papier jamais, Mire seulement depuis mire.theme.mire', () => {
    const { logs, log } = quiet();
    assert.equal(readPluginTheme(entry({ id: 'papier' }), log), null);
    assert.equal(readPluginTheme(entry({ id: 'mire' }), log), null);
    assert.equal(readPluginTheme(entry({ id: 'mire' }, 'mire.theme.mire'), log)?.theme.id, 'mire');
    assert.equal(logs.length, 2);
  });

  it('fichiers du thème retirés (pas encore servis), familles de repli gardées', () => {
    const { logs, log } = quiet();
    const t = readPluginTheme(
      entry({
        id: 'sable',
        fonts: { body: { file: 'polices/a.woff2', family: 'Georgia, serif' }, heading: { file: 'polices/b.woff2' } },
        images: { logo: 'images/logo.svg' },
        sounds: { move: 'sons/a.ogg' },
      }),
      log,
    );
    assert.deepEqual(t?.theme.fonts, { body: { family: 'Georgia, serif' } });
    assert.equal(t?.theme.images, undefined);
    assert.equal(t?.theme.sounds, undefined);
    assert.equal(logs.length, 1);
    // Fond « image » sans image : le schéma refuse le thème.
    assert.equal(readPluginTheme(entry({ id: 'sable', page: { background: 'image' } }), log), null);
  });

  it('même identifiant dans deux plugins : le premier activé l’emporte ; un thème invalide n’écarte pas les autres', () => {
    const { log } = quiet();
    const list = readPluginThemes(
      [entry({ id: 'sable' }, 'org.a'), entry({ id: 'sable' }, 'org.b'), entry({ id: 'casse', page: 3 }, 'org.b'), entry({ id: 'dune' }, 'org.b')],
      log,
    );
    assert.deepEqual(
      list.map((t) => [t.plugin, t.theme.id]),
      [
        ['org.a', 'sable'],
        ['org.b', 'dune'],
      ],
    );
  });
});

describe('plugin inclus mire.theme.mire', () => {
  it('données seules, aucune permission ; le thème Mire d’avant P5-10, inchangé', () => {
    const manifest = JSON.parse(readFileSync(path.join(PLUGIN_DIR, 'mire-plugin.json'), 'utf8'));
    assert.equal(manifest.level, 'data');
    assert.equal(manifest.permissions, undefined);
    assert.deepEqual(manifest.contributes, { themes: [{ id: 'mire', file: 'theme.json' }] });
    assert.deepEqual(JSON.parse(readFileSync(path.join(PLUGIN_DIR, 'theme.json'), 'utf8')), {
      format: 1,
      id: 'mire',
      name: { key: 'themes.mire.name' },
      description: { key: 'themes.mire.description' },
      home: { layout: 'rows' },
      page: { layout: 'grid', card: 'auto', size: 'm', background: 'backdrop' },
    });
  });
});

const root = mkdtempSync(path.join(os.tmpdir(), 'mire-themes-'));
after(() => rmSync(root, { recursive: true, force: true }));

/** Plugin factice de données : un thème (fichier donné), textes en français et en anglais. */
function fakePlugin(dir: string, id: string, theme: string | null) {
  const catalog = (code: string) => JSON.stringify({ meta: { code, name: code, app: '1.0.0' }, messages: { plugin: { name: 'Essai' } } });
  const files: Record<string, string> = {
    'mire-plugin.json': JSON.stringify({
      id,
      version: '1.0.0',
      engines: { mire: '^1.0.0' },
      level: 'data',
      contributes: { themes: [{ id: 'sable', file: 'theme.json' }] },
      i18n: 'i18n/',
    }),
    'i18n/en.json': catalog('en'),
    'i18n/fr.json': catalog('fr'),
  };
  if (theme !== null) files['theme.json'] = theme;
  for (const [rel, c] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), c);
  }
}

describe('thèmes dans le service des plugins', () => {
  it('le thème Mire du plugin inclus ; un thème invalide et un lien hors du dossier sont écartés ; désactivé, il disparaît', async () => {
    const bundled = path.join(root, 'resources', 'plugins');
    const installed = path.join(root, 'userData', 'plugins');
    mkdirSync(installed, { recursive: true });
    cpSync(PLUGIN_DIR, path.join(bundled, 'mire.theme.mire'), { recursive: true });
    fakePlugin(path.join(bundled, 'org.essai.casse'), 'org.essai.casse', JSON.stringify({ format: 1, id: 'sable', name: 'x', page: { layout: 'carrousel' } }));
    // Le fichier du thème est un lien qui sort du dossier du plugin : le plugin est refusé à la découverte.
    const outside = path.join(root, 'ailleurs.json');
    writeFileSync(outside, JSON.stringify({ format: 1, id: 'sable', name: 'x' }));
    fakePlugin(path.join(bundled, 'org.essai.lien'), 'org.essai.lien', null);
    symlinkSync(outside, path.join(bundled, 'org.essai.lien', 'theme.json'));
    const warn = console.warn;
    const logs: string[] = [];
    console.warn = (m: string) => void logs.push(m);
    const s = createPluginService({
      roots: { bundled, installed },
      appVersion: '1.0.0',
      languages: ['fr', 'en'],
      state: createPluginState(path.join(installed, 'state.json')),
      journal: createJournal({ dir: path.join(installed, 'logs') }),
      tagRegistry: createRegistry((k) => k),
      setTexts: () => {},
      translate: (k) => k,
      locale: () => 'fr',
      runners: () => ({
        isolated: () => Promise.reject(new Error('aucun code ici')),
        inProcess: () => Promise.reject(new Error('aucun code ici')),
        base: () => '',
        shutdown: () => {},
      }),
      onTaggersChange: () => {},
      refresh: () => {},
      watchdog: { interval: 0, timeout: 0 },
    });
    try {
      assert.deepEqual(s.palettes().themes, []);
      await s.start();
      const { ready, themes } = s.palettes();
      assert.equal(ready, true);
      assert.deepEqual(
        themes.map((t) => [t.plugin, t.theme.id, t.theme.name]),
        [['mire.theme.mire', 'mire', { key: 'pluginTexts.mire_theme_mire.themes.mire.name' }]],
      );
      assert.equal(s.list().find((p) => p.id === 'org.essai.lien')?.status, 'refused');
      // Le thème invalide n'est signalé qu'une fois, même relu.
      s.palettes();
      assert.equal(logs.filter((l) => l.includes('org.essai.casse')).length, 1);
      await s.setEnabled('mire.theme.mire', false);
      assert.deepEqual(s.palettes().themes, []);
    } finally {
      console.warn = warn;
      await s.stop();
    }
  });
});
