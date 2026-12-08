/**
 * Continuité pour les installations existantes (P5-01) : quand une fonction de Mire devient un plugin (phase 5), une
 * installation qui s'en servait doit le retrouver, avec ses réglages. La migration v10 (`v10.ts`) applique la table
 * `CONTINUITY_RULES` à la configuration lue (avant normalisation) :
 * - les réglages de la règle sont déplacés sous `plugins.<id>` (là où le plugin les lit, P3-04) ;
 * - l'identifiant de la règle est noté dans `continuity` : le service de continuité (`src/main/plugins/continuity.ts`)
 *   le reprend au démarrage, active le plugin inclus ou met en attente l'installation du plugin à installer, puis
 *   l'efface de la configuration.
 * La configuration ne porte que des identifiants de règles, jamais un identifiant de plugin : un fichier modifié à
 * la main ou importé ne peut désigner qu'un plugin choisi ici, dans le code.
 *
 * AJOUTER UNE RÈGLE (chaque tâche P5-xx qui extrait une fonction) :
 * 1. une entrée dans `CONTINUITY_RULES`, identifiée par la tâche (`id: 'P5-15'`) ;
 * 2. `plugin` : identifiant du plugin, publié dans le dépôt officiel (préfixe `mire.`, vérifié par `checkRules`) ;
 * 3. `mode` : `bundled` pour un plugin inclus (`resources/plugins/`), `install` pour un plugin à installer ;
 * 4. `applies(config)` : vrai si la configuration (d'avant la v10, non normalisée : tout peut y manquer ou y être mal
 *    formé) se sert de la fonction ; faux sinon (rien n'est alors activé, installé ni déplacé) ;
 * 5. `settings` (facultatif) : réglages à déplacer, chemin dans la configuration (`search.tmdbToken`) → clé du réglage
 *    déclaré par le manifeste du plugin (`token`), `secret: true` pour un réglage `secret`, `convert` pour une valeur
 *    à traduire (option d'un `choice`), `keep: true` pour un réglage que le cœur lit encore (copié, pas déplacé) ;
 * 6. un test dans `test/config/continuity.test.ts` (une configuration qui s'en sert, une qui ne s'en sert pas).
 * Exemple :
 *   { id: 'P5-15', plugin: 'mire.tmdb', mode: 'install',
 *     applies: (c) => typeof c.search?.tmdbToken === 'string' && c.search.tmdbToken !== '',
 *     settings: [{ from: 'search.tmdbToken', to: 'token', secret: true }] },
 */
import { OFFICIAL_PREFIX, PLUGIN_ID_RE } from '../../../../packages/plugin-sdk/src/validate.ts';
import { guessSystem } from '@mire/shared';
import { isObjectLike, type Loose } from '../normalize/common.ts';

export interface SettingMove {
  /** Chemin du réglage dans la configuration, clés séparées par des points (`search.tmdbToken`). */
  from: string;
  /** Clé du réglage dans `plugins.<id>` (déclarée par le manifeste du plugin). */
  to: string;
  /** Réglage `secret` du manifeste : rangé comme un secret (chiffré dès que le plugin est installé, voir plus bas). */
  secret?: boolean;
  /** Valeur du plugin d'après l'ancienne (`'FR'` → `'fr'`) ; `undefined` : rien n'est déplacé. */
  convert?(value: unknown): unknown;
  /** Le cœur se sert encore du réglage : il est copié, et reste à sa place. */
  keep?: boolean;
}

export interface ContinuityRule {
  /** Identifiant stable de la règle : la tâche qui l'ajoute (`P5-15`), suivi au besoin d'un suffixe (`P5-17-adblock`). */
  id: string;
  /** Plugin du dépôt officiel qui reprend la fonction. */
  plugin: string;
  /** `bundled` : livré avec Mire, activé tout de suite ; `install` : installé depuis le dépôt officiel dès que possible. */
  mode: 'bundled' | 'install';
  /** La configuration se sert-elle de la fonction ? */
  applies(config: Loose): boolean;
  settings?: readonly SettingMove[];
  /**
   * Fournisseurs d'infos en ligne repris par le plugin : ancien identifiant (`tmdb`) → celui du plugin
   * (`<plugin>/<contribution>`). Appliqué à toute configuration (ordre `catalog.metadataProviders`) et aux fiches déjà
   * enregistrées (`providerRenames`), même quand la règle ne s'applique pas : ce ne sont que des noms.
   */
  providers?: Readonly<Record<string, string>>;
}

