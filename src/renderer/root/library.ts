/**
 * Racine de composition, bibliothèque : analyse des sources (qui met le catalogue à jour dans le processus
 * principal), ajout et retrait d'une source, récupération des infos en ligne et son avancement.
 */
import type { MediaItem, MireConfig } from '@mire/shared/ipc';
import { S } from '../state/index.ts';
import { api } from '../api/index.ts';
import { t } from '../i18n/index.ts';
import { toast } from '../ui/toast.ts';
import * as dialogs from '../ui/dialogs.ts';
import { collator } from '../domain/index.ts';
import { HOME_VIEW, SETTINGS_VIEW } from '../shell/index.ts';
import type { Data } from '../controllers/types.ts';
import { pluralOf, settings, shell } from './screens.ts';
import { render } from './navigation.ts';
import { romAddedNotice, romProgressNotice } from '../centre/index.ts';

type Kind = 'video' | 'audio' | 'image' | 'game' | string;

/** Fichiers de la bibliothèque rangés par genre, chacun par dossier puis par nom. */
export function splitLibrary(items: MediaItem[]): { videos: MediaItem[]; tracks: MediaItem[]; images: MediaItem[] } {
  const byDirName = (a: Data, b: Data) => collator.compare(a.dir, b.dir) || collator.compare(a.name, b.name);
  const of = (kind: string) => items.filter((x) => x.kind === kind).sort(byDirName);
  return { videos: of('video'), tracks: of('audio'), images: of('image') };
}

/** Configuration avec une source de plus ; `null` si elle y est déjà. */
export function withSource(config: MireConfig, kind: Kind, location: string): MireConfig | null {
  const next = structuredClone(config);
  const list: { location: string }[] = kind === 'game' ? next.gameSources : next.library.sources.filter((x) => x.kind === kind);
  if (list.some((x) => x.location === location)) return null;
  if (kind === 'game') next.gameSources.push({ location } as MireConfig['gameSources'][number]);
  else next.library.sources.push({ kind, location } as MireConfig['library']['sources'][number]);
  return next;
}

/** Configuration sans la source désignée par son identifiant. */
export function withoutSource(config: MireConfig, kind: Kind, id: string): MireConfig {
  const next = structuredClone(config);
  if (kind === 'game') next.gameSources = next.gameSources.filter((x) => x.id !== id);
  else next.library.sources = next.library.sources.filter((x) => x.id !== id);
  return next;
}

/** Travaux d'une récupération d'infos : vidéos, albums (un par dossier) et jeux PC (ajoutés à la main, puis trouvés). */
export function scrapeJobs(kinds: string[], data: { videos: Data[]; tracks: Data[]; games: Data[]; autoGames: Data[] }) {
  const albums: { dir: unknown; folder: unknown }[] = [];
  const seen = new Set<unknown>();
  for (const tr of data.tracks)
    if (!seen.has(tr.dir)) {
      seen.add(tr.dir);
      albums.push({ dir: tr.dir, folder: tr.folder });
    }
  const manual = data.games.map((g) => ({ name: g.name, path: g.path }));
  const known = new Set(manual.map((g) => g.path));
  const pcGames = [...manual, ...data.autoGames.filter((g) => !known.has(g.path)).map((g) => ({ name: g.name, path: g.path }))];
  return {
    kinds,
    videos: kinds.includes('videos') ? data.videos.map((v) => ({ path: v.path, name: v.name, dir: v.dir })) : [],
    albums: kinds.includes('music') ? albums : [],
    pcGames: kinds.includes('games') ? pcGames.sort((a, b) => collator.compare(a.name, b.name)) : [],
  };
}

/** Message de fin d'une récupération d'infos : rien à faire, ou ce qui a été trouvé ; les sources ignorées. */
export function scrapeDoneMessage(p: Data, tr: typeof t, plural: (key: string, n: number) => string): string {
  const skipped = p.skipped?.length ? tr('app.scrape.skipped', { list: p.skipped.join(', ') }) : '';
  if (!p.total) return `${tr('app.scrape.upToDate')}${skipped}`;
  return `${tr('app.scrape.done', { found: plural('app.scrape.found', p.found || 0), missing: plural('app.scrape.missing', p.missing || 0) })}${skipped}`;
}

// État des sources affiché par les Réglages (P4-20).
function refreshSources(): void {
  if (S.section === SETTINGS_VIEW) settings.refresh();
}

