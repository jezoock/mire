/**
 * Thème avec son propre code (P4-27a, D-23), côté interface : l'hôte du cadre. Quand le thème choisi a une page
 * d'entrée, son cadre couvre toute la fenêtre à la place de l'accueil et des pages (le thème dessine son menu et son
 * agencement). Les écrans du cœur (explorateur et mode secours, Réglages, Centre, recherche, sites) s'affichent à la
 * place du cadre, qui reste chargé ; les boîtes de dialogue, les lecteurs, les messages et l'aide de la manette passent
 * par-dessus (`_theme-frame.scss`).
 *
 * Le chargement est signalé comme celui d'un thème (`ThemeLoadEvent`) : une poignée de main refusée, ou qui ne vient
 * pas, laisse le mode secours prendre le relais (P4-10).
 */
import type { ThemeLoadEvent } from '../../rescue/model.ts';
import type { DispatcherDeps } from './dispatcher.ts';
import { mountThemeFrame, type ThemeFrame } from './frame.ts';

export { serveThemePort, HIDDEN_INFOS } from './dispatcher.ts';
export type { DispatcherDeps, ThemeApiSource, ThemeConnection } from './dispatcher.ts';
export { mountThemeFrame, THEME_FRAME_ALLOW, THEME_FRAME_SANDBOX } from './frame.ts';

/** Thème avec code à afficher : son identifiant et l'adresse `mire-theme://` de sa page d'entrée. */
export interface CodeThemeRef {
  id: string;
  url: string;
}

export interface CodeThemeHostOptions {
  /** Élément qui reçoit le cadre (le `<body>`), et le reste de l'interface, rendu inerte sous le cadre. */
  host: HTMLElement;
  app(): HTMLElement | null;
  deps: Omit<DispatcherDeps, 'onHandshake'>;
  /** Libellé accessible du cadre. */
  label(): string;
  /** Chargement du thème (pour la surveillance du mode secours). */
  onLoad(event: ThemeLoadEvent): void;
}

export interface CodeThemeHost {
  /** Thème choisi : un thème avec code (cadre monté), ou `null` (le cadre est retiré). */
  apply(theme: CodeThemeRef | null): void;
  /** L'écran affiché est-il celui du thème (accueil, pages) ? Sinon, le cadre est caché. */
  show(visible: boolean): void;
  /** Identifiant du thème avec code monté, ou `null`. */
  current(): string | null;
  /** Le cadre est-il affiché ? */
  visible(): boolean;
}

export function createCodeThemeHost(opts: CodeThemeHostOptions): CodeThemeHost {
  let mounted: { ref: CodeThemeRef; frame: ThemeFrame } | null = null;
  let wanted = false;

  function sync() {
    const on = !!mounted && wanted;
    if (mounted) mounted.frame.frame.hidden = !on;
    const app = opts.app();
    if (app) app.inert = on;
    if (on) opts.host.dataset.codeTheme = mounted!.ref.id;
    else delete opts.host.dataset.codeTheme;
  }

  return {
    apply(theme) {
      if (mounted && theme && mounted.ref.id === theme.id && mounted.ref.url === theme.url) return;
      mounted?.frame.destroy();
      mounted = null;
      if (theme) {
        const id = theme.id;
        opts.onLoad({ theme: id, state: 'loading' });
        const frame = mountThemeFrame({
          url: theme.url,
          host: opts.host,
          label: opts.label(),
          deps: { ...opts.deps, onHandshake: (version) => opts.onLoad({ theme: id, state: version === null ? 'failed' : 'ready' }) },
        });
        mounted = { ref: theme, frame };
      }
      sync();
    },
    show(visible) {
      wanted = visible;
      sync();
    },
    current: () => mounted?.ref.id ?? null,
    visible: () => !!mounted && wanted,
  };
}