/** Toute installation existante : la fonction faisait partie de Mire pour tout le monde. */
const always = (): boolean => true;

const nonEmpty = (v: unknown): boolean => typeof v === 'string' && v.trim() !== '';

/** Liste de textes non vides, sans doublon ; `undefined` (rien n'est déplacé) si elle est vide. */
const textList = (v: unknown): string[] | undefined => {
  const list = Array.isArray(v) ? [...new Set(v.filter(nonEmpty).map((x) => String(x).trim()))] : [];
  return list.length ? list : undefined;
};

/** Une console sans liste de sites à elle : elle prenait ceux que Mire proposait pour son système. */
const usesDefaultRomSites = (config: Loose): boolean =>
  Array.isArray(config.emulators) && config.emulators.some((e) => isRecord(e) && !Array.isArray(e.romSites));

/** Palette choisie (`ui.theme`), parmi celles données ; P5-02. */
const paletteIn =
  (...ids: string[]) =>
  (c: Loose): boolean =>
    isObjectLike(c.ui) && ids.includes((c.ui as Loose).theme);

/** Le site de streaming `id` est dans la liste des sites (`web`) de la configuration (P5-05). */
const hasSite =
  (id: string) =>
  (c: Loose): boolean =>
    Array.isArray(c.web) && c.web.some((w) => isRecord(w) && w.id === id);

/** Une liste non vide à `key` de la configuration. */
const someIn = (c: Loose, key: string): boolean => Array.isArray(c[key]) && c[key].length > 0;

/** Un dossier de musique dans la bibliothèque (`library.sources`) : ses albums étaient décrits par MusicBrainz (P5-16). */
const hasMusic = (c: Loose): boolean =>
  isRecord(c.library) && Array.isArray(c.library.sources) && c.library.sources.some((s: unknown) => isRecord(s) && s.kind === 'audio');

/** Une console dont le système libretro est reconnu : ses jeux avaient jaquettes et genres de libretro (P5-16). */
const hasKnownConsole = (c: Loose): boolean =>
  Array.isArray(c.emulators) &&
  c.emulators.some((e: unknown) => {
    if (!isRecord(e)) return false;
    const hint = {
      system: typeof e.system === 'string' ? e.system : '',
      name: String(e.name ?? ''),
      path: String(e.path ?? ''),
      extensions: Array.isArray(e.extensions) ? e.extensions : [],
    };
    return guessSystem(hint) !== '';
  });

/** Des jeux PC (ajoutés, dossiers de jeux ou marque-pages « PC ») : leurs fiches venaient de Steam (P5-16). */
const hasPcGames = (c: Loose): boolean =>
  someIn(c, 'games') || someIn(c, 'gameSources') || (Array.isArray(c.gameBookmarks) && c.gameBookmarks.some((b) => isRecord(b) && b.console === 'pc'));
/** Emplacement de la bibliothèque qui est un dossier de cet ordinateur : ni adresse, ni partage réseau (P5-11c). */
const isLocalFolder = (loc: unknown): boolean => {
  const s = typeof loc === 'string' ? loc.trim() : '';
  return s !== '' && !/^(https?|smb):\/\//i.test(s) && !/^(\\\\|\/\/)/.test(s);
};

/** La bibliothèque lit au moins un dossier de cet ordinateur (P5-11c). */
const hasLocalFolder = (c: Loose): boolean =>
  isObjectLike(c.library) &&
  Array.isArray((c.library as Loose).sources) &&
  ((c.library as Loose).sources as unknown[]).some((s) => isRecord(s) && isLocalFolder(s.location));

/**
 * Emplacement de la bibliothèque qui est un partage réseau : `smb://…`, `\\\\NAS\\…` ou `//NAS/…` (P5-11d ; même
 * lecture que `resolveLocation`, qui ne compte `//NAS/…` comme un partage que sous Windows).
 */
const isNetworkShare = (loc: unknown): boolean => {
  const s = typeof loc === 'string' ? loc.trim() : '';
  return /^smb:\/\/[^/]+\/[^/]+/i.test(s) || /^(\\\\|\/\/)[^\\/]/.test(s);
};

