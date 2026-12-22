/** Lecteurs de musique et d'images (P4-15) : textes et icônes de `mire-mini-player` et de `mire-image-viewer`. */

/** Textes du mini-lecteur, déjà traduits par la page. */
export interface MiniPlayerLabels {
  prev: string;
  play: string;
  next: string;
  seek: string;
  volume: string;
  stop: string;
  /** Bouton et zone des paroles (P6-18a). */
  lyrics: string;
  /** Dit que les paroles ne suivent pas la musique (texte sans temps). */
  lyricsUnsynced: string;
}

/** Paroles du morceau en cours, découpées par la page (`parseLyrics`) ; du texte, jamais du HTML. */
export interface MiniPlayerLyrics {
  /** Synchronisées : la ligne en cours est mise en avant et suivie. */
  synced: boolean;
  lines: readonly { text: string }[];
}

/** Pas d'une flèche dans la zone des paroles, et d'une page (part de la hauteur visible). */
const LYRICS_STEP = 96;
const LYRICS_PAGE = 0.8;

/**
 * Défilement (pixels) demandé par une touche dans la zone des paroles ; 0 si la touche n'est pas pour elle, ou s'il n'y
 * a plus rien à montrer de ce côté : la flèche passe alors à l'élément voisin, comme partout dans Mire.
 */
export function lyricsScroll(key: string, box: { scrollTop: number; scrollHeight: number; clientHeight: number }): number {
  const page = Math.round(box.clientHeight * LYRICS_PAGE);
  const by = { ArrowUp: -LYRICS_STEP, ArrowDown: LYRICS_STEP, PageUp: -page, PageDown: page }[key] ?? 0;
  const left = by < 0 ? box.scrollTop : box.scrollHeight - box.clientHeight - box.scrollTop;
  return left >= 1 ? by : 0;
}

/** Icônes du mini-lecteur (balisage SVG du cœur), par nom. */
export type MiniPlayerIcons = Partial<Record<'prev' | 'play' | 'pause' | 'next' | 'volume' | 'close' | 'lyrics', string>>;

/** Textes de la visionneuse, déjà traduits par la page. */
export interface ImageViewerLabels {
  /** Nom accessible de la visionneuse (boîte plein écran). */
  name: string;
  close: string;
  prev: string;
  next: string;
  slideshow: string;
  slideshowStop: string;
}

/** Icônes de la visionneuse (balisage SVG du cœur), par nom. */
export type ImageViewerIcons = Partial<Record<'close' | 'play' | 'pause' | 'chevL' | 'chevR', string>>;
