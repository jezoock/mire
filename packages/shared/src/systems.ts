// Référentiel des systèmes de jeu (consoles). L'identifiant est le nom libretro du système : c'est lui qui sert à
// trouver les jaquettes et les genres, et c'est sous lui que sont rangées les correspondances propres à chaque
// usage (cœurs RetroArch dans la boutique, sites de jeux dans romsites).
//
// Référentiel ouvert (P6-25a) : aux consoles du cœur (`SYSTEMS`) s'ajoutent celles des plugins actifs (contribution
// `systems`), lues et vérifiées par le processus principal (`src/main/plugins/systems.ts`), qui les pose ici
// (`setPluginSystems`). Elles viennent toujours après celles du cœur et ne les remplacent jamais.

import type { FolderGame, FolderLaunch } from '../../plugin-sdk/src/systems.ts';

export type { FolderLaunch };

/** Expression qui reconnaît le système dans le nom d'une console ou de son programme. */
export interface SystemAlias {
  pattern: RegExp;
  /**
   * Ordre d'essai, tous systèmes confondus : la première expression qui correspond l'emporte. L'ordre ne suit pas
   * celui des systèmes : « dolphin » (GameCube) n'est essayé qu'après « wii », sinon une console « Wii » lancée
   * par Dolphin serait rangée en GameCube.
   */
  priority: number;
}

export interface GameSystem {
  /** Nom libretro (« Nintendo - Game Boy »). */
  id: string;
  /** Nom court affiché (« Game Boy »). */
  name: string;
  /** Extensions propres au système, en minuscules : elles suffisent à le reconnaître. */
  extensions: readonly string[];
  aliases: readonly SystemAlias[];
  /** Console d'un plugin : identifiant du plugin et de sa contribution `systems`. */
  plugin?: string;
  contribution?: string;
  /** Console d'un plugin : noms des fichiers de BIOS que l'utilisateur doit fournir (rappel, D-21). */
  bios?: readonly string[];
  /** Jeux rangés en dossier (P7-10) : fichiers repères, et ce que l'émulateur reçoit. */
  folderGame?: Readonly<FolderGame>;
}

const alias = (pattern: RegExp, priority: number): SystemAlias => ({ pattern, priority });

export const SYSTEMS: readonly GameSystem[] = [
  {
    id: 'Nintendo - Nintendo Entertainment System',
    name: 'NES',
    extensions: ['.nes', '.fds', '.unf'],
    aliases: [alias(/\bnes\b|famicom/i, 16)],
  },
  {
    id: 'Nintendo - Super Nintendo Entertainment System',
    name: 'Super Nintendo',
    extensions: ['.sfc', '.smc'],
    aliases: [alias(/super\s*nintendo|snes/i, 10)],
  },
  { id: 'Nintendo - Game Boy', name: 'Game Boy', extensions: ['.gb'], aliases: [alias(/game\s*boy|\bgb\b/i, 15)] },
  {
    id: 'Nintendo - Game Boy Color',
    name: 'Game Boy Color',
    extensions: ['.gbc'],
    aliases: [alias(/game\s*boy\s*color|\bgbc\b/i, 14)],
  },
  {
    id: 'Nintendo - Game Boy Advance',
    name: 'Game Boy Advance',
    extensions: ['.gba'],
    aliases: [alias(/game\s*boy\s*advance|\bgba\b/i, 13)],
  },
  {
    id: 'Nintendo - Nintendo 64',
    name: 'Nintendo 64',
    extensions: ['.n64', '.z64', '.v64'],
    aliases: [alias(/nintendo\s*64|\bn64\b/i, 12)],
  },
  { id: 'Nintendo - Nintendo DS', name: 'Nintendo DS', extensions: ['.nds'], aliases: [] },
  { id: 'Nintendo - Nintendo 3DS', name: 'Nintendo 3DS', extensions: ['.3ds', '.cci', '.cxi'], aliases: [] },
  {
    id: 'Nintendo - GameCube',
    name: 'GameCube',
    extensions: [],
    aliases: [alias(/gamecube|\bgc\b/i, 4), alias(/dolphin/i, 7)],
  },
  { id: 'Nintendo - Wii', name: 'Wii', extensions: [], aliases: [alias(/\bwii\b/i, 6)] },
  { id: 'Nintendo - Wii U', name: 'Wii U', extensions: [], aliases: [alias(/\bwii\s*u\b|cemu/i, 5)] },
  {
    id: 'Sega - Mega Drive - Genesis',
    name: 'Mega Drive',
    extensions: ['.md', '.gen', '.smd'],
    aliases: [alias(/mega\s*drive|genesis/i, 11)],
  },
  { id: 'Sega - Master System - Mark III', name: 'Master System', extensions: ['.sms'], aliases: [] },
  { id: 'Sega - Game Gear', name: 'Game Gear', extensions: ['.gg'], aliases: [] },
  { id: 'Sega - Saturn', name: 'Saturn', extensions: [], aliases: [alias(/saturn/i, 9)] },
  { id: 'Sega - Dreamcast', name: 'Dreamcast', extensions: [], aliases: [alias(/dreamcast|flycast/i, 8)] },
  {
    id: 'Sony - PlayStation',
    name: 'PlayStation',
    extensions: [],
    aliases: [alias(/duckstation|playstation(?!\s*[2p])|\bps1\b|psx/i, 1)],
  },
  {
    id: 'Sony - PlayStation 2',
    name: 'PlayStation 2',
    extensions: [],
    aliases: [alias(/pcsx2|playstation\s*2|\bps2\b/i, 2)],
  },
  { id: 'Sony - PlayStation Portable', name: 'PSP', extensions: [], aliases: [alias(/ppsspp|\bpsp\b/i, 3)] },
  { id: 'NEC - PC Engine - TurboGrafx 16', name: 'PC Engine', extensions: ['.pce'], aliases: [] },
  { id: 'Atari - 2600', name: 'Atari 2600', extensions: ['.a26'], aliases: [] },
  { id: 'SNK - Neo Geo Pocket Color', name: 'Neo Geo Pocket Color', extensions: [], aliases: [] },
];

