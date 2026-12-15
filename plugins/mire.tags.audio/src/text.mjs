// Textes des tags : Latin-1, UTF-16 (avec ou sans marque d'ordre des octets) et UTF-8, décodés ici sans dépendre des
// jeux de caractères connus du moteur JavaScript ; puis nettoyés et bornés.
import { LIMITS } from './reader.mjs';

const CHUNK = 8192;

/** Latin-1 (ISO-8859-1) : un octet, un caractère. */
export function latin1(b) {
  let s = '';
  for (let i = 0; i < b.length; i += CHUNK) s += String.fromCharCode(...b.subarray(i, i + CHUNK));
  return s;
}

/**
 * UTF-16 : petit-boutiste par défaut (`le`), ou selon la marque d'ordre des octets, qui peut revenir devant chaque
 * valeur (ID3v2 sépare ses valeurs par un caractère nul). Un octet seul à la fin est ignoré.
 */
export function utf16(b, le = true) {
  const units = [];
  let little = le;
  for (let i = 0; i + 1 < b.length; i += 2) {
    const u = little ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1];
    if (u === 0xfeff) continue;
    if (u === 0xfffe) {
      little = !little;
      continue;
    }
    units.push(u);
  }
  let s = '';
  for (let i = 0; i < units.length; i += CHUNK) s += String.fromCharCode(...units.slice(i, i + CHUNK));
  return s;
}

const decoder = new TextDecoder('utf-8');
/** UTF-8 ; une suite invalide devient le caractère de remplacement. */
export const utf8 = (b) => decoder.decode(b);

/** Texte d'un encodage ID3v2 : 0 Latin-1, 1 UTF-16 avec marque, 2 UTF-16 gros-boutiste, 3 UTF-8. */
export function decodeId3(encoding, b) {
  if (encoding === 1) return utf16(b, true);
  if (encoding === 2) return utf16(b, false);
  if (encoding === 3) return utf8(b);
  return latin1(b);
}

// Caractères de contrôle (hors séparateur nul, traité à part) et marque d'ordre des octets.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0001-\u001f\u007f-\u009f\ufeff\ufffe]+/g;

/** Valeur nettoyée : sans caractères de contrôle ni espaces en trop, bornée ; `''` si rien ne reste. */
export function clean(s) {
  const t = String(s ?? '')
    .replaceAll('\u0000', ' ')
    .replace(CONTROL, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length <= LIMITS.value) return t;
  // Coupé sans séparer une paire de substitution.
  return Array.from(t.slice(0, LIMITS.value + 1))
    .slice(0, LIMITS.value)
    .join('')
    .trim();
}

/** Valeurs d'un texte à plusieurs valeurs séparées par un caractère nul (ID3v2.4) : nettoyées, sans vides. */
export const values = (s) =>
  String(s ?? '')
    .split('\u0000')
    .map(clean)
    .filter(Boolean);
