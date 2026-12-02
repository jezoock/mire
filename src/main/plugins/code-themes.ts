/**
 * Thèmes avec leur propre code (P4-27, D-23) : contributions `themes` des plugins actifs qui désignent une page
 * d'entrée (`entry`). Le SDK a vérifié le manifeste (page `.html` relative, niveau `code` au moins) ; ici, le niveau
 * est revérifié d'après le plugin actif, et le dossier du plugin est pris par son chemin réel. Le protocole
 * `mire-theme://` (`theme-protocol.ts`) ne sert que ces thèmes ; un thème sans page d'entrée reste un thème de
 * données (P5-10).
 */
import fs from 'node:fs';
import type { PluginLevel } from '@mire/plugin-sdk';
import type { ContributionEntry } from './registry.ts';
import type { CodeTheme } from './theme-protocol.ts';

/** Ce que la lecture a besoin de savoir d'un plugin actif. */
export interface ThemePluginInfo {
  dir: string;
  level: PluginLevel;
  hosts: readonly string[];
}

const realDir = (dir: string): string | null => {
  try {
    return fs.realpathSync(dir);
  } catch {
    return null;
  }
};

/** Thèmes avec code des contributions actives, dans l'ordre d'activation ; un identifiant déjà pris est écarté. */
export function readCodeThemes(entries: readonly ContributionEntry[], plugin: (id: string) => ThemePluginInfo | null): CodeTheme[] {
  const out: CodeTheme[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    if (e.kind !== 'themes' || seen.has(e.id)) continue;
    seen.add(e.id);
    const entry = e.declaration.entry;
    const p = plugin(e.pluginId);
    if (typeof entry !== 'string' || !p || p.level === 'data') continue;
    const root = realDir(p.dir);
    if (root) out.push({ id: e.id, plugin: e.pluginId, root, entry, hosts: [...p.hosts] });
  }
  return out;
}
