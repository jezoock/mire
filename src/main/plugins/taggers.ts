/**
 * Tags automatiques des plugins branchés sur le moteur de tags. Le moteur appelle ses contributions de façon
 * synchrone ; un plugin répond par messages (ADR 0002, précision 3 : `compute` devient asynchrone vue du cœur). Le
 * pont garde donc le dernier résultat de chaque élément : un élément inconnu, ou changé depuis, est mis en file et
 * calculé par lots dans l'hôte ; à chaque lot rendu, le moteur recalcule ces éléments, qui trouvent alors leur
 * résultat. Les résultats sont filtrés : seulement les tags et les infos que la contribution déclare, avec le type
 * déclaré.
 *
 * Un tag automatique qui lit des fichiers (`reads`, P6-02) est calculé par petits lots (`READ_BATCH`) : son lot
 * prête des fichiers et attend leur lecture (délai : `service.ts`). Quand un réglage d'un plugin change, ses éléments
 * sont recalculés (`invalidate`) ; ils gardent leur résultat d'ici là.
 *
 * Un tag automatique qui attend des infos (`needs`, P6-23) passe après les autres (`catalog/tags/engine.ts`) : petits
 * lots aussi, car il peut utiliser le réseau ; un élément qui perd une info attendue quitte sa file.
 *
 * Ce qu'il lit dans le fichier l'emporte sur ce que les autres devinent des noms : il passe avant eux (P6-01). Il peut
 * aussi rendre une pochette : rangée par le cœur (`saveImage`), elle devient l'image `poster` de l'élément.
 */
import path from 'node:path';
import type { Element, ElementKey, InfoValue } from '@mire/shared';
import type { InfoDeclaration, TaggerImage, TaggerResult } from '@mire/plugin-sdk';
import type { Contributor } from '../catalog/tags/engine.ts';
import type { Layer } from '../catalog/tags/merge.ts';
import { coerceInfo } from '../catalog/tags/registry.ts';

/** Contribution `taggers` d'un plugin actif. */
export interface PluginTagger {
  pluginId: string;
  id: string;
  tags: readonly string[];
  infos: Readonly<Record<string, InfoDeclaration>>;
  /** Lit des fichiers (`reads` déclaré et accordé) : petits lots. */
  reads?: boolean;
  /** Infos attendues (`needs` déclaré et accordé) : petits lots. */
  needs?: readonly string[];
  /** Calcule un lot dans l'hôte (`runtime.computeBatch`). */
  computeBatch(elements: Readonly<Element>[]): Promise<unknown[]>;
}

export interface PluginTaggersOptions {
  /** Éléments à recalculer (moteur de tags). */
  refresh(keys: ElementKey[]): void;
  /** Un lot a échoué : le service désactive le plugin. */
  onError(pluginId: string, err: unknown): void;
  /**
   * Pochette rendue par un tag automatique qui lit les fichiers (P6-01) : le fichier où le cœur l'a rangée, ou `null`
   * (image refusée, ou désignée sans ses octets et inconnue). Sans cette fonction, aucune image n'est posée.
   */
  saveImage?(pluginId: string, image: TaggerImage): Promise<string | null>;
  batchSize?: number;
}

type Result = Omit<Layer, 'origin'>;

/** Taille d'un lot d'un tag automatique qui lit des fichiers ou attend des infos. */
export const READ_BATCH = 16;

interface Cached {
  print: string;
  result: Result | null;
  /** Jeu (`open.kind` `game`) : recalculé quand le référentiel des consoles change (P6-25a). */
  game: boolean;
}