const CORE_IDS = new Set(SYSTEMS.map((s) => s.id.toLowerCase()));
const CORE_RULES = SYSTEMS.flatMap((s) => s.aliases.map((a) => ({ ...a, id: s.id }))).sort((a, b) => a.priority - b.priority);

/** Priorité des mots d'une console de plugin : toujours après les expressions du cœur. */
export const PLUGIN_ALIAS_PRIORITY = 1000;

let pluginList: readonly GameSystem[] = [];
let all: readonly GameSystem[] = SYSTEMS;
let byId = new Map(all.map((s) => [s.id, s]));
let nameRules = CORE_RULES;

/** La console fait-elle partie du cœur (identifiant comparé sans casse) ? */
export const isCoreSystem = (id: string): boolean => CORE_IDS.has(id.toLowerCase());

/**
 * Expression d'un mot d'une console de plugin : le mot entier, sans distinction de casse, espaces souples. Le mot est
 * échappé : un plugin ne fournit jamais d'expression régulière.
 */
export function aliasPattern(word: string): RegExp {
  const body = word
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&'))
    .join('\\s*');
  return new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`, 'i');
}

/**
 * Pose les consoles des plugins actifs (processus principal), déjà vérifiées : une console du cœur, un identifiant ou
 * une extension déjà pris sont écartés ici aussi, par sûreté.
 */
export function setPluginSystems(list: readonly GameSystem[]): void {
  const ids = new Set(CORE_IDS);
  const exts = new Set(SYSTEMS.flatMap((s) => s.extensions));
  const kept: GameSystem[] = [];
  for (const s of list) {
    if (ids.has(s.id.toLowerCase())) continue;
    ids.add(s.id.toLowerCase());
    const extensions = s.extensions.filter((e) => !exts.has(e));
    for (const e of extensions) exts.add(e);
    kept.push({ ...s, extensions, aliases: s.aliases.map((a) => ({ ...a, priority: Math.max(a.priority, PLUGIN_ALIAS_PRIORITY) })) });
  }
  pluginList = kept;
  all = [...SYSTEMS, ...kept];
  byId = new Map(all.map((s) => [s.id, s]));
  nameRules = [...CORE_RULES, ...kept.flatMap((s) => s.aliases.map((a) => ({ ...a, id: s.id }))).sort((a, b) => a.priority - b.priority)];
}

/** Consoles des plugins actifs (vide dans l'interface, et sans plugin qui en ajoute). */
export const pluginSystems = (): readonly GameSystem[] => pluginList;

/** Référentiel ouvert : consoles du cœur, puis celles des plugins actifs. */
export const allSystems = (): readonly GameSystem[] => all;

/** Système d'après son identifiant libretro (cœur ou plugin actif). */
export const systemById = (id: unknown): GameSystem | undefined => byId.get(String(id));

/** Ce dont `guessSystem` a besoin d'une console. */
export interface SystemHint {
  system?: string;
  name?: string;
  path?: string;
  extensions?: readonly unknown[];
}

/**
 * Devine le système libretro d'une console : celui choisi par l'utilisateur, sinon d'après son nom ou son
 * programme, sinon d'après ses extensions. Chaîne vide si rien n'est reconnaissable. Les expressions et les
 * extensions du cœur passent avant celles des consoles des plugins.
 */
export function guessSystem(emu: SystemHint): string {
  if (emu.system) return emu.system;
  const label = `${emu.name} ${emu.path}`;
  for (const rule of nameRules) if (rule.pattern.test(label)) return rule.id;
  for (const ext of emu.extensions || []) {
    const lower = String(ext).toLowerCase();
    const found = all.find((s) => s.extensions.some((e) => lower.endsWith(e)));
    if (found) return found.id;
  }
  return '';
}
