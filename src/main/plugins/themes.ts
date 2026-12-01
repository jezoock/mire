/**
 * Thèmes des plugins actifs (contribution de données `themes`, P5-10). Le cœur garde le moteur de thèmes (dans
 * l'interface) et un repli minimal ; un plugin apporte un `theme.json` (`@mire/shared`, `validateTheme`), jamais du
 * CSS ni du code. Même chemin que les palettes (`palettes.ts`) : le fichier désigné par le manifeste est lu par la
 * découverte des plugins (sous le dossier du plugin, lien qui en sort refusé, taille bornée), puis vérifié ici ;
 * l'interface ne reçoit que le thème vérifié.
 *
 * - `id` doit être celui de la contribution ;
 * - `name` et `description` : un texte, ou une clé (`{ "key": "themes.<id>.name" }`) lue sous
 *   `pluginTexts.<plugin>.<clé>` ; les textes ne sont jamais interprétés comme du HTML ;
 * - les fichiers du thème (polices, images, sons) ne sont pas encore servis à l'interface pour un plugin : ces champs
 *   sont retirés (le thème garde ses familles de polices de repli), avec une entrée de journal ;
 * - un thème intégré au cœur (`CORE_THEMES`) ne peut pas être remplacé ; le thème `mire` (thème par défaut) ne vient
 *   que du plugin inclus `mire.theme.mire` ; entre deux plugins, le premier activé l'emporte ;
 * - un thème invalide est ignoré, avec une entrée de journal, sans écarter les autres.
 */
import { CORE_THEMES, DEFAULT_THEME, MIRE_THEME_PLUGIN, validateTheme } from '@mire/shared';
import type { ThemeDefinition } from '@mire/shared';
import type { PluginTheme } from '@mire/shared/ipc';
import type { ContributionEntry } from './registry.ts';
import { pluginTextPrefix } from './service.ts';

const TEXT_KEY_RE = /^[A-Za-z0-9_-]{1,32}(?:\.[A-Za-z0-9_-]{1,32}){0,3}$/;

type Log = (message: string) => void;
const defaultLog: Log = (message) => console.warn(message);

/** Nom ou description : un texte tel quel, une clé du plugin préfixée, ou `null` si la clé ne convient pas. */
function pluginText(value: ThemeDefinition['name'], prefix: string): ThemeDefinition['name'] | null {
  if (typeof value === 'string') return value;
  return TEXT_KEY_RE.test(value.key) ? { key: prefix + value.key } : null;
}

/** Retire les fichiers du thème (polices, images, sons) ; vrai s'il en avait. */
function withoutFiles(theme: ThemeDefinition): boolean {
  let had = Boolean(theme.images || theme.sounds);
  delete theme.images;
  delete theme.sounds;
  for (const role of ['body', 'heading'] as const) {
    const font = theme.fonts?.[role];
    if (!font?.file) continue;
    had = true;
    if (font.family) delete font.file;
    else delete theme.fonts![role];
  }
  if (theme.fonts && !theme.fonts.body && !theme.fonts.heading) delete theme.fonts;
  return had;
}

/** Thème d'une contribution `themes`, ou `null` s'il ne convient pas (avec une entrée de journal). */
export function readPluginTheme(entry: ContributionEntry, log: Log = defaultLog): PluginTheme | null {
  if (entry.kind !== 'themes') return null;
  const warn = (why: string) => log(`Thème « ${entry.id} » du plugin ${entry.pluginId} ignoré : ${why}.`);
  if ((CORE_THEMES as readonly string[]).includes(entry.id) || (entry.id === DEFAULT_THEME && entry.pluginId !== MIRE_THEME_PLUGIN)) {
    warn('identifiant réservé');
    return null;
  }
  const r = validateTheme(entry.data, entry.id);
  if (!r.ok) {
    warn(r.errors.join(', ') || 'fichier invalide');
    return null;
  }
  const theme = r.theme;
  const prefix = pluginTextPrefix(entry.pluginId);
  const name = pluginText(theme.name, prefix);
  const description = theme.description === undefined ? undefined : pluginText(theme.description, prefix);
  if (!name || description === null) {
    warn('clé de texte invalide');
    return null;
  }
  theme.name = name;
  if (description) theme.description = description;
  if (withoutFiles(theme)) log(`Thème « ${entry.id} » du plugin ${entry.pluginId} : ses fichiers (polices, images, sons) ne sont pas encore pris en charge.`);
  return { plugin: entry.pluginId, theme };
}

/** Thèmes des contributions actives, dans l'ordre d'activation ; un identifiant déjà pris est écarté. */
export function readPluginThemes(entries: readonly ContributionEntry[], log: Log = defaultLog): PluginTheme[] {
  const seen = new Set<string>();
  return entries.flatMap((e) => {
    const t = readPluginTheme(e, log);
    if (!t || seen.has(t.theme.id)) return [];
    seen.add(t.theme.id);
    return [t];
  });
}
