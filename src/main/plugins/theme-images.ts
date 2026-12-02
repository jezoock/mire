/**
 * Images des éléments servies aux thèmes avec code (P4-27b) : le cadre d'un thème n'a ni `media://` ni accès au disque.
 * L'interface demande, pour un thème et des éléments désignés par leur clé du catalogue, des adresses
 * `mire-theme://<thème>/_core/image/<jeton>` ; le jeton, aléatoire, n'est valable que pour ce thème et désigne un
 * fichier choisi ici, d'après l'élément, jamais d'après un chemin venu de l'interface.
 *
 * Vérifié à la délivrance du jeton, puis de nouveau à chaque requête : thème avec code actif, champ d'image connu,
 * chemin absolu, autorisé par la politique d'accès (dossiers de la bibliothèque, images en cache), sans lien
 * symbolique, extension d'image d'une liste fermée (ni SVG, ni autre), fichier ordinaire de taille bornée.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { THEME_IMAGE_FIELDS } from '../../../packages/plugin-sdk/src/theme-api.ts';
import type { CodeTheme } from './theme-protocol.ts';

/** Taille maximale d'une image servie (16 Mio). */
export const THEME_IMAGE_MAX = 16 * 1024 * 1024;
/** Images demandées en une fois, au plus. */
export const THEME_IMAGE_BATCH = 500;
/** Jetons gardés, au plus (au-delà, les plus anciens ne répondent plus). */
export const THEME_IMAGE_TOKENS = 20_000;
/** Longueur d'une clé du catalogue. */
const KEY_MAX = 4096;

export const THEME_IMAGE_TYPES: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
};

const TOKEN_RE = /^[0-9a-f]{32}$/;

export interface ThemeImagesDeps {
  /** Thème avec code actif, ou `null`. */
  theme(id: string): CodeTheme | null;
  /** Élément du catalogue (ses images effectives), ou `null`. */
  element(key: string): { images?: object } | null;
  /** Politique d'accès : l'interface peut-elle lire ce fichier ? */
  allowed(file: string): boolean;
  randomId?(): string;
}

export interface ThemeImageFile {
  file: string;
  size: number;
  type: string;
}

/** Fichier d'image servable, ou `null` : chemin absolu, autorisé, sans lien, type et taille vérifiés. */
function checkImage(file: unknown, allowed: (file: string) => boolean): ThemeImageFile | null {
  if (typeof file !== 'string' || !path.isAbsolute(file) || file.includes('\0')) return null;
  const type = THEME_IMAGE_TYPES[path.extname(file).toLowerCase()];
  if (!type || !allowed(file)) return null;
  try {
    const wanted = path.resolve(file);
    // Aucun lien : le chemin réel est exactement le chemin désigné.
    if (fs.realpathSync(wanted) !== wanted) return null;
    const stat = fs.statSync(wanted);
    if (!stat.isFile() || stat.size > THEME_IMAGE_MAX) return null;
    return { file: wanted, size: stat.size, type };
  } catch {
    return null;
  }
}

export function createThemeImages(deps: ThemeImagesDeps) {
  const randomId = deps.randomId ?? (() => crypto.randomBytes(16).toString('hex'));
  const tokens = new Map<string, { theme: string; file: string }>();
  const byFile = new Map<string, string>();

  function tokenFor(theme: string, file: string): string {
    const ref = `${theme}\0${file}`;
    const known = byFile.get(ref);
    if (known) return known;
    if (tokens.size >= THEME_IMAGE_TOKENS) {
      const [oldest, old] = tokens.entries().next().value!;
      tokens.delete(oldest);
      byFile.delete(`${old.theme}\0${old.file}`);
    }
    const token = randomId();
    tokens.set(token, { theme, file });
    byFile.set(ref, token);
    return token;
  }

  return {
    /**
     * Adresses des images demandées pour un thème (même ordre ; `null` : pas d'image servable) ; `null` si les
     * arguments sont refusés (thème inconnu ou sans code, liste mal formée ou trop longue).
     */
    issue(themeArg: unknown, refsArg: unknown): (string | null)[] | null {
      if (typeof themeArg !== 'string' || !deps.theme(themeArg)) return null;
      if (!Array.isArray(refsArg) || refsArg.length > THEME_IMAGE_BATCH) return null;
      const refs = refsArg as unknown[];
      if (!refs.every((r) => typeof r === 'object' && r !== null && !Array.isArray(r))) return null;
      return refs.map((r) => {
        const { key, field } = r as Record<string, unknown>;
        if (typeof key !== 'string' || !key || key.length > KEY_MAX) return null;
        if (typeof field !== 'string' || !(THEME_IMAGE_FIELDS as readonly string[]).includes(field)) return null;
        const images = deps.element(key)?.images as Record<string, unknown> | undefined;
        const image = checkImage(images?.[field], deps.allowed);
        return image ? `mire-theme://${themeArg}/_core/image/${tokenFor(themeArg, image.file)}` : null;
      });
    },
    /** Fichier d'un jeton, pour ce thème seulement, vérifié de nouveau ; `null` sinon. */
    resolve(theme: string, token: string): ThemeImageFile | null {
      if (!TOKEN_RE.test(token)) return null;
      const t = tokens.get(token);
      if (!t || t.theme !== theme || !deps.theme(theme)) return null;
      return checkImage(t.file, deps.allowed);
    },
  };
}

export type ThemeImages = ReturnType<typeof createThemeImages>;
