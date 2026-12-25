/**
 * Racine de composition, bibliothèque : analyse des sources (qui met le catalogue à jour dans le processus
 * principal), ajout et retrait d'une source, récupération des infos en ligne et son avancement.
 */
import type { MediaItem, MireConfig } from '@mire/shared/ipc';
import { TOKEN_PROTOCOLS, type LocationProtocol, type TokenProtocol } from '@mire/shared';
import type { FieldSpec } from '@mire/ui/utils';
import { S } from '../state/index.ts';
import { api } from '../api/index.ts';
import { t } from '../i18n/index.ts';
import { toast } from '../ui/toast.ts';
import * as dialogs from '../ui/dialogs.ts';
import { HOME_VIEW, SETTINGS_VIEW } from '../shell/index.ts';
import type { Data } from '../controllers/types.ts';
import { pluralOf, shell } from './screens.ts';
import { settings } from './tools.ts';
import { render } from './navigation.ts';
import { romAddedNotice, romProgressNotice } from '../centre/index.ts';
import { scrapeDoneMessage, scrapeJobs, splitLibrary, withSource, withoutSource } from './model.ts';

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

/** Genre d'une adresse et ce qui y donne accès : identifiant et mot de passe, ou jeton d'un serveur (P6-09a). */
interface SourceAccess {
  protocol?: LocationProtocol;
  user?: string;
  password?: string;
  token?: string;
}

const isTokenProtocol = (p: unknown): p is TokenProtocol => (TOKEN_PROTOCOLS as readonly unknown[]).includes(p);

/** Range les identifiants ou le jeton d'une adresse dans le processus principal ; `null` si tout va bien, sinon le message. */
async function storeAccess(location: string, access: SourceAccess): Promise<string | null> {
  let r: Data | null = null;
  if (isTokenProtocol(access.protocol)) {
    if (!access.token) return null;
    r = (await api.librarySetToken(location, access.protocol, access.token)) as Data | null;
  } else if (access.user || access.password) {
    r = (await api.librarySetCredentials(location, access.user ?? '', access.password ?? '')) as Data | null;
  } else return null;
  return r?.ok ? null : r?.error || t('app.errors.actionFailed');
}

/**
 * Ajoute une source. Les identifiants d'une adresse protégée (P6-12a) ou le jeton d'un serveur (P6-09a) vont au
 * processus principal avant l'ajout : la première analyse les a déjà, et un refus (adresse en http:// sur Internet…)
 * n'ajoute rien. Ils ne reviennent jamais.
 */
async function addSource(kind: string, location: string, access: SourceAccess = {}): Promise<void> {
  if (!location) return;
  const next = withSource(S.config!, kind, location, access.protocol);
  if (!next) return toast(t('app.sources.already'));
  const refused = await storeAccess(location, access);
  if (refused) return toast(refused, { duration: 9000 });
  S.config = (await api.saveConfig(next)) as MireConfig;
  const check = (await api.checkLocation(location)) as Data | null;
  const why = check?.error ? check.error.charAt(0).toLowerCase() + check.error.slice(1) : t('app.sources.unreachable');
  toast(check?.ok ? t('app.sources.added') : t('app.sources.addedBut', { why }), { duration: check?.ok ? 3500 : 9000 });
  refreshSources();
  S.scanned = false;
  void scan();
}

/** Genres proposés dans le formulaire, dans l'ordre (`''` : partage réseau, serveur web ou liste de lecture). */
const ADDRESS_KINDS = ['', 'webdav', 'jellyfin', 'plex', 'podcast'] as const;
/** Genres qui demandent un identifiant et un mot de passe, plutôt qu'un jeton. */
const PASSWORD_KINDS = ADDRESS_KINDS.filter((k) => !isTokenProtocol(k));

/**
 * Formulaire « Ajouter une adresse ». Pour la bibliothèque, aussi le genre d'adresse (stockage WebDAV, P6-12a ; serveur
 * Jellyfin ou Emby, serveur Plex, flux de podcast, P6-09a) et, selon le genre, un identifiant et un mot de passe ou la
 * clé d'API du serveur ; un dossier de jeux PC garde le seul champ de l'adresse.
 */
export async function askSourceAddress(kind: string): Promise<void> {
  const library = kind !== 'game';
  const location = { id: 'location', label: t('app.sources.address.label'), value: '', placeholder: '\\\\NAS\\Films' };
  const withPassword = { field: 'protocol', values: [...PASSWORD_KINDS] };
  const access: FieldSpec[] = [
    {
      id: 'protocol',
      type: 'select',
      label: t('app.sources.address.kind'),
      value: '',
      options: ADDRESS_KINDS.map((k) => [k, t(`app.sources.address.kinds.${k || 'auto'}`)]),
      full: true,
    },
    { id: 'user', label: t('app.sources.address.user'), value: '', when: withPassword },
    { id: 'password', type: 'password', label: t('app.sources.address.password'), value: '', when: withPassword },
    { id: 'token', type: 'password', label: t('app.sources.address.token'), value: '', full: true, when: { field: 'protocol', values: [...TOKEN_PROTOCOLS] } },
  ];
  const res = await dialogs.openForm({
    title: t('app.sources.address.title'),
    help: library ? `${t('app.sources.address.help')} ${t('app.sources.address.credentialsHelp')}` : t('app.sources.address.help'),
    fields: library ? [{ ...location, full: true }, ...access] : [location],
    actions: [
      { id: 'ok', label: t('app.sources.address.add'), kind: 'primary' },
      { id: 'cancel', label: t('common.cancel'), kind: 'ghost' },
    ],
  });
  if (res?.action !== 'ok') return;
  const where = String(res.values.location ?? '').trim();
  if (!where) return;
  if (!library) return addSource(kind, where);
  const protocol = ADDRESS_KINDS.find((k) => k && k === res.values.protocol) || undefined;
  const text = (id: string) => String(res.values[id] ?? '');
  await addSource(kind, where, { protocol, user: text('user'), password: text('password'), token: text('token').trim() });
}

export async function addSourceFolder(kind: string): Promise<void> {
  const p = await api.pickFolder();
  if (typeof p === 'string' && p) await addSource(kind, p);
}

export async function removeSource(kind: string, id: string): Promise<void> {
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
  try {
    const r = (await api.scrapeRun({ ...jobs, force })) as Data | null;
    if (r && r.ok === false && r.error) toast(r.error);
  } catch (err) {
    // Échec avant tout avancement : aucun message de fin n'arrivera, une nouvelle demande doit rester possible.
    S.scraping = null;
    updateScrapeButton();
    throw err;
  }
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
