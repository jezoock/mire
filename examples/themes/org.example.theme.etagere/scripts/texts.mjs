// Fabrique `web/catalogs.mjs` à partir des catalogues du plugin (`i18n/<langue>.json`, section `messages.ui`).
// Pourquoi : le cadre d'un thème n'a pas le droit de lire un fichier JSON (sa CSP interdit toute requête, import de
// module JSON compris) ; ses scripts, eux, viennent de son dossier. Les catalogues restent la source des textes
// (Mire y lit le nom et la description du plugin) ; ce module n'en est que la copie lisible par le thème.
// Usage : node scripts/texts.mjs        (`npm run texts`) ; `node scripts/texts.mjs --check` vérifie que la copie est à jour.
import fs from 'node:fs';

const root = new URL('../', import.meta.url);

/** Contenu du module : un objet `{ fr: {…}, en: {…} }` des textes de l'interface. */
export function catalogsModule() {
  const files = fs.readdirSync(new URL('i18n/', root)).filter((f) => f.endsWith('.json'));
  const ui = Object.fromEntries(files.sort().map((f) => [f.slice(0, -5), JSON.parse(fs.readFileSync(new URL(`i18n/${f}`, root), 'utf8')).messages.ui]));
  return `// Fichier généré par \`npm run texts\` à partir de i18n/*.json : ne pas modifier à la main.\nexport default ${JSON.stringify(ui, null, 2)};\n`;
}

if (import.meta.url === new URL(process.argv[1], 'file:').href) {
  const target = new URL('web/catalogs.mjs', root);
  if (process.argv.includes('--check')) {
    if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== catalogsModule()) {
      console.error('web/catalogs.mjs n’est pas à jour : lancer `npm run texts`.');
      process.exit(1);
    }
  } else fs.writeFileSync(target, catalogsModule());
}
