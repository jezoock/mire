/**
 * Construction du bloqueur : esbuild assemble `src/adblock.mjs` et le moteur de Ghostery (dépendances npm) en un seul
 * module ESM, `dist/adblock.mjs`. Code sensible (`privileged`) : il tourne dans le processus principal de Mire, d'où
 * la plateforme `node` (modules de Node permis : `node:zlib` pour le cache) ; `electron` reste externe (jamais
 * intégré ; le plugin ne s'en sert pas). `dist/THIRD-PARTY-LICENSES.txt` reprend la licence de chaque dépendance
 * intégrée (MPL-2.0 et MIT) et sert à l'audit. Pas de minification : la sortie reste lisible.
 *
 * Sortie reproductible : esbuild ne met ni date ni chemin absolu (`SOURCE_DATE_EPOCH` est fixé par `npm run build` de
 * mire-addons) ; les licences sont triées.
 */
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const here = path.dirname(new URL(import.meta.url).pathname);
const out = path.join(here, 'dist');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const result = await build({
  absWorkingDir: here,
  entryPoints: ['src/adblock.mjs'],
  outfile: 'dist/adblock.mjs',
  bundle: true,
  format: 'esm',
  platform: 'node',
  external: ['electron'],
  mainFields: ['module', 'main'],
  target: 'node22',
  charset: 'utf8',
  legalComments: 'eof',
  metafile: true,
  logLevel: 'warning',
});

/** Dossier du paquet npm qui contient `file` (chemin relatif à `here`, dans un `node_modules`). */
function packageDir(file) {
  const parts = file.split('/');
  const i = parts.lastIndexOf('node_modules');
  if (i < 0) return null;
  const n = parts[i + 1].startsWith('@') ? 3 : 2;
  return path.join(here, ...parts.slice(0, i + n));
}

/** Texte de la licence d'un paquet (fichier `LICENSE`, `LICENSE.md`, `license`…). */
async function licenseOf(dir) {
  const name = (await readdir(dir)).find((f) => /^licen[cs]e(\.(md|txt))?$/i.test(f));
  if (!name) throw new Error(`Licence introuvable : ${dir}`);
  return readFile(path.join(dir, name), 'utf8');
}

const dirs = [...new Set(Object.keys(result.metafile.inputs).map(packageDir).filter(Boolean))];
const notices = [];
for (const dir of dirs) {
  const pkg = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
  notices.push(`${pkg.name}@${pkg.version} (${pkg.license})\n\n${(await licenseOf(dir)).trim()}\n`);
}
notices.sort();
await writeFile(path.join(out, 'THIRD-PARTY-LICENSES.txt'), notices.join('\n---\n\n'));
