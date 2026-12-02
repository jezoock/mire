// Guide « Créer un thème » (P4-25) : le thème d'exemple de `docs/exemples/theme-exemple/` reste un plugin valide
// (validateur du SDK, lecture de `theme.json`, palette lisible et contrastée), et les tableaux de jetons de
// `docs/themes.md` suivent le code.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PALETTE_OPTIONAL_TOKENS, PALETTE_TOKENS, THEME_SCHEMA, parsePaletteData, parseTheme } from '@mire/shared';
import { validatePluginDir } from '../../packages/plugin-sdk/src/validate-dir.ts';
import type { PluginManifest } from '../../packages/plugin-sdk/src/manifest.ts';
import { createRequire } from 'node:module';

// Contrastes WCAG partagés avec les audits (P4-24b) : module CommonJS des tests d'accessibilité.
const {
  AA_LARGE,
  AA_TEXT,
  contrastRatio: contrast,
  palettePairs,
} = createRequire(import.meta.url)('../a11y/contrast.js') as {
  AA_LARGE: number;
  AA_TEXT: number;
  contrastRatio: (a: string, b: string) => number;
  palettePairs: (tokens: Record<string, string>) => { label: string; fg: string; bg: string; min: number; ratio: number }[];
};

const ROOT = path.join(import.meta.dirname, '..', '..');
const EXAMPLE = path.join(ROOT, 'docs', 'exemples', 'theme-exemple');
const GUIDE = fs.readFileSync(path.join(ROOT, 'docs', 'themes.md'), 'utf8');
const readJson = (rel: string): unknown => JSON.parse(fs.readFileSync(path.join(EXAMPLE, rel), 'utf8'));
const manifest = readJson('mire-plugin.json') as PluginManifest;

/** Texte d'une clé hiérarchique (`themes.exemple.name`) dans les messages d'un catalogue du plugin. */
function text(lang: string, key: string): unknown {
  const cat = readJson(`i18n/${lang}.json`) as { messages: unknown };
  return key.split('.').reduce<unknown>((node, k) => (node as Record<string, unknown> | undefined)?.[k], cat.messages);
}

/** Toutes les clés feuilles d'un arbre de messages. */
function leaves(node: unknown, prefix = ''): string[] {
  if (typeof node !== 'object' || node === null) return [prefix];
  return Object.entries(node).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
}

/** Section du guide qui commence au titre donné, jusqu'au titre suivant de même niveau ou plus haut. */
function section(title: string): string {
  const start = GUIDE.indexOf(`\n${title}\n`);
  assert.ok(start >= 0, `section « ${title} » absente du guide`);
  const level = title.indexOf(' ');
  const rest = GUIDE.slice(start + title.length + 2);
  const end = rest.search(new RegExp(`\\n#{1,${level}} `));
  return end < 0 ? rest : rest.slice(0, end);
}

