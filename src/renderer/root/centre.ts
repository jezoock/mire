/**
 * Racine de composition, données du Centre (P4-18, P4-19) : téléchargements et leur pastille dans le menu, boutique
 * des apps, plugins et dépôts, jeu PC ajouté à la main ; avancement envoyé par le processus principal.
 */
import type { MireConfig } from '@mire/shared/ipc';
import { S } from '../state/index.ts';
import { api } from '../api/index.ts';
import { t } from '../i18n/index.ts';
import { toast } from '../ui/toast.ts';
import * as dialogs from '../ui/dialogs.ts';
import { DL_ACTIVE } from '../domain/index.ts';
import { isImagesOpen } from '../players/images.ts';
import { isVideoOpen } from '../players/video.ts';
import { activeDownloads } from '../shell/menu.ts';
import { CENTRE_VIEW } from '../shell/index.ts';
import { applyDownload, downloadAddedNotice } from '../centre/index.ts';
import type { Data } from '../controllers/types.ts';
import { explorer, shell } from './screens.ts';
import { assistant, centre } from './tools.ts';
import { render } from './navigation.ts';
import { controllers } from './ui.ts';

export function updateDlBadge(): void {
  shell.setDownloads(activeDownloads(S.downloads, DL_ACTIVE));
}

export async function loadDownloads(): Promise<void> {
  const r = (await api.downloadsList()) as Data | null;
  S.downloads = r?.items || [];
  S.dlSettings = r?.settings || {};
  updateDlBadge();
}

export async function loadCatalog(): Promise<void> {
  S.catalog = (await api.storeCatalog()) as Data | null;
  if (S.section === CENTRE_VIEW) centre.refresh();
}

/** Après une installation ou une désinstallation de la boutique : configuration et catalogue relus, message. */
export async function afterStoreChange(r: unknown, okMessage: string): Promise<void> {
  const res = r as Data | null;
  S.config = res?.config ? (res.config as MireConfig) : ((await api.getConfig()) as Data).config;
  S.romsCache = {};
  await loadCatalog();
  if (S.section === CENTRE_VIEW) render();
  if (res?.ok && okMessage) toast(okMessage, { duration: 6000 });
}

/** Plugins installés, plugins des dépôts, dépôts et continuité, lus sans réseau. */
export async function loadPlugins(): Promise<void> {
  const [installed, available, repos, continuity] = await Promise.all([
    api.pluginsList(),
    api.reposPlugins(),
    api.reposList(),
    api.pluginsContinuity().catch(() => null),
  ]);
  const list = <T>(x: unknown): T[] => (Array.isArray(x) ? x : []);
  S.plugins = { installed: list(installed), available: list(available), repos: list(repos), continuity: list((continuity as Data | null)?.items) };
  if (S.section === CENTRE_VIEW) centre.refresh();
}

/** Jeu PC ajouté à la main (programme choisi sur le disque). */
export async function addGame(): Promise<void> {
  const cfg = (await api.addGame()) as Data | null;
  if (!cfg?.games) return;
  S.config = cfg as MireConfig;
  render();
  toast(t('app.games.added'));
}

// Fin d'un téléchargement d'un plugin (torrent) qui contient un programme d'installation : on propose de le lancer.
async function downloadFinished(d: Data): Promise<void> {
  // Un jeu bookmarké vient d'être téléchargé : on recharge la configuration (sa carte « à télécharger » disparaît), les
  // fiches (celle du marque-page reportée sur le jeu) et les jeux de sa console (relus, ils mettent le catalogue à jour).
  if (d.gameBookmark) {
    S.config = ((await api.getConfig()) as Data).config;
    S.scrape = ((await api.scrapeData()) as Data | null) || {};
    if (d.console != null) await api.listRoms(d.console).catch(() => null);
  }
  const m = (key: string, vars?: Record<string, string>) => t(`centre.downloads.messages.${key}`, vars);
  if (d.console == null) toast(m('finished', { name: d.name }), { duration: 5000 });
  const installer = (d.installers || [])[0] as string | undefined;
  if (d.kind === 'http' || !installer) return;
  if (dialogs.dialogsOpen()) return toast(m('installerLater', { name: d.name }), { duration: 8000 });
  const res = await dialogs.openForm({
    title: m('installerTitle'),
    help: m('installerHelp', { name: d.name, file: installer.split(/[\\/]/).pop() as string }),
    fields: [],
    actions: [
      { id: 'run', label: m('installerRun'), kind: 'primary' },
      { id: 'later', label: m('installerNotNow'), kind: 'ghost' },
    ],
  });
  if (res?.action === 'run') void controllers().centre.runInstaller({ id: d.id, file: installer });
}

