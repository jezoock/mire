/**
 * Construction du plugin des torrents : esbuild assemble `src/torrents.mjs`, WebTorrent et parse-torrent (dépendances
 * npm) en un seul module ESM, `dist/torrents.mjs`. Code sensible (`privileged`) : il tourne dans le processus principal
 * de Mire (sockets TCP et UDP, DHT), d'où la plateforme `node` ; `electron` reste externe (jamais intégré ; le plugin
 * ne s'en sert pas). Bannière `createRequire` : des dépendances en CommonJS demandent des modules de Node.
 *
 * Remplacements (ce que le dossier `vendor/` et les `overrides` de Mire faisaient avant P5-18), par des alias vers de
 * petits modules du plugin (`src/shims/`), sans `overrides` npm ni script d'installation :
 * - `webrtc-polyfill` (et son module natif `node-datachannel`) : WebRTC indisponible ;
 * - `utp-native`, `bufferutil`, `utf-8-validate` : modules natifs facultatifs absents, leurs utilisateurs passent à
 *   leur version JavaScript (ou à TCP) ;
 * - `ip` : la seule fonction utilisée (adresse binaire vers texte), sans les fonctions concernées par la faille
 *   GHSA-2p57-rm9w-gvfp ;
 * - `node-domexception` : le `DOMException` intégré à Node.
 * `ip-set` est intégré tel quel (code du registre) : seul son script d'installation (`npx only-allow pnpm`) était en
 * trop, et aucun script d'installation ne tourne dans mire-addons. La construction échoue si le code d'un paquet
 * remplacé entre quand même dans la sortie (garde sur le metafile, vérifiée aussi par les tests sur `dist/`).
 *
 * `dist/THIRD-PARTY-LICENSES.txt` reprend la licence de chaque dépendance intégrée et sert à l'audit. Pas de
 * minification : la sortie reste lisible. Sortie reproductible : esbuild ne met ni date ni chemin absolu
 * (`SOURCE_DATE_EPOCH` est fixé par `npm run build` de mire-addons) ; les licences sont triées.
 */
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const here = path.dirname(new URL(import.meta.url).pathname);
const out = path.join(here, 'dist');

/** Paquets remplacés : leur code ne doit jamais entrer dans la sortie. */
const REPLACED = {
  'webrtc-polyfill': './src/shims/webrtc.mjs',
  'utp-native': './src/shims/utp.cjs',
  bufferutil: './src/shims/absent.cjs',
  'utf-8-validate': './src/shims/absent.cjs',
  ip: './src/shims/ip.cjs',
  'node-domexception': './src/shims/domexception.cjs',
};
/**
 * Module facultatif non installé que `debug` essaie de charger (`require('supports-color')` dans un try) : déclaré
 * absent, pour ne laisser aucun `require` d'un paquet absent dans la sortie (rien ne change : il était déjà absent).
 */
const OPTIONAL_ABSENT = { 'supports-color': './src/shims/absent.cjs' };
/** Paquets qui ne doivent pas non plus entrer : ceux que les paquets remplacés tirent (module natif de WebRTC). */
const FORBIDDEN = [...Object.keys(REPLACED), 'node-datachannel'];

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const result = await build({
  absWorkingDir: here,
  entryPoints: ['src/torrents.mjs'],
  outfile: 'dist/torrents.mjs',
  bundle: true,
  format: 'esm',
  platform: 'node',
  external: ['electron'],
  alias: { ...REPLACED, ...OPTIONAL_ABSENT },
  mainFields: ['module', 'main'],
  target: 'node22',
  charset: 'utf8',
  legalComments: 'eof',
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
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

// Types JSDoc des dépendances (`@param {import('bittorrent-protocol').default}`) : le contrôle des imports de
// mire-addons lit aussi les commentaires. Dans les lignes de commentaire (`* …`) seulement, `import(` devient
// `import-type(` ; le code n'est pas touché.
const outFile = path.join(out, 'torrents.mjs');
const code = await readFile(outFile, 'utf8');
await writeFile(
  outFile,
  code.replace(/^(\s*\*.*)$/gm, (line) => line.replace(/(?<![\w$.])import(\s*\()/g, 'import-type$1')),
);

const inputs = Object.keys(result.metafile.inputs);
const leaked = FORBIDDEN.filter((name) => inputs.some((f) => f.split('/').includes('node_modules') && f.includes(`node_modules/${name}/`)));
if (leaked.length) {
  await rm(out, { recursive: true, force: true });
  throw new Error(`Paquets remplacés intégrés à la sortie : ${leaked.join(', ')}. Vérifier les alias de build.mjs.`);
}

const textOf = (v) => (typeof v === 'string' ? v : (v?.name ?? v?.url ?? ''));

/**
 * Texte de la licence d'un paquet (fichier `LICENSE`, `LICENSE.md`, `license`…). Quelques petits paquets n'en publient
 * pas : leur licence déclarée (`license`), leur auteur et leur dépôt la désignent alors ; sans licence déclarée, la
 * construction échoue.
 */
async function licenseOf(dir, pkg) {
  const name = (await readdir(dir)).find((f) => /^licen[cs]e(\.(md|txt))?$/i.test(f));
  if (name) return readFile(path.join(dir, name), 'utf8');
  if (typeof pkg.license !== 'string' || !pkg.license) throw new Error(`Licence introuvable : ${dir}`);
  const by = [textOf(pkg.author), textOf(pkg.repository)].filter(Boolean).join(', ');
  return `Licence déclarée : ${pkg.license} (pas de fichier de licence dans le paquet npm)${by ? ` ; ${by}` : ''}.`;
}

const dirs = [...new Set(inputs.map(packageDir).filter(Boolean))];
const notices = [];
for (const dir of dirs) {
  const pkg = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
  notices.push(`${pkg.name}@${pkg.version} (${pkg.license})\n\n${(await licenseOf(dir, pkg)).trim()}\n`);
}
notices.sort();
await writeFile(path.join(out, 'THIRD-PARTY-LICENSES.txt'), notices.join('\n---\n\n'));
