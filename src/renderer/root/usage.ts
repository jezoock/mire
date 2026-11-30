/**
 * Racine de composition, données d'usage : « Reprendre » et recherches récentes. Les listes sont tenues par le
 * processus principal (usage.json) ; la copie locale (`S.usage`) est mise à jour tout de suite pour l'affichage.
 */
import type { LegacyUsage, RecentEntry } from '@mire/shared/ipc';
import { S } from '../state/index.ts';
import { api } from '../api/index.ts';
import type { Data } from '../controllers/types.ts';
import { isLegacyUsageKey, legacyUsageOf, recentEntry, withQuery, withRecent } from './model.ts';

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