/** Résultat d'un plugin ramené à ce que la contribution déclare. */
export function sanitizeTaggerResult(raw: unknown, tagger: Pick<PluginTagger, 'tags' | 'infos'>): Result | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as TaggerResult;
  const tags = Array.isArray(r.tags) ? [...new Set(r.tags.filter((t): t is string => typeof t === 'string' && tagger.tags.includes(t)))] : [];
  const infos: Record<string, InfoValue> = {};
  if (r.infos && typeof r.infos === 'object' && !Array.isArray(r.infos)) {
    for (const [id, v] of Object.entries(r.infos)) {
      if (!Object.hasOwn(tagger.infos, id)) continue;
      const value = coerceInfo(tagger.infos[id].type, v);
      if (value !== undefined) infos[id] = value;
    }
  }
  if (!tags.length && !Object.keys(infos).length) return null;
  return { tags, infos };
}

/**
 * Fichiers qu'un lot prête à un tag automatique qui lit des fichiers (`reads`, P6-02) : le chemin local (absolu) de
 * chaque élément du lot ouvert comme fichier qui porte l'un des types déclarés ; jamais une adresse.
 */
export function readableFiles(elements: readonly Readonly<Element>[], reads: readonly string[]): string[] {
  const out = new Set<string>();
  for (const e of elements) {
    const open = e.open as { kind?: string; path?: unknown } | undefined;
    if (open?.kind !== 'file' || typeof open.path !== 'string' || !path.isAbsolute(open.path)) continue;
    if (e.tags.some((t) => reads.includes(t))) out.add(open.path);
  }
  return [...out];
}

/** Pochette d'un résultat brut : `{ id, data? }`, vérifiée ensuite par `saveImage`. */
export function taggerPoster(raw: unknown): TaggerImage | null {
  const images = raw && typeof raw === 'object' ? (raw as TaggerResult).images : undefined;
  const poster = images && typeof images === 'object' ? images.poster : undefined;
  if (!poster || typeof poster !== 'object' || typeof poster.id !== 'string') return null;
  return poster.data instanceof Uint8Array ? { id: poster.id, data: poster.data } : { id: poster.id };
}

