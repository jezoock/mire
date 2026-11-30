/**
 * Racine de composition, données d'usage : « Reprendre » et recherches récentes. Les listes sont tenues par le
 * processus principal (usage.json) ; la copie locale (`S.usage`) est mise à jour tout de suite pour l'affichage.
 */
import { fold } from '@mire/shared';
import type { LegacyUsage, RecentEntry } from '@mire/shared/ipc';
import { S } from '../state/index.ts';
import { api } from '../api/index.ts';
import type { Data } from '../controllers/types.ts';

/** Champs d'un élément gardés dans « Reprendre ». */
const RECENT_FIELDS = ['path', 'name', 'kind', 'ext', 'cover', 'fanart', 'native', 'folder', 'dir', 'remote'] as const;
/** Longueur de « Reprendre » et des recherches récentes. */
const MAX_RECENT = 18;
const MAX_QUERIES = 10;

/** Entrée de « Reprendre » pour un élément lu (champs absents à `null`). */
export const recentEntry = (it: Data): RecentEntry => Object.fromEntries(RECENT_FIELDS.map((k) => [k, it[k] ?? null])) as RecentEntry;

/** « Reprendre » avec cette entrée en tête (une seule fois par chemin). */
export const withRecent = (list: RecentEntry[], entry: RecentEntry): RecentEntry[] =>
  [entry, ...list.filter((x) => x.path !== entry.path)].slice(0, MAX_RECENT);

/** Recherches récentes avec celle-ci en tête (sans doublon, casse et accents ignorés). */
export const withQuery = (list: string[], q: string): string[] => [q, ...list.filter((x) => fold(x) !== fold(q))].slice(0, MAX_QUERIES);

export function getRecent(): RecentEntry[] {
  return S.usage.recent;
}

export function addRecent(it: Data): void {
  const entry = recentEntry(it);
  S.usage.recent = withRecent(getRecent(), entry);
  void api.usageAddRecent(entry);
}

export function removeRecent(p: string): void {
  S.usage.recent = getRecent().filter((x) => x.path !== p);
  void api.usageRemoveRecent(p);
}

export function getQueries(): string[] {
  return S.usage.queries;
}

export function rememberQuery(q: string): void {
  if (!q) return;
  S.usage.queries = withQuery(getQueries(), q);
  void api.usageAddQuery(q);
}

/** Clé du localStorage laissée par une version précédente (données d'usage à migrer). */
export const isLegacyUsageKey = (k: string): boolean => ['recent', 'queries', 'volume'].includes(k) || k.startsWith('resume:');

/** Données d'usage d'une version précédente lues dans le stockage ; `null` s'il n'y en a pas. */
export function legacyUsageOf(storage: Pick<Storage, 'getItem'>, keys: string[]): LegacyUsage | null {
  if (!keys.some(isLegacyUsageKey)) return null;
  const json = (k: string) => {
    try {
      return JSON.parse(storage.getItem(k) || 'null');
    } catch {
      return null;
    }
  };
  const resume = Object.fromEntries(keys.filter((k) => k.startsWith('resume:')).map((k) => [k.slice(7), storage.getItem(k)]));
  return { recent: json('recent'), queries: json('queries'), volume: storage.getItem('volume'), resume } as LegacyUsage;
}

// Données d'usage laissées dans le localStorage par une version précédente : envoyées une seule fois au processus
// principal, puis retirées. En cas d'échec, elles restent pour le lancement suivant.
async function migrateLocalUsage(): Promise<Data | null> {
  let legacy: LegacyUsage | null;
  try {
    legacy = legacyUsageOf(localStorage, Object.keys(localStorage));
  } catch {
    return null;
  }
  if (!legacy) return null;
  const r = (await api.usageMigrate(legacy)) as Data | null;
  if (!r || r.ok === false) return null;
  try {
    for (const k of Object.keys(localStorage)) if (isLegacyUsageKey(k)) localStorage.removeItem(k);
  } catch {
    /* rien */
  }
  return r;
}

/** Lit les données d'usage (après la migration éventuelle de celles d'une version précédente). */
export async function loadUsage(): Promise<void> {
  const r = (await migrateLocalUsage()) || ((await api.usageGet()) as Data | null);
  if (r && r.ok !== false) S.usage = { recent: r.recent || [], volume: r.volume ?? 0.9, queries: r.queries || [] };
}
