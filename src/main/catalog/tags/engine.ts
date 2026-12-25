/**
 * Moteur de tags et d'infos : calcule les tags, infos et images effectifs de chaque élément du catalogue (type de
 * fichier, source, tags automatiques, infos en ligne, modifications à la main), les garde dans un index en mémoire
 * et le tient à jour à chaque changement du catalogue, des modifications à la main ou des règles par extension.
 */
import type { Element, ElementImages, ElementKey, InfoChanges, InfoValue, TagChanges, TagOverview, TagSummary } from '@mire/shared';
import { isTagName, validateTagLook } from '@mire/shared';
import type { Catalog } from '../index.ts';
import type { Overrides } from '../overrides.ts';
import { keyGenre } from '../keys.ts';
import { fileLayer, type FileTagRules } from './file-rules.ts';
import { mergeLayers, type Effective, type Layer } from './merge.ts';
import { coerceInfo, INFO_ID_RE, userTagId, type Registry } from './registry.ts';
import { createTagIndex } from './tag-index.ts';

/**
 * Contribution automatique (tags automatiques, infos en ligne) : ce qu'elle pose sur un élément, ou `null`. Elle
 * reçoit l'élément avec les tags du type de fichier et de la source. Les tags automatiques des plugins
 * (`plugins/taggers.ts`) et les infos en ligne (P2-06) passent par là.
 */
export interface Contributor {
  id: string;
  origin: 'tagger' | 'metadata';
  compute(element: Readonly<Element>): Omit<Layer, 'origin'> | null;
  /**
   * Infos attendues (`needs` d'un tag automatique, P6-23) : la contribution passe après les autres, seulement pour un
   * élément qui les a toutes, ajoutées à ses infos.
   */
  needs?: readonly string[];
  /** Élément auquel il manque une info attendue : il ne doit plus être calculé. */
  skip?(key: ElementKey): void;
}

/** Images qu'un élément peut avoir. */
export const IMAGE_FIELDS: readonly string[] = ['poster', 'background', 'logo'];

export interface TagEngineOptions {
  catalog: Pick<Catalog, 'keys' | 'get' | 'onChange'>;
  overrides: Overrides;
  registry: Registry;
  /** Règles par extension en vigueur (configuration). */
  rules: () => FileTagRules;
  /** Contributions automatiques dès le départ (tags automatiques internes), sans second calcul. */
  contributors?: readonly Contributor[];
}

export type TagEngineListener = (keys: ElementKey[]) => void;

