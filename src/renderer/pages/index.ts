/**
 * Pages de la coquille (P4-11) : l'hôte `<mire-page>` et sa vue (`mire-page-view`), remplis d'après la route du
 * routeur (page et chemin dans les regroupements) et le thème choisi (moteur de thèmes). L'interface historique place
 * l'hôte dans la vue des écrans quand une page est affichée (section `page`) ; il garde son contenu entre deux
 * affichages.
 */
import type { InfoScalar, PageDefinition, PagePath, PagesChange, TvGuideResult } from '@mire/shared';
import { groupsAsRows, pageLayout, parentPath } from '@mire/ui/utils';
import type { Router } from '../shell/index.ts';
import { legacySectionOf } from '../shell/index.ts';
import { createThemeEngine, documentThemeHost } from '../themes/index.ts';
import type { ThemeEngine, ThemeEntry } from '../themes/index.ts';
import { parseTarget } from '@mire/shared';
import { createPageModel, pageName } from './model.ts';
import type { LevelSource, PageModel, PageViewData } from './model.ts';
import { createGuideView } from './guide.ts';

export { createPageModel, groupFormatter, pageName, ROW_SIZE } from './model.ts';
export type { PageViewData } from './model.ts';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

export interface PagesOptions {
  router: Router;
  /** Pages connues (`pages.list`), ou `null`. */
  pages(): readonly PageDefinition[] | null;
  level: LevelSource;
  onPagesChange(listener: (change: PagesChange) => void): unknown;
  t: Translate;
  /** Textes structurés des catalogues (formes plurielles, textes des cartes). */
  raw(key: string): unknown;
  onLanguageChange(listener: () => void): unknown;
  /** Thèmes connus (le premier, ou `mire`, par défaut). */
  themes: readonly ThemeEntry[];
  /** Faux si d'autres thèmes peuvent encore arriver (ceux des plugins, `engine.setThemes`) ; vrai par défaut. */
  themesReady?: boolean;
  /** Autres hôtes habillés par le même thème que les pages : l'accueil (`<mire-home>`, P4-12). */
  themed?: readonly HTMLElement[];
  /**
   * Le niveau demandé est chargé et rendu : titre de l'en-tête, et focus à rendre au contenu s'il s'est perdu (les
   * cartes du niveau précédent ont été retirées).
   */
  onLoaded(): void;
  /**
   * Programme des chaînes affichées (P6-24a, `api.tvGuide`) et heure d'une émission dans la langue de l'interface ;
   * sans eux, les cartes des chaînes n'en montrent pas.
   */
  tvGuide?(keys: string[]): Promise<TvGuideResult | null>;
  time?(ms: number): string;
}

export interface Pages {
  /** Hôte des pages, à placer dans la vue des écrans. */
  readonly host: HTMLElement;
  /** Moteur de thèmes, qui habille l'hôte et ceux de `themed` (palette, polices, fond) et donne la mise en page à la vue. */
  readonly engine: ThemeEngine;
  /** Ouvre un regroupement du niveau affiché, désigné par sa valeur. */
  openGroup(value: InfoScalar | null): boolean;
  /** Revient à une étape du chemin parcouru. */
  openPath(path: PagePath): boolean;
  /** Remonte d'un niveau ; faux à la racine de la page. */
  back(): boolean;
  loadMore(): Promise<void>;
  /** Nom de la page affichée (titre de l'en-tête). */
  title(): string;
  /** Section d'une page prête à l'emploi affichée (sa partie des Réglages, sa couleur), ou `null`. */
  legacySection(): string | null;
  current(): PageViewData | null;
  /** Page et chemin affichés (éditeurs des regroupements, P4-22), ou `null`. */
  route(): { page: string; path: PagePath } | null;
}

type ViewEl = HTMLElement & Record<string, unknown>;