export function createPluginTaggers({ refresh, onError, saveImage, batchSize = 500 }: PluginTaggersOptions) {
  const taggers = new Map<
    string,
    {
      tagger: PluginTagger;
      cache: Map<ElementKey, Cached>;
      queue: Map<ElementKey, Readonly<Element>>;
      /** Éléments du lot en cours, avec leur empreinte : un élément recalculé entre-temps (par un autre tag automatique) n'est pas remis en file s'il n'a pas changé. */
      inflight: Map<ElementKey, string>;
      running: boolean;
    }
  >();
  const name = (t: Pick<PluginTagger, 'pluginId' | 'id'>) => `${t.pluginId}/${t.id}`;

  async function drain(id: string): Promise<void> {
    const entry = taggers.get(id);
    if (!entry || entry.running) return;
    entry.running = true;
    try {
      while (entry.queue.size && taggers.get(id) === entry) {
        const small = entry.tagger.reads || entry.tagger.needs;
        const batch = [...entry.queue.entries()].slice(0, small ? Math.min(batchSize, READ_BATCH) : batchSize);
        for (const [key, e] of batch) {
          entry.queue.delete(key);
          entry.inflight.set(key, JSON.stringify(e));
        }
        const elements = batch.map(([, e]) => e);
        let results: (Result | null)[];
        try {
          const raw = await entry.tagger.computeBatch(elements);
          results = batch.map((_, i) => sanitizeTaggerResult(raw[i], entry.tagger));
          if (entry.tagger.reads && saveImage) await withPosters(entry.tagger.pluginId, raw, results);
        } finally {
          for (const [key] of batch) entry.inflight.delete(key);
        }
        if (taggers.get(id) !== entry) return;
        const keys: ElementKey[] = [];
        batch.forEach(([key, e], i) => {
          entry.cache.set(key, { print: JSON.stringify(e), result: results[i], game: e.open?.kind === 'game' });
          keys.push(key);
        });
        refresh(keys);
      }
    } catch (err) {
      if (taggers.get(id) === entry) onError(entry.tagger.pluginId, err);
    } finally {
      entry.running = false;
    }
  }

  /**
   * Pochettes d'un lot rangées par le cœur, une à la fois : celles qui ont leurs octets d'abord, puis celles désignées
   * par leur seul identifiant (le plugin calcule ses éléments en parallèle : un élément plus haut dans le lot peut
   * désigner la pochette qu'un autre, plus bas, a envoyée). Une pochette refusée laisse le reste du résultat.
   */
  async function withPosters(pluginId: string, raw: unknown[], results: (Result | null)[]): Promise<void> {
    const posters = raw.map(taggerPoster);
    const order = [...posters.keys()].filter((i) => posters[i]?.data).concat([...posters.keys()].filter((i) => posters[i] && !posters[i]!.data));
    for (const i of order) {
      const file = await saveImage!(pluginId, posters[i]!).catch(() => null);
      if (file) results[i] = { tags: results[i]?.tags ?? [], infos: results[i]?.infos ?? {}, images: { poster: file } };
    }
  }

  function contributor(id: string): Contributor {
    const needs = taggers.get(id)?.tagger.needs;
    return {
      id,
      origin: 'tagger',
      ...(needs ? { needs, skip: (key: ElementKey) => void taggers.get(id)?.queue.delete(key) } : {}),
      compute(e) {
        const entry = taggers.get(id);
        if (!entry) return null;
        const cached = entry.cache.get(e.key);
        const print = JSON.stringify(e);
        if (cached && cached.print === print) return cached.result;
        // Inconnu ou changé : calculé au prochain lot ; en attendant, l'ancien résultat (rien pour un nouvel élément).
        if (!entry.queue.has(e.key) && entry.inflight.get(e.key) !== print) {
          entry.queue.set(e.key, e);
          queueMicrotask(() => void drain(id));
        }
        return cached?.result ?? null;
      },
    };
  }

  return {
    add(tagger: PluginTagger): void {
      taggers.set(name(tagger), { tagger, cache: new Map(), queue: new Map(), inflight: new Map(), running: false });
    },
    /** Retire les tags automatiques d'un plugin (désactivé, ou en faute). */
    remove(pluginId: string): void {
      for (const [id, entry] of taggers) if (entry.tagger.pluginId === pluginId) taggers.delete(id);
    },
    /**
     * Contributions à donner au moteur : celles qui lisent les fichiers d'abord (la première l'emporte sur une même
     * info, P6-01), puis les autres, chacune dans l'ordre d'activation.
     */
    contributors: (): Contributor[] => {
      const all = [...taggers.entries()];
      return [...all.filter(([, e]) => e.tagger.reads), ...all.filter(([, e]) => !e.tagger.reads)].map(([id]) => contributor(id));
    },
    /**
     * Le référentiel des consoles a changé (P6-25a) : les jeux déjà calculés le sont de nouveau, au prochain passage
     * du moteur ; d'ici là, ils gardent leur résultat.
     */
    refreshGames(): void {
      const keys = new Set<ElementKey>();
      for (const { cache } of taggers.values()) {
        for (const [key, c] of cache) {
          if (!c.game) continue;
          c.print = '';
          keys.add(key);
        }
      }
      if (keys.size) refresh([...keys]);
    },
    /**
     * Un réglage du plugin a changé : ses éléments déjà calculés le sont de nouveau, au prochain passage du moteur ;
     * d'ici là, ils gardent leur résultat.
     */
    invalidate(pluginId: string): void {
      const keys = new Set<ElementKey>();
      for (const { tagger, cache } of taggers.values()) {
        if (tagger.pluginId !== pluginId) continue;
        for (const [key, c] of cache) {
          c.print = '';
          keys.add(key);
        }
      }
      if (keys.size) refresh([...keys]);
    },
    /** Éléments en attente d'un lot (tests, journal). */
    pending: (): number => [...taggers.values()].reduce((n, e) => n + e.queue.size, 0),
  };
}

export type PluginTaggers = ReturnType<typeof createPluginTaggers>;
