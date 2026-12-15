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
 */
import path from 'node:path';
import type { Element, ElementKey, InfoValue } from '@mire/shared';
import type { InfoDeclaration, TaggerResult } from '@mire/plugin-sdk';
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
  /** Calcule un lot dans l'hôte (`runtime.computeBatch`). */
  computeBatch(elements: Readonly<Element>[]): Promise<unknown[]>;
}

export interface PluginTaggersOptions {
  /** Éléments à recalculer (moteur de tags). */
  refresh(keys: ElementKey[]): void;
  /** Un lot a échoué : le service désactive le plugin. */
  onError(pluginId: string, err: unknown): void;
  batchSize?: number;
}

type Result = Omit<Layer, 'origin'>;

/** Taille d'un lot d'un tag automatique qui lit des fichiers. */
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

export function createPluginTaggers({ refresh, onError, batchSize = 500 }: PluginTaggersOptions) {
  const taggers = new Map<string, { tagger: PluginTagger; cache: Map<ElementKey, Cached>; queue: Map<ElementKey, Readonly<Element>>; running: boolean }>();
  const name = (t: Pick<PluginTagger, 'pluginId' | 'id'>) => `${t.pluginId}/${t.id}`;

  async function drain(id: string): Promise<void> {
    const entry = taggers.get(id);
    if (!entry || entry.running) return;
    entry.running = true;
    try {
      while (entry.queue.size && taggers.get(id) === entry) {
        const batch = [...entry.queue.entries()].slice(0, entry.tagger.reads ? Math.min(batchSize, READ_BATCH) : batchSize);
        for (const [key] of batch) entry.queue.delete(key);
        const elements = batch.map(([, e]) => e);
        const results = await entry.tagger.computeBatch(elements);
        if (taggers.get(id) !== entry) return;
        const keys: ElementKey[] = [];
        batch.forEach(([key, e], i) => {
          entry.cache.set(key, { print: JSON.stringify(e), result: sanitizeTaggerResult(results[i], entry.tagger), game: e.open?.kind === 'game' });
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

  function contributor(id: string): Contributor {
    return {
      id,
      origin: 'tagger',
      compute(e) {
        const entry = taggers.get(id);
        if (!entry) return null;
        const cached = entry.cache.get(e.key);
        if (cached && cached.print === JSON.stringify(e)) return cached.result;
        // Inconnu ou changé : calculé au prochain lot ; en attendant, l'ancien résultat (rien pour un nouvel élément).
        if (!entry.queue.has(e.key)) {
          entry.queue.set(e.key, e);
          queueMicrotask(() => void drain(id));
        }
        return cached?.result ?? null;
      },
    };
  }

  return {
    add(tagger: PluginTagger): void {
      taggers.set(name(tagger), { tagger, cache: new Map(), queue: new Map(), running: false });
    },
    /** Retire les tags automatiques d'un plugin (désactivé, ou en faute). */
    remove(pluginId: string): void {
      for (const [id, entry] of taggers) if (entry.tagger.pluginId === pluginId) taggers.delete(id);
    },
    /** Contributions à donner au moteur, dans l'ordre d'activation. */
    contributors: (): Contributor[] => [...taggers.keys()].map(contributor),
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