/** La bibliothèque lit au moins un partage réseau (P5-11d). */
const hasNetworkShare = (c: Loose): boolean =>
  isObjectLike(c.library) &&
  Array.isArray((c.library as Loose).sources) &&
  ((c.library as Loose).sources as unknown[]).some((s) => isRecord(s) && isNetworkShare(s.location));

/** Adresse web de la bibliothèque, et si elle désigne une liste M3U (`.m3u`, `.m3u8`) ; `null` sinon (P5-12). */
const webLocation = (loc: unknown): { playlist: boolean } | null => {
  const s = typeof loc === 'string' ? loc.trim() : '';
  if (!/^https?:\/\//i.test(s)) return null;
  try {
    return { playlist: /\.m3u8?$/i.test(new URL(s).pathname) };
  } catch {
    return null;
  }
};

/** La bibliothèque lit au moins une adresse web : un serveur web (`playlist: false`) ou une liste M3U (P5-12). */
const hasWebLocation =
  (playlist: boolean) =>
  (c: Loose): boolean =>
    isObjectLike(c.library) &&
    Array.isArray((c.library as Loose).sources) &&
    ((c.library as Loose).sources as unknown[]).some((s) => isRecord(s) && webLocation(s.location)?.playlist === playlist);

/** Une console installée par la boutique avec l'émulateur `id` (`store` = `<émulateur>:<console>`) ; P5-19. */
const hasStoreConsole =
  (id: string) =>
  (c: Loose): boolean =>
    Array.isArray(c.emulators) && c.emulators.some((e) => isRecord(e) && typeof e.store === 'string' && e.store.startsWith(`${id}:`));

/** Service de télévision choisi (`tv.active`), s'il est dans la liste (`tv.services`) ; P5-06. */
const activeTv = (c: Loose): Loose | null => {
  const tv = isObjectLike(c.tv) ? (c.tv as Loose) : null;
  if (!tv || typeof tv.active !== 'string' || !tv.active || !Array.isArray(tv.services)) return null;
  return (tv.services as unknown[]).find((s): s is Loose => isRecord(s) && s.id === tv.active) ?? null;
};

/** La box choisie est `id` (P5-06). */
const tvBox =
  (id: string) =>
  (c: Loose): boolean =>
    activeTv(c)?.id === id;

/** Le service choisi est une liste de chaînes M3U (`web: false`) ou un portail web (`web: true`), quel qu'il soit (P5-06). */
const tvKind =
  (web: boolean) =>
  (c: Loose): boolean => {
    const svc = activeTv(c);
    return !!svc && (svc.kind === 'web') === web && nonEmpty(svc.url);
  };

/** Langue de l'interface choisie : le français (`ui.language`, fixé par la migration v7 pour toute installation d'avant). */
const usesFrench = (c: Loose): boolean => isObjectLike(c.ui) && (c.ui as Loose).language === 'fr';

/** Table des règles (P5-02 à P5-20 ajoutent la leur, voir plus haut). */
export const CONTINUITY_RULES: readonly ContinuityRule[] = [
  // P5-08c : le français quitte le cœur pour son pack de langue, plugin à installer ; une installation en français le
  // retrouve. Le réglage `ui.language` reste `fr` : la langue revient dès que le pack est actif. Sans connexion,
  // l'interface démarre en anglais et l'installation d'office (P5-08b) réessaie au lancement suivant.
  { id: 'P5-08c', plugin: 'mire.lang.fr', mode: 'install', applies: usesFrench },
  // P5-04 : profils de manettes, plugins inclus ; tout le monde avait ces profils, aucun réglage à déplacer.
  { id: 'P5-04-xbox', plugin: 'mire.gamepad.xbox', mode: 'bundled', applies: always },
  { id: 'P5-04-playstation', plugin: 'mire.gamepad.playstation', mode: 'bundled', applies: always },
  { id: 'P5-04-nintendo', plugin: 'mire.gamepad.nintendo', mode: 'bundled', applies: always },

  // P5-03 : les sept pages prêtes à l'emploi, plugins inclus ; tout le monde les avait. Les pages modifiées ou supprimées
  // par l'utilisateur restent dans `userData/catalog/pages.json`, que le moteur des pages relit tel quel.
  { id: 'P5-03-movies', plugin: 'mire.page.movies', mode: 'bundled', applies: always },
  { id: 'P5-03-series', plugin: 'mire.page.series', mode: 'bundled', applies: always },
  { id: 'P5-03-music', plugin: 'mire.page.music', mode: 'bundled', applies: always },
  { id: 'P5-03-images', plugin: 'mire.page.images', mode: 'bundled', applies: always },
  { id: 'P5-03-streaming', plugin: 'mire.page.streaming', mode: 'bundled', applies: always },
  { id: 'P5-03-tv', plugin: 'mire.page.tv', mode: 'bundled', applies: always },
  { id: 'P5-03-games', plugin: 'mire.page.games', mode: 'bundled', applies: always },
  // P5-10 : thème Mire, plugin inclus ; c'était le thème de tout le monde (ou le repli d'un autre). Le réglage
  // `ui.pageTheme` reste en place : rien à déplacer.
  { id: 'P5-10', plugin: 'mire.theme.mire', mode: 'bundled', applies: always },
  // P5-20 : lecteurs externes mpv et VLC, plugin inclus ; tout le monde pouvait s'en servir (formats non lus,
  // télévision). Le programme choisi (`externalPlayer`) reste un réglage du cœur : rien à déplacer.
  { id: 'P5-20', plugin: 'mire.players.external', mode: 'bundled', applies: always },
  // P5-11b : sous-titres posés à côté des vidéos, plugin inclus ; tout le monde les avait à l'ouverture d'une vidéo,
  // aucun réglage à déplacer.
  { id: 'P5-11b', plugin: 'mire.subtitles', mode: 'bundled', applies: always },
  // P5-11c : dossiers de cet ordinateur dans la bibliothèque, plugin inclus. Les emplacements restent dans
  // `library.sources` (le plugin les reçoit du cœur, P5-11a) et ses fichiers gardent leurs clés `local:<chemin>` :
  // listes, reprise de lecture, fiches et tags sont retrouvés. Rien à déplacer.
  { id: 'P5-11c', plugin: 'mire.source.local', mode: 'bundled', applies: hasLocalFolder },
  // P5-11d : partages réseau dans la bibliothèque, plugin inclus. Comme P5-11c : les emplacements restent dans
  // `library.sources`, les fichiers gardent leurs clés `local:<chemin>`. Rien à déplacer.
  { id: 'P5-11d', plugin: 'mire.source.network', mode: 'bundled', applies: hasNetworkShare },
  // P5-12 : serveur web et liste M3U en ligne dans la bibliothèque, plugins à installer. Les adresses restent dans
  // `library.sources` (accordées au plugin qui les lit tant qu'elles y restent) ; les éléments gardent leurs clés
  // (`remote:<adresse>`, `m3u:<liste>|<flux>`) : listes, reprise de lecture, fiches et tags sont retrouvés une fois le
  // plugin installé. Rien à déplacer.
  { id: 'P5-12-http', plugin: 'mire.source.http', mode: 'install', applies: hasWebLocation(false) },
  { id: 'P5-12-m3u', plugin: 'mire.source.m3u', mode: 'install', applies: hasWebLocation(true) },
  // P5-07 : sites de jeux légaux, plugin à installer ; la configuration dit si une console utilisait les sites proposés.
  { id: 'P5-07-sites', plugin: 'mire.game-sites', mode: 'install', applies: usesDefaultRomSites },
  // P5-07 : jeux libres de la boutique, plugin à installer ; la configuration ne dit pas si la liste servait : toute installation existante.
  { id: 'P5-07-libres', plugin: 'mire.free-games', mode: 'install', applies: always },
  // P5-02 : palettes devenues des plugins à installer (une par plugin). Le réglage `ui.theme` reste en place : la
  // palette revient dès que son plugin est installé. « Automatique » prenait Plein jour en mode clair.
  { id: 'P5-02-jour', plugin: 'mire.palette.jour', mode: 'install', applies: paletteIn('jour', 'auto') },
  { id: 'P5-02-minuit', plugin: 'mire.palette.minuit', mode: 'install', applies: paletteIn('minuit') },
  { id: 'P5-02-velours', plugin: 'mire.palette.velours', mode: 'install', applies: paletteIn('velours') },
  // Infos en ligne TMDB et « Où regarder » : ne servaient qu'avec une clé TMDB.
  {
    id: 'P5-15',
    plugin: 'mire.tmdb',
    mode: 'install',
    applies: (c) => nonEmpty(c.search?.tmdbToken),
    settings: [
      { from: 'search.tmdbToken', to: 'token', secret: true, convert: (v) => String(v).trim() },
      { from: 'search.region', to: 'region', convert: (v) => (nonEmpty(v) ? String(v).trim().toLowerCase() : undefined) },
      // La langue des fiches est copiée : la règle P5-16-steam la reprend aussi (et la retire du cœur).
      { from: 'search.language', to: 'language', keep: true, convert: (v) => (nonEmpty(v) ? String(v).trim() : 'auto') },
    ],
    providers: { tmdb: 'mire.tmdb/tmdb' },
  },
  // P5-13 : dossiers de jeux PC, plugin inclus ; toute installation existante (un dossier peut être ajouté plus tard).
  // Les dossiers restent dans `gameSources`, accordés au plugin tant qu'ils y restent (P5-11a) : rien à déplacer. Les
  // jeux gardent leur clé (`pc:<chemin>`) : favoris, temps de jeu, listes et fiches sont retrouvés. Les jeux ajoutés à
  // la main (`games`) restent au cœur (P5-13b : décision de l'utilisateur).
  { id: 'P5-13', plugin: 'mire.games.pc', mode: 'bundled', applies: always },
  // P5-14a : dossiers des consoles, plugin inclus ; toute installation existante (une console peut être ajoutée plus
  // tard par la boutique). Les consoles et leurs dossiers restent dans `emulators`, accordés au plugin tant qu'ils y
  // restent : rien à déplacer. Les jeux gardent leur clé (`rom:<console>|<chemin>`) : favoris, temps de jeu, émulateur
  // choisi, listes et fiches sont retrouvés. Les sources en ligne restent au cœur (P5-14b), les marque-pages aussi
  // (P5-14c).
  { id: 'P5-14a', plugin: 'mire.games.roms', mode: 'bundled', applies: always },
  // P5-16 : infos en ligne sans clé, un plugin à installer par service. Les fournisseurs sont renommés pour toute
  // configuration (ordre choisi, fiches déjà enregistrées sous `a:` et `g:`, reprises sans nouvelle récupération).
  {
    id: 'P5-16-musicbrainz',
    plugin: 'mire.musicbrainz',
    mode: 'install',
    applies: hasMusic,
    providers: { musicbrainz: 'mire.musicbrainz/musicbrainz' },
  },
  {
    id: 'P5-16-libretro',
    plugin: 'mire.libretro',
    mode: 'install',
    applies: hasKnownConsole,
    providers: { libretro: 'mire.libretro/libretro' },
  },
  {
    id: 'P5-16-steam',
    plugin: 'mire.steam',
    mode: 'install',
    applies: hasPcGames,
    // Le réglage « Langue des fiches » quitte le cœur : sa valeur part dans celui du plugin (P5-15 l'a déjà copiée pour TMDB).
    settings: [{ from: 'search.language', to: 'language', convert: (v) => (nonEmpty(v) ? String(v).trim() : 'auto') }],
    providers: { steam: 'mire.steam/steam' },
  },
  // P5-05 : services de streaming, un plugin à installer par service ; la configuration dit lesquels étaient en place.
  // Le site reste dans `web` (même identifiant : sa connexion et ses réglages sont retrouvés), le plugin le reprend.
  { id: 'P5-05-netflix', plugin: 'mire.web.netflix', mode: 'install', applies: hasSite('netflix') },
  { id: 'P5-05-prime', plugin: 'mire.web.prime', mode: 'install', applies: hasSite('prime') },
  { id: 'P5-05-disney', plugin: 'mire.web.disney', mode: 'install', applies: hasSite('disney') },
  { id: 'P5-05-canal', plugin: 'mire.web.canal', mode: 'install', applies: hasSite('canal') },
  { id: 'P5-05-hbomax', plugin: 'mire.web.hbomax', mode: 'install', applies: hasSite('hbomax') },
  { id: 'P5-05-appletv', plugin: 'mire.web.appletv', mode: 'install', applies: hasSite('appletv') },
  { id: 'P5-05-paramount', plugin: 'mire.web.paramount', mode: 'install', applies: hasSite('paramount') },
  { id: 'P5-05-crunchyroll', plugin: 'mire.web.crunchyroll', mode: 'install', applies: hasSite('crunchyroll') },
  { id: 'P5-05-youtube', plugin: 'mire.web.youtube', mode: 'install', applies: hasSite('youtube') },
  { id: 'P5-05-francetv', plugin: 'mire.web.francetv', mode: 'install', applies: hasSite('francetv') },
  { id: 'P5-05-amazon-music', plugin: 'mire.web.amazon-music', mode: 'install', applies: hasSite('amazon-music') },
  { id: 'P5-05-spotify', plugin: 'mire.web.spotify', mode: 'install', applies: hasSite('spotify') },
  { id: 'P5-05-deezer', plugin: 'mire.web.deezer', mode: 'install', applies: hasSite('deezer') },
  // P5-09 : tags automatiques (séries, films, musique, consoles, photos), plugins inclus ; tout le monde les avait.
  // Aucun réglage : les tags et infos saisis à la main restent dans `userData/catalog/overrides.json`.
  { id: 'P5-09-series', plugin: 'mire.tags.series', mode: 'bundled', applies: always },
  { id: 'P5-09-movies', plugin: 'mire.tags.movies', mode: 'bundled', applies: always },
  { id: 'P5-09-music', plugin: 'mire.tags.music', mode: 'bundled', applies: always },
  { id: 'P5-09-consoles', plugin: 'mire.tags.consoles', mode: 'bundled', applies: always },
  { id: 'P5-09-photos', plugin: 'mire.tags.photos', mode: 'bundled', applies: always },
  // P5-19a : émulateurs de la boutique, un plugin à installer par émulateur, pour une configuration qui a une console
  // installée avec lui. Les consoles restent dans `emulators` avec leur programme et leurs arguments : elles se lancent
  // sans le plugin, qui sert à les proposer, les installer et les mettre à jour. Rien à déplacer.
  { id: 'P5-19-retroarch', plugin: 'mire.emulator.retroarch', mode: 'install', applies: hasStoreConsole('retroarch') },
  { id: 'P5-19-duckstation', plugin: 'mire.emulator.duckstation', mode: 'install', applies: hasStoreConsole('duckstation') },
  // P5-19b : les six autres émulateurs de la boutique, même règle.
  { id: 'P5-19-pcsx2', plugin: 'mire.emulator.pcsx2', mode: 'install', applies: hasStoreConsole('pcsx2') },
  { id: 'P5-19-ppsspp', plugin: 'mire.emulator.ppsspp', mode: 'install', applies: hasStoreConsole('ppsspp') },
  { id: 'P5-19-dolphin', plugin: 'mire.emulator.dolphin', mode: 'install', applies: hasStoreConsole('dolphin') },
  { id: 'P5-19-melonds', plugin: 'mire.emulator.melonds', mode: 'install', applies: hasStoreConsole('melonds') },
  { id: 'P5-19-azahar', plugin: 'mire.emulator.azahar', mode: 'install', applies: hasStoreConsole('azahar') },
  { id: 'P5-19-cemu', plugin: 'mire.emulator.cemu', mode: 'install', applies: hasStoreConsole('cemu') },
  // P5-06 : télévision par liste M3U ou par portail web, plugins à installer, pour une configuration dont le service
  // choisi est une liste ou un portail ; et le pack de la box choisie, qui installe le plugin dont il dépend (D-19). Le
  // service reste dans `tv.services` (même identifiant : l'adresse changée dans les Réglages est gardée), le pack le
  // reprend ; chaînes et portail gardent leurs clés (`tv:<service>|…`) : favoris, historique et fiches sont retrouvés.
  // Rien à déplacer.
  { id: 'P5-06-m3u', plugin: 'mire.tv.m3u', mode: 'install', applies: tvKind(false) },
  { id: 'P5-06-web', plugin: 'mire.tv.web', mode: 'install', applies: tvKind(true) },
  { id: 'P5-06-freebox', plugin: 'mire.tv.freebox', mode: 'install', applies: tvBox('freebox') },
  { id: 'P5-06-orange', plugin: 'mire.tv.orange', mode: 'install', applies: tvBox('orange') },
  { id: 'P5-06-sfr', plugin: 'mire.tv.sfr', mode: 'install', applies: tvBox('sfr') },
  { id: 'P5-06-bouygues', plugin: 'mire.tv.btv', mode: 'install', applies: tvBox('bouygues') },
  { id: 'P5-06-molotov', plugin: 'mire.tv.molotov', mode: 'install', applies: tvBox('molotov') },
  // P5-17a : la connexion Google des vues web devient un plugin à installer (code sensible, dépôt officiel). Toute
  // installation existante : chacune pouvait ouvrir des sites (services, sites de jeux, marque-pages, portails TV, sites
  // ajoutés à la main) et s'y connecter avec Google ; la configuration ne dit pas lesquels le demandent (un site ajouté
  // plus tard aussi). Le plugin n'agit que sur la page de connexion de Google. Rien à déplacer.
  { id: 'P5-17-google', plugin: 'mire.google-signin', mode: 'install', applies: always },
  // P5-17b : le bloqueur de publicités devient un plugin à installer (code sensible, dépôt officiel), pour une
  // installation où il était actif (`adblock.enabled` absent valait « activé »). Sites où il est désactivé et listes de
  // filtres en plus deviennent ses réglages ; l'interrupteur devient l'activation du plugin. Désactivé : rien n'est
  // installé et la section reste telle quelle (le plugin, installé plus tard depuis le Centre, part de zéro).
  {
    id: 'P5-17-adblock',
    plugin: 'mire.adblock',
    mode: 'install',
    applies: (c) => !isRecord(c.adblock) || c.adblock.enabled !== false,
    settings: [
      { from: 'adblock.allowlist', to: 'allowlist', convert: textList },
      { from: 'adblock.customLists', to: 'customLists', convert: textList },
    ],
  },
  // P5-18 : le moteur de torrents intégré devient le plugin à installer `mire.torrents`. Critère : les liens torrent
  // allaient au client intégré (le réglage par défaut, `downloads.torrentClient` absent ou autre que `system`), ou le
  // partage après téléchargement a été activé (il ne servait qu'au client intégré). L'historique des téléchargements
  // n'est pas dans la configuration (`telechargements.json`) : ce critère, lu dans la configuration seule, ne manque
  // aucune installation dont des torrents étaient suivis par Mire. Ceux en cours reprennent avec le plugin (les fiches
  // `torrent` sont adoptées par le fournisseur qui prend leur lien) ; le partage devient son réglage `seed`. Logiciel du
  // système choisi et partage jamais activé : rien n'est installé (le plugin s'installe depuis le Centre au besoin).
  {
    id: 'P5-18-torrents',
    plugin: 'mire.torrents',
    mode: 'install',
    applies: (c) => !isRecord(c.downloads) || c.downloads.torrentClient !== 'system' || c.downloads.seed === true,
    settings: [{ from: 'downloads.seed', to: 'seed', convert: (v) => (typeof v === 'boolean' ? v : undefined) }],
  },
];

/**
 * Messages à l'utilisateur sans plugin à la clé : une fonction qui disparaît du catalogue de Mire mais que la
 * configuration garde (P5-05 : JustStream et Voir-Anime, restés comme sites ajoutés à la main, D-21). La note entre
 * dans la même file `continuity` ; le service de continuité la montre une fois (`key` : texte de `continuity.notes`).
 */
export interface ContinuityNote {
  id: string;
  key: string;
  applies(config: Loose): boolean;
}

export const CONTINUITY_NOTES: readonly ContinuityNote[] = [
  { id: 'P5-05-juststream', key: 'juststream', applies: hasSite('juststream') },
  { id: 'P5-05-voir-anime', key: 'voir-anime', applies: hasSite('voir-anime') },
];

/** Fournisseurs d'infos renommés par les règles : ancien identifiant → celui du plugin qui le reprend. */
export function providerRenames(rules: readonly ContinuityRule[] = CONTINUITY_RULES): Record<string, string> {
  return Object.assign({}, ...rules.map((r) => r.providers ?? {}));
}

/** Ordre des fournisseurs (`catalog.metadataProviders`) avec les nouveaux identifiants, sans doublon. */
function renameProviders(raw: Loose, renames: Record<string, string>): void {
  const list = isRecord(raw.catalog) ? raw.catalog.metadataProviders : undefined;
  if (!Array.isArray(list) || !list.some((x) => typeof x === 'string' && Object.hasOwn(renames, x))) return;
  raw.catalog.metadataProviders = [...new Set(list.map((x) => (typeof x === 'string' && Object.hasOwn(renames, x) ? renames[x] : x)))];
}

export const RULE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/;

/** Problèmes d'une table de règles, en anglais pour le développeur (vide : elle convient). Vérifiée par les tests et au démarrage du service. */
export function checkRules(rules: readonly ContinuityRule[]): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const r of rules) {
    if (!RULE_ID_RE.test(r.id)) problems.push(`${r.id}: invalid rule id.`);
    if (ids.has(r.id)) problems.push(`${r.id}: duplicate rule.`);
    ids.add(r.id);
    if (!PLUGIN_ID_RE.test(r.plugin) || !r.plugin.startsWith(OFFICIAL_PREFIX))
      problems.push(`${r.id}: ${r.plugin} is not a plugin of the official repository.`);
    if (r.mode !== 'bundled' && r.mode !== 'install') problems.push(`${r.id}: unknown mode.`);
    for (const s of r.settings ?? []) if (!s.from || !s.to) problems.push(`${r.id}: incomplete setting move.`);
    for (const [from, to] of Object.entries(r.providers ?? {}))
      if (!from || !to.startsWith(`${r.plugin}/`)) problems.push(`${r.id}: provider ${from} must be renamed to one of ${r.plugin}.`);
  }
  return problems;
}

