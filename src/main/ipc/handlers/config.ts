/** Configuration : lecture, enregistrement, export et import. */
import fsp from 'node:fs/promises';
import { mergeConfig, migrate } from '../../config/index.ts';
import type { MainContext } from '../context.ts';
import type { IpcImplementations } from '../register.ts';
import { LANGUAGE_AUTO, normalizeLanguageSetting } from '@mire/shared/i18n';
import { t } from '../../i18n/current.ts';
import { keepSecrets, mergePluginSettings, normalizePluginSettings, withoutSecrets, withoutUrls } from '../../plugins/settings.ts';
import type { Config } from '@mire/shared';

// Export : la configuration, et les données d'usage sous la clé `usage`, là où l'utilisateur veut. Les réglages
// secrets des plugins n'y sont jamais (P3-04), ni les adresses qui leur sont accordées (P6-24b).
export async function exportConfig(ctx: MainContext) {
  const config = { ...withoutSecrets(ctx.config.get()), usage: ctx.usage.get() };
  const { mainWindow } = ctx;
  const r = await ctx.electron.dialog.showSaveDialog(mainWindow, {
    title: t('dialogs.exportConfig'),
    defaultPath: `mire-config-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: t('dialogs.filters.mireConfig'), extensions: ['json'] }],
  });
  if (r.canceled || !r.filePath) return { ok: false as const, canceled: true };
  await fsp.writeFile(r.filePath, JSON.stringify(config, null, 2), 'utf8');
  return { ok: true as const, path: r.filePath };
}

// Sépare les données d'usage du reste du fichier importé (la configuration).
function splitUsage(data: unknown): { usage: unknown; config: unknown } {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { usage: undefined, config: data };
  const { usage, ...config } = data as Record<string, unknown>;
  return { usage, config };
}

// Import : remplace entièrement, ou complète (fusionne sites, consoles, jeux, sources sans doublon).
// Les données d'usage suivent le même choix ; un fichier qui n'en a pas (export d'avant P1-09) les laisse telles quelles.
export async function importConfig(ctx: MainContext, mode?: string) {
  const r = await ctx.electron.dialog.showOpenDialog(ctx.mainWindow, {
    title: t('dialogs.importConfig'),
    properties: ['openFile'],
    filters: [{ name: t('dialogs.filters.mireConfig'), extensions: ['json'] }],
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false as const, canceled: true };
  let data;
  try {
    data = JSON.parse(await fsp.readFile(r.filePaths[0], 'utf8'));
  } catch {
    return { ok: false as const, error: t('config.errors.invalidFile') };
  }
  const { usage, config: raw } = splitUsage(data);
  const { config: migrated } = migrate(raw);
  const current = ctx.config.get();
  const next = mode === 'merge' ? mergeConfig(current, migrated) : migrated;
  // Les réglages secrets des plugins en place restent : un export n'en contient pas. De même leurs adresses, qu'un
  // fichier importé n'accorde jamais (P6-24b).
  const imported = withoutUrls(normalizePluginSettings((migrated as { plugins?: unknown } | null)?.plugins));
  // Compléter : ce qui est en place l'emporte, comme pour le reste de la configuration.
  const base = mode === 'merge' ? mergePluginSettings(imported, current.plugins) : imported;
  const kept = keepSecrets(base, current.plugins);
  // Sans réglage de plugin, la configuration écrite reste celle d'avant (pas de section vide).
  const plugins = kept && (Object.keys(kept).length || current.plugins) ? kept : undefined;
  const config = configForUi(ctx.config.replace({ ...(next as object), plugins } as typeof current), ctx.credentials);
  if (usage !== undefined) {
    if (mode === 'merge') ctx.usage.merge(usage);
    else ctx.usage.replace(usage);
  }
  return { ok: true as const, config, usage: ctx.usage.snapshot() };
}

/**
 * Langue choisie dans les Réglages : « auto » ou une langue disponible (catalogues de Mire, packs de langue). Une
 * autre valeur ne s'enregistre pas : la langue en place reste.
 */
export function checkedLanguage(next: unknown, current: string, available: readonly string[]): string {
  const value = normalizeLanguageSetting(next);
  if (value === LANGUAGE_AUTO || value === current) return value;
  return available.includes(value) ? value : current;
}

/**
 * Configuration rendue à l'interface : sans les réglages secrets des plugins ; un emplacement de la bibliothèque qui a
 * des identifiants le dit (`credentials: true`, P6-12a), sans rien d'eux. Jamais enregistré (la normalisation le retire).
 */
export function configForUi(config: Config, credentials: Pick<MainContext['credentials'], 'has'> | undefined): Config {
  const out = withoutSecrets(config);
  if (!out.library.sources.some((s) => credentials?.has(s.location))) return out;
  const sources = out.library.sources.map((s) => (credentials?.has(s.location) ? { ...s, credentials: true } : s));
  return { ...out, library: { ...out.library, sources } };
}

export function configHandlers(ctx: MainContext) {
  return {
    getConfig: () => ({ config: configForUi(ctx.config.get(), ctx.credentials), configPath: ctx.configPath(), platform: process.platform }),
    saveConfig: (next) => {
      if (!next || typeof next !== 'object') throw new Error(t('config.errors.invalid'));
      const { ui: currentUi, plugins } = ctx.config.get();
      const wasFullscreen = currentUi.fullscreen;
      const available = ctx.i18n.snapshot().available.map((l) => l.code);
      const ui =
        next.ui && typeof next.ui === 'object' && 'language' in next.ui
          ? { ...next.ui, language: checkedLanguage(next.ui.language, currentUi.language, available) }
          : next.ui;
      // Les réglages des plugins ne passent pas par l'interface (ils ont leurs secrets) : ceux en place restent.
      const saved = configForUi(ctx.config.replace({ ...next, ui, plugins }), ctx.credentials);
      const { mainWindow } = ctx;
      if (mainWindow && saved.ui.fullscreen !== wasFullscreen) mainWindow.setFullScreen(!!saved.ui.fullscreen);
      // Les sites ouverts reprennent leur entrée à jour par l'abonnement à la configuration (src/main/index.ts).
      if (mainWindow) mainWindow.setBackgroundColor(ctx.themeBackground());
      return saved;
    },
    revealConfig: () => {
      ctx.electron.shell.showItemInFolder(ctx.configPath());
      return true;
    },
    configExport: () => exportConfig(ctx),
    configImport: (mode) => importConfig(ctx, mode),
  } satisfies Partial<IpcImplementations>;
}
