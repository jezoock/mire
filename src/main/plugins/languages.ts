/**
 * Packs de langue des plugins actifs (contribution de données `languages`, P5-08, D-20). Le catalogue d'un pack est lu
 * contre le catalogue anglais de Mire (`readLanguageCatalog` du SDK) : seuls les textes dont la clé existe en anglais,
 * avec la même forme et les mêmes variables, sont retenus ; les autres s'affichent en anglais. Ce sont des textes,
 * jamais du HTML : l'interface les pose comme texte. Un pack ne remplace pas une langue du cœur (l'anglais, et le
 * français tant que son catalogue y reste) ; entre deux packs de la même langue, le premier activé l'emporte.
 */
import { BUILTIN_CATALOGS, type Catalog } from '@mire/shared/i18n';
// Sources du SDK plutôt que son paquet : son dist/ n'est construit que pour son archive (les tests lisent les sources).
import { readLanguageCatalog } from '../../../packages/plugin-sdk/src/languages.ts';
import type { ContributionEntry } from './registry.ts';

/** Langue apportée par un pack actif. */
export interface PluginLanguage {
  code: string;
  /** Nom de la langue dans cette langue (`meta.name`). */
  name: string;
  plugin: string;
  /** Catalogue vérifié (textes retenus seulement). */
  catalog: Catalog;
}

/** Langue d'une contribution `languages`, ou `null` si son catalogue ne convient pas. */
export function readPluginLanguage(entry: ContributionEntry, reference: Catalog = BUILTIN_CATALOGS.en!): PluginLanguage | null {
  if (entry.kind !== 'languages') return null;
  const { catalog } = readLanguageCatalog(entry.data, reference, entry.id);
  if (!catalog) return null;
  return { code: catalog.meta.code, name: catalog.meta.name, plugin: entry.pluginId, catalog: catalog as Catalog };
}

/** Langues des packs actifs, dans l'ordre d'activation ; une langue du cœur ou déjà apportée est écartée. */
export function readPluginLanguages(entries: readonly ContributionEntry[], core: readonly string[] = Object.keys(BUILTIN_CATALOGS)): PluginLanguage[] {
  const seen = new Set(core);
  return entries.flatMap((e) => {
    const l = readPluginLanguage(e);
    if (!l || seen.has(l.code)) return [];
    seen.add(l.code);
    return [l];
  });
}