/**
 * Copie arrêtée sur une redirection vers un hôte à accepter (P7-08b) : demandé tout de suite, sauf si une autre boîte ou
 * un lecteur est ouvert ; le message le dit alors, et « Réessayer » (Centre) ou « Télécharger » le demandera de nouveau.
 */
async function askCopyHost(d: Data): Promise<void> {
  if (dialogs.dialogsOpen() || isVideoOpen() || isImagesOpen()) return toast(d.error, { duration: 8000 });
  await controllers().explorer.downloadCopy({ key: String(d.elementKey) });
}

/** Avancement des téléchargements, de la boutique et des plugins ; récapitulatif de la continuité. */
export function initCentre(): void {
  let dlRenderTimer = 0;
  api.onDownload((d) => {
    // Copie d'un élément distant (P7-08) commencée, finie ou arrêtée : l'aperçu de l'explorateur suit.
    const before = S.downloads.find((x: Data) => x.id === d.id)?.state;
    if (d.kind === 'element' && d.state !== before) explorer.copyChanged(String(d.elementKey));
    if (d.kind === 'element' && d.state === 'error' && before && before !== 'error' && d.askHost) void askCopyHost(d);
    const { list, fine } = applyDownload(S.downloads, d);
    S.downloads = list;
    updateDlBadge();
    if (S.section !== CENTRE_VIEW) return;
    // Même état : seule la ligne de ce téléchargement change (barre et ligne d'infos). Sinon le Centre est redessiné.
    if (fine && centre.updateDownload(d)) return;
    clearTimeout(dlRenderTimer);
    dlRenderTimer = window.setTimeout(() => render(), 80);
  });
  api.onDownloadAdded((r) => {
    // Sans plugin pour un lien magnet ou un .torrent (P5-18) : le message propose d'en installer un.
    if (!r.ok && r.missingProvider) return controllers().centre.addFailed(r as Data, t('centre.downloads.messages.startFailed'));
    toast(downloadAddedNotice(r as never, t), { duration: r.ok ? 4000 : 8000 });
  });
  api.onDownloadFinished((d) => void downloadFinished(d));
  // Avancement d'une installation (rédigé par le Centre). La fin est traitée par l'action qui l'a lancée
  // (afterStoreChange) ; une erreur est annoncée ici.
  api.onStoreProgress((p) => {
    S.storeProgress[p.id] = p;
    if (p.phase === 'error') toast(p.message || t('centre.apps.messages.installFailed'), { duration: 9000 });
    if (p.phase !== 'done' && p.phase !== 'error' && S.section === CENTRE_VIEW) centre.refresh();
  });
  // Avancement d'une installation de plugin ; la fin (réussite ou erreur) est annoncée par l'action qui l'a lancée.
  api.onPluginsProgress((p) => {
    if (p.phase === 'done' || p.phase === 'error') delete S.pluginProgress[p.id];
    else S.pluginProgress[p.id] = p;
    if (S.section === CENTRE_VIEW) centre.refresh();
    assistant.progress(p);
  });
}

/** Continuité (P5-01) : fonctions devenues des plugins ; message rédigé par le processus principal, montré une fois. */
export function watchContinuity(): void {
  const notice = (s: Data | null) => {
    if (!s?.notice) return;
    toast(s.notice, { duration: 9000 });
    api.pluginsContinuitySeen().catch(() => {});
  };
  api.onPluginsContinuity(notice);
  // Le récapitulatif est aussi montré dans le Centre (onglet Plugins, P4-19).
  api.onPluginsContinuity((s) => {
    if (!S.plugins || !Array.isArray(s?.items)) return;
    S.plugins.continuity = s.items;
    if (S.section === CENTRE_VIEW) centre.refresh();
  });
  api
    .pluginsContinuity()
    .then((s) => notice(s as Data | null))
    .catch(() => {});
}