/** Lignes d'un tableau Markdown : cellules sans les accents graves. */
const rows = (md: string): string[][] =>
  md
    .split('\n')
    .filter((l) => l.startsWith('| ') && !l.startsWith('| ---'))
    .map((l) =>
      l
        .slice(2, -2)
        .split(' | ')
        .map((c) => c.replace(/`/g, '').trim()),
    );

describe("thème d'exemple (docs/exemples/theme-exemple)", () => {
  it('est un plugin de données valide pour un dépôt tiers, textes français compris', async () => {
    assert.deepEqual(await validatePluginDir(EXAMPLE), { ok: true, issues: [] });
    // Mode « officiel » : il exige en plus les textes français (`--official` de `mire-plugin validate`).
    assert.deepEqual(await validatePluginDir(EXAMPLE, { official: true }), { ok: true, issues: [] });
  });

  it("n'a aucun code, et un identifiant hors du préfixe officiel", () => {
    assert.equal(manifest.level, 'data');
    assert.ok(!manifest.id.startsWith('mire.'));
    const files = fs.readdirSync(EXAMPLE, { recursive: true }).map(String);
    assert.deepEqual(
      files.filter((f) => /\.(c|m)?js$/.test(f)),
      [],
    );
  });

  it('son theme.json se lit, avec le même identifiant que sa contribution', () => {
    const [entry] = manifest.contributes.themes ?? [];
    assert.ok(entry);
    const r = parseTheme(fs.readFileSync(path.join(EXAMPLE, entry.file), 'utf8'), entry.id);
    assert.ok(r.ok, r.ok ? '' : r.errors.join(', '));
    assert.equal(r.theme.palette, manifest.contributes.palettes?.[0]?.id, 'le thème désigne la palette du plugin');
  });

  it('textes en français et en anglais : mêmes clés, aucun texte vide, ceux du thème et de la palette présents', () => {
    assert.deepEqual(
      leaves((readJson('i18n/fr.json') as { messages: unknown }).messages).sort(),
      leaves((readJson('i18n/en.json') as { messages: unknown }).messages).sort(),
    );
    const theme = readJson('theme.json') as { name: { key: string }; description: { key: string } };
    const keys = [
      'plugin.name',
      'plugin.description',
      theme.name.key,
      theme.description.key,
      ...(manifest.contributes.palettes ?? []).map((p) => `palettes.${p.id}.name`),
    ];
    for (const lang of ['fr', 'en']) {
      for (const key of keys) {
        const v = text(lang, key);
        assert.ok(typeof v === 'string' && v.trim() !== '', `${lang} : ${key}`);
      }
    }
  });

  it('sa palette se lit et passe le niveau AA', () => {
    const p = parsePaletteData(readJson('palette.json'));
    assert.ok(p, 'palette.json refusée');
    const t = p.tokens as Record<string, string>;
    // Texte, texte secondaire et anneau de focus : les paires des audits.
    const low = palettePairs(t).filter((x) => x.ratio < x.min);
    assert.deepEqual(low, []);
    // En plus : couleurs des sections en texte, encre sur les barres, bordures des champs.
    const grounds = ['bg', 'bg-rail', 'surface', 'surface-2'];
    const bars = PALETTE_TOKENS.filter((k) => k.startsWith('bar-'));
    for (const bar of bars) {
      for (const bg of grounds) assert.ok(contrast(t[bar]!, t[bg]!) >= AA_TEXT, `${bar} sur ${bg} : ${contrast(t[bar]!, t[bg]!).toFixed(2)}`);
      assert.ok(contrast(t.ink!, t[bar]!) >= AA_TEXT, `ink sur ${bar}`);
    }
    for (const bg of grounds) assert.ok(contrast(t['line-strong']!, t[bg]!) >= AA_LARGE, `line-strong sur ${bg}`);
  });
});

describe('guide des thèmes (docs/themes.md)', () => {
  const ALL = ['color-scheme', ...[...PALETTE_TOKENS, ...PALETTE_OPTIONAL_TOKENS].map((t) => `--${t}`)];

  it('la liste des jetons est celle du code', () => {
    const listed = rows(section('### Obligatoires') + section('### Facultatifs'))
      .map((r) => r[0]!)
      .filter((c) => c !== 'Jeton')
      .flatMap((c) => c.split(', '));
    assert.deepEqual([...listed].sort(), [...ALL].sort());
  });

  it('les valeurs des palettes fournies sont celles des fichiers', () => {
    const table = rows(section('### Valeurs des palettes fournies'));
    const [head, ...body] = table;
    assert.deepEqual(head, ['Jeton', 'ecran', 'contraste', 'exemple']);
    assert.deepEqual(
      body.map((r) => r[0]),
      ALL,
    );
    const css = (id: string): Record<string, string> => {
      const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'palettes', id, `${id}.css`), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      return Object.fromEntries([...src.matchAll(/([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
    };
    const ex = parsePaletteData(readJson('palette.json'))!;
    const example: Record<string, string> = { 'color-scheme': ex.scheme, ...Object.fromEntries(Object.entries(ex.tokens).map(([k, v]) => [`--${k}`, v])) };
    const columns = [css('ecran'), css('contraste'), example];
    for (const [token, ...values] of body) {
      values.forEach((v, i) => assert.equal(v, columns[i]![token!] ?? '–', `${token} (${head![i + 1]})`));
    }
  });

  it('chaque champ de theme.json a sa ligne', () => {
    const cells = rows(section('## Thèmes des pages (`theme.json`)')).flatMap((r) => r[0]!.split(', '));
    const fields = Object.entries(THEME_SCHEMA.properties).flatMap(([k, v]) =>
      'properties' in v && k !== 'fonts' ? Object.keys(v.properties).map((s) => `${k}.${s}`) : k === 'fonts' ? ['fonts.body', 'fonts.heading'] : [k],
    );
    for (const f of fields) assert.ok(cells.includes(f), `champ « ${f} » absent du tableau`);
  });
});
