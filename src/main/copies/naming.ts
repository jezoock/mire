/**
 * Nom du fichier d'une copie (P7-08). Tout vient d'un tiers (titre d'une source, réponse d'un serveur) : le nom est
 * réduit à un nom simple, et l'extension est toujours l'une de celles de la bibliothèque, jamais celle d'un programme.
 */
import path from 'node:path';
import { KIND, safeDecode, safeFileName, type MediaKind } from '@mire/shared';

/** Dossier des copies, dans le dossier de la bibliothèque : un nom fixe, il ne suit pas la langue. */
export const COPIES_FOLDER = 'Mire';

/** Taille d'un nom sans extension, en octets UTF-8 : un système de fichiers en accepte 255, numéro et extension compris. */
export const NAME_BYTES = 180;

// Un SVG est un document, qui peut porter des scripts : jamais copié.
const EXCLUDED = new Set(['.svg']);

/** Extension d'après le type de contenu. */
const TYPES: Readonly<Record<string, string>> = {
  'video/mp4': '.mp4',
  'application/mp4': '.mp4',
  'video/x-m4v': '.m4v',
  'video/x-matroska': '.mkv',
  'video/matroska': '.mkv',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/ogg': '.ogv',
  'video/x-msvideo': '.avi',
  'video/avi': '.avi',
  'video/x-ms-wmv': '.wmv',
  'video/x-flv': '.flv',
  'video/mp2t': '.ts',
  'video/mpeg': '.mpg',
  'video/3gpp': '.3gp',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/mpeg3': '.mp3',
  'audio/x-mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/m4a': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/aac': '.aac',
  'audio/aacp': '.aac',
  'audio/x-aac': '.aac',
  'audio/ogg': '.ogg',
  'application/ogg': '.ogg',
  'audio/opus': '.opus',
  'audio/flac': '.flac',
  'audio/x-flac': '.flac',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/wave': '.wav',
  'audio/vnd.wave': '.wav',
  'audio/aiff': '.aiff',
  'audio/x-aiff': '.aiff',
  'audio/x-ms-wma': '.wma',
  'audio/x-matroska': '.mka',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/bmp': '.bmp',
  'image/avif': '.avif',
  'image/tiff': '.tif',
  'image/heic': '.heic',
};

/** Types qui ne disent rien du contenu : l'extension de l'adresse décide. */
const GENERIC = new Set([
  '',
  'application/octet-stream',
  'binary/octet-stream',
  'application/force-download',
  'application/x-download',
  'application/download',
]);

/** Extension d'un fichier de la bibliothèque qu'une copie peut porter, ou `null`. */
export function mediaExtension(name: string): string | null {
  const ext = path.posix.extname(name).toLowerCase();
  return Object.hasOwn(KIND, ext) && !EXCLUDED.has(ext) ? ext : null;
}

function extensionOfUrl(url: string): string | null {
  try {
    return mediaExtension(safeDecode(new URL(url).pathname));
  } catch {
    return null;
  }
}

/**
 * Extension d'une copie, ou `null` si la réponse n'est pas un média connu (page de connexion en HTML, archive,
 * programme…). Le type de contenu décide ; l'extension d'une des adresses (`urls`, dans l'ordre) précise un type de la
 * même nature (`audio/ogg` pour un `.opus`) ou remplace un type qui ne dit rien.
 */
export function copyExtension(contentType: string | null, urls: readonly string[]): string | null {
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
  const fromUrl = urls.map(extensionOfUrl).find((e) => e !== null) ?? null;
  const known = Object.hasOwn(TYPES, type) ? TYPES[type] : null;
  if (known) return fromUrl && KIND[fromUrl] === KIND[known] ? fromUrl : known;
  return GENERIC.has(type) || /^(audio|video|image)\//.test(type) ? fromUrl : null;
}

export const kindOfExtension = (ext: string): MediaKind => KIND[ext];

/** Début d'un texte, par caractères entiers, sans dépasser `max` octets. */
function cutBytes(s: string, max: number): string {
  let out = '';
  let bytes = 0;
  for (const c of s) {
    bytes += Buffer.byteLength(c);
    if (bytes > max) break;
    out += c;
  }
  return out;
}

/** Noms réservés de Windows, avec ou sans extension (`con`, `lpt1.mp3`). */
const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i;

/**
 * Nom simple d'un fichier ou d'un dossier, accepté par tous les systèmes : ni séparateur, ni `..`, ni caractère de
 * contrôle ou de sens d'écriture (il cacherait la vraie extension), ni point ou espace au bord. `''` s'il ne reste rien.
 */
export function cleanName(raw: unknown): string {
  const text = String(raw ?? '')
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\s+/g, ' ');
  const bare = (s: string) => s.replace(/^[\s.]+|[\s.]+$/g, '');
  const name = bare(cutBytes(bare(safeFileName(text, { max: Infinity, fallback: ' ' })), NAME_BYTES));
  return RESERVED.test(name) ? `_${name}` : name;
}

/** Nom du fichier d'une copie : celui de l'élément, sans une extension connue qu'il porterait déjà. */
export function copyFileName(name: string, ext: string, n = 1): string {
  const known = mediaExtension(name);
  const base = cleanName(known ? name.slice(0, -known.length) : name) || COPIES_FOLDER;
  return `${base}${n > 1 ? ` (${n})` : ''}${ext}`;
}