const isRecord = (v: unknown): v is Loose => isObjectLike(v) && !Array.isArray(v);

/** Valeur qu'un réglage de plugin peut garder (comme `normalizePluginSettings`). */
const isSettingValue = (v: unknown): boolean =>
  typeof v === 'string' ||
  typeof v === 'boolean' ||
  (typeof v === 'number' && Number.isFinite(v)) ||
  (Array.isArray(v) && v.every((x) => typeof x === 'string'));

/** Déplace un réglage s'il a une valeur reconnue ; sinon il reste où il est (rien n'est perdu). */
function moveSetting(raw: Loose, plugin: string, move: SettingMove): void {
  const keys = move.from.split('.');
  const last = keys.pop()!;
  let parent: unknown = raw;
  for (const k of keys) parent = isRecord(parent) ? parent[k] : undefined;
  if (!isRecord(parent) || !Object.hasOwn(parent, last) || !isSettingValue(parent[last])) return;
  let value: unknown = parent[last];
  try {
    value = move.convert ? move.convert(value) : value;
  } catch {
    value = undefined;
  }
  if (value === undefined || !isSettingValue(value)) return;
  if (!isRecord(raw.plugins)) raw.plugins = {};
  if (!isRecord(raw.plugins[plugin])) raw.plugins[plugin] = {};
  const target: Loose = raw.plugins[plugin];
  // Un réglage déjà là (fichier modifié à la main, import) l'emporte sur l'ancien emplacement.
  if (!Object.hasOwn(target, move.to)) {
    // Pas de `safeStorage` pendant la migration : le secret est rangé en clair, comme quand le système ne chiffre pas,
    // puis chiffré par le service de continuité dès que le plugin est installé (`seal`).
    target[move.to] = move.secret ? { $secret: String(value), encrypted: false } : structuredClone(value);
  }
  if (!move.keep) delete parent[last];
}

