'use strict';
/**
 * Contrastes WCAG 2 (P4-24b) : luminance relative, rapport de contraste, et paires de jetons d'une palette à vérifier
 * (texte sur fond, texte secondaire, anneau de focus). L'anneau suit la règle de l'habillage du cœur
 * (`mire-app/_shell.scss`) : `color-mix(in srgb, var(--ring-from, var(--accent)) var(--ring-mix), #000)`.
 */

// Seuils WCAG AA : texte courant ; grands textes et éléments graphiques (contour de focus).
const AA_TEXT = 4.5;
const AA_LARGE = 3;

const ACCENTS = ['bar-white', 'bar-yellow', 'bar-cyan', 'bar-green', 'bar-magenta', 'bar-red', 'bar-blue'];
const BACKGROUNDS = ['bg', 'bg-rail', 'surface', 'surface-2'];

function parseHex(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) throw new Error(`Couleur attendue en #rrggbb : ${hex}`);
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
}

const toHex = (rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

function luminance(hex) {
  const [r, g, b] = parseHex(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Mélange sRGB d'une couleur avec du noir, comme `color-mix(in srgb, couleur p%, #000)`. */
function mixWithBlack(hex, percent) {
  return toHex(parseHex(hex).map((v) => Math.round((v * percent) / 100)));
}

/** Jetons d'un fichier de palette du cœur (`[data-palette='id'] { --jeton: valeur; }`). */
function tokensFromCss(css) {
  const tokens = {};
  for (const m of css.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) tokens[m[1]] = m[2].trim();
  return tokens;
}

/**
 * Paires à vérifier pour une palette : texte et texte secondaire sur chaque fond (4,5:1), anneau de focus de chaque
 * accent de section sur le fond et les surfaces (3:1). Les jetons absents prennent la valeur de `defaults`.
 */
function palettePairs(tokens, defaults = {}) {
  const t = (k) => tokens[k] ?? defaults[k];
  const pairs = [];
  for (const fg of ['text', 'muted']) {
    for (const bg of BACKGROUNDS) pairs.push({ label: `${fg} / ${bg}`, fg: t(fg), bg: t(bg), min: AA_TEXT });
  }
  const mix = parseInt(t('ring-mix') ?? '100%', 10);
  for (const accent of ACCENTS) {
    const ring = mixWithBlack(tokens['ring-from'] ?? t(accent), mix);
    for (const bg of ['bg', 'surface']) pairs.push({ label: `focus (${accent}) / ${bg}`, fg: ring, bg: t(bg), min: AA_LARGE });
  }
  return pairs.map((p) => ({ ...p, ratio: contrastRatio(p.fg, p.bg) }));
}

module.exports = { AA_TEXT, AA_LARGE, luminance, contrastRatio, mixWithBlack, tokensFromCss, palettePairs };
