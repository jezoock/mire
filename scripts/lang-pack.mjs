#!/usr/bin/env node
/**
 * Pack de langue française (P5-08, D-20) : produit `plugins/mire.lang.fr/` à partir du catalogue français de Mire
 * (`packages/shared/src/i18n/locales/fr.json`, qui reste la source : règle D-11). Le catalogue du pack en est la
 * copie octet pour octet ; quand il change, la version du pack monte d'un correctif. Ce dossier est copié tel quel
 * dans le dépôt officiel (`mire-addons`), qui publie le pack ; il n'est pas inclus dans l'installateur
 * (`scripts/build.mjs`). `test/i18n/lang-pack.test.ts` vérifie que le pack et `fr.json` ne divergent pas.
 *
 * Usage : node scripts/lang-pack.mjs [--check]
 * --check : n'écrit rien ; code de sortie 1 si le pack n'est pas à jour.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PACK_DIR = path.join(ROOT, 'plugins', 'mire.lang.fr');
const SOURCE = path.join(ROOT, 'packages', 'shared', 'src', 'i18n', 'locales', 'fr.json');
const CATALOG = 'languages/fr.json';

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

// Textes du plugin lui-même (nom et description dans le Centre), en anglais et en français.
const TEXTS = {
  en: { name: 'French language', description: 'Shows Mire in French.' },
  fr: { name: 'Langue française', description: 'Affiche Mire en français.' },
};

function bump(version) {
  const [major, minor, patch] = version.split('.').map(Number);
  return `${major}.${minor}.${patch + 1}`;
}

/** Fichiers du pack (chemin relatif → contenu), d'après `fr.json` et le pack déjà présent (sa version). */
export function packFiles(dir = PACK_DIR) {
  const source = fs.readFileSync(SOURCE, 'utf8');
  const { meta } = JSON.parse(source);
  const read = (rel) => (fs.existsSync(path.join(dir, rel)) ? fs.readFileSync(path.join(dir, rel), 'utf8') : null);
  const previous = read('mire-plugin.json');
  const version = previous ? JSON.parse(previous).version : '1.0.0';
  const manifest = {
    $schema: '../../sdk/schema/mire-plugin.schema.json',
    id: 'mire.lang.fr',
    version: previous && read(CATALOG) !== source ? bump(version) : version,
    engines: { mire: `^${meta.app}` },
    level: 'data',
    contributes: { languages: [{ id: 'fr', file: CATALOG }] },
    i18n: 'i18n/',
  };
  const texts = (code, name) => json({ meta: { code, name, app: meta.app }, messages: { plugin: TEXTS[code] } });
  return {
    'mire-plugin.json': json(manifest),
    [CATALOG]: source,
    'i18n/en.json': texts('en', 'English'),
    'i18n/fr.json': texts('fr', 'Français'),
  };
}

/** Fichiers du pack qui diffèrent de ce qu'il faudrait (vide : à jour). */
export function stalePackFiles(dir = PACK_DIR) {
  return Object.entries(packFiles(dir))
    .filter(([rel, content]) => !fs.existsSync(path.join(dir, rel)) || fs.readFileSync(path.join(dir, rel), 'utf8') !== content)
    .map(([rel]) => rel);
}

function main(argv) {
  if (argv.includes('--check')) {
    const stale = stalePackFiles();
    if (stale.length) console.error(`plugins/mire.lang.fr/ n'est pas à jour (${stale.join(', ')}) : lancez « npm run lang:pack ».`);
    return stale.length ? 1 : 0;
  }
  for (const [rel, content] of Object.entries(packFiles())) {
    fs.mkdirSync(path.dirname(path.join(PACK_DIR, rel)), { recursive: true });
    fs.writeFileSync(path.join(PACK_DIR, rel), content);
  }
  console.log('plugins/mire.lang.fr/ à jour.');
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
