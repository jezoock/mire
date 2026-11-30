/**
 * Racine de composition, marque-pages pris depuis la barre d'un site (P4-16) : la page affichée devient une vidéo
 * (film ou série, infos récupérées aussitôt), ou un jeu à télécharger plus tard ; téléchargement d'un jeu bookmarké.
 */
import type { MireConfig } from '@mire/shared/ipc';
import { S } from '../state/index.ts';
import { api } from '../api/index.ts';
import { t } from '../i18n/index.ts';
import { toast } from '../ui/toast.ts';
import * as dialogs from '../ui/dialogs.ts';
import type { Data } from '../controllers/types.ts';
import { render } from './navigation.ts';
import { syncWeb } from './sites.ts';
import { scan } from './library.ts';
import { loadDownloads } from './centre.ts';

const b = (key: string, vars?: Record<string, string | number>) => t(`app.bookmarks.${key}`, vars);

/** Titre proposé pour une page : son titre sans le nom du site (« Film - Site » → « Film »). */
export const titleOfPage = (title: unknown): string =>
  String(title || '')
    .replace(/\s*[-|–].*$/, '')
    .trim();

/** Adresse lisible (caractères spéciaux décodés) ; telle quelle si elle ne se décode pas. */
export function readableUrl(url: string): string {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

/** État du site affiché, et la page à mettre en marque-page (son adresse de marque-page, sinon son adresse). */
function currentPage(): { st: Data | undefined; url: string | undefined } {
  const st = S.webStates[S.webActive as string] as Data | undefined;
  return { st, url: st?.bookmarkUrl || st?.url };
}

// La vue web est une couche native au-dessus de l'interface : on la cache pour voir la boîte, elle revient après.
const hideWeb = () => {
  if (S.section === 'web') void api.webHide();
};

/** Marque-page de la page de streaming affichée : une entrée vidéo, dont les infos sont récupérées aussitôt. */
export async function bookmarkCurrentPage(): Promise<void> {
  const { st, url } = currentPage();
  if (!url) return toast(b('noPage'));
  hideWeb();
  const res = await dialogs.openForm({
    title: b('page.title'),
    help: readableUrl(url),
    fields: [
      { id: 'title', label: b('page.search'), value: titleOfPage(st?.title), full: true },
      {
        id: 'type',
        type: 'select',
        label: b('page.type'),
        value: 'movie',
        options: [
          ['movie', b('page.movie')],
          ['tv', b('page.series')],
        ],
        full: true,
      },
      { id: 'season', label: b('page.season'), value: '', placeholder: b('page.seasonHint') },
      { id: 'episode', label: b('page.episode'), value: '', placeholder: b('page.episodeHint') },
    ],
    actions: [
      { id: 'add', label: b('page.add'), kind: 'primary' },
      { id: 'cancel', label: t('common.cancel'), kind: 'ghost' },
    ],
  });
  if (res?.action !== 'add') return syncWeb();
  const v = res.values as Record<string, string>;
  const title = String(v.title ?? '').trim();
  if (!title) return toast(b('page.noTitle'));
  toast(b('page.adding'), { duration: 3000 });
  const r = (await api.bookmarkAdd({ url, title, type: v.type, season: v.season, episode: v.episode } as never)) as Data | null;
  if (!r?.ok) return toast(r?.error || b('addFailed'), { duration: 7000 });
  S.config = r.config;
  S.scrape = ((await api.scrapeData()) as Data | null) || {};
  await scan(); // la nouvelle entrée apparaît dans les Vidéos
  syncWeb(); // on reste sur la page, la vue web revient
  toast(r.scraped ? b('page.added', { title }) : b('page.addedNoInfo', { title }), { duration: 6000 });
}

/** Marque-page d'un jeu depuis le site de téléchargement : sa page, ou un lien collé. */
export async function bookmarkCurrentGame(): Promise<void> {
  const { st, url } = currentPage();
  const curConsole = st?.rom?.console;
  hideWeb();
  const res = await dialogs.openForm({
    title: b('game.title'),
    help: b('game.help'),
    fields: [
      { id: 'title', label: b('game.name'), value: titleOfPage(st?.title), full: true },
      { id: 'source', label: b('game.source'), value: url || '', full: true },
    ],
    actions: [
      { id: 'add', label: b('game.add'), kind: 'primary' },
      { id: 'cancel', label: t('common.cancel'), kind: 'ghost' },
    ],
  });
  if (res?.action !== 'add') return syncWeb();
  const v = res.values as Record<string, string>;
  const source = String(v.source ?? '').trim();
  if (!source) {
    toast(b('game.noLink'));
    return syncWeb();
  }
  toast(b('game.adding'), { duration: 3000 });
  const r = (await api.gameBookmarkAdd({ source, title: String(v.title ?? '').trim(), console: curConsole })) as Data | null;
  if (!r?.ok) {
    toast(r?.error || b('addFailed'), { duration: 7000 });
    return syncWeb();
  }
  S.config = r.config;
  await loadDownloads();
  // Système non déterminé : on le demande (console ouverte par défaut).
  if (r.needSystem) await askBookmarkConsole(r.bookmark.id, curConsole);
  // Fiche trouvée pour le marque-page (à l'ajout, ou quand le système a été choisi) : affichée sur sa carte.
  S.scrape = ((await api.scrapeData()) as Data | null) || {};
  syncWeb();
  toast(b('game.added'), { duration: 6000 });
}

/** Demande à quel système rattacher un jeu bookmarké (console ouverte par défaut). */
async function askBookmarkConsole(id: string, def: unknown): Promise<void> {
  const options: [string, string][] = [['pc', t('app.games.pc')], ...S.config!.emulators.map((e): [string, string] => [e.id, e.name ?? ''])];
  const res = await dialogs.openForm({
    title: b('system.title'),
    help: b('system.help'),
    fields: [{ id: 'console', type: 'select', label: b('system.label'), value: def != null ? String(def) : options[0]![0], options, full: true }],
    actions: [{ id: 'ok', label: b('system.ok'), kind: 'primary' }],
  });
  const val = res?.values?.console;
  if (val == null) return;
  const r = (await api.gameBookmarkSetConsole(id, val as string)) as Data | null;
  if (r?.config) S.config = r.config as MireConfig;
}

export async function downloadGameBookmark(id: string | undefined): Promise<void> {
  if (!id) return;
  const r = (await api.gameBookmarkDownload(id)) as Data | null;
  if (!r?.ok) return toast(r?.error || b('downloadFailed'), { duration: 7000 });
  await loadDownloads();
  toast(b('downloadStarted'), { duration: 5000 });
  render();
}