export function createPages(opts: PagesOptions, doc: Document = document): Pages {
  const { router, t } = opts;
  const host = doc.createElement('mire-page');
  const view = doc.createElement('mire-page-view') as ViewEl;
  host.append(view);
  // La palette, les polices et le fond du thème habillent l'hôte des pages et celui de l'accueil, jamais les écrans
  // du cœur.
  const engine = createThemeEngine(opts.themes, documentThemeHost([host, ...(opts.themed ?? [])], doc), { ready: opts.themesReady });

  const json = (key: string) => {
    const v = opts.raw(key);
    return v && typeof v === 'object' ? JSON.stringify(v) : '';
  };
  /** Page de la route ; une page inconnue de la liste est demandée telle quelle (le catalogue dira si elle existe). */
  const page = (): PageDefinition | null => {
    const target = parseTarget(router.current().target);
    if (target?.kind !== 'page') return null;
    return opts.pages()?.find((p) => p.id === target.id) ?? { id: target.id, name: target.id, require: [] };
  };

  const model: PageModel = createPageModel({
    level: opts.level,
    t,
    rows: (depth, levels, display) => groupsAsRows(pageLayout(display, engine.current().page.layout), depth, levels),
    onUpdate: render,
  });

  function labels() {
    const p = model.route()?.page;
    return {
      path: t('pageView.path'),
      count: json('elements.group.count'),
      more: json('pageView.more'),
      loading: t('pageView.loading'),
      empty: t(model.current()?.missing ? 'pageView.missing' : 'pageView.empty'),
      // Une page de musique lit ses morceaux à la suite (« Lire l'album », P4-29).
      ...(p?.require?.includes('audio') ? { playAll: t('pageView.playAll') } : {}),
    };
  }

  // Programme des chaînes (P6-24a) : seulement pour les chaînes du niveau affiché, quand un plugin le fournit.
  const guide = opts.tvGuide
    ? createGuideView({
        fetch: opts.tvGuide,
        t,
        time: opts.time ?? ((ms) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })),
        onChange: (guides) => Object.assign(view, { guides: guides ?? '' }),
        active: () => host.isConnected,
      })
    : null;
  const channelKeys = (data: PageViewData): string[] =>
    [...data.elements, ...data.groups.flatMap((g) => g.elements ?? [])].filter((e) => e.tags?.includes('tv')).map((e) => e.key);

  function render(data: PageViewData) {
    guide?.show(channelKeys(data));
    Object.assign(view, {
      crumbs: data.crumbs,
      kind: data.kind,
      groups: data.groups,
      elements: data.elements,
      total: data.total,
      hasMore: data.hasMore,
      loading: data.loading,
      depth: data.depth,
      levels: data.levels,
      display: data.display,
      labels: labels(),
      cardLabels: json('elements.card'),
      moreLabels: json('elements.grid.more'),
    });
  }

  function applyTheme() {
    const { page: layout } = engine.current();
    Object.assign(view, { layout: layout.layout, card: layout.card, size: layout.size, background: layout.background });
  }

  // Un niveau chargé n'est annoncé qu'une fois rendu par la vue.
  let announce = false;
  view.addEventListener('mirePageRender', (e) => {
    if (!announce || (e as CustomEvent<{ loading: boolean }>).detail.loading) return;
    announce = false;
    opts.onLoaded();
  });

  async function load() {
    const p = page();
    if (!p) return;
    announce = false;
    await model.show(p, router.current().path);
    announce = true;
  }

  router.onChange(() => void load());
  view.addEventListener('mirePageMore', () => void model.more());
  // Sons du thème : le passage d'une carte à l'autre.
  view.addEventListener('focusin', (e) => {
    if ((e.target as Element).closest('mire-card, mire-group-card, .mire-page-view__row-title')) engine.play('move');
  });
  const refresh = async () => {
    await model.refresh();
    announce = true;
  };
  opts.onPagesChange(({ pages }) => {
    const r = model.route();
    if (r && pages.includes(r.page.id)) void refresh();
  });
  // Changement de thème : la mise en page (rangées ou grille) peut demander d'autres données.
  engine.onChange(() => {
    applyTheme();
    void refresh();
  });
  engine.set(undefined);
  opts.onLanguageChange(() => void refresh());

  const open = (path: PagePath) => router.open(router.current().target, { path, focus: 'content' });

  return {
    host,
    engine,
    openGroup(value) {
      const r = model.route();
      if (!r) return false;
      engine.play('select');
      return open([...r.path, value]);
    },
    openPath: (path) => open(path),
    back() {
      const r = model.route();
      const up = r && parentPath(r.path);
      if (!up) return false;
      engine.play('back');
      return open(up);
    },
    loadMore: () => model.more(),
    title() {
      const p = model.route()?.page ?? page();
      return p ? pageName(p, t) : '';
    },
    legacySection() {
      const r = model.route();
      return r ? legacySectionOf(r.page.id) : null;
    },
    current: () => model.current(),
    route() {
      const r = model.route();
      return r ? { page: r.page.id, path: r.path } : null;
    },
  };
}
