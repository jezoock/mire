/**
 * Packs de langue (contribution de données `languages`, P5-08, D-20) : lecture et vérification du catalogue d'une
 * langue, au format des catalogues de Mire (`docs/i18n.md`) :
 *
 *   { "meta": { "code": "de", "name": "Deutsch", "app": "1.0.0" }, "messages": { "common": { "ok": "OK" }, … } }
 *
 * - `meta.code` : code BCP 47 canonique (`de`, `pt-BR`) ; l'identifiant de la contribution est ce code en minuscules ;
 * - `meta.name` : nom de la langue dans cette langue, tel que l'affiche le sélecteur ;
 * - `meta.app` : version de Mire dont le pack couvre les textes ;
 * - `messages` : comparés au catalogue anglais de Mire (la référence), clé par clé. Un texte n'est retenu que si la
 *   clé existe en anglais, avec la même forme (texte ou pluriel) et les mêmes variables ; un texte vide, une clé
 *   inconnue ou un texte refusé sont écartés : Mire affiche alors l'anglais pour cette clé.
 *
 * Ce sont des textes, jamais du HTML ni du code : un texte qui contient une balise (`<b>`, `</`, `<!--`) ou un
 * caractère de contrôle (hors saut de ligne et tabulation) est refusé, comme un texte trop long.
 *
 * Le cœur (lecture des packs actifs) et l'outil `mire-plugin i18n check` emploient les mêmes règles.
 */
import { isVersion } from './semver.ts';

/** Catégories de pluriel d'`Intl.PluralRules`. */
export const PLURAL_FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;

/** Texte au pluriel : une forme par catégorie, `other` toujours présente. */
export type PluralText = Partial<Record<(typeof PLURAL_FORMS)[number], string>> & { other: string };
/** Feuille d'un arbre de textes. */
export type TextLeaf = string | PluralText;

/** Arbre de textes, comme `messages` d'un catalogue de Mire. */
export interface TextTree {
  [key: string]: string | PluralText | TextTree;
}

/** Catalogue d'une langue (celui d'un pack, ou celui de référence). */
export interface LanguageCatalog {
  meta: { code: string; name: string; app: string };
  messages: TextTree;
}

/** Bornes d'un pack. */
export const LANGUAGE_LIMITS = { maxTexts: 20_000, maxTextLength: 4000, maxNameLength: 64, maxDepth: 8 } as const;

/** Raison pour laquelle un texte du pack est écarté. */
export type DroppedReason = 'unknown-key' | 'wrong-shape' | 'variables' | 'unsafe-text' | 'too-many';

export interface LanguageIssue {
  code: string;
  /** Endroit dans le catalogue : `meta.code`, `messages.library.errors.folderNotFound`… */
  path: string;
  message: string;
}

/** Résultat de la lecture d'un catalogue de pack. */
export interface LanguageReport {
  /** Catalogue retenu (textes vérifiés seulement) ; `null` si ses métadonnées ou sa forme ne conviennent pas. */
  catalog: LanguageCatalog | null;
  /** Problèmes qui refusent le pack entier (métadonnées, forme). */
  issues: LanguageIssue[];
  /** Textes écartés, avec leur raison ; Mire affiche l'anglais à leur place. */
  dropped: { key: string; reason: DroppedReason }[];
  /** Textes de la référence traduits par le pack, et nombre total de textes de la référence. */
  translated: number;
  total: number;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Balise HTML ou commentaire (`<b>`, `</p>`, `<!--`) : un pack n'en contient jamais. */
const MARKUP = /<[a-zA-Z/!?]/;
// Caractères de contrôle et de mise en forme invisibles, hors saut de ligne et tabulation.
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F‎‏‪-‮⁦-⁩]/;

/** Code BCP 47 canonique (`pt-br` → `pt-BR`), ou `null` s'il est invalide. */
export function canonicalLanguageCode(v: unknown): string | null {
  if (typeof v !== 'string' || !v || v.length > 35) return null;
  try {
    return Intl.getCanonicalLocales(v)[0] ?? null;
  } catch {
    return null;
  }
}

/** Identifiant de la contribution `languages` pour un code de langue : le code en minuscules (`pt-br`). */
export const languageContributionId = (code: string): string => code.toLowerCase();

/** Un objet dont toutes les clés sont des catégories de pluriel, `other` comprise. */
export function isPluralText(node: unknown): node is PluralText {
  if (!isObj(node)) return false;
  const keys = Object.keys(node);
  return keys.includes('other') && keys.every((k) => (PLURAL_FORMS as readonly string[]).includes(k));
}

