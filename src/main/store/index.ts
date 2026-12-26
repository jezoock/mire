/**
 * Boutique de Mire : installe des émulateurs depuis leurs sources officielles,
 * télécharge des jeux homebrew distribués librement par leurs auteurs,
 * et range vos propres copies de jeux dans le bon dossier.
 *
 * Aucun jeu du commerce n'est proposé : pour ceux-là, utilisez vos propres copies (« Importer »).
 * Le catalogue (`catalog/`) ne contient que des données ; les installateurs (`installers/`) sont le code. Les
 * émulateurs viennent des plugins (contributions `apps` de genre `emulator`, P5-19) et, jusqu'à P5-19b, du cœur.
 * Une console déjà installée garde son programme et ses arguments dans la configuration : elle se lance sans eux.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createJsonStore } from '../storage/json-store.ts';
import { dataPaths } from '../storage/paths.ts';
import { biosDir as locateBios } from './bios.ts';
import { type FreeGame, type StoreEmulator, type StorePlatform } from './catalog/index.ts';
import { registerConsoles, removeConsoles } from './consoles.ts';
import { download, type InstallContext } from './installers/files.ts';
import type { RunTool } from './installers/macos.ts';
import { installRetroArch } from './installers/retroarch.ts';
import { installStandalone } from './installers/standalone.ts';
import { t } from '../i18n/current.ts';
import { biosReminders } from '../plugins/systems.ts';

export { githubLatest } from './installers/github-release.ts';

const storePlatform = (p: NodeJS.Platform): StorePlatform => (p === 'win32' || p === 'darwin' || p === 'linux' ? p : 'other');

export interface StoreOptions {
  dataDir: string;
  defaultRomsRoot: string;
  getConfig: () => any;
  saveConfig: (cfg: any) => unknown;
  onProgress: (p: Record<string, unknown>) => void;
  /** Décompression (service d'archives). */
  extract: (archive: string, dest: string) => Promise<void>;
  /** Émulateurs proposés : ceux du cœur puis ceux des plugins actifs (P5-19) ; par défaut, ceux du cœur seuls. */
  emulators?: () => readonly StoreEmulator[];
  /** Jeux libres des plugins actifs (packs `freeGames`, P5-07) ; la boutique n'en a pas d'autres. */
  freeGames?: () => readonly FreeGame[];
  /** Dossiers de l'utilisateur, pour trouver les BIOS. */
  paths?: { home?: string; documents?: string; appData?: string };
  platform?: NodeJS.Platform;
  /** Outils de macOS (faux dans les tests). */
  run?: RunTool;
}

