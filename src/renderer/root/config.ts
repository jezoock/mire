/**
 * Racine de composition, configuration : palette et thème des pages, place du menu, réglages enregistrés dès qu'ils
 * changent, état du bloqueur de publicités et de la lecture protégée (rédigés par les Réglages, P4-20), ouverture
 * des Réglages sur une partie.
 */
import { DEFAULT_PALETTE } from '@mire/shared';
import type { MireConfig } from '@mire/shared/ipc';
import { createPaletteLoader } from '@mire/ui/palettes';
import { S } from '../state/index.ts';
import { api } from '../api/index.ts';
import { t } from '../i18n/index.ts';
import { toast } from '../ui/toast.ts';
import { HOME_VIEW, PAGE_VIEW, SETTINGS_VIEW, settingsPartOf } from '../shell/index.ts';
import { drmStatusText } from '../settings/index.ts';
import type { Data } from '../controllers/types.ts';
import { home, pages, search, setCodeThemes, shell } from './screens.ts';
import { BUILTIN_THEMES, mergeThemes } from '../themes/index.ts';
import { settings } from './tools.ts';
import { go } from './navigation.ts';
import { syncWeb, webHome } from './sites.ts';
import { withSetting } from './model.ts';

// Le réglage « thème » désigne une palette (P4-02) ; le chargeur suit aussi le mode du système (« Automatique »).
const palette = createPaletteLoader();
// Palettes des plugins (P5-02) : la feuille de chacune est fabriquée par le chargeur à partir de jetons vérifiés.
let pluginPalettes: { id: string; name: string }[] = [];

/** Palettes des plugins proposées par les Réglages. */
export const pluginPaletteChoices = () => pluginPalettes.map((p) => ({ id: p.id, name: p.name }));

async function loadPluginPalettes(): Promise<void> {
  const info = await api.palettesList().catch(() => null);
  if (!info || !('palettes' in info)) return;
  pluginPalettes = info.palettes;
  palette.setPlugins(info);
  // Thèmes des plugins (P5-10), dont le thème Mire : le thème choisi est réappliqué, il peut placer le menu.
  const before = pages.engine.current().menu;
  pages.engine.setThemes(mergeThemes(BUILTIN_THEMES, info.themes ?? []), info.ready);
  // Thèmes avec leur propre code (P4-27a) : seule une adresse mire-theme:// de leur identifiant est retenue.
  setCodeThemes(
    new Map((info.themes ?? []).flatMap((p) => (p.entry?.startsWith(`mire-theme://${p.theme.id}/`) ? [[p.theme.id, { url: p.entry, plugin: p.plugin }]] : []))),
  );
  if (pages.engine.current().menu !== before) applyMenu();
  if (S.section === SETTINGS_VIEW) settings.refresh();
}

/** Applique la palette et le thème des pages choisis, sans redémarrage. */
export function applyTheme(): void {
  palette.set(S.config?.ui?.theme);
  // Thème des pages (P4-11) : sa palette, ses polices et sa mise en page ; il peut placer le menu.
  const before = pages.engine.current();
  const after = pages.engine.set(S.config?.ui?.pageTheme);
  if (after.menu !== before.menu) applyMenu();
}

/** Place et comportement du menu choisis dans les Réglages. */
export function menuSettings() {
  return S.config?.ui?.menu || { position: 'left' as const, autohide: false };
}

export function applyMenu(): void {
  // La place du menu voulue par le thème des pages l'emporte sur celle des réglages.
  const themed = pages.engine.current().menu;
  shell.setMenu(themed ? { ...menuSettings(), position: themed } : menuSettings());
  if (S.section === 'web') setTimeout(syncWeb, 300);
}

/** Enregistre un champ de la configuration et applique ce qui en dépend. */
export async function setCfg(pathStr: string, value: unknown): Promise<void> {
  S.config = (await api.saveConfig(withSetting(S.config!, pathStr, value))) as MireConfig;
  if (pathStr.startsWith('tv.')) {
    S.channels = null;
    S.tvError = null;
  }
  if (pathStr.startsWith('search.')) search.resetWatch();
  if (pathStr.startsWith('downloads.')) S.dlSettings = { ...S.dlSettings, ...(S.config.downloads || {}) };
  // Réglages de l'interface : appliqués tout de suite.
  if (pathStr.startsWith('ui.')) applyTheme();
  if (pathStr.startsWith('ui.menu.')) applyMenu();
  toast(t('settingsView.saved'), { duration: 1500 });
}

/** Enregistre tout de suite une modification de l'apparence ou de l'accueil. */
export async function saveUi(mutate: (ui: Data) => void): Promise<void> {
  const next = structuredClone(S.config!);
  mutate(next.ui as unknown as Data);
  const saved = (await api.saveConfig(next)) as MireConfig | null;
  if (saved && saved.ui) S.config = saved;
  applyTheme();
  // Réglages de l'accueil changés : ses rangées suivent.
  if (S.section === HOME_VIEW) home.refresh();
}

/** État du bloqueur, rédigé par les Réglages. */
export async function refreshAdblock(fresh?: unknown): Promise<void> {
  S.adblock = ((fresh || (await api.adblockStatus())) as Data | null) ?? null;
  if (S.section === SETTINGS_VIEW) settings.refresh();
}

/** Les réglages du bloqueur sont enregistrés par le processus principal : on relit la configuration. */
export async function afterAdblockChange(st: unknown): Promise<void> {
  S.config = ((await api.getConfig()) as Data).config;
  await refreshAdblock(st || undefined);
}

// État de la lecture protégée, rédigé pour les Réglages dans la langue du moment (il suit la bascule).
type DrmStatus = Parameters<typeof drmStatusText>[0];
let drm: DrmStatus | undefined;
export const drmText = () => (drm === undefined ? '' : drmStatusText(drm, t));
export async function fillDrmStatus(): Promise<void> {
  drm = (await api.drmStatus()) as DrmStatus;
  if (S.section === SETTINGS_VIEW) settings.refresh();
}

/** Ouvre les Réglages ; `part` : la partie qui reçoit le focus (`sources`, `games`…), sinon le début. */
export function revealSettings(part: string | null): void {
  go(SETTINGS_VIEW, { focus: part ? 'keep' : 'content' });
  if (part) settings.focus(part);
}

/** Le rouage de l'en-tête : les Réglages, sur la partie de la page affichée (ses sources, ses sites, ses jeux…). */
export function openPageSettings(): void {
  const section = S.section === PAGE_VIEW ? (pages.legacySection() ?? S.section) : S.section === 'web' ? webHome() : S.section;
  revealSettings(settingsPartOf(section));
}

/** Palette choisie absente (plugin pas encore installé, désactivé) : la palette par défaut la remplace, avec un message. */
export function initConfig(): void {
  palette.onMissing(() => toast(t('settingsView.palettes.missing', { name: t(`palettes.${DEFAULT_PALETTE}`) }), { duration: 8000 }));
}

/** Palettes des plugins : lues, puis relues à chaque changement. */
export function watchPluginPalettes(): void {
  api.onPalettesChange(() => void loadPluginPalettes());
  void loadPluginPalettes();
}
