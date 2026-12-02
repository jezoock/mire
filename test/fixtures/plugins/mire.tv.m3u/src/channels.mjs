/**
 * Chaînes d'une liste (reprise du cœur de Mire, `src/main/tv/channels.ts`, avant P5-06) : qualité d'un flux,
 * regroupement des variantes d'une même chaîne (HD, SD, bas débit) et variante préférée.
 */

/** Qualité d'un flux, déduite de son libellé ou de son adresse (`flavour=` des Freebox). */
export function qualityOf(label, url) {
  const s = `${label} ${url}`.toLowerCase();
  if (/flavour=hd|\b(hd|fhd|uhd|4k)\b/.test(s)) return 'hd';
  if (/flavour=ld|bas d[ée]bit|\bld\b/.test(s)) return 'ld';
  if (/flavour=sd|\bsd\b|standard/.test(s)) return 'sd';
  return 'other';
}

/** Chaînes d'une liste : variantes regroupées sous un même numéro et un même nom, triées par numéro puis par nom. */
export function groupChannels(entries) {
  const map = new Map();
  for (const e of entries) {
    let num = e.chno;
    let name = e.title || e.url;
    const m = /^(\d+)\s*[-.]\s*(.+)$/.exec(name);
    if (m) {
      num = num || m[1];
      name = m[2];
    }
    let label = '';
    const v = /\s*\(([^)]*)\)\s*$/.exec(name);
    if (v) {
      label = v[1].trim();
      name = name.slice(0, v.index).trim();
    }
    const key = `${num || ''}|${name.toLowerCase()}`;
    if (!map.has(key)) {
      const n = num ? Number.parseInt(num, 10) : NaN;
      map.set(key, { number: Number.isFinite(n) ? n : null, name, logo: e.logo, group: e.group, variants: [] });
    }
    map.get(key).variants.push({ label, url: e.url, q: qualityOf(label, e.url) });
  }
  return [...map.values()].sort((a, b) => {
    if (a.number != null && b.number != null) return a.number - b.number;
    if (a.number != null) return -1;
    if (b.number != null) return 1;
    return a.name.localeCompare(b.name, 'fr');
  });
}

/** Ordre de préférence des qualités : HD d'abord, puis la plus proche (qualité préférée du cœur avant P5-06). */
export const QUALITY_ORDER = ['hd', 'sd', 'other', 'ld'];

/** Variante à regarder : la meilleure qualité, la première de la liste à qualité égale ; `null` sans flux. */
export function pickVariant(variants) {
  const rank = (v) => {
    const i = QUALITY_ORDER.indexOf(v.q);
    return i < 0 ? QUALITY_ORDER.length : i;
  };
  return [...variants].sort((a, b) => rank(a) - rank(b))[0] ?? null;
}