/** Feuilles d'un arbre de textes, par clé complète (`a.b.c`) ; une valeur qui n'est ni texte ni pluriel est omise. */
export function flattenTexts(tree: unknown, prefix = '', depth = 0, out = new Map<string, unknown>()): Map<string, unknown> {
  if (!isObj(tree) || depth > LANGUAGE_LIMITS.maxDepth) return out;
  for (const [name, node] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${name}` : name;
    if (typeof node === 'string' || isPluralText(node)) out.set(key, node);
    else if (isObj(node)) flattenTexts(node, key, depth + 1, out);
    else out.set(key, node);
  }
  return out;
}

/** Variables `{nom}` d'un texte (toutes formes confondues pour un pluriel), triées. */
export function textVariables(leaf: TextLeaf): string[] {
  const texts = typeof leaf === 'string' ? [leaf] : Object.values(leaf);
  const names = texts.flatMap((text) => [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]!));
  return [...new Set(names)].sort();
}

const safeText = (s: unknown): s is string => typeof s === 'string' && s.length <= LANGUAGE_LIMITS.maxTextLength && !MARKUP.test(s) && !CONTROL.test(s);
const isBlank = (leaf: TextLeaf): boolean => (typeof leaf === 'string' ? !leaf.trim() : Object.values(leaf).every((v) => !String(v).trim()));

/** Remet une feuille à sa place dans un arbre (`a.b.c`). */
function place(tree: TextTree, key: string, leaf: TextLeaf): void {
  const parts = key.split('.');
  let node = tree;
  for (const part of parts.slice(0, -1)) node = (node[part] ??= {}) as TextTree;
  node[parts.at(-1)!] = leaf;
}

/** Métadonnées d'un pack ; `id` : identifiant de la contribution attendu (absent : pas de comparaison). */
export function checkLanguageMeta(raw: unknown, id?: string): LanguageIssue[] {
  const issues: LanguageIssue[] = [];
  const add = (code: string, path: string, message: string) => issues.push({ code, path, message });
  if (!isObj(raw)) return [{ code: 'invalid-catalog', path: '', message: 'Le catalogue est un objet JSON { meta, messages }.' }];
  if (!isObj(raw.messages)) add('invalid-catalog', 'messages', 'messages : un arbre de textes est attendu.');
  const meta = isObj(raw.meta) ? raw.meta : {};
  const code = canonicalLanguageCode(meta.code);
  if (!code || code !== meta.code)
    add('invalid-language-code', 'meta.code', `meta.code : code de langue BCP 47 canonique attendu (de, pt-BR)${code ? `, ici « ${code} »` : ''}.`);
  else if (id !== undefined && languageContributionId(code) !== id)
    add('language-id', 'meta.code', `meta.code (« ${code} ») ne correspond pas à l’identifiant « ${id} » de la contribution.`);
  const name = meta.name;
  if (typeof name !== 'string' || !name.trim() || name.length > LANGUAGE_LIMITS.maxNameLength || !safeText(name))
    add('invalid-language-name', 'meta.name', 'meta.name : nom de la langue dans cette langue attendu (Deutsch, Português).');
  if (!isVersion(meta.app)) add('invalid-language-app', 'meta.app', 'meta.app : version de Mire visée attendue (1.0.0).');
  return issues;
}

/**
 * Lit le catalogue d'un pack contre le catalogue de référence (l'anglais de Mire) : métadonnées, puis chaque texte.
 * Seuls les textes retenus forment `catalog.messages`.
 */
export function readLanguageCatalog(raw: unknown, reference: { messages: unknown }, id?: string): LanguageReport {
  const ref = flattenTexts(reference.messages);
  const total = [...ref.values()].filter((v) => typeof v === 'string' || isPluralText(v)).length;
  const issues = checkLanguageMeta(raw, id);
  if (issues.length) return { catalog: null, issues, dropped: [], translated: 0, total };
  const { meta, messages } = raw as { meta: LanguageCatalog['meta']; messages: unknown };
  const dropped: LanguageReport['dropped'] = [];
  const kept: TextTree = {};
  let translated = 0;
  for (const [key, leaf] of flattenTexts(messages)) {
    const expected = ref.get(key);
    const reason = leafProblem(leaf, expected, translated);
    if (reason) dropped.push({ key, reason });
    else if (!isBlank(leaf as TextLeaf)) {
      place(kept, key, leaf as TextLeaf);
      translated++;
    }
  }
  return { catalog: { meta: { code: meta.code, name: meta.name.trim(), app: meta.app }, messages: kept }, issues, dropped, translated, total };
}

function leafProblem(leaf: unknown, expected: unknown, count: number): DroppedReason | null {
  if (expected === undefined) return 'unknown-key';
  if (!(typeof expected === 'string' || isPluralText(expected))) return 'wrong-shape';
  if (typeof expected === 'string' ? typeof leaf !== 'string' : !isPluralText(leaf)) return 'wrong-shape';
  const texts = typeof leaf === 'string' ? [leaf] : Object.values(leaf as Obj);
  if (!texts.every(safeText)) return 'unsafe-text';
  // Un texte vide n'est pas traduit : il ne compte pas, mais n'est pas une faute.
  if (isBlank(leaf as TextLeaf)) return null;
  if (textVariables(leaf as TextLeaf).join(',') !== textVariables(expected).join(',')) return 'variables';
  if (count >= LANGUAGE_LIMITS.maxTexts) return 'too-many';
  return null;
}

/** Pack vide tiré d'un catalogue de référence : mêmes clés, textes vides (formes du pluriel comprises). */
export function emptyLanguageCatalog(reference: { meta: { app: string }; messages: unknown }, code: string, name: string): LanguageCatalog {
  const messages: TextTree = {};
  for (const [key, leaf] of flattenTexts(reference.messages)) {
    if (typeof leaf === 'string') place(messages, key, '');
    else if (isPluralText(leaf)) place(messages, key, Object.fromEntries(Object.keys(leaf).map((k) => [k, ''])) as PluralText);
  }
  return { meta: { code, name, app: reference.meta.app }, messages };
}
