/**
 * Console ajoutée par un plugin (contribution de données `systems`, P6-25a) : une console par contribution. Fichier :
 *
 *   { "libretro": "Bandai - WonderSwan", "name": "WonderSwan", "extensions": [".ws"],
 *     "aliases": ["wonderswan"], "bios": ["bios.bin"] }
 *
 * - `libretro` : identifiant de la console, le nom libretro du système quand il existe (il sert aux jaquettes et aux
 *   sites de jeux) ; c'est lui que désignent les consoles d'un émulateur (`consoles[].libretro` d'une contribution
 *   `apps`). Lettres, chiffres, espaces simples et `.,'&+()!-`, 64 caractères au plus ;
 * - `name` : nom court affiché (« WonderSwan »), 40 caractères au plus ;
 * - `extensions` (facultatif) : extensions propres à la console, en minuscules avec le point, 16 au plus : elles
 *   suffisent à reconnaître un jeu ;
 * - `aliases` (facultatif) : mots qui reconnaissent la console dans le nom d'une console ou de son programme (mots
 *   entiers, sans distinction de casse ; jamais une expression régulière), 8 au plus ;
 * - `bios` (facultatif) : noms des fichiers de BIOS ou de firmware que l'utilisateur doit fournir, 16 au plus. Mire ne
 *   fournit jamais de BIOS, de firmware ni de clés (D-21) : une console ne porte que ces rappels, et le texte
 *   facultatif `systems.<contribution>.bios` des textes du plugin.
 *
 * Validation stricte : un champ inconnu ou invalide refuse la console entière.
 */
import type { ValidationIssue } from './validate.ts';

/** Champs d'une console, liste fermée. */
export const SYSTEM_FIELDS = ['libretro', 'name', 'extensions', 'aliases', 'bios'] as const;

export const MAX_SYSTEM_ID = 64;
export const MAX_SYSTEM_NAME = 40;
export const MAX_SYSTEM_EXTENSIONS = 16;
export const MAX_SYSTEM_ALIASES = 8;
export const MAX_SYSTEM_BIOS = 16;

const ID_RE = /^[A-Za-z0-9](?:[A-Za-z0-9 .,'&+()!-]*[A-Za-z0-9).!])?$/;
const EXT_RE = /^\.[a-z0-9]{1,8}$/;
const ALIAS_RE = /^[a-z0-9](?:[a-z0-9 +.-]{0,30}[a-z0-9+])?$/;
const CONTROL = /[\p{Cc}\p{Cf}]/u;
const BAD_FILE = /[<>:"/\\|?*]/;

/** Console lue dans une contribution `systems`. */
export interface SystemData {
  libretro: string;
  name: string;
  extensions: string[];
  aliases: string[];
  bios: string[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Nom de fichier sûr : ni vide, ni `.`/`..`, ni séparateur, ni caractère interdit. */
const isFileName = (v: unknown): v is string =>
  typeof v === 'string' && v.trim() === v && !!v && v.length <= 64 && v !== '.' && v !== '..' && !CONTROL.test(v) && !BAD_FILE.test(v);

/** Liste facultative de textes uniques, chacun accepté par `ok`. */
function readList(d: Record<string, unknown>, key: string, max: number, ok: (v: unknown) => boolean, issues: ValidationIssue[], what: string): string[] {
  const v = d[key];
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max) {
    issues.push({ code: 'invalid-system', path: key, message: `${key} : liste de ${max} ${what} au plus.` });
    return [];
  }
  v.forEach((x, i) => {
    if (!ok(x)) issues.push({ code: 'invalid-system', path: `${key}[${i}]`, message: `${key}[${i}] : ${what} invalide.` });
  });
  if (new Set(v).size !== v.length) issues.push({ code: 'invalid-system', path: key, message: `${key} : valeur en double.` });
  return v.filter((x): x is string => typeof x === 'string');
}

/**
 * Lit une console (contenu du fichier d'une contribution `systems`). `system` vaut `null` dès qu'il y a un problème ;
 * `issues` les décrit (chemins relatifs au fichier).
 */
export function readSystemData(d: unknown): { system: SystemData | null; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  if (!isRecord(d)) return { system: null, issues: [{ code: 'invalid-system', path: '', message: 'La console doit être un objet.' }] };
  for (const key of Object.keys(d)) {
    if (!(SYSTEM_FIELDS as readonly string[]).includes(key)) issues.push({ code: 'unknown-field', path: key, message: `Champ inconnu : « ${key} ».` });
  }
  const id = d.libretro;
  if (typeof id !== 'string' || id.length > MAX_SYSTEM_ID || !ID_RE.test(id) || id.includes('  '))
    issues.push({
      code: 'invalid-system',
      path: 'libretro',
      message: `libretro : identifiant de ${MAX_SYSTEM_ID} caractères au plus (lettres, chiffres, espaces simples, .,'&+()!-).`,
    });
  const name = d.name;
  if (typeof name !== 'string' || !name.trim() || name.trim() !== name || name.length > MAX_SYSTEM_NAME || CONTROL.test(name) || /[<>]/.test(name))
    issues.push({ code: 'invalid-system', path: 'name', message: `name : nom de ${MAX_SYSTEM_NAME} caractères au plus, sans balise.` });
  const extensions = readList(d, 'extensions', MAX_SYSTEM_EXTENSIONS, (x) => typeof x === 'string' && EXT_RE.test(x), issues, 'extensions (.ws)');
  const aliases = readList(
    d,
    'aliases',
    MAX_SYSTEM_ALIASES,
    (x) => typeof x === 'string' && ALIAS_RE.test(x) && !x.includes('  '),
    issues,
    'mots (minuscules)',
  );
  const bios = readList(d, 'bios', MAX_SYSTEM_BIOS, isFileName, issues, 'noms de fichiers');
  if (issues.length) return { system: null, issues };
  return { system: { libretro: id as string, name: name as string, extensions, aliases, bios }, issues };
}
