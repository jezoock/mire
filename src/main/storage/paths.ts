/**
 * Arborescence du dossier de données de Mire (`userData` d'Electron), en un seul endroit.
 * À ne pas confondre avec `lib/paths.ts` (contrôle qu'un chemin est dans un dossier autorisé).
 * Le détail de chaque fichier est décrit dans `docs/architecture.md`.
 */
import path from 'node:path';

export interface DataPaths {
  root: string;
  /** Configuration (P1-06). */
  config: string;
  /** « Reprendre », positions de reprise, volume, recherches récentes (P1-09). */
  usage: string;
  /** Catalogue d'éléments : un fichier par emplacement de source (P2-01). */
  catalogDir: string;
  catalogSources: string;
  /** Modifications faites à la main : tags, infos, images (P2-04 ; reprend `meta`). */
  catalogOverrides: string;
  /** Infos en ligne rangées par clé d'élément (P2-06 ; reprend `scrapeDb`). */
  catalogMetadata: string;
  /** Pages créées, modifiées ou supprimées par l'utilisateur (P2-07). */
  catalogPages: string;
  /** Listes faites à la main, ordonnées (P2-08). */
  catalogLists: string;
  /** Copies d'éléments distants (P7-08) : quel fichier de la bibliothèque est la copie de quel élément. */
  catalogCopies: string;
  /** Ancien fichier des infos modifiées à la main (repris par `catalogOverrides`), et leurs images. */
  metaDir: string;
  meta: string;
  metaImg: string;
  /** Pochettes intégrées aux fichiers audio, rangées par le cœur pour les tags automatiques (P6-01). */
  tagImg: string;
  /** Infos récupérées en ligne (films, séries, jeux) et leurs images. */
  scrapeDir: string;
  scrapeDb: string;
  scrapeImg: string;
  scrapeCache: string;
  /** Liste des téléchargements et fichiers .torrent gardés pour la reprise. */
  downloads: string;
  torrents: string;
  /** Émulateurs installés par la boutique. */
  emulatorsDir: string;
  emulatorsInstalled: string;
  /** Bloqueur de publicités : moteur compilé et état des listes. */
  /** Jeux en ligne téléchargés pour être lancés. */
  romCache: string;
  /** Copie exécutable de 7za quand l'original ne peut pas l'être. */
  binDir: string;
  sevenZip: string;
  /** Plugins installés (`<id>/<version>/`), leur état et leurs journaux (P3-03). */
  plugins: string;
  pluginState: string;
  /** Continuité (P5-01) : plugins activés, installés, en attente ou impossibles pour une installation existante. */
  pluginContinuity: string;
  /** Packs de langue installés d'office (P5-08b) : packs vus, packs désinstallés ou désactivés par l'utilisateur. */
  pluginLanguages: string;
  /** Assistant du premier lancement à faire (P4-23). */
  assistant: string;
  /** Micro accordé ou refusé à chaque site par l'utilisateur (P7-11), hors de la configuration. */
  sitePermissions: string;
  pluginLogs: string;
  /** Données des plugins (`ctx.storage`, P3-04) : un dossier par plugin. */
  pluginData: string;
  /** Index des dépôts de plugins gardés pour le hors ligne (`<dépôt>/index.json`, P3-07). */
  repoCache: string;
  /** Dépôts tiers ajoutés par l'utilisateur et accords pour leurs plugins de code sensible (P3-08). */
  repoTrust: string;
  /** Identifiants des emplacements de la bibliothèque (P6-12a), chiffrés, hors de la configuration. */
  libraryCredentials: string;
}

export function dataPaths(root: string): DataPaths {
  const at = (...parts: string[]) => path.join(root, ...parts);
  return {
    root,
    config: at('config.json'),
    usage: at('usage.json'),
    catalogDir: at('catalog'),
    catalogSources: at('catalog', 'sources'),
    catalogOverrides: at('catalog', 'overrides.json'),
    catalogMetadata: at('catalog', 'metadata.json'),
    catalogPages: at('catalog', 'pages.json'),
    catalogLists: at('catalog', 'lists.json'),
    catalogCopies: at('catalog', 'copies.json'),
    metaDir: at('meta'),
    meta: at('meta', 'meta.json'),
    metaImg: at('meta', 'img'),
    tagImg: at('meta', 'img', 'tags'),
    scrapeDir: at('scrape'),
    scrapeDb: at('scrape', 'db.json'),
    scrapeImg: at('scrape', 'img'),
    scrapeCache: at('scrape', 'cache'),
    downloads: at('telechargements.json'),
    torrents: at('torrents'),
    emulatorsDir: at('emulators'),
    emulatorsInstalled: at('emulators', 'installed.json'),
    romCache: at('cache', 'roms'),
    binDir: at('bin'),
    sevenZip: at('bin', '7za'),
    plugins: at('plugins'),
    pluginState: at('plugins', 'state.json'),
    pluginContinuity: at('plugins', 'continuity.json'),
    pluginLanguages: at('plugins', 'language-install.json'),
    assistant: at('assistant.json'),
    sitePermissions: at('site-permissions.json'),
    pluginLogs: at('plugins', 'logs'),
    pluginData: at('plugin-data'),
    repoCache: at('repos'),
    repoTrust: at('repos', 'trust.json'),
    libraryCredentials: at('library-credentials.json'),
  };
}
