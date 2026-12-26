/**
 * Vue web (P4-16), sans DOM : la barre d'un site rédigée d'après l'état publié par le processus principal
 * (`web-state`) et la page d'où vient une vue. Testé sous `node:test` (`test/renderer/web.test.ts`).
 */
import type { WebBarView, WebViewKind } from '@mire/ui/utils';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

const KINDS: readonly WebViewKind[] = ['site', 'rom', 'bookmark', 'tv'];

/** Genre publié, sinon déduit du préfixe de l'identifiant (état d'une version précédente). */
export function kindOf(id: string, published: unknown): WebViewKind {
  if (KINDS.includes(published as WebViewKind)) return published as WebViewKind;
  if (id.startsWith('rom:')) return 'rom';
  if (id.startsWith('bm:')) return 'bookmark';
  if (id.startsWith('tv:')) return 'tv';
  return 'site';
}

/** Page d'où vient une vue web : Jeux pour les sites de jeux, Télévision pour les portails TV, sinon Streaming. */
export function webHome(id: unknown): 'games' | 'tv' | 'streaming' {
  const kind = kindOf(String(id ?? ''), null);
  return kind === 'rom' ? 'games' : kind === 'tv' ? 'tv' : 'streaming';
}

/** Libellé du bouclier : désactivé sur ce site, ou nombre d'éléments bloqués. */
export function adLabel(t: Translate, on: boolean, blocked: number): string {
  return on ? t('webView.bar.adBlocked', { count: blocked }) : t('webView.bar.adOff');
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * Barre d'un site d'après son état publié. Nom et couleur viennent du processus principal (entrée résolue, couleur
 * contrôlée) : l'interface ne relit pas la configuration. Le bouclier n'est montré que si une extension des vues web
 * sait s'activer ou se désactiver sur un site (`shield`, bloqueur de publicités installé et actif). Le bouton de la
 * manette (P6-06a) n'est montré que pour un site enregistré (`padToSite` : la manette lui est transmise) ; celui du
 * micro (P7-11), que pour un site qui le demande (`microphone`).
 */
export function webBarView(state: Record<string, unknown> | null | undefined, opts: { t: Translate }): WebBarView | null {
  if (!state || typeof state.id !== 'string') return null;
  const { t } = opts;
  const id = state.id;
  const kind = kindOf(id, state.kind);
  const rom = kind === 'rom' && state.rom && typeof state.rom === 'object' ? (state.rom as Record<string, unknown>) : null;
  const sites = rom && Array.isArray(rom.sites) ? (rom.sites as { name?: unknown }[]).map((s) => text(s?.name)) : [];
  const on = state.adOn !== false;
  const blocked = num(state.blocked);
  const label = adLabel(t, on, blocked);
  return {
    id,
    kind,
    name: text(state.name),
    color: text(state.color),
    title: rom ? '' : text(state.title),
    loading: !!state.loading,
    canGoBack: !!state.canGoBack,
    canGoForward: !!state.canGoForward,
    hasSearch: !!state.hasSearch,
    adblock: state.shield === true ? { on, blocked, label, title: t('webView.bar.adHint', { state: label }) } : null,
    rom: rom ? { sites, site: num(rom.site) } : null,
    // Réglage de la manette (P6-06a) : les sites enregistrés seulement.
    gamepad: kind === 'site' ? { on: state.padToSite === true } : null,
    microphone: microphoneOf(state),
  };
}

/**
 * Sites de la configuration avec le choix de l'utilisateur pour la manette du site `id` (P6-06a) : `gamepadToSite`
 * l'emporte désormais sur ce que demande le plugin. Les autres sites ne changent pas.
 */
export function withSiteGamepad<T extends { id?: unknown }>(web: readonly T[], id: string, on: boolean): T[] {
  return web.map((w) => (w.id === id ? { ...w, gamepadToSite: on } : w));
}

/**
 * La manette va-t-elle au site affiché quand il a la main (P6-06a) ? D'après le dernier état publié de ce site
 * (`padToSite`) ; aucun site affiché : non.
 */
export function activePadToSite(active: string | null, states: Readonly<Record<string, Record<string, unknown> | undefined>>): boolean {
  return !!active && Object.hasOwn(states, active) && states[active]?.padToSite === true;
}

/** Micro du site affiché d'après son état publié (P7-11) : son origine et s'il est accordé ; `null` : pas demandé. */
export function microphoneOf(state: Record<string, unknown> | null | undefined): { origin: string; on: boolean } | null {
  const m = state?.microphone as { origin?: unknown; on?: unknown } | null | undefined;
  return m && typeof m.origin === 'string' ? { origin: m.origin, on: m.on === true } : null;
}