export function createStore({
  dataDir,
  defaultRomsRoot,
  getConfig,
  saveConfig,
  onProgress,
  extract,
  emulators = () => [],
  freeGames = () => [],
  paths = {},
  platform: system = process.platform,
  run,
}: StoreOptions) {
  const PLATFORM = storePlatform(system);
  const dataFiles = dataPaths(dataDir);
  const emuRoot = dataFiles.emulatorsDir;
  const tmpRoot = path.join(os.tmpdir(), 'mire-store');
  // Fichier absent ou illisible : rien d'installé.
  const metaStore = createJsonStore<Record<string, any>>(dataFiles.emulatorsInstalled, { defaults: {}, space: 2 });
  const meta = metaStore.load();
  const saveMeta = async () => metaStore.save();
  const busy = new Set<string>();

  const romsRoot = (): string => getConfig().store?.romsRoot || defaultRomsRoot;

  function progress(id: string, phase: string, extra: Record<string, unknown> = {}) {
    onProgress({ id, phase, ...extra });
  }

  const ctx: InstallContext = {
    platform: PLATFORM === 'other' ? 'linux' : PLATFORM,
    emuRoot,
    tmpRoot,
    meta,
    extract,
    run,
    progress,
    registerConsoles: (emu, systems, exePath, argsFor) => registerConsoles({ getConfig, saveConfig, romsRoot }, emu, systems, exePath, argsFor),
  };

  async function install(id: string, systemIds: string[] = []) {
    const emu = emulators().find((e) => e.id === id);
    if (!emu) return { ok: false, error: t('store.errors.unknownEmulator') };
    if (PLATFORM === 'other') return { ok: false, error: t('store.errors.unsupportedPlatform') };
    if (busy.has(id)) return { ok: false, error: t('store.errors.alreadyInstalling') };
    busy.add(id);
    try {
      if (emu.retroarch) {
        if (!systemIds.length) throw new Error(t('store.errors.chooseConsole'));
        await installRetroArch(ctx, emu, systemIds);
      } else {
        await installStandalone(ctx, emu);
      }
      await saveMeta();
      progress(id, 'done');
      return { ok: true, config: getConfig() };
    } catch (err) {
      // macOS : un programme retiré faute de quarantaine ne reste pas compté comme installé (mise à jour comprise).
      if (PLATFORM === 'darwin' && meta[id] && !fs.existsSync(meta[id].exe)) {
        delete meta[id];
        await saveMeta();
      }
      const message = (err as Error).message;
      progress(id, 'error', { message });
      return { ok: false, error: message };
    } finally {
      busy.delete(id);
    }
  }

  async function uninstall(id: string) {
    const cfg = getConfig();
    saveConfig({ ...cfg, emulators: removeConsoles(cfg.emulators, id) });
    await fsp.rm(path.join(emuRoot, id), { recursive: true, force: true }).catch(() => {});
    delete meta[id];
    await saveMeta();
    return { ok: true, config: getConfig() };
  }

  /* ---------- BIOS : dossier où chaque émulateur les cherche ---------- */

  // Dossier des BIOS d'un émulateur proposé ; celui d'un émulateur dont le plugin est parti n'est plus connu.
  function biosDir(id: string): string | null {
    return locateBios(id, emulators().find((e) => e.id === id)?.bios, { platform: PLATFORM, emuRoot, exe: meta[id]?.exe, paths });
  }

  function biosInfo(id: string, emu = emulators().find((e) => e.id === id)) {
    const dir = emu?.bios ? locateBios(id, emu.bios, { platform: PLATFORM, emuRoot, exe: meta[id]?.exe, paths }) : null;
    if (!emu || !dir) return null;
    let files: string[] = [];
    try {
      files = fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isFile() && !e.name.startsWith('.'))
        .map((e) => e.name)
        .sort()
        .slice(0, 30);
    } catch {
      /* dossier pas encore créé */
    }
    // Consoles ajoutées par des plugins (P6-25a) : leurs rappels s'ajoutent à celui de l'émulateur (noms et textes).
    const more = biosReminders(
      emu.systems.map((s) => s.libretro),
      (key) => t(key),
    );
    const hint = [t(emu.texts.bios), ...more.hints].filter(Boolean).join(' ');
    return { dir, hint, files, ...(more.expected.length ? { expected: more.expected } : {}) };
  }

  // Copie les fichiers choisis dans le dossier des BIOS de l'émulateur.
  async function addBios(id: string, files: string[]) {
    const dir = biosDir(id);
    if (!dir) return { ok: false, error: t('store.errors.noBios') };
    await fsp.mkdir(dir, { recursive: true });
    const copied: string[] = [];
    for (const f of files || []) {
      await fsp.copyFile(f, path.join(dir, path.basename(f)));
      copied.push(path.basename(f));
    }
    return { ok: true, copied, bios: biosInfo(id) };
  }

  // Console de la boutique qui accueille les jeux d'un système (`<émulateur>:<système>`).
  const consoleFor = (system: string) => getConfig().emulators.find((e: any) => String(e.store || '').endsWith(`:${system}`));

  function catalog() {
    const cfg = getConfig();
    const installedStore = new Set(cfg.emulators.map((e: any) => e.store).filter(Boolean));
    const list = emulators();
    const systems = list.flatMap((e) => e.systems);
    return {
      platform: PLATFORM,
      romsRoot: romsRoot(),
      emulators: list.map((e) => {
        const m = meta[e.id];
        return {
          id: e.id,
          name: e.name,
          desc: t(e.texts.desc),
          site: e.site,
          retroarch: !!e.retroarch,
          available: PLATFORM !== 'other' && !!e.exe[PLATFORM] && (!!e.retroarch || !!e.source?.[PLATFORM]),
          installed: !!m,
          version: m?.version || '',
          busy: busy.has(e.id),
          bios: m ? biosInfo(e.id, e) : null,
          systems: e.systems.map((s) => ({ id: s.id, name: s.name, installed: installedStore.has(`${e.id}:${s.id}`) })),
        };
      }),
      games: freeGames().map(({ basedOn, descKey, ...g }) => {
        const target = consoleFor(g.system);
        const sys = systems.find((s) => s.id === g.system);
        const installed = target ? fs.existsSync(path.join(target.romsDir, g.file)) : false;
        const author = basedOn ? t('store.basedOn', { author: g.author, original: basedOn }) : g.author;
        return { ...g, author, desc: descKey ? t(descKey) : '', systemName: sys?.name ?? target?.name ?? g.system, ready: !!target, installed };
      }),
    };
  }

  async function getGame(id: string) {
    const g = freeGames().find((x) => x.id === id);
    if (!g) return { ok: false, error: t('store.errors.unknownGame') };
    const target = consoleFor(g.system);
    if (!target) return { ok: false, error: t('store.errors.installConsoleFirst') };
    const pid = `game:${id}`;
    progress(pid, 'download', { step: 'game', name: g.name });
    try {
      await download(g.url, path.join(target.romsDir, g.file), (received, total) => progress(pid, 'download', { step: 'game', name: g.name, received, total }));
      progress(pid, 'done');
      return { ok: true };
    } catch (err) {
      const message = (err as Error).message;
      progress(pid, 'error', { message });
      return { ok: false, error: message };
    }
  }

  // Copie vos propres fichiers de jeux dans le dossier d'une console.
  async function importFiles(consoleId: string, files: string[]) {
    const emu = getConfig().emulators.find((e: any) => e.id === consoleId);
    if (!emu || !emu.romsDir) return { ok: false, error: t('store.errors.unknownConsoleOrFolder') };
    await fsp.mkdir(emu.romsDir, { recursive: true });
    let n = 0;
    for (const f of files || []) {
      try {
        await fsp.copyFile(f, path.join(emu.romsDir, path.basename(f)));
        n += 1;
      } catch {
        /* fichier illisible */
      }
    }
    return { ok: true, count: n, console: emu.name };
  }

  /** Nom de l'émulateur `id` s'il est proposé (consoles de la boutique, choix de l'émulateur d'une console). */
  const emulatorName = (id: string): string | undefined => emulators().find((e) => e.id === id)?.name;

  return { catalog, install, uninstall, getGame, importFiles, romsRoot, emuRoot, biosDir, biosInfo, addBios, emulatorName };
}
