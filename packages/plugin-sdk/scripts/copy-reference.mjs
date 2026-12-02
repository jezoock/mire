/**
 * Archive du SDK (`prepack`) : copie le catalogue anglais de Mire dans `reference/en.json`, référence des outils
 * `mire-plugin i18n init` et `i18n check` (P5-08). Non versionné : il est tiré à chaque archive des sources de Mire.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SDK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(SDK, '..', 'shared', 'src', 'i18n', 'locales', 'en.json');
fs.mkdirSync(path.join(SDK, 'reference'), { recursive: true });
fs.copyFileSync(source, path.join(SDK, 'reference', 'en.json'));
