/**
 * Validation d'un manifeste (`mire-plugin.json`), sans accès aux fichiers : champs et valeurs permises, cohérence
 * entre le niveau et les contributions, préfixe `mire.` réservé au dépôt officiel. Écrite à la main (D-03) d'après
 * les listes de `manifest.ts`, comme le schéma JSON ; un test garde les deux d'accord. La vérification des fichiers
 * déclarés et des textes est dans `validate-dir.ts`.
 */
import {
  CODE_CONTRIBUTIONS,
  CONTRIBUTION_FIELDS,
  CONTRIBUTION_KINDS,
  CONTRIBUTION_LEVEL,
  DOWNLOAD_RESERVED_SCHEMES,
  INFO_FIELDS,
  INFO_TYPES,
  MANIFEST_FIELDS,
  METADATA_KINDS,
  TAGGER_MAX_NEEDS,
  TAGGER_READS,
  PERMISSIONS,
  PLUGIN_LEVELS,
  PRIVILEGED_PERMISSIONS,
  REQUIRED_FIELDS,
  SETTING_FIELDS,
  SETTING_TYPES,
  type CodeContributionKind,
  type ContributionKind,
  type PluginLevel,
  type PluginManifest,
} from './manifest.ts';
import { isVersion, isVersionRange } from './semver.ts';

/** Identifiant d'un plugin : notation inversée, au moins deux parties (`org.exemple.radios`). */
export const PLUGIN_ID_RE = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/;
/** Identifiant d'une contribution ou d'un tag : minuscules, chiffres et tirets. */
export const LOCAL_ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
/** Identifiant d'une info ou clé d'un réglage (celui des infos du cœur). */
export const INFO_ID_RE = /^[a-z][a-zA-Z0-9]{0,63}$/;
/** Valeur d'un réglage `choice`. */
export const OPTION_RE = /^[a-z0-9][a-zA-Z0-9-]{0,63}$/;
/** Hôte Internet, éventuellement précédé de `*.` pour ses sous-domaines. */
export const HOST_RE = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
/** Préfixe réservé au dépôt officiel. */
export const OFFICIAL_PREFIX = 'mire.';

const LEVEL_RANK: Record<PluginLevel, number> = { data: 0, code: 1, privileged: 2 };

/** Problème trouvé : un code stable (pour les outils et les tests), l'endroit, et un message en français. */
export interface ValidationIssue {
  code: string;
  /** Endroit du manifeste ou du dossier : `contributes.sources[0].main`, `i18n/en.json`… */
  path: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
}

export interface ValidateOptions {
  /** Validation pour le dépôt officiel : le préfixe `mire.` est permis, les textes français sont obligatoires. */
  official?: boolean;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const has = (list: readonly string[], v: unknown): boolean => typeof v === 'string' && list.includes(v);
const isCodeKind = (k: string): k is CodeContributionKind => has(CODE_CONTRIBUTIONS, k);

/**
 * Chemin relatif au dossier du plugin : séparateurs `/`, sans `.` ni `..`, ni chemin absolu. `dir` : un `/` final
 * est permis (dossier).
 */
export function isPluginPath(v: unknown, dir = false): v is string {
  if (typeof v !== 'string' || !v || v.length > 256) return false;
  const p = dir && v.endsWith('/') ? v.slice(0, -1) : v;
  if (!p || /[\\:]/.test(p) || p.startsWith('/')) return false;
  return p.split('/').every((s) => s !== '' && s !== '.' && s !== '..');
}

class Checker {
  readonly issues: ValidationIssue[] = [];

  add(code: string, path: string, message: string): void {
    this.issues.push({ code, path, message });
  }

  /** Champs inconnus d'un objet (listes fermées). */
  fields(o: Obj, allowed: readonly string[], path: string): void {
    for (const k of Object.keys(o)) {
      if (!allowed.includes(k)) this.add('unknown-field', path ? `${path}.${k}` : k, `Champ inconnu : « ${k} ».`);
    }
  }

  required(o: Obj, names: readonly string[], path: string): void {
    for (const k of names) {
      if (o[k] === undefined) this.add('missing-field', path ? `${path}.${k}` : k, `Champ obligatoire absent : « ${k} ».`);
    }
  }

