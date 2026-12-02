/**
 * Outils des auteurs de packs de langue (P5-08) : `mire-plugin i18n init <code>` crée un pack vide tiré du catalogue
 * anglais de Mire, `mire-plugin i18n check [dossier]` vérifie un pack (plugin valide, variables, couverture).
 *
 * Le catalogue anglais de référence est celui de la version de Mire du SDK : `reference/en.json` dans l'archive du
 * SDK (copié par `prepack`), ou celui des sources de Mire dans le dépôt ; `--reference <fichier>` en désigne un autre.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalLanguageCode, emptyLanguageCatalog, languageContributionId, readLanguageCatalog, type LanguageCatalog } from './languages.ts';
import { MANIFEST_FILE, type PluginManifest } from './manifest.ts';
import { validatePluginDir } from './validate-dir.ts';

const REFERENCE_CANDIDATES = ['../reference/en.json', '../../shared/src/i18n/locales/en.json'];

/** Catalogue anglais de référence : celui donné, sinon celui de l'archive du SDK, sinon celui des sources de Mire. */
export async function readReference(file?: string): Promise<LanguageCatalog> {
  const candidates = file ? [path.resolve(file)] : REFERENCE_CANDIDATES.map((rel) => fileURLToPath(new URL(rel, import.meta.url)));
  const found = candidates.find((c) => existsSync(c));
  if (!found) throw new Error('Catalogue anglais de référence introuvable (--reference <fichier>).');
  return JSON.parse(await readFile(found, 'utf8')) as LanguageCatalog;
}

// Comparaison de deux versions exactes, sur majeure, mineure et correctif.
function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split(/[-+]/)[0]!.split('.').map(Number));
  for (let i = 0; i < 3; i++) if (x![i] !== y![i]) return (x![i] ?? 0) - (y![i] ?? 0);
  return 0;
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

function displayName(code: string, inLanguage: string): string | null {
  try {
    const name = new Intl.DisplayNames([inLanguage], { type: 'language' }).of(code);
    return name && name !== code ? name.charAt(0).toLocaleUpperCase(inLanguage) + name.slice(1) : null;
  } catch {
    return null;
  }
}

export interface InitOptions {
  code: string;
  /** Dossier du pack à créer ; par défaut `lang-<code>` dans le dossier courant. */
  dir?: string;
  /** Identifiant du plugin ; par défaut `exemple.lang.<code>`. */
  id?: string;
  /** Nom de la langue dans cette langue ; par défaut celui que connaît `Intl`. */
  name?: string;
  reference: LanguageCatalog;
}

/** Crée un pack de langue vide : manifeste, textes du plugin en anglais, catalogue aux textes vides. Rend son dossier. */
export async function initLanguagePack(opts: InitOptions): Promise<string> {
  const code = canonicalLanguageCode(opts.code);
  if (!code) throw new Error(`Code de langue invalide : « ${opts.code} » (exemples : de, pt-BR).`);
  const lid = languageContributionId(code);
  const dir = path.resolve(opts.dir ?? `lang-${lid}`);
  if (existsSync(path.join(dir, MANIFEST_FILE))) throw new Error(`${dir} contient déjà un plugin.`);
  const name = opts.name ?? displayName(code, code) ?? code;
  const manifest: PluginManifest = {
    id: opts.id ?? `exemple.lang.${lid}`,
    version: '0.1.0',
    engines: { mire: `^${opts.reference.meta.app}` },
    level: 'data',
    contributes: { languages: [{ id: lid, file: `languages/${code}.json` }] },
    i18n: 'i18n/',
  };
  const english = displayName(code, 'en') ?? code;
  const texts = { meta: { code: 'en', name: 'English', app: opts.reference.meta.app }, messages: { plugin: { name: `${english} language` } } };
  await mkdir(path.join(dir, 'languages'), { recursive: true });
  await mkdir(path.join(dir, 'i18n'), { recursive: true });
  await writeFile(path.join(dir, MANIFEST_FILE), json(manifest));
  await writeFile(path.join(dir, 'i18n', 'en.json'), json(texts));
  await writeFile(path.join(dir, 'languages', `${code}.json`), json(emptyLanguageCatalog(opts.reference, code, name)));
  return dir;
}

export interface CheckResult {
  ok: boolean;
  /** Erreurs : le pack est refusé, ou des textes seront écartés par Mire. */
  errors: string[];
  /** Avertissements : clés inconnues de cette version de Mire (ignorées), pack plus ancien que la référence. */
  warnings: string[];
  /** Couverture de chaque langue du plugin. */
  coverage: { code: string; translated: number; total: number }[];
}

const REASONS: Record<string, string> = {
  variables: 'variables différentes de l’anglais',
  'wrong-shape': 'forme différente de l’anglais (texte ou pluriel)',
  'unsafe-text': 'texte refusé (balise, caractère de contrôle ou trop long)',
  'too-many': 'trop de textes',
};

/** Vérifie les packs de langue d'un dossier de plugin contre le catalogue de référence. */
export async function checkLanguagePacks(dir: string, reference: LanguageCatalog, opts: { official?: boolean } = {}): Promise<CheckResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const coverage: CheckResult['coverage'] = [];
  const valid = await validatePluginDir(dir, opts);
  for (const i of valid.issues) errors.push(`${i.path || '(manifeste)'} [${i.code}] ${i.message}`);
  if (!valid.ok) return { ok: false, errors, warnings, coverage };
  const m = JSON.parse(await readFile(path.join(dir, MANIFEST_FILE), 'utf8')) as PluginManifest;
  const packs = m.contributes.languages ?? [];
  if (!packs.length) errors.push('Ce plugin ne contient aucun pack de langue (contributes.languages).');
  for (const e of packs) {
    const raw = JSON.parse(await readFile(path.join(dir, e.file), 'utf8')) as LanguageCatalog;
    const report = readLanguageCatalog(raw, reference, e.id);
    for (const d of report.dropped) {
      const line = `${e.file}#messages.${d.key} : ${d.reason === 'unknown-key' ? 'clé inconnue de Mire (ignorée)' : REASONS[d.reason]}`;
      (d.reason === 'unknown-key' ? warnings : errors).push(line);
    }
    if (compareVersions(raw.meta.app, reference.meta.app) < 0)
      warnings.push(`${e.file} : écrit pour Mire ${raw.meta.app}, la référence est celle de Mire ${reference.meta.app}.`);
    coverage.push({ code: raw.meta.code, translated: report.translated, total: report.total });
  }
  return { ok: errors.length === 0, errors, warnings, coverage };
}
