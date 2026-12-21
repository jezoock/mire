/**
 * Programme de la télévision tel que l'interface le reçoit (P6-24a) : les émissions à venir de chaque chaîne affichée,
 * par clé d'élément, et ce qu'en montre une carte (« maintenant », avec sa progression, et « ensuite »). Le contrat du
 * plugin qui fournit le programme est dans le SDK (`tv-guide.ts`).
 */
import type { TvGuideProgramme } from '../../plugin-sdk/src/tv-guide.ts';

export type { TvGuideProgramme };

/** Réponse de `tvGuide` : `available` faux sans plugin de programme (rien ne s'affiche). */
export interface TvGuideResult {
  available: boolean;
  /** Émissions connues de chaque chaîne (clé d'élément), dans l'ordre, celles déjà finies retirées. */
  programmes: Record<string, TvGuideProgramme[]>;
}

/** Émission en cours (avec sa progression, entre 0 et 1) et suivante, à l'heure `now` (millisecondes). */
export interface NowNext {
  now: TvGuideProgramme | null;
  next: TvGuideProgramme | null;
  progress: number | null;
}

/**
 * Ce qui passe à l'heure `now` d'après une liste d'émissions triées : l'émission en cours et la suivante ; sans
 * émission en cours, la prochaine seulement (`now` nul).
 */
export function nowNext(list: readonly TvGuideProgramme[] | undefined, now: number): NowNext {
  const rest = (list ?? []).filter((p) => p.end > now);
  const first = rest[0] ?? null;
  if (first && first.start <= now) {
    const progress = Math.min(1, Math.max(0, (now - first.start) / (first.end - first.start)));
    return { now: first, next: rest[1] ?? null, progress };
  }
  return { now: null, next: first, progress: null };
}