export function createTagEngine({ catalog, overrides, registry, rules, contributors: initial = [] }: TagEngineOptions) {
  const effective = new Map<ElementKey, Effective>();
  const index = createTagIndex();
  const listeners = new Set<TagEngineListener>();
  let contributors: readonly Contributor[] = [...initial];
  let currentRules = rules();

  function compute(e: Readonly<Element>): Effective {
    const file = fileLayer(e, currentRules);
    const layers: Layer[] = [
      { origin: 'file', ...file },
      { origin: 'source', tags: e.tags, infos: e.infos, images: e.images, sure: e.sure },
    ];
    // Les contributions voient les tags du type de fichier et de la source (`video`, `local`…).
    const seen = contributors.length && file.tags.length ? { ...e, tags: [...file.tags, ...e.tags] } : e;
    const later: Contributor[] = [];
    for (const c of contributors) {
      if (c.needs) later.push(c);
      else add(layers, c, seen);
    }
    const override = overrides.get(e.key);
    if (later.length) {
      // Toutes voient les mêmes infos : celles des couches précédentes, jamais celles d'une autre qui attend.
      const known = mergeLayers(layers, override).infos;
      for (const c of later) {
        if (c.needs!.every((id) => Object.hasOwn(known, id))) add(layers, c, withInfos(seen, known, c.needs!));
        else c.skip?.(e.key);
      }
    }
    return mergeLayers(layers, override);
  }

  function add(layers: Layer[], c: Contributor, seen: Readonly<Element>): void {
    const layer = c.compute(seen);
    if (layer) layers.push({ ...layer, origin: c.origin });
  }

  /** L'élément avec, en plus des infos de sa source, les seules infos attendues. */
  function withInfos(e: Readonly<Element>, known: Readonly<Record<string, InfoValue>>, ids: readonly string[]): Element {
    return { ...e, infos: { ...e.infos, ...Object.fromEntries(ids.map((id) => [id, known[id]])) } };
  }

  /** Recalcule un élément et met l'index à jour. */
  function update(key: ElementKey): void {
    const old = effective.get(key);
    if (old) index.remove(key, old);
    const e = catalog.get(key);
    if (!e) {
      effective.delete(key);
      return;
    }
    const next = compute(e);
    effective.set(key, next);
    index.add(key, next);
  }

  function emit(keys: ElementKey[]): void {
    if (keys.length) for (const listener of listeners) listener(keys);
  }

  function rebuild(): void {
    effective.clear();
    index.clear();
    for (const key of catalog.keys()) update(key);
  }

  registry.setUserTags(overrides.userTags());
  rebuild();

  catalog.onChange(({ added, changed, removed }) => {
    for (const key of added) update(key);
    for (const key of changed) update(key);
    for (const key of removed) update(key);
    // Fiches de l'ancien `meta.json` gardées sous une adresse : elles rejoignent leur élément quand il arrive.
    if (added.length) overrides.adopt(added.map((k) => catalog.get(k)).filter((e): e is Readonly<Element> => !!e));
    emit([...added, ...changed, ...removed]);
  });

  overrides.onChange((keys) => {
    registry.setUserTags(overrides.userTags());
    for (const key of keys) update(key);
    emit(keys);
  });

  /** Élément avec ses tags, infos et images effectifs (copie), ou `null`. */
  function element(key: unknown): Element | null {
    if (typeof key !== 'string') return null;
    const e = catalog.get(key);
    const eff = effective.get(key);
    if (!e || !eff) return null;
    return structuredClone({ ...e, name: nameOf(e), tags: eff.tags, infos: eff.infos, images: eff.images });
  }

  /**
   * Nom affiché d'un élément : le titre saisi à la main (éditeurs, P4-22) l'emporte sur le nom donné par la source,
   * comme le titre modifié dans l'interface historique. Un titre venu d'ailleurs (fichier, infos en ligne) ne le change
   * pas.
   */
  function nameOf(e: Readonly<Element>): string {
    const title = overrides.get(e.key)?.infos?.title;
    return typeof title === 'string' && title.trim() ? title.trim() : e.name;
  }

  /** Tag connu : du cœur, de l'utilisateur, déclaré par un plugin actif, ou posé sur un élément. */
  const knownTag = (id: string): boolean => registry.isCoreTag(id) || registry.isUserTag(id) || registry.isPluginTag(id) || index.tagCount(id) > 0;

  /** Identifiant d'un tag nommé à la main : tag connu, ou nom simplifié (nouveau tag de l'utilisateur). */
  function tagId(name: string): string {
    return knownTag(name) ? name : userTagId(name);
  }

  /**
   * Tags connus (`tags.list`) : ceux du cœur, puis ceux des plugins actifs (dans l'ordre d'activation), puis ceux de
   * l'utilisateur, puis ceux posés sans être déclarés. Un tag de l'utilisateur garde sa place s'il porte le même
   * identifiant qu'un tag de plugin.
   */
  function tagsList(): TagSummary[] {
    const summary = (id: string, origin: TagSummary['origin']): TagSummary => ({ id, name: registry.tagName(id), origin, count: index.tagCount(id) });
    const core = registry.coreTags().map((id) => summary(id, 'core'));
    const user = registry.userTags().map((id) => summary(id, 'user'));
    user.sort((a, b) => a.name.localeCompare(b.name));
    const plugin = registry
      .pluginTags()
      .filter((id) => !registry.isUserTag(id))
      .map((id) => summary(id, 'plugin'));
    const known = new Set([...core, ...plugin, ...user].map((t) => t.id));
    const other = index
      .tags()
      .filter((id) => !known.has(id))
      .sort()
      .map((id): TagSummary => ({ id, name: id, origin: 'other', count: index.tagCount(id) }));
    return [...core, ...plugin, ...user, ...other];
  }

  const validKey = (key: unknown): key is ElementKey => typeof key === 'string' && keyGenre(key) !== null;

  return {
    element,

    /** Clés des éléments qui portent tous les tags de `require` et aucun de `exclude`. */
    query: (require: readonly string[], exclude: readonly string[] = []): ElementKey[] => index.withTags(require, exclude),
    withInfo: index.withInfo,
    /** Tags, infos et images effectifs d'un élément, sans copie (lecture seule, pour le calcul des pages). */
    peek: (key: ElementKey): Readonly<Effective> | undefined => effective.get(key),
    /** Clés de tous les éléments calculés. */
    keys: (): IterableIterator<ElementKey> => effective.keys(),
    infoValues: index.infoValues,

    /**
     * Tags modifiés à la main (`catalog.setTags`) : `true` ajoute, `false` retire, `null` revient à l'automatique.
     * Un tag inconnu ajouté devient un tag de l'utilisateur. Rend l'élément, ou `null` s'il n'est pas (encore) dans le
     * catalogue : la modification est gardée.
     */
    setTags(key: unknown, changes: unknown): Element | null {
      if (!validKey(key) || !changes || typeof changes !== 'object') return null;
      const next: Record<string, boolean | null> = {};
      for (const [name, on] of Object.entries(changes as TagChanges)) {
        if (on !== true && on !== false && on !== null) continue;
        const id = tagId(name.trim());
        if (!id) continue;
        if (on && !knownTag(id)) overrides.addUserTag(id, name.trim());
        next[id] = on;
      }
      if (Object.keys(next).length) overrides.setTags(key, next);
      return element(key);
    },

    /**
     * Infos modifiées à la main (`catalog.setInfos`) : la valeur, ramenée au type de l'info, ou `null` pour revenir à
     * l'automatique. Une valeur qui ne convient pas est ignorée.
     */
    setInfos(key: unknown, changes: unknown): Element | null {
      if (!validKey(key) || !changes || typeof changes !== 'object') return null;
      const next: Record<string, InfoValue | null> = {};
      for (const [id, v] of Object.entries(changes as InfoChanges)) {
        if (!INFO_ID_RE.test(id)) continue;
        if (v === null) next[id] = null;
        else {
          const value = coerceInfo(registry.infoType(id), v);
          if (value !== undefined) next[id] = value;
        }
      }
      if (Object.keys(next).length) overrides.setInfos(key, next);
      return element(key);
    },

    /**
     * Images modifiées à la main : `null` revient à l'automatique. Seul l'effacement passe par ici ; une image choisie
     * sur le disque arrive par `pickImage` (copiée dans les données de Mire), jamais un chemin donné par l'interface.
     */
    clearImages(key: unknown, fields: unknown): Element | null {
      if (!validKey(key) || !Array.isArray(fields)) return null;
      const next: Partial<Record<keyof ElementImages, null>> = {};
      for (const f of fields) if (IMAGE_FIELDS.includes(f)) next[f as keyof ElementImages] = null;
      if (Object.keys(next).length) overrides.setImages(key, next);
      return element(key);
    },

    /** Image choisie sur le disque et déjà copiée dans les données de Mire. */
    setImage(key: ElementKey, field: keyof ElementImages, file: string): Element | null {
      overrides.setImages(key, { [field]: file });
      return element(key);
    },

    /** Réinitialise un élément : ses tags, infos et images reviennent à l'automatique. */
    reset(key: unknown): Element | null {
      if (!validKey(key)) return null;
      overrides.reset(key);
      return element(key);
    },

    nameOf,

    /** Plusieurs modifications à la main (un regroupement, P4-22), recalculées et annoncées ensemble à la fin. */
    batch: <T>(fn: () => T): T => overrides.batch(fn),

    tagsList,

    // ---------- Administration des tags (P4-21) ----------

    /** Tags connus avec leur apparence et qui les pose (`tags.overview`). */
    tagsOverview(): TagOverview[] {
      const looks = overrides.looks();
      return tagsList().map((t) => ({
        ...t,
        look: { ...looks[t.id] },
        setBy: [...(t.origin === 'core' ? ['core'] : t.origin === 'user' ? ['user'] : []), ...registry.pluginsOf(t.id)],
      }));
    },

    /** Renomme un tag de l'utilisateur (`tags.rename`) ; faux pour un autre tag ou un nom qui ne convient pas. */
    renameTag(id: unknown, name: unknown): boolean {
      if (typeof id !== 'string' || !registry.isUserTag(id) || !isTagName(name)) return false;
      return overrides.renameUserTag(id, name.trim());
    },

    /**
     * Fusionne un tag de l'utilisateur dans un autre tag connu (`tags.merge`) : les éléments qui le portent reçoivent
     * `into`, puis il disparaît. Rend le nombre d'éléments touchés, ou `null` (tags inconnus, identiques, ou `from`
     * n'est pas un tag de l'utilisateur : un tag posé automatiquement reviendrait).
     */
    mergeTags(from: unknown, into: unknown): number | null {
      if (typeof from !== 'string' || typeof into !== 'string' || from === into || !registry.isUserTag(from)) return null;
      if (!knownTag(into)) return null;
      return overrides.dropTag(from, index.withTags([from]), into).length;
    },

    /** Supprime un tag de l'utilisateur (`tags.remove`) : il quitte chaque élément ; faux pour un autre tag. */
    removeTag(id: unknown): boolean {
      if (typeof id !== 'string' || !registry.isUserTag(id)) return false;
      overrides.dropTag(id, []);
      return true;
    },

    /** Couleur et icône d'un tag connu (`tags.setLook`) ; faux pour un tag inconnu ou une valeur hors des listes. */
    setTagLook(id: unknown, changes: unknown): boolean {
      const look = validateTagLook(changes);
      if (typeof id !== 'string' || !look || !tagsList().some((t) => t.id === id)) return false;
      overrides.setLook(id, look);
      return true;
    },

    /** Règles par extension changées (configuration) : tout est recalculé. */
    refreshRules(): void {
      currentRules = rules();
      rebuild();
      emit([...effective.keys()]);
    },

    /** Contributions automatiques, dans l'ordre (pour les infos en ligne : ordre des fournisseurs). */
    setContributors(list: readonly Contributor[]): void {
      contributors = [...list];
      rebuild();
      emit([...effective.keys()]);
    },

    /** Éléments dont une contribution a changé (fiche d'infos en ligne enregistrée…) : recalculés. */
    refresh(keys: readonly ElementKey[]): void {
      for (const key of keys) update(key);
      emit([...keys]);
    },

    /** Abonnement aux éléments dont les tags ou les infos ont pu changer. */
    onChange(listener: TagEngineListener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type TagEngine = ReturnType<typeof createTagEngine>;