  stringList(v: unknown, path: string, re: RegExp, what: string): string[] {
    if (!Array.isArray(v)) {
      this.add('invalid-type', path, `${what} : une liste est attendue.`);
      return [];
    }
    const seen = new Set<string>();
    v.forEach((x, i) => {
      if (typeof x !== 'string' || !re.test(x)) this.add('invalid-value', `${path}[${i}]`, `${what} : valeur invalide ${JSON.stringify(x)}.`);
      else if (seen.has(x)) this.add('duplicate-value', `${path}[${i}]`, `${what} : « ${x} » est en double.`);
      else seen.add(x);
    });
    return [...seen];
  }
}

function checkId(c: Checker, id: unknown, opts: ValidateOptions): void {
  if (typeof id !== 'string' || id.length > 128 || !PLUGIN_ID_RE.test(id)) {
    c.add('invalid-id', 'id', 'Identifiant invalide : notation inversée en minuscules attendue (org.exemple.plugin).');
  } else if (id.startsWith(OFFICIAL_PREFIX) && !opts.official) {
    c.add('reserved-prefix', 'id', `Le préfixe « ${OFFICIAL_PREFIX} » est réservé au dépôt officiel.`);
  }
}

function checkEngines(c: Checker, v: unknown): void {
  if (!isObj(v)) {
    c.add('invalid-type', 'engines', 'engines : un objet { "mire": "<plage de versions>" } est attendu.');
    return;
  }
  c.fields(v, ['mire'], 'engines');
  if (!isVersionRange(v.mire)) c.add('invalid-engine', 'engines.mire', 'engines.mire : plage de versions de Mire invalide (exemple : ^1.0.0).');
}

function checkInfos(c: Checker, v: unknown, path: string): void {
  if (!isObj(v)) {
    c.add('invalid-type', path, 'infos : un objet { identifiant: déclaration } est attendu.');
    return;
  }
  for (const [id, decl] of Object.entries(v)) {
    const p = `${path}.${id}`;
    if (!INFO_ID_RE.test(id)) c.add('invalid-info', p, `Identifiant d'info invalide : « ${id} ».`);
    if (!isObj(decl)) {
      c.add('invalid-info', p, 'Déclaration d’info invalide : { "type": … } attendu.');
      continue;
    }
    c.fields(decl, INFO_FIELDS, p);
    if (!has(INFO_TYPES, decl.type)) c.add('invalid-info', `${p}.type`, `Type d'info inconnu ; permis : ${INFO_TYPES.join(', ')}.`);
    if (decl.searchable !== undefined && typeof decl.searchable !== 'boolean') c.add('invalid-type', `${p}.searchable`, 'searchable : oui/non attendu.');
  }
}

function checkEntry(c: Checker, kind: ContributionKind, e: unknown, path: string, level: PluginLevel | undefined): void {
  if (!isObj(e)) {
    c.add('invalid-type', path, 'Une contribution est un objet.');
    return;
  }
  const code = isCodeKind(kind);
  if (!code && e.main !== undefined) c.add('code-in-data', `${path}.main`, `Une contribution « ${kind} » est faite de données : pas de « main ».`);
  // Un `main` de données est déjà signalé : pas de second message « champ inconnu ».
  const { main: _main, ...rest } = e;
  c.fields(code ? e : rest, CONTRIBUTION_FIELDS[kind], path);
  c.required(e, contributionRequired(kind), path);
  if (e.id !== undefined && (typeof e.id !== 'string' || !LOCAL_ID_RE.test(e.id))) c.add('invalid-id', `${path}.id`, 'Identifiant de contribution invalide.');
  const file = code ? 'main' : 'file';
  if (e[file] !== undefined && !isPluginPath(e[file])) c.add('invalid-path', `${path}.${file}`, 'Chemin invalide : relatif au dossier du plugin, sans « .. ».');
  if (e.tags !== undefined) c.stringList(e.tags, `${path}.tags`, LOCAL_ID_RE, 'tags');
  if (e.kinds !== undefined) c.stringList(e.kinds, `${path}.kinds`, new RegExp(`^(?:${METADATA_KINDS.join('|')})$`), 'kinds');
  if (Array.isArray(e.kinds) && e.kinds.length === 0) c.add('invalid-value', `${path}.kinds`, 'kinds : au moins une nature.');
  // Le programme de la télévision (P6-24a) n'est pas une fiche : sa contribution n'a que cette nature.
  if (Array.isArray(e.kinds) && e.kinds.includes('tv') && e.kinds.length > 1)
    c.add('invalid-value', `${path}.kinds`, 'kinds : la nature « tv » (programme de la télévision) est seule dans sa contribution.');
  // Un morceau (P6-18a) n'est décrit que pendant sa lecture, jamais en groupe : sa contribution n'a que cette nature.
  else if (Array.isArray(e.kinds) && e.kinds.includes('track') && e.kinds.length > 1)
    c.add('invalid-value', `${path}.kinds`, 'kinds : la nature « track » (paroles d’un morceau) est seule dans sa contribution.');
  if (e.reads !== undefined) c.stringList(e.reads, `${path}.reads`, new RegExp(`^(?:${TAGGER_READS.join('|')})$`), 'reads');
  if (Array.isArray(e.reads) && e.reads.length === 0) c.add('invalid-value', `${path}.reads`, 'reads : au moins un type de fichier.');
  if (e.needs !== undefined) checkNeeds(c, e, path);
  if (e.infos !== undefined) checkInfos(c, e.infos, `${path}.infos`);
  if (kind === 'themes' && e.entry !== undefined) checkThemeEntry(c, e.entry, `${path}.entry`, level);
  if (kind === 'languages') checkLanguageEntry(c, e, path, level);
  if (kind === 'systems' && typeof e.file === 'string' && !/\.json$/i.test(e.file))
    c.add('invalid-path', `${path}.file`, 'Une console est un fichier JSON (systems/wonderswan.json).');
  if (kind === 'downloaders') checkDownloaderEntry(c, e, path);
  if (!code || !level) return;
  if (level === 'data') c.add('code-in-data', path, `Un plugin de niveau « data » ne contient pas de code (contribution « ${kind} »).`);
  else if (LEVEL_RANK[level] < LEVEL_RANK[CONTRIBUTION_LEVEL[kind]]) {
    c.add('level-too-low', path, `Une contribution « ${kind} » demande le niveau « ${CONTRIBUTION_LEVEL[kind]} ».`);
  }
}

/** Infos attendues par un tag automatique (`needs`, P6-23) : celles d'un autre, jamais les siennes. */
function checkNeeds(c: Checker, e: Obj, path: string): void {
  const needs = c.stringList(e.needs, `${path}.needs`, INFO_ID_RE, 'needs');
  if (Array.isArray(e.needs) && (e.needs.length === 0 || e.needs.length > TAGGER_MAX_NEEDS))
    c.add('invalid-value', `${path}.needs`, `needs : de 1 à ${TAGGER_MAX_NEEDS} infos.`);
  if (isObj(e.infos) && needs.some((id) => Object.hasOwn(e.infos as Obj, id)))
    c.add('invalid-value', `${path}.needs`, 'needs : un tag automatique n’attend pas une info qu’il déclare lui-même.');
  if (e.reads !== undefined) c.add('invalid-value', `${path}.needs`, 'needs et reads ne se combinent pas.');
}

/** Page d'entrée d'un thème avec code (P4-27) : un fichier `.html` du plugin, au niveau `code` au moins. */
function checkThemeEntry(c: Checker, v: unknown, path: string, level: PluginLevel | undefined): void {
  if (!isPluginPath(v) || !/\.html$/i.test(v)) c.add('invalid-path', path, 'entry : page HTML relative au dossier du plugin attendue (index.html).');
  if (level && LEVEL_RANK[level] < LEVEL_RANK.code) c.add('level-too-low', path, 'Un thème avec sa propre page (entry) demande le niveau « code ».');
}

/**
 * Pack de langue (P5-08) : un catalogue JSON, dans un plugin de niveau `data` seulement (des textes, rien qui
 * s'exécute) ; l'identifiant est le code de la langue en minuscules (`pt-br`), vérifié contre le catalogue par
 * `validate-dir.ts`.
 */
function checkLanguageEntry(c: Checker, e: Obj, path: string, level: PluginLevel | undefined): void {
  if (typeof e.file === 'string' && !/\.json$/i.test(e.file))
    c.add('invalid-path', `${path}.file`, 'Un pack de langue est un catalogue JSON (languages/de.json).');
  if (level && level !== 'data') c.add('language-not-data', path, 'Un pack de langue est un plugin de niveau « data ».');
}

const SCHEME_RE = /^[a-z][a-z0-9+.-]{1,31}$/;
const FILE_TYPE_RE = /^\.[a-z0-9]{1,16}$/;

/**
 * Fournisseur de téléchargements (P5-18) : ce qu'il prend, déclaré ici pour que Mire le sache sans l'exécuter. Au
 * moins un schéma ou un type de fichier ; jamais un schéma que Mire garde (HTTP, pages).
 */
function checkDownloaderEntry(c: Checker, e: Obj, path: string): void {
  if (e.schemes !== undefined) {
    c.stringList(e.schemes, `${path}.schemes`, SCHEME_RE, 'schemes');
    for (const s of Array.isArray(e.schemes) ? e.schemes : []) {
      if (has(DOWNLOAD_RESERVED_SCHEMES, s)) c.add('reserved-scheme', `${path}.schemes`, `Le schéma « ${String(s)} » reste à Mire.`);
    }
  }
  if (e.fileTypes !== undefined) c.stringList(e.fileTypes, `${path}.fileTypes`, FILE_TYPE_RE, 'fileTypes');
  const count = (v: unknown) => (Array.isArray(v) ? v.length : 0);
  if (count(e.schemes) + count(e.fileTypes) === 0) {
    c.add('invalid-value', path, 'Un fournisseur de téléchargements déclare au moins un schéma (« schemes ») ou un type de fichier (« fileTypes »).');
  }
}

/** Champs obligatoires d'une entrée de `contributes`. */
export function contributionRequired(kind: ContributionKind): string[] {
  const req = ['id', isCodeKind(kind) ? 'main' : 'file'];
  if (kind === 'metadata') req.push('kinds');
  return req;
}

function checkContributes(c: Checker, v: unknown, level: PluginLevel | undefined): void {
  if (!isObj(v)) {
    c.add('invalid-type', 'contributes', 'contributes : un objet est attendu.');
    return;
  }
  let count = 0;
  for (const [kind, list] of Object.entries(v)) {
    const path = `contributes.${kind}`;
    if (!has(CONTRIBUTION_KINDS, kind)) {
      c.add('unknown-contribution', path, `Contribution inconnue : « ${kind} » ; permises : ${CONTRIBUTION_KINDS.join(', ')}.`);
      continue;
    }
    if (!Array.isArray(list)) {
      c.add('invalid-type', path, `${kind} : une liste est attendue.`);
      continue;
    }
    const ids = new Set<unknown>();
    list.forEach((e, i) => {
      checkEntry(c, kind as ContributionKind, e, `${path}[${i}]`, level);
      const id = isObj(e) ? e.id : undefined;
      if (id !== undefined && ids.has(id)) c.add('duplicate-id', `${path}[${i}].id`, `Identifiant en double dans ${kind} : « ${String(id)} ».`);
      ids.add(id);
    });
    count += list.length;
  }
  if (count === 0) c.add('empty-contributions', 'contributes', 'Le plugin ne contribue rien.');
}

function checkPermissions(c: Checker, v: unknown, level: PluginLevel | undefined): void {
  if (!isObj(v)) {
    c.add('invalid-type', 'permissions', 'permissions : un objet est attendu.');
    return;
  }
  for (const [name, value] of Object.entries(v)) {
    const path = `permissions.${name}`;
    if (!has(PERMISSIONS, name)) {
      c.add('unknown-permission', path, `Permission inconnue : « ${name} » ; permises : ${PERMISSIONS.join(', ')}.`);
      continue;
    }
    if (name === 'hosts') c.stringList(value, path, HOST_RE, 'hosts');
    else if (typeof value !== 'boolean') c.add('invalid-type', path, `${name} : oui/non attendu.`);
    const asked = name === 'hosts' ? Array.isArray(value) && value.length > 0 : value === true;
    if (!asked || !level) continue;
    if (level === 'data') c.add('permission-in-data', path, 'Un plugin de niveau « data » n’exécute rien : il ne demande aucune permission.');
    else if (has(PRIVILEGED_PERMISSIONS, name) && level !== 'privileged') {
      c.add('privileged-permission', path, `La permission « ${name} » demande le niveau « privileged ».`);
    }
  }
}

/**
 * Une extension des vues web voit passer les requêtes des sites ouverts dans Mire : la permission `webViews` le dit
 * au manifeste (et à l'utilisateur), et Mire ne branche aucune extension d'un plugin qui ne l'a pas.
 */
function checkWebViews(c: Checker, m: Record<string, unknown>): void {
  const list = isObj(m.contributes) ? m.contributes.webExtensions : undefined;
  if (!Array.isArray(list) || list.length === 0) return;
  if (isObj(m.permissions) && m.permissions.webViews === true) return;
  c.add('missing-permission', 'permissions.webViews', 'Une contribution « webExtensions » demande la permission « webViews ».');
}

/** Un tag automatique qui lit des fichiers (`reads`, P6-02) le dit par la permission `folders`. */
function checkReads(c: Checker, m: Record<string, unknown>): void {
  const list = isObj(m.contributes) ? m.contributes.taggers : undefined;
  if (!Array.isArray(list) || !list.some((e) => isObj(e) && e.reads !== undefined)) return;
  if (isObj(m.permissions) && m.permissions.folders === true) return;
  c.add('missing-permission', 'permissions.folders', 'Un tag automatique qui lit des fichiers (« reads ») demande la permission « folders ».');
}

function checkDependencies(c: Checker, v: unknown, self: unknown): void {
  if (!isObj(v)) {
    c.add('invalid-type', 'dependencies', 'dependencies : un objet { identifiant: plage de versions } est attendu.');
    return;
  }
  for (const [id, range] of Object.entries(v)) {
    const path = `dependencies.${id}`;
    if (!PLUGIN_ID_RE.test(id)) c.add('invalid-dependency', path, `Identifiant de plugin invalide : « ${id} ».`);
    else if (id === self) c.add('self-dependency', path, 'Un plugin ne dépend pas de lui-même.');
    if (!isVersionRange(range)) c.add('invalid-dependency', path, `Plage de versions invalide pour « ${id} ».`);
  }
}

function checkSetting(c: Checker, s: unknown, path: string): void {
  if (!isObj(s)) {
    c.add('invalid-type', path, 'Un réglage est un objet.');
    return;
  }
  c.fields(s, SETTING_FIELDS, path);
  c.required(s, ['key', 'type'], path);
  if (s.key !== undefined && (typeof s.key !== 'string' || !INFO_ID_RE.test(s.key))) c.add('invalid-setting', `${path}.key`, 'Clé de réglage invalide.');
  if (s.type !== undefined && !has(SETTING_TYPES, s.type))
    c.add('invalid-setting', `${path}.type`, `Type de réglage inconnu ; permis : ${SETTING_TYPES.join(', ')}.`);
  const options = s.type === 'choice' ? c.stringList(s.options ?? [], `${path}.options`, OPTION_RE, 'options') : [];
  if (s.type === 'choice' && options.length === 0) c.add('invalid-setting', `${path}.options`, 'Un réglage « choice » propose au moins une valeur.');
  if (s.type !== 'choice' && s.options !== undefined) c.add('invalid-setting', `${path}.options`, 'options : seulement pour un réglage « choice ».');
  if (s.default !== undefined && !defaultFits(s.type, s.default, options))
    c.add('invalid-setting', `${path}.default`, 'Valeur par défaut invalide pour ce type de réglage.');
}

function defaultFits(type: unknown, v: unknown, options: string[]): boolean {
  if (type === 'toggle') return typeof v === 'boolean';
  if (type === 'list') return Array.isArray(v) && v.every((x) => typeof x === 'string');
  // Une clé d'API par défaut serait publique : un réglage secret n'en a pas.
  if (type === 'secret') return false;
  // Une adresse n'est accordée que si l'utilisateur la saisit (P6-24b) ; une adresse fixe va dans `permissions.hosts`.
  if (type === 'url') return false;
  if (type === 'choice') return options.includes(v as string);
  return typeof v === 'string';
}

function checkSettings(c: Checker, v: unknown): void {
  if (!Array.isArray(v)) {
    c.add('invalid-type', 'settings', 'settings : une liste est attendue.');
    return;
  }
  const keys = new Set<unknown>();
  v.forEach((s, i) => {
    checkSetting(c, s, `settings[${i}]`);
    const key = isObj(s) ? s.key : undefined;
    if (key !== undefined && keys.has(key)) c.add('duplicate-setting', `settings[${i}].key`, `Réglage en double : « ${String(key)} ».`);
    keys.add(key);
  });
}

/** Vérifie un manifeste déjà lu (objet JSON). */
export function validateManifest(manifest: unknown, opts: ValidateOptions = {}): ValidationResult {
  const c = new Checker();
  if (!isObj(manifest)) {
    c.add('invalid-type', '', 'Le manifeste est un objet JSON.');
    return { ok: false, issues: c.issues };
  }
  const m = manifest;
  c.fields(m, MANIFEST_FIELDS, '');
  c.required(m, REQUIRED_FIELDS, '');
  if (m.$schema !== undefined && typeof m.$schema !== 'string') c.add('invalid-type', '$schema', '$schema : une adresse est attendue.');
  if (m.id !== undefined) checkId(c, m.id, opts);
  if (m.version !== undefined && !isVersion(m.version)) c.add('invalid-version', 'version', 'Version invalide (semver attendu : 1.2.0).');
  if (m.engines !== undefined) checkEngines(c, m.engines);
  const level = has(PLUGIN_LEVELS, m.level) ? (m.level as PluginLevel) : undefined;
  if (m.level !== undefined && !level) c.add('unknown-level', 'level', `Niveau inconnu ; permis : ${PLUGIN_LEVELS.join(', ')}.`);
  if (m.contributes !== undefined) checkContributes(c, m.contributes, level);
  if (m.permissions !== undefined) checkPermissions(c, m.permissions, level);
  checkWebViews(c, m);
  checkReads(c, m);
  if (m.dependencies !== undefined) checkDependencies(c, m.dependencies, m.id);
  if (m.settings !== undefined) checkSettings(c, m.settings);
  if (m.i18n !== undefined && !isPluginPath(m.i18n, true)) c.add('invalid-path', 'i18n', 'i18n : dossier relatif au plugin attendu (i18n/).');
  return { ok: c.issues.length === 0, issues: c.issues };
}

/**
 * Textes qu'un manifeste valide demande au catalogue de chaque langue obligatoire : le nom du plugin, ceux des tags
 * et des infos déclarés, les libellés des réglages et de leurs valeurs.
 */
export function requiredTexts(m: PluginManifest): string[] {
  const keys = new Set<string>(['plugin.name']);
  for (const kind of CODE_CONTRIBUTIONS) {
    const list = (m.contributes[kind] ?? []) as { tags?: string[]; infos?: Record<string, unknown> }[];
    for (const e of list) {
      for (const t of e.tags ?? []) keys.add(`tags.${t}`);
      for (const id of Object.keys(e.infos ?? {})) keys.add(`infos.${id}`);
    }
  }
  for (const s of m.settings ?? []) {
    keys.add(`settings.${s.key}.label`);
    for (const o of s.options ?? []) keys.add(`settings.${s.key}.options.${o}`);
  }
  return [...keys];
}

/** Fichiers que le manifeste déclare (`main` et `file` des contributions), relatifs au dossier du plugin. */
export function declaredFiles(m: PluginManifest): { path: string; file: string }[] {
  const out: { path: string; file: string }[] = [];
  for (const kind of CONTRIBUTION_KINDS) {
    const list: { main?: string; file?: string }[] = m.contributes[kind] ?? [];
    list.forEach((e, i) => {
      const key = isCodeKind(kind) ? 'main' : 'file';
      const file = e[key];
      if (file) out.push({ path: `contributes.${kind}[${i}].${key}`, file });
    });
  }
  return out;
}
