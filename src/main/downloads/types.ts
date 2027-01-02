/** Types partagés par le gestionnaire de téléchargements et ses moteurs (HTTP, fournisseurs des plugins). */
import type { DownloadAddResult } from '@mire/plugin-sdk';

/**
 * Moteur d'une fiche : HTTP (cœur), fournisseur d'un plugin (`plugin:<id du plugin>/<id de la contribution>`, P5-18),
 * ou `torrent` : lien torrent confié au logiciel du système, marque-page torrent sans fournisseur, ou fiche d'avant
 * P5-18 (moteur intégré), reprise par le fournisseur qui prend son lien ; `element` : copie d'un élément distant (P7-08).
 */
export type DownloadKind = 'http' | 'element' | 'torrent' | `plugin:${string}`;

/**
 * Fiche d'un téléchargement, affichée dans Téléchargements et enregistrée dans `telechargements.json`.
 * États : `pending` (marque-page, ne démarre qu'à la demande), `waiting`, `downloading`, `extracting`, `paused`,
 * `interrupted` (HTTP coupé par la fermeture de Mire), `done`, `cancelled`, `error`, `external` (confié au logiciel
 * de torrent du système).
 */
export interface DownloadRecord {
  id: string;
  kind: DownloadKind;
  createdAt: number;
  name: string;
  source: string;
  dir: string;
  console: string | null;
  consoleName: string;
  state: string;
  received: number;
  total: number;
  speed: number;
  error: string;
  installers: string[];
  [key: string]: unknown;
}

/** Contexte d'un téléchargement demandé : console de destination, nom imposé, groupe d'un jeu sur disque… */
export interface DownloadContext {
  console?: string | null;
  name?: string;
  /** Chemin exact du fichier (fichier cité par un index de disque, copie dans le cache). */
  saveAs?: string;
  group?: string;
  companionsQueued?: boolean;
  gameBookmark?: string | null;
  /** Fiche relancée (reprise, nouvel essai, marque-page). */
  retryOf?: string;
  /** Copie dans le cache : ni décompression, ni programme d'installation, ni fichiers compagnons. */
  cache?: boolean;
  /** Appelé dès que la fiche existe (commande « télécharger dans le cache puis prévenir »). */
  onStart?: (it: DownloadRecord) => void;
}

/**
 * Résultat d'un ajout. `missingProvider` : aucun plugin actif ne prend ce lien (lien magnet, fichier .torrent) ;
 * l'interface propose d'en installer un depuis le Centre, sans parler d'erreur.
 */
export type AddResult = DownloadAddResult | { ok: false; error: string; missingProvider: true };

export interface Destination {
  dir: string;
  console: string | null;
  consoleName: string;
  extensions: string[];
}

export interface DownloadSettings {
  dir: string;
  /** Liens torrent : `mire` (fournisseur d'un plugin) ou `system` (logiciel de torrent installé). */
  torrentClient: string;
}

/** Ce que le gestionnaire met à disposition de ses moteurs (ceux du cœur ; un plugin n'en reçoit qu'une partie vérifiée). */
export interface DownloaderHost {
  readonly items: Map<string, DownloadRecord>;
  /** Modifie une fiche, l'enregistre et prévient l'interface. */
  update(it: DownloadRecord, patch?: Partial<DownloadRecord>): void;
  destFor(ctx?: DownloadContext): Destination;
  settings(): DownloadSettings;
  /** Post-traitement d'un téléchargement terminé (voir finish.ts). */
  finish(it: DownloadRecord, files: string[]): Promise<void>;
}

/** Moteur de téléchargement du gestionnaire (HTTP, ou relais d'un fournisseur de plugin, `providers.ts`). */
export interface Downloader {
  readonly id: DownloadKind;
  canHandle(source: string): boolean;
  /** Nouveau téléchargement, ou relance de la fiche `item`. */
  add(source: string, ctx?: DownloadContext, item?: DownloadRecord | null): AddResult | Promise<AddResult>;
  isLive(id: string): boolean;
  pause(item: DownloadRecord): void;
  resume(item: DownloadRecord): void | Promise<void>;
  cancel(item: DownloadRecord, removeFiles: boolean): Promise<void>;
  stop(): Promise<void>;
}

/** Options de la commande « télécharger dans le cache puis prévenir ». */
export interface CacheOptions {
  onProgress?: (received: number, total: number) => void;
  /** Délai accordé au démarrage du téléchargement, en millisecondes (60 s par défaut). */
  startTimeout?: number;
}

/** Résultat de la commande « télécharger dans le cache puis prévenir ». */
export type CacheResult = { ok: true; file: string; id?: string; cached?: boolean } | { ok: false; error: string; id?: string; cancelled?: boolean };
