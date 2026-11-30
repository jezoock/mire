/**
 * Racine de composition de l'interface (P4-24a2), chargée par `main.ts` une fois la coquille rendue : crée les
 * écrans (`screens.ts`) et les contrôleurs (`ui.ts`), branche les événements du processus principal, puis démarre :
 * configuration, textes, pages du menu, données, premier écran.
 */
import { S } from '../state/index.ts';
import { api } from '../api/index.ts';
import { i18n } from '../i18n/index.ts';
import { startGamepad } from '../nav/gamepad.ts';
import { setVolume } from '../players/volume.ts';
import { HOME_VIEW, targetOfLegacyView } from '../shell/index.ts';
import type { Data } from '../controllers/types.ts';
import { initScreens, rescue, shell } from './screens.ts';
import { assistant, initTools } from './tools.ts';
import { applyMenu, applyTheme, initConfig, watchPluginPalettes } from './config.ts';
import { go, initNavigation, tick } from './navigation.ts';
import { initLibrary, scan } from './library.ts';
import { initPlayback, openItems } from './playback.ts';
import { initSites, openWeb, renderRailSessions } from './sites.ts';
import { initTv } from './tv.ts';
import { initCentre, loadDownloads, watchContinuity } from './centre.ts';
import { initControllers, reloadPages } from './ui.ts';
import { loadUsage } from './usage.ts';

initConfig();
initScreens();
initTools();
initNavigation();
initSites();
initTv();
initCentre();
initLibrary();
initPlayback(initControllers());

/** Écran ouvert au démarrage : celui choisi dans les Réglages (une page, ou un site), sauf si des fichiers s'ouvrent. */
function openStartScreen(start: string): void {
  if (start.startsWith('web:')) void openWeb(start.slice(4));
  else if (start !== HOME_VIEW && targetOfLegacyView(start)) shell.open(targetOfLegacyView(start) as string, { focus: 'content' });
}

async function start(): Promise<void> {
  // Traduction : catalogues demandés pendant le reste du démarrage (lang du document, textes des contrôleurs).
  const i18nReady = i18n.start(api);
  const pagesRead = api.pagesList().catch(() => null);
  const res = (await api.getConfig()) as Data;
  S.config = res.config;
  S.configPath = res.configPath;
  S.platform = res.platform;
  applyTheme();
  applyMenu();
  // Textes de la coquille et pages épinglées au menu avant le premier écran.
  await i18nReady;
  const list = await pagesRead;
  shell.setPages(Array.isArray(list) ? list : null);
  // Les pages prêtes à l'emploi arrivent avec leurs plugins, démarrés après la fenêtre (P5-03) : le menu suit
  // `pages:changed`, et relit la liste une fois abonné, au cas où elle aurait changé depuis la première lecture.
  api.onPagesChange(() => void reloadPages());
  void reloadPages();
  S.scrape = ((await api.scrapeData()) as Data | null) || {};
  S.adblock = (await api.adblockStatus()) as Data | null;
  void loadDownloads();

  await loadUsage();
  setVolume(S.usage.volume);

  go(HOME_VIEW, { focus: 'content' });
  // Mode secours (P4-10) : premier écran demandé (option, touche maintenue, plantages) ou thème déjà en échec.
  rescue.start((await api.rescueStart().catch(() => null)) as Parameters<typeof rescue.start>[0]);
  watchContinuity();
  watchPluginPalettes();
  tick();
  setInterval(tick, 5000);

  api.onOpenFiles(openItems);
  S.webSessions = ((await api.webSessions()) as typeof S.webSessions | null) || [];
  renderRailSessions();
  const pending = (await api.takePendingFiles()) as Data[] | null;
  if (pending?.length) openItems(pending);

  startGamepad();
  void scan();

  if (!pending?.length) openStartScreen(S.config!.ui.start || HOME_VIEW);
  // Assistant du premier lancement (P4-23) : pas par-dessus le mode secours ni des fichiers ouverts avec Mire.
  const firstRun = (await api.assistantState().catch(() => null)) as Data | null;
  if (firstRun?.open && !pending?.length && !rescue.current()) assistant.open();
}

void start();
