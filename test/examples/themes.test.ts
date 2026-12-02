// Thèmes d'exemple avec code (P4-28, `examples/themes/`) : chaque dossier reste un plugin valide, avec son client de
// l'API des thèmes à jour, sa page d'entrée sans script en ligne, ses textes en français et en anglais, et rien qui
// l'engage dans l'installateur (il n'est pas dans `plugins/`). La logique de chaque thème est testée dans son dossier.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseTheme } from '@mire/shared';
import { validatePluginDir } from '../../packages/plugin-sdk/src/validate-dir.ts';
import type { PluginManifest } from '../../packages/plugin-sdk/src/manifest.ts';
import { buildThemeClient } from '../../scripts/theme-client.mjs';

const ROOT = path.join(import.meta.dirname, '..', '..');
const EXAMPLES = path.join(ROOT, 'examples', 'themes');
const GUIDE = fs.readFileSync(path.join(ROOT, 'docs', 'themes.md'), 'utf8');
const dirs = fs.readdirSync(EXAMPLES).filter((d) => fs.statSync(path.join(EXAMPLES, d)).isDirectory());

describe("thèmes d'exemple avec code (examples/themes)", () => {
  it('le modèle et le thème Étagère sont là', () => {
    assert.deepEqual(dirs.sort(), ['modele', 'org.example.theme.etagere']);
  });

  for (const dir of dirs) {
    const root = path.join(EXAMPLES, dir);
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'mire-plugin.json'), 'utf8')) as PluginManifest;
    const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

    describe(dir, () => {
      it('est un plugin de niveau code valide, hors du préfixe officiel, qui apporte un thème', async () => {
        assert.deepEqual(await validatePluginDir(root), { ok: true, issues: [] });
        assert.equal(manifest.level, 'code');
        assert.ok(manifest.id.startsWith('org.example.theme.'));
        assert.equal(manifest.contributes?.themes?.length, 1);
        const theme = manifest.contributes!.themes![0];
        assert.equal(parseTheme(read(theme.file), theme.id).ok, true);
        assert.ok(fs.existsSync(path.join(root, theme.entry!)), 'page d’entrée');
      });

      it('n’a ni script en ligne ni adresse extérieure dans sa page d’entrée', () => {
        const html = read(manifest.contributes!.themes![0].entry!);
        assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, 'script en ligne');
        assert.doesNotMatch(html, /\b(?:src|href)=["']?(?:https?:)?\/\//i, 'adresse extérieure');
      });

      it('garde le client de l’API des thèmes du SDK, à jour (npm run client)', () => {
        assert.equal(read('web/mire-theme-client.mjs'), buildThemeClient());
      });

      it('est prêt à devenir un plugin : package.json, tests, textes en français et en anglais', () => {
        const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
        for (const script of ['validate', 'client', 'texts', 'test']) assert.ok(pkg.scripts[script], `script ${script}`);
        assert.ok(fs.readdirSync(path.join(root, 'test')).some((f) => f.endsWith('.test.mjs')));
        for (const lang of ['fr', 'en']) assert.ok(JSON.parse(read(`i18n/${lang}.json`)).messages.ui, `i18n/${lang}.json`);
      });
    });
  }

  it('aucun thème d’exemple n’est dans plugins/ (installateur) ni dans les plugins inclus', () => {
    for (const dir of dirs) assert.ok(!fs.existsSync(path.join(ROOT, 'plugins', dir)));
    assert.ok(!fs.readdirSync(path.join(ROOT, 'plugins')).some((d) => d.startsWith('org.example')));
  });

  it('les exemples de code du guide viennent du modèle de départ', () => {
    const section = GUIDE.slice(GUIDE.indexOf('\n## Thèmes avec leur propre code\n'));
    const model = new Set(
      fs
        .readFileSync(path.join(EXAMPLES, 'modele', 'web', 'app.mjs'), 'utf8')
        .split('\n')
        .map((l) => l.trim()),
    );
    const blocks = [...section.matchAll(/```js\n([\s\S]*?)```/g)].map((m) => m[1]);
    assert.ok(blocks.length >= 4, 'des exemples de code');
    for (const block of blocks) {
      for (const line of block.split('\n').filter((l) => l.trim())) assert.ok(model.has(line.trim()), `ligne absente du modèle : ${line}`);
    }
  });

  it('le guide désigne les deux dossiers', () => {
    assert.match(GUIDE, /examples\/themes\/modele\//);
    assert.match(GUIDE, /examples\/themes\/org\.example\.theme\.etagere\//);
  });
});
