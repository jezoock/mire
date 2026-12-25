/**
 * Politique d'accès aux fichiers locaux : seule réponse à « l'interface peut-elle lire ou lancer ce fichier ? ».
 * Sont autorisés :
 * - les fichiers sous une racine autorisée (dossiers de la bibliothèque, des jeux, des consoles, images en cache) ;
 * - les fichiers désignés un par un par la configuration (image d'un jeu PC, bannière d'une console) ;
 * - les fichiers ouverts explicitement (boîte de dialogue, glisser-déposer, ligne de commande).
 * Racines et fichiers de la configuration sont calculés une fois, puis à nouveau après `invalidate()` (appelé à
 * chaque changement de configuration) : une vignette affichée ne refait pas tout le calcul (constat A6).
 *
 * Liens symboliques (P7-02) : `isAllowed` ne compare que le chemin écrit. Pour lire un fichier, `realFile` compare
 * aussi son chemin réel aux chemins réels des racines : un lien placé dans un dossier autorisé ne donne pas accès à ce
 * qui est ailleurs, et un dossier de la bibliothèque qui est lui-même un lien marche toujours.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { isInside } from '../lib/paths.ts';

export interface AccessPolicyOptions {
  /** Racines autorisées, recalculées seulement après `invalidate()`. */
  roots: () => string[];
  /** Fichiers autorisés un par un par la configuration, recalculés avec les racines. */
  files?: () => string[];
  platform?: NodeJS.Platform;
  /** Lecture du chemin réel et horloge (tests). */
  realpath?: (p: string) => Promise<string>;
  now?: () => number;
}

/**
 * Fichier vérifié : `path` est le chemin à ouvrir. `refused` : hors des dossiers, tel qu'écrit ou une fois les liens
 * résolus ; `missing` : son chemin réel ne se lit pas (fichier absent, lien cassé, disque débranché).
 */
export type RealFile = { ok: true; path: string } | { ok: false; code: 'refused' | 'missing' };

/**
 * Durée de vie du chemin réel d'une racine. Une vidéo lue par plages ne le relit pas à chaque requête, et un partage
 * réseau absent n'est pas interrogé à chaque refus ; une racine qui change de cible est suivie sans redémarrer.
 */
export const REAL_ROOT_TTL = 30_000;

export interface AccessPolicy {
  /** Vrai si l'interface peut lire ou lancer ce fichier. */
  isAllowed(file: unknown): boolean;
  /** Vrai si `file` est strictement sous l'une des `roots` (règle de `lib/paths.ts`, selon la plateforme). */
  isInside(file: unknown, roots: string[]): boolean;
  /**
   * Fichier que l'interface peut lire, chemin réel vérifié. Un fichier désigné un par un ou ouvert explicitement est
   * servi tel quel : l'utilisateur l'a choisi, lien compris.
   */
  realFile(file: unknown): Promise<RealFile>;
  /** Fichier strictement sous l'une des `roots`, tel qu'écrit et une fois les liens résolus (racines comprises). */
  realInside(file: unknown, roots: readonly string[]): Promise<RealFile>;
  /** Autorise un fichier ouvert explicitement par l'utilisateur. */
  allowFile(file: string): void;
  /** Oublie les racines calculées : elles seront recalculées à la prochaine question. */
  invalidate(): void;
}

const REFUSED: RealFile = { ok: false, code: 'refused' };

export function createAccessPolicy({
  roots,
  files = () => [],
  platform = process.platform,
  realpath = (f) => fsp.realpath(f),
  now = Date.now,
}: AccessPolicyOptions): AccessPolicy {
  const win = platform === 'win32';
  const p = win ? path.win32 : path.posix;
  // Clé de comparaison d'un fichier désigné nommément : chemin absolu, sans casse sous Windows.
  const key = (file: string) => {
    const r = p.resolve(String(file));
    return win ? r.toLowerCase() : r;
  };
  const opened = new Set<string>();
  let cache: { roots: string[]; files: Set<string> } | null = null;

  function current() {
    if (!cache) cache = { roots: roots(), files: new Set(files().filter(Boolean).map(key)) };
    return cache;
  }

  const inside = (file: unknown, list: readonly string[]) => isInside(file, list, { platform });
  const named = (k: string) => opened.has(k) || current().files.has(k);

  /** Chemins réels des racines (`null` : introuvable), partagés par les requêtes en cours. */
  const realRoots = new Map<string, { at: number; real: Promise<string | null> }>();
  function realRoot(root: string, fresh = false): Promise<string | null> {
    const known = realRoots.get(root);
    if (known && !fresh && now() - known.at < REAL_ROOT_TTL) return known.real;
    const real = realpath(root).catch(() => null);
    realRoots.set(root, { at: now(), real });
    return real;
  }
  async function underReal(real: string, list: readonly string[], fresh = false): Promise<boolean> {
    const reals = await Promise.all(list.map((r) => realRoot(r, fresh)));
    return inside(
      real,
      reals.filter((r) => r !== null),
    );
  }

  async function realInside(file: unknown, list: readonly string[]): Promise<RealFile> {
    // D'abord les racines qui contiennent le chemin écrit, les autres seulement si un lien mène ailleurs : un partage
    // réseau absent, parmi les dossiers de l'utilisateur, ne retarde pas la lecture des autres.
    const mine = list.filter((r) => inside(file, [r]));
    if (!mine.length) return REFUSED;
    let real: string;
    try {
      real = await realpath(file as string);
    } catch {
      return { ok: false, code: 'missing' };
    }
    const others = list.filter((r) => !mine.includes(r) && p.isAbsolute(r));
    // Deuxième essai avec ces mêmes racines relues : disque rebranché, ou racine dont le lien vient de changer.
    const ok = (await underReal(real, mine)) || (await underReal(real, mine, true)) || (await underReal(real, others));
    return ok ? { ok: true, path: real } : REFUSED;
  }

  return {
    isAllowed(file) {
      if (!file || typeof file !== 'string') return false;
      return named(key(file)) || inside(file, current().roots);
    },
    isInside: inside,
    async realFile(file) {
      if (!file || typeof file !== 'string') return REFUSED;
      // Chemin résolu, celui qui a été comparé : le système suivrait un lien avant un segment `..`.
      if (named(key(file))) return { ok: true, path: p.resolve(file) };
      return realInside(file, current().roots);
    },
    realInside,
    allowFile(file) {
      opened.add(key(file));
    },
    invalidate() {
      cache = null;
      realRoots.clear();
    },
  };
}
