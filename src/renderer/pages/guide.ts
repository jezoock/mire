/**
 * Programme des chaînes sur les cartes de la page Télévision (P6-24a) : la page donne les clés des chaînes qu'elle
 * affiche, le processus principal rend leurs émissions (`tvGuide`, plugins de programme) et chaque carte montre
 * « maintenant » (avec sa progression) et « ensuite ». Sans plugin de programme, ou sans chaîne affichée, les cartes
 * ne reçoivent rien : la page ne change pas. Tant que des chaînes sont affichées, le programme est redemandé chaque
 * minute (le processus principal le garde en cache) et la progression avance.
 */
import { nowNext, type TvGuideProgramme, type TvGuideResult } from '@mire/shared';
import type { CardGuide } from '@mire/ui/utils';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** Chaînes demandées au plus (borne du processus principal). */
export const GUIDE_MAX_KEYS = 200;
/** Intervalle de mise à jour (ms). */
export const GUIDE_REFRESH = 60000;

/** Ce qu'une carte montre du programme de sa chaîne à l'heure `now` ; `null` si rien n'est connu. */
export function guideCard(list: readonly TvGuideProgramme[] | undefined, now: number, t: Translate, time: (ms: number) => string): CardGuide | null {
  const nn = nowNext(list, now);
  if (!nn.now && !nn.next) return null;
  const card: CardGuide = {};
  if (nn.now) {
    card.now = t('tv.guide.now', { title: nn.now.title, start: time(nn.now.start), end: time(nn.now.end) });
    card.progress = nn.progress;
    if (nn.now.description) card.about = nn.now.description;
  }
  if (nn.next) card.next = t('tv.guide.next', { title: nn.next.title, start: time(nn.next.start) });
  return card;
}

/** Cartes de toutes les chaînes qui ont un programme connu. */
export function guideCards(programmes: Record<string, TvGuideProgramme[]>, now: number, t: Translate, time: (ms: number) => string): Record<string, CardGuide> {
  const out: Record<string, CardGuide> = {};
  for (const [key, list] of Object.entries(programmes)) {
    const card = guideCard(list, now, t, time);
    if (card) out[key] = card;
  }
  return out;
}

export interface GuideViewOptions {
  /** Programme des chaînes (`api.tvGuide`). */
  fetch(keys: string[]): Promise<TvGuideResult | null>;
  t: Translate;
  /** Heure d'une émission dans la langue de l'interface (« 20:40 »). */
  time(ms: number): string;
  /** Nouvelles cartes : `null` pour n'en donner aucune (sans programme). */
  onChange(guides: Record<string, CardGuide> | null): void;
  /** Faux quand la page n'est plus à l'écran : les mises à jour s'arrêtent jusqu'au prochain affichage. */
  active?(): boolean;
  now?(): number;
}

export function createGuideView(opts: GuideViewOptions) {
  const now = opts.now ?? Date.now;
  let keys: string[] = [];
  let programmes: Record<string, TvGuideProgramme[]> = {};
  let shown = '';
  let timer: ReturnType<typeof setInterval> | null = null;
  let asked = 0;

  function publish(): void {
    const cards = guideCards(programmes, now(), opts.t, opts.time);
    const next = Object.keys(cards).length ? JSON.stringify(cards) : '';
    if (next === shown) return;
    shown = next;
    opts.onChange(next ? cards : null);
  }

  async function load(): Promise<void> {
    if (opts.active && !opts.active()) return stop();
    const ask = ++asked;
    const r = keys.length ? await opts.fetch(keys).catch(() => null) : null;
    // Une demande plus récente est partie entre-temps : sa réponse l'emportera.
    if (ask !== asked) return;
    programmes = r?.available && r.programmes && typeof r.programmes === 'object' ? r.programmes : {};
    publish();
  }

  function stop(): void {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return {
    /** Chaînes affichées (clés d'éléments) ; une autre liste fait redemander le programme. */
    show(list: readonly string[]): void {
      const next = [...new Set(list)].slice(0, GUIDE_MAX_KEYS);
      if (next.join('\n') === keys.join('\n') && (timer || !keys.length)) return;
      keys = next;
      if (!keys.length) {
        stop();
        programmes = {};
        asked++;
        publish();
        return;
      }
      void load();
      timer ??= setInterval(() => void load(), GUIDE_REFRESH);
    },
    stop,
  };
}

export type GuideView = ReturnType<typeof createGuideView>;
