/**
 * Contexte des contrôleurs : état, client API, messages et traduction, plus les opérations de la racine de
 * composition (`src/renderer/root/`) qu'ils appellent. Tout est injecté : les contrôleurs ne touchent ni au DOM ni à
 * `window`, et se testent sans Electron.
 */
import type { MireApi } from '../api/index.ts';
import type { State } from '../state/index.ts';
import type { InfoScalar, PagePath } from '@mire/shared';
import type { CandidateSpec, FormResult } from '@mire/ui/utils';
import type { FormOptions } from '../ui/dialogs.ts';
import type { Search } from '../search/index.ts';
import type { Explorer } from '../explorer/index.ts';
import type { Settings } from '../settings/index.ts';
import type { Session } from '../assistant/model.ts';

/** Lecteur vidéo (`src/renderer/players/video.ts`, P4-14) : ce que ses commandes font. */
export interface VideoUi {
  close(): void;
  togglePlay(): void;
  /** Vidéo suivante (1) ou précédente (-1) de la liste. */
  step(d: number): void;
  cycleSubtitles(): void;
  /** Ferme le lecteur et reprend la vidéo dans le lecteur externe. */
  openExternally(): void;
  /** Avance (secondes positives) ou recule. */
  seek(seconds: number): void;
}

/** Mini-lecteur de musique (`src/renderer/players/audio.ts`, P4-15) : ce que ses commandes font. */
export interface MusicUi {
  togglePlay(): void;
  /** Morceau suivant (1) ou précédent (-1) de la file. */
  step(d: number): void;
  /** Arrête la musique et vide la file. */
  stop(): void;
  /** Avance (secondes positives) ou recule dans le morceau. */
  seek(seconds: number): void;
  /** Ouvre ou ferme la zone des paroles (P6-18a) ; sans effet si le morceau n'en a pas. */
  toggleLyrics(): void;
}

/** Visionneuse d'images (`src/renderer/players/images.ts`, P4-15) : ce que ses commandes font. */
export interface ImagesUi {
  close(): void;
  /** Image suivante (1) ou précédente (-1), en boucle. */
  step(d: number): void;
  toggleSlideshow(): void;
}

/** Élément (vidéo, morceau, jeu…) ou réponse du processus principal, aux champs encore peu décrits (`state/`). */
export type Data = Record<string, any>;

export interface ToastOptions {
  duration?: number;
  action?: string;
  onAction?: () => void;
}

