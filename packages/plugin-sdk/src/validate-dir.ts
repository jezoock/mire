/**
 * Validation d'un dossier de plugin : le manifeste (`validate.ts`), puis les fichiers qu'il déclare et ses textes.
 * Lit le disque (Node) : c'est ce que fait `mire-plugin validate <dossier>`.
 */
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { readLanguageCatalog } from './languages.ts';
import { MANIFEST_FILE, type PluginManifest } from './manifest.ts';
import { readSystemData } from './systems.ts';
import { readWebAppGamepad, readWebAppPermissions } from './web-apps.ts';
import { declaredFiles, requiredTexts, validateManifest, type ValidateOptions, type ValidationIssue, type ValidationResult } from './validate.ts';

const isFile = async (p: string): Promise<boolean> => (await stat(p).catch(() => null))?.isFile() ?? false;

async function readJson(file: string): Promise<{ ok: true; value: unknown } | { ok: false; error: string }> {
  try {
    return { ok: true, value: JSON.parse(await readFile(file, 'utf8')) };
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    return { ok: false, error: e.code === 'ENOENT' ? 'absent' : e.message };
  }
}

/** Texte d'une clé hiérarchique (`plugin.name`) dans un arbre de messages ; une forme au pluriel compte. */
function textAt(messages: unknown, key: string): boolean {
  let node = messages;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null) return false;
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node === 'string') return node.trim() !== '';
  return typeof node === 'object' && node !== null && typeof (node as { other?: unknown }).other === 'string';
}

async function checkCatalog(dir: string, m: PluginManifest, lang: string, issues: ValidationIssue[]): Promise<void> {
  const rel = `${m.i18n.replace(/\/$/, '')}/${lang}.json`;
  const read = await readJson(path.join(dir, rel));
  if (!read.ok) {
    issues.push({ code: 'missing-catalog', path: rel, message: `Textes ${lang === 'en' ? 'anglais' : 'français'} illisibles (${read.error}).` });
    return;
  }
  const cat = read.value as { meta?: { code?: unknown }; messages?: unknown };
  if (cat?.meta?.code !== lang) issues.push({ code: 'invalid-catalog', path: `${rel}#meta.code`, message: `meta.code doit valoir « ${lang} ».` });
  for (const key of requiredTexts(m)) {
    if (!textAt(cat?.messages, key)) issues.push({ code: 'missing-text', path: `${rel}#messages.${key}`, message: `Texte absent : « ${key} ».` });
  }
}

/**
 * Catalogue d'un pack de langue (P5-08) : métadonnées (code BCP 47 de l'identifiant, nom, version de Mire) et textes
 * sûrs. La comparaison au catalogue anglais de Mire (clés, variables, couverture) est faite par `mire-plugin i18n check`.
 */
async function checkLanguagePack(dir: string, e: { id: string; file: string }, where: string, issues: ValidationIssue[]): Promise<void> {
  const read = await readJson(path.join(dir, e.file));
  // Fichier absent : déjà signalé (`missing-file`).
  if (!read.ok) {
    if (read.error !== 'absent') issues.push({ code: 'invalid-json', path: e.file, message: `Catalogue illisible (${read.error}).` });
    return;
  }
  const own = (read.value as { messages?: unknown })?.messages;
  const report = readLanguageCatalog(read.value, { messages: own }, e.id);
  for (const i of report.issues) issues.push({ ...i, path: `${e.file}#${i.path}` });
  for (const d of report.dropped) {
    if (d.reason === 'unsafe-text' || d.reason === 'wrong-shape')
      issues.push({
        code: d.reason,
        path: `${e.file}#messages.${d.key}`,
        message: d.reason === 'unsafe-text' ? 'Texte refusé : balise, caractère de contrôle ou texte trop long.' : 'Ni un texte ni un pluriel.',
      });
  }
  if (!report.issues.length && !report.translated) issues.push({ code: 'empty-language', path: e.file, message: `${where} : aucun texte traduit.` });
}

/** Consoles (P6-25a) : chaque fichier lu en validation stricte, et pas deux fois la même console dans le plugin. */
async function checkSystems(dir: string, m: PluginManifest, issues: ValidationIssue[]): Promise<void> {
  const seen = new Map<string, string>();
  for (const e of m.contributes.systems ?? []) {
    const read = await readJson(path.join(dir, e.file));
    if (!read.ok) {
      if (read.error !== 'absent') issues.push({ code: 'invalid-json', path: e.file, message: `Console illisible (${read.error}).` });
      continue;
    }
    const { system, issues: found } = readSystemData(read.value);
    for (const i of found) issues.push({ ...i, path: `${e.file}#${i.path}` });
    if (!system) continue;
    const key = system.libretro.toLowerCase();
    const other = seen.get(key);
    if (other) issues.push({ code: 'duplicate-system', path: `${e.file}#libretro`, message: `Console déjà déclarée par la contribution « ${other} ».` });
    else seen.set(key, e.id);
  }
}

/**
 * Services de streaming : les champs `gamepad` (P6-06a) et `permissions` (P7-11, dépôt officiel seulement) de chaque
 * fichier. Le reste du fichier est lu par le cœur, qui écarte une valeur facultative mal formée.
 */
async function checkWebApps(dir: string, m: PluginManifest, official: boolean, issues: ValidationIssue[]): Promise<void> {
  for (const e of m.contributes.webApps ?? []) {
    const read = await readJson(path.join(dir, e.file));
    if (!read.ok) {
      if (read.error !== 'absent') issues.push({ code: 'invalid-json', path: e.file, message: `Site illisible (${read.error}).` });
      continue;
    }
    const data = read.value;
    const site = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
    for (const { issue } of [readWebAppGamepad(site.gamepad), readWebAppPermissions(site.permissions, { official })])
      if (issue) issues.push({ ...issue, path: `${e.file}#${issue.path}` });
  }
}

/**
 * Vérifie un dossier de plugin : manifeste, cohérence entre niveau et contributions, fichiers déclarés présents,
 * textes anglais (et français pour le dépôt officiel) présents.
 */
export async function validatePluginDir(dir: string, opts: ValidateOptions = {}): Promise<ValidationResult> {
  const read = await readJson(path.join(dir, MANIFEST_FILE));
  if (!read.ok) {
    const code = read.error === 'absent' ? 'missing-manifest' : 'invalid-json';
    return { ok: false, issues: [{ code, path: MANIFEST_FILE, message: `Manifeste illisible (${read.error}).` }] };
  }
  const result = validateManifest(read.value, opts);
  // Les fichiers et les textes ne se vérifient que sur un manifeste valide : ses chemins sont alors sûrs.
  if (!result.ok) return result;
  const m = read.value as PluginManifest;
  const issues: ValidationIssue[] = [];
  for (const { path: where, file } of declaredFiles(m)) {
    if (!(await isFile(path.join(dir, file)))) issues.push({ code: 'missing-file', path: where, message: `Fichier déclaré absent : ${file}.` });
  }
  for (const [i, e] of (m.contributes.languages ?? []).entries()) await checkLanguagePack(dir, e, `contributes.languages[${i}]`, issues);
  await checkSystems(dir, m, issues);
  await checkWebApps(dir, m, opts.official === true, issues);
  await checkCatalog(dir, m, 'en', issues);
  if (opts.official) await checkCatalog(dir, m, 'fr', issues);
  return { ok: issues.length === 0, issues };
}
