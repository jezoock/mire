/**
 * Construit le client JavaScript de l'API des thèmes (`@mire/plugin-sdk/theme`, `theme-client.ts`) en un seul module
 * ES, sans dépendance, à poser dans un thème avec code (P4-28, `docs/themes.md`).
 * Usage : node scripts/theme-client.mjs <fichier de sortie>
 * Les thèmes d'exemple (`examples/themes/`) en gardent une copie ; `test/examples/themes.test.ts` vérifie qu'elle
 * correspond au SDK.
 */
import * as esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Code du client, construit depuis les sources du SDK. */
export function buildThemeClient() {
  const result = esbuild.buildSync({
    entryPoints: [path.join(ROOT, 'packages', 'plugin-sdk', 'src', 'theme-client.ts')],
    bundle: true,
    format: 'esm',
    target: 'es2022',
    write: false,
    logLevel: 'silent',
  });
  return result.outputFiles[0].text;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2];
  if (!out) {
    console.error('Usage : node scripts/theme-client.mjs <fichier de sortie>');
    process.exit(2);
  }
  const { writeFileSync } = await import('node:fs');
  writeFileSync(path.resolve(out), buildThemeClient());
}