/** Opérations de la racine de composition (`src/renderer/root/ui.ts`) utilisées par les contrôleurs. */
export interface RootUi {
  // Écrans et vues
  render(opts?: { resetScroll?: boolean }): void;
  go(section: string, opts?: { focus?: string }): void;
  /** Ouvre une cible (routeur de la coquille, P4-07) ; faux si aucune vue ne l'affiche encore. */
  open(target: string, opts?: { path?: PagePath; focus?: string }): boolean;
  /** Vue de page (P4-11) : ouvre un regroupement du niveau affiché, une étape du chemin ; tranche suivante. */
  openPageGroup(value: InfoScalar | null): boolean;
  openPagePath(path: PagePath): boolean;
  loadMorePage(): Promise<void>;
  /** Écran ou page suivant (1) ou précédent (-1) du menu. */
  cycle(step: number): void;
  /** Ouvre un site déjà ouvert, choisi dans le menu (`tv:…`, `rom:…`, `bm:…` ou un service). */
  openSite(id: string): void;
  back(): void;
  /** Ouvre les Réglages ; `part` : la partie qui reçoit le focus (`sources`, `games`…). */
  revealSettings(part: string | null): void;
  /** Le rouage : les Réglages, sur la partie de la page affichée. */
  openPageSettings(): void;
  confirm(title: string, help: string, yes: string): Promise<boolean>;
  // Fiches et éléments
  /** Clé de l'élément du catalogue dont la carte a le focus (vue de page, accueil, Recherche), ou `null`. */
  selectedKey?(): string | null;
  /** Clés des éléments du niveau de page affiché qui contient cette clé ; aucune hors d'une page. */
  pageLevelKeys?(key: string): string[];
  /** Regroupement dont la carte a le focus (vue de page, accueil), désigné par sa page et son chemin, ou `null`. */
  selectedGroup?(): { page: string; path: PagePath } | null;
  /** Après une modification faite dans un éditeur (P4-22) : la Recherche se met à jour (les pages le font seules). */
  afterEdit?(): void;
  /** Relit les pages (P4-21) : le menu suit une page créée, modifiée ou supprimée. */
  reloadPages?(): Promise<void>;
  /** Consoles changées par `mire-games` (P4-17) : nouvelle configuration, Centre et vues redessinés. */
  afterConsolesChange?(config: Data): void;
  // Bibliothèque et sources
  openFileDialog(): void;
  scan(): void;
  addSourceFolder(kind: string): Promise<void>;
  askSourceAddress(kind: string): Promise<void>;
  removeSource(kind: string, id: string): Promise<void>;
  startScrape(kinds: string[], opts?: { force?: boolean; quiet?: boolean }): void;
  reloadScrape(): Promise<void>;
  // Lecture
  /** `level` : clés des éléments du niveau de page d'où le fichier est ouvert (suite de lecture, P7-06). */
  playInContext(item: Data, level?: string[]): void;
  playRecent(item: Data): void;
  playQueue(list: Data[], index: number): void;
  pauseAudio(): void;
  toggleAudio(): void;
  /** Commandes du lecteur vidéo (P4-14). */
  video: VideoUi;
  /** Commandes du mini-lecteur de musique et de la visionneuse d'images (P4-15). */
  music: MusicUi;
  images: ImagesUi;
  /** Volume des lecteurs intégrés, de 0 à 1. */
  setVolume(volume: number): void;
  openExternal(item: { path: string; name: string }, start?: number): void;
  addRecent(item: Data): void;
  // Télévision
  playChannel(channel: Data | undefined): void;
  loadChannels(): void;
  // Jeux
  downloadGameBookmark(id: string | undefined): void;
  addGame(): Promise<void>;
  openRomBrowser(consoleId: unknown, opts?: { site?: number; url?: string }): void;
  // Sites
  openWeb(id: string, url?: string): void;
  openTvWeb(web: Data): void;
  openBookmark(id: string): void;
  bookmarkCurrentPage(): void;
  bookmarkCurrentGame(): void;
  learnSearch(): void;
  syncWeb(): void;
  /** Barre du site redessinée d'après le dernier état publié (P4-16). */
  refreshWebBar(): void;
  // Recherche (P4-13)
  getQueries(): string[];
  rememberQuery(query: string): void;
  /** Écran de la Recherche (`src/renderer/search/`). */
  search: Pick<Search, 'query' | 'setQuery' | 'refresh' | 'pageOf' | 'watchResult' | 'resetWatch' | 'watchSetup'>;
  // Explorateur (P4-08)
  /** Écran de l'explorateur (`src/renderer/explorer/`). */
  explorer: Pick<Explorer, 'open' | 'show' | 'more' | 'pick' | 'focusedRowKey' | 'picked' | 'clearPicks' | 'fileOf' | 'copyChanged'>;
  /** Écran des Réglages (`src/renderer/settings/`, P4-20). */
  settings: Pick<Settings, 'refresh' | 'draft' | 'clearDraft' | 'focus'>;
  // Téléchargements, boutique, réglages
  updateDlBadge(): void;
  loadCatalog(): Promise<void>;
  /** Centre (P4-18) : affiche l'onglet `downloads`, `apps`, `consoles`, `plugins` ou `repos`. */
  showCentreTab(tab: string): void;
  /** Centre (P4-19) : relit les plugins et les dépôts (sans réseau), puis redessine le Centre. */
  loadPlugins(): Promise<void>;
  /** Redessine le Centre ; `focus` : sélecteur de l'élément à focaliser après le rendu. */
  refreshCentre(focus?: string): void;
  afterStoreChange(result: unknown, message: string): Promise<void>;
  setCfg(path: string, value: unknown): Promise<void>;
  saveUi(mutate: (ui: Data) => void): Promise<void>;
  /** Mode secours (P4-10) : thèmes proposés, bandeau redessiné. */
  rescue: { themes(): { id: string; name: string }[]; refresh(): void };
  /** Assistant du premier lancement (P4-23, `src/renderer/assistant/`). */
  assistant: AssistantUi;
}

/** Assistant du premier lancement (P4-23) : son passage en cours, l'écran, sa fermeture. */
export interface AssistantUi {
  /** Passage en cours (changé par le contrôleur `mire-assistant`). */
  session(): Session;
  /** Redessine ; `focus` : l'élément de l'étape (`--focus`) reçoit le focus après le rendu. */
  refresh(focus?: boolean): void;
  /** Ouvre l'assistant sur un nouveau passage (premier lancement, ou relancé depuis les Réglages). */
  open(): void;
  /** Quitte l'assistant vers l'accueil, ou vers l'onglet Plugins du Centre. */
  close(to: 'home' | 'centre'): void;
}

export interface ControllerContext {
  S: State;
  api: MireApi;
  toast(message: string, opts?: ToastOptions): void;
  /** Traduction des textes (catalogues `@mire/shared/i18n`). */
  t(key: string, vars?: Record<string, string | number>): string;
  /** Texte au pluriel d'après un nombre (formes `one`, `other`… des catalogues) ; à défaut, la forme `other`. */
  plural?(key: string, count: number): string;
  ui: RootUi;
  /** Nombre d'éléments ajoutés à chaque « Afficher plus ». */
  page: number;
  /** Service des boîtes de dialogue sur les composants (P4-06) : action des boutons des boîtes. */
  dialogs: {
    act(args: Record<string, unknown>): Promise<void>;
    /** Formulaire sur `ds-modal` (`openForm` de `ui/dialogs.ts`). */
    form(opts: FormOptions): Promise<FormResult>;
    /** Choisir la bonne fiche (`pickCandidate` de `ui/dialogs.ts`) : la fiche choisie, ou `null`. */
    pick?<T extends CandidateSpec>(items: readonly T[], opts: { title: string; help?: string }): Promise<T | null>;
  };
}