/** Analyse les sources : fichiers de la bibliothèque, jeux PC des dossiers ; puis récupère les infos si demandé. */
export async function scan(): Promise<void> {
  if (S.scanning) return;
  S.scanning = true;
  refreshSources();
  let items: MediaItem[] = [];
  try {
    const [lib, games] = (await Promise.all([api.scanLibrary(), api.scanGameSources()])) as Data[];
    items = Array.isArray(lib?.items) ? lib.items : [];
    S.sourceStatus = lib?.status || {};
    S.autoGames = Array.isArray(games?.games) ? games.games : [];
    S.gameSourceStatus = games?.status || {};
  } catch {
    items = [];
  }
  S.library = items;
  Object.assign(S, splitLibrary(items));
  S.scanning = false;
  S.scanned = true;
  if (S.section === HOME_VIEW) render();
  refreshSources();
  if (S.config!.scrape?.auto !== false) void startScrape(['videos', 'music', 'games'], { quiet: true });
}

async function addSource(kind: Kind, location: string): Promise<void> {
  if (!location) return;
  const next = withSource(S.config!, kind, location);
  if (!next) return toast(t('app.sources.already'));
  S.config = (await api.saveConfig(next)) as MireConfig;
  const check = (await api.checkLocation(location)) as Data | null;
  const why = check?.error ? check.error.charAt(0).toLowerCase() + check.error.slice(1) : t('app.sources.unreachable');
  toast(check?.ok ? t('app.sources.added') : t('app.sources.addedBut', { why }), { duration: check?.ok ? 3500 : 9000 });
  refreshSources();
  S.scanned = false;
  void scan();
}

export async function askSourceAddress(kind: Kind): Promise<void> {
  const res = await dialogs.openForm({
    title: t('app.sources.address.title'),
    help: t('app.sources.address.help'),
    fields: [{ id: 'location', label: t('app.sources.address.label'), value: '', placeholder: '\\\\NAS\\Films' }],
    actions: [
      { id: 'ok', label: t('app.sources.address.add'), kind: 'primary' },
      { id: 'cancel', label: t('common.cancel'), kind: 'ghost' },
    ],
  });
  const location = res?.action === 'ok' ? String(res.values.location ?? '').trim() : '';
  if (location) await addSource(kind, location);
}

export async function addSourceFolder(kind: Kind): Promise<void> {
  const p = await api.pickFolder();
  if (typeof p === 'string' && p) await addSource(kind, p);
}

export async function removeSource(kind: Kind, id: string): Promise<void> {
  S.config = (await api.saveConfig(withoutSource(S.config!, kind, id))) as MireConfig;
  refreshSources();
  toast(t('app.sources.removed'));
  void scan();
}

/** Le rouage de l'en-tête signale une récupération d'infos en cours ; il est caché dans les Réglages. */
export function updateScrapeButton(): void {
  shell.setGear({ hidden: S.section === SETTINGS_VIEW, scrape: S.scraping });
}

export async function startScrape(kinds: string[], { quiet = false, force = false }: { quiet?: boolean; force?: boolean } = {}): Promise<void> {
  if (S.scraping?.running) return;
  S.scrapeQuiet = quiet;
  S.scraping = { running: true, done: 0, total: 0 };
  updateScrapeButton();
  const jobs = scrapeJobs(kinds, { videos: S.videos, tracks: S.tracks, games: S.config!.games as unknown as Data[], autoGames: S.autoGames });
  const r = (await api.scrapeRun({ ...jobs, force })) as Data | null;
  if (r && r.ok === false && r.error) toast(r.error);
}

/** Relit les infos récupérées (pochettes des albums du mini-lecteur). */
export async function reloadScrape(): Promise<void> {
  S.scrape = ((await api.scrapeData()) as Data | null) || {};
  S.romsCache = {};
  if ([HOME_VIEW, 'search'].includes(S.section)) render();
}

/** Avancement de la récupération d'infos et des jeux copiés sur l'ordinateur. */
export function initLibrary(): void {
  api.onScrapeProgress((p) => {
    S.scraping = p;
    updateScrapeButton();
    if (p.running) return;
    void reloadScrape();
    if (!S.scrapeQuiet || p.found) toast(scrapeDoneMessage(p, t, pluralOf), { duration: p.total ? 6000 : undefined });
  });
  // Seule la fin est signalée : le suivi du téléchargement se fait dans le Centre.
  api.onRomDownload((p) => {
    if (p.phase !== 'done') return;
    delete S.romsCache[p.console as string];
    toast(romAddedNotice(p as never, t), { duration: 7000 });
  });
  api.onRomProgress((p) => toast(romProgressNotice(p as never, t), { duration: p.phase === 'done' ? 2500 : 5000 }));
}
