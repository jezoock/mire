/**
 * Consoles des plugins actifs (contribution de données `systems`, P6-25a). Forme et validation stricte du fichier :
 * `readSystemData` du SDK (`packages/plugin-sdk/src/systems.ts`). Le cœur les ajoute au référentiel des consoles
 * (`setPluginSystems` de `@mire/shared`), après les siennes :
 *
 * - une console du cœur ne se remplace jamais (identifiant comparé sans casse) : la console du plugin est refusée ;
 * - deux plugins qui déclarent la même console : celle des plugins inclus ou du dépôt officiel d'abord, puis par
 *   identifiant de plugin (ordre alphabétique), puis dans l'ordre des contributions ; la première l'emporte, les
 *   suivantes sont ignorées ;
 * - une extension déjà prise (cœur ou console gardée avant) est retirée de la console, qui reste ;
 * - 64 consoles de plugins au plus ;
 * - plugin désactivé ou retiré : ses consoles quittent le référentiel ; les jeux restent, avec leur info `system`
 *   devenue inconnue (comme pour une console qu'aucun référentiel ne connaît).
 *
 * Jeux rangés en dossier (`folderGame`, P7-10) : la console donne ses fichiers repères et ce que l'émulateur reçoit ;
 * seules les consoles des plugins en déclarent.
 *
 * Une console ne porte que des rappels de BIOS (noms de fichiers, texte `systems.<contribution>.bios` du plugin),
 * jamais de fichier (D-21).
 */
import { aliasPattern, isCoreSystem, PLUGIN_ALIAS_PRIORITY, SYSTEMS, systemById, type GameSystem } from '@mire/shared';
import { readSystemData } from '../../../packages/plugin-sdk/src/systems.ts';
import type { ContributionEntry } from './registry.ts';
import { pluginTextPrefix } from './service.ts';

export const MAX_PLUGIN_SYSTEMS = 64;

export interface ReadSystemsOptions {
  /** Plugin inclus ou du dépôt officiel : ses consoles passent avant celles des autres. */
  trusted?: (pluginId: string) => boolean;
  /** Console écartée ou retouchée : une entrée du journal du plugin. */
  log?: (pluginId: string, message: string) => void;
}

/** Consoles des contributions `systems` actives, vérifiées, dans l'ordre de la règle des doublons. */
export function readPluginSystems(entries: readonly ContributionEntry[], opts: ReadSystemsOptions = {}): GameSystem[] {
  const trusted = opts.trusted ?? (() => false);
  const log = opts.log ?? (() => {});
  const rank = (e: ContributionEntry) => (trusted(e.pluginId) ? 0 : 1);
  const sorted = entries
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => e.kind === 'systems')
    .sort((a, b) => rank(a.e) - rank(b.e) || (a.e.pluginId < b.e.pluginId ? -1 : a.e.pluginId > b.e.pluginId ? 1 : a.i - b.i));
  const owners = new Map<string, string>();
  const exts = new Set(SYSTEMS.flatMap((s) => s.extensions));
  const out: GameSystem[] = [];
  let priority = PLUGIN_ALIAS_PRIORITY;
  for (const { e } of sorted) {
    const where = `systems/${e.id}`;
    const { system, issues } = readSystemData(e.data);
    if (!system) {
      log(e.pluginId, `Console ${where} refusée : ${issues.map((i) => i.message).join(' ')}`);
      continue;
    }
    const key = system.libretro.toLowerCase();
    if (isCoreSystem(system.libretro)) {
      log(e.pluginId, `Console ${where} refusée : « ${system.libretro} » est une console de Mire, qu'un plugin ne remplace pas.`);
      continue;
    }
    const owner = owners.get(key);
    if (owner) {
      log(e.pluginId, `Console ${where} ignorée : « ${system.libretro} » est déjà ajoutée par ${owner}.`);
      continue;
    }
    if (out.length >= MAX_PLUGIN_SYSTEMS) {
      log(e.pluginId, `Console ${where} ignorée : ${MAX_PLUGIN_SYSTEMS} consoles de plugins au plus.`);
      continue;
    }
    const taken = system.extensions.filter((x) => exts.has(x));
    if (taken.length) log(e.pluginId, `Console ${where} : extensions déjà prises par une autre console, ignorées (${taken.join(', ')}).`);
    const extensions = system.extensions.filter((x) => !exts.has(x));
    for (const x of extensions) exts.add(x);
    owners.set(key, e.pluginId);
    out.push({
      id: system.libretro,
      name: system.name,
      extensions,
      aliases: system.aliases.map((w) => ({ pattern: aliasPattern(w), priority: priority++ })),
      plugin: e.pluginId,
      contribution: e.id,
      ...(system.bios.length ? { bios: system.bios } : {}),
      ...(system.folderGame ? { folderGame: system.folderGame } : {}),
    });
  }
  return out;
}

/** Empreinte d'une liste de consoles, pour ne signaler un changement que s'il y en a un. */
export const systemsPrint = (list: readonly GameSystem[]): string =>
  JSON.stringify(
    list.map((s) => [s.id, s.name, s.extensions, s.aliases.map((a) => a.pattern.source), s.plugin, s.contribution, s.bios ?? [], s.folderGame ?? null]),
  );

/**
 * Rappels de BIOS des consoles de plugins parmi `ids` (systèmes libretro des consoles d'un émulateur) : noms des
 * fichiers attendus, sans doublon, et textes `systems.<contribution>.bios` des plugins qui en ont un.
 */
export function biosReminders(ids: readonly string[], translate: (key: string) => string): { expected: string[]; hints: string[] } {
  const expected = new Set<string>();
  const hints: string[] = [];
  for (const id of new Set(ids)) {
    const s = systemById(id);
    if (!s?.plugin || !s.contribution) continue;
    for (const f of s.bios ?? []) expected.add(f);
    const key = `${pluginTextPrefix(s.plugin)}systems.${s.contribution}.bios`;
    const text = translate(key);
    if (text && text !== key && !hints.includes(text)) hints.push(text);
  }
  return { expected: [...expected], hints };
}
