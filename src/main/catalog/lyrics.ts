/**
 * Paroles du morceau en cours de lecture (P6-18a), demandées par le lecteur de musique (`catalogLyrics`) :
 * - l'info `lyrics` de l'élément du morceau (saisie à la main, ou venue d'un fournisseur d'infos), vérifiée par
 *   `cleanLyrics` ;
 * - sinon, la fiche du fournisseur d'infos de nature `track`, demandée au moteur (`ensure` : une fois, puis un nouvel
 *   essai au bout de 14 jours si rien n'a été trouvé). Le fournisseur reçoit le nom du fichier, le titre, l'artiste,
 *   l'album et la durée (`trackForPlugin`), jamais le chemin. La fiche enregistrée sous `t:<chemin>` rejoint l'élément
 *   et devient son info `lyrics` (`metadata.ts`).
 * Rien pour ce qui n'est pas un morceau (élément sans tag `audio`, fichier d'un autre format).
 */
import path from 'node:path';
import { KIND, cleanLyrics, type Element, type ElementKey } from '@mire/shared';
import type { ScrapeFacts, ScrapeItem } from '../scrape/types.ts';
import { usageKey } from '../usage/rules.ts';

export interface LyricsDeps {
  /** Élément du catalogue, avec ses infos effectives. */
  element(key: ElementKey): Readonly<Element> | null;
  /** Fiche d'un fournisseur d'infos, déjà enregistrée ou récupérée à la demande (`ScrapeEngine.ensure`). */
  ensure(job: { kind: string; item: ScrapeItem }): Promise<ScrapeFacts | null>;
  platform?: NodeJS.Platform;
}

/** Chemin ou adresse au-delà de laquelle la demande est ignorée. */
const MAX_TARGET = 4096;

const textInfo = (el: Readonly<Element> | null, id: string): string | undefined => {
  const v = el?.infos[id];
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
};

/** Nom du fichier d'un chemin ou d'une adresse, sans dossier. */
function fileName(target: string): string {
  const last = target.split(/[\\/]/).pop() ?? '';
  try {
    return /^[a-z][a-z0-9+.-]*:\/\//i.test(target) ? decodeURIComponent(last.split(/[?#]/)[0] ?? '') : last;
  } catch {
    return last;
  }
}

/** Titre tiré du nom du fichier : sans extension ni numéro de piste en tête (« 03 - Titre.mp3 » → « Titre »). */
const titleOf = (name: string): string =>
  path
    .parse(name)
    .name.replace(/^\d{1,3}\s*[-._)]?\s*/, '')
    .trim() || path.parse(name).name;

/** Morceau décrit au fournisseur d'infos (le cœur garde le chemin, pour la clé de la fiche). */
export function trackItem(target: string, el: Readonly<Element> | null, duration: unknown): ScrapeItem {
  const name = fileName(target);
  return {
    path: target,
    name,
    title: textInfo(el, 'title') ?? titleOf(name),
    artist: textInfo(el, 'artist'),
    album: textInfo(el, 'album'),
    ...(typeof duration === 'number' && Number.isFinite(duration) && duration > 0 ? { duration } : {}),
  };
}

export function createLyrics({ element, ensure, platform = process.platform }: LyricsDeps) {
  /** Paroles du morceau lu par ce chemin ou cette adresse (texte nettoyé), ou `null`. */
  return async function lyricsFor(target: unknown, duration?: unknown): Promise<string | null> {
    if (typeof target !== 'string' || !target || target.length > MAX_TARGET) return null;
    const key = usageKey(target, platform);
    if (!key) return null;
    const el = element(key);
    if (el ? !el.tags.includes('audio') : KIND[path.extname(fileName(target)).toLowerCase()] !== 'audio') return null;
    const own = cleanLyrics(el?.infos.lyrics);
    if (own) return own;
    const facts = await ensure({ kind: 'track', item: trackItem(target, el, duration) });
    return cleanLyrics(facts?.lyrics);
  };
}

export type LyricsLookup = ReturnType<typeof createLyrics>;