/** Applique les règles à une configuration lue (modifiée sur place) ; rend les identifiants des règles appliquées. */
export function applyContinuity(
  raw: Loose,
  rules: readonly ContinuityRule[] = CONTINUITY_RULES,
  notes: readonly ContinuityNote[] = CONTINUITY_NOTES,
): string[] {
  renameProviders(raw, providerRenames(rules));
  const applied: string[] = [];
  for (const note of notes) {
    try {
      if (note.applies(raw) === true) applied.push(note.id);
    } catch {
      // Configuration mal formée : pas de message.
    }
  }
  for (const rule of rules) {
    let applies = false;
    try {
      applies = rule.applies(raw) === true;
    } catch {
      // Configuration mal formée que la règle n'a pas prévue : la fonction n'était pas utilisable.
    }
    if (!applies) continue;
    for (const move of rule.settings ?? []) moveSetting(raw, rule.plugin, move);
    applied.push(rule.id);
  }
  if (applied.length) raw.continuity = [...new Set([...normalizeContinuityQueue(raw.continuity), ...applied])];
  return applied;
}

/** File `continuity` de la configuration : identifiants de règles bien formés, sans doublon. */
export function normalizeContinuityQueue(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x): x is string => typeof x === 'string' && RULE_ID_RE.test(x)))];
}
