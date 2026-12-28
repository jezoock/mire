/** Types du catalogue de la boutique. */

/** Plateforme vue par la boutique : elle installe sous Windows, macOS et Linux. */
export type StorePlatform = 'win32' | 'darwin' | 'linux' | 'other';
export type InstallPlatform = Exclude<StorePlatform, 'other'>;

/** Console proposée par la boutique. */
export interface StoreSystem {
  /** Identifiant dans la boutique (`nes`, `ps1`…), utilisé dans `store` des consoles (`<émulateur>:<système>`). */
  id: string;
  name: string;
  /** Sous-dossier des jeux, sous le dossier des ROMs de la boutique. */
  folder: string;
  /** Système du référentiel `SYSTEMS` (`@mire/shared`). */
  libretro: string;
  /** Extensions enregistrées sur la console. */
  ext: string[];
  /** Cœur RetroArch (systèmes de RetroArch seulement). */
  core?: string;
  /** Arguments de lancement propres à la console (sinon ceux de l'émulateur). */
  args?: string[];
  /** Jeu rangé en dossier : ce que cet émulateur reçoit, s'il diffère de ce que la console demande (P7-10). */
  folderLaunch?: 'folder' | 'file';
}

/**
 * D'où vient l'émulateur : dernière version d'un dépôt GitHub (fichier choisi par son nom), ou lien trouvé sur une
 * page de téléchargement. Les motifs viennent de données (`*` et `?` seulement), transformés par le cœur.
 */
export type EmulatorSource = ({ github: string } | { page: string }) & Partial<Record<InstallPlatform, RegExp>>;

/** Point de départ d'un chemin de BIOS. */
export type BiosBase = 'emulators' | 'install' | 'documents' | 'appData' | 'xdgConfig' | 'xdgData';
export type BiosPath = readonly [BiosBase, ...string[]];

/** Dossier où un émulateur cherche ses BIOS. */
export interface BiosLocation {
  /** Mode portable : un de ces fichiers ou dossiers dans le dossier du programme. */
  portable?: { markers: readonly string[]; dir: readonly string[] };
  win32: BiosPath;
  linux: BiosPath;
  /** Absent : l'émulateur n'est pas décrit pour macOS. */
  darwin?: BiosPath;
}

export interface StoreEmulator {
  id: string;
  /** Nom affiché (déjà traduit pour un émulateur de plugin). */
  name: string;
  site: string;
  /** Plugin qui apporte l'émulateur (absent seulement pour des données lues hors plugin, dans les tests). */
  plugin?: string;
  /** RetroArch : installé depuis le buildbot, avec un cœur par console choisie. */
  retroarch?: boolean;
  source?: EmulatorSource;
  /** Le `.exe` téléchargé est une archive 7-Zip auto-extractible : à extraire, jamais à lancer. */
  selfExtracting?: boolean;
  /** Nom du programme à lancer, cherché dans le dossier d'installation (sous macOS : nom du `.app`). */
  exe: Partial<Record<InstallPlatform, RegExp>>;
  /** Arguments de lancement (`{rom}` : le jeu). */
  args?: string[];
  systems: StoreSystem[];
  /** Dossier des BIOS ; absent : l'émulateur n'en demande pas. */
  bios?: BiosLocation;
  /** Clés des textes : présentation, rappel des BIOS. */
  texts: { desc: string; bios: string };
}

/** Jeu homebrew publié librement par son auteur. */
export interface FreeGame {
  id: string;
  name: string;
  /** Identifiant d'un système RetroArch de la boutique. */
  system: string;
  author: string;
  /** Jeu adapté d'un autre : auteur de l'original. */
  basedOn?: string;
  url: string;
  file: string;
  /** Clé complète du texte de présentation (texte du plugin qui apporte le jeu). */
  descKey?: string;
}
