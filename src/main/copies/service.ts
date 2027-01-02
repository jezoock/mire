/**
 * Copies d'éléments distants (P7-08) : une source propose « Télécharger » pour un fichier en ligne (`download`), le
 * gestionnaire de téléchargements le copie dans un dossier de la bibliothèque, et la lecture prend ensuite la copie.
 * L'élément ne change pas : même clé, même adresse, donc même reprise, mêmes listes et mêmes infos. Copie effacée,
 * déplacée hors de la bibliothèque ou disque débranché : la lecture revient en ligne.
 *
 * Le lien élément → fichier (`links.ts`) n'ouvre aucun accès : la copie est lue par `media://` parce qu'elle est dans un
 * dossier de la bibliothèque, chemin réel compris, vérifié ici à chaque lecture puis de nouveau par `media://`.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { isHttpUrl, type Element, type ElementCopy, type ElementKey } from '@mire/shared';
import type { TargetFinder } from '../catalog/targets.ts';
import type { ElementToCopy } from '../downloads/element.ts';
import type { AddResult, DownloadRecord } from '../downloads/types.ts';
import type { FilesResult } from '../files/service.ts';
import { t } from '../i18n/current.ts';
import type { CopyLinks } from './links.ts';
import { mediaExtension } from './naming.ts';

/** Copies reliées au plus. */
export const COPIES_MAX = 5000;

export interface CopiesDeps {
  links: CopyLinks;
  /** Élément du catalogue, infos effectives comprises. */
  element(key: ElementKey): Element | null;
  find: TargetFinder;
  /** Le plugin de la source a-t-il le droit de demander cette adresse (`guarded-fetch.ts`) ? */
  allows(plugin: string, url: URL): boolean;
  /** Fichier d'un dossier de la bibliothèque, liens symboliques résolus. */
  inLibrary(file: string): Promise<boolean>;
  downloads(): { addElement(key: ElementKey): AddResult; elementActive(key: ElementKey): DownloadRecord | null };
  /** Met un fichier à la corbeille, avec les contrôles de la gestion des fichiers (`files/service.ts`). */
  trash(file: string): Promise<FilesResult>;
  max?: number;
}

const textInfo = (v: unknown): string => (typeof v === 'string' ? v : '');

export function createCopies(deps: CopiesDeps) {
  const { links, max = COPIES_MAX } = deps;

  /** La copie est-elle lisible maintenant ? */
  async function usable(file: string): Promise<boolean> {
    if (!mediaExtension(file) || !(await deps.inLibrary(file))) return false;
    const st = await fsp.stat(file).catch(() => null);
    return !!st?.isFile() && st.size > 0;
  }

  /** Copie lisible d'un élément, sinon `null` (le lien reste : le fichier peut revenir). */
  async function copyOf(key: ElementKey): Promise<string | null> {
    const link = links.ofKey(key);
    return link && (await usable(link.file)) ? link.file : null;
  }

  /** Élément que sa source propose de télécharger, si son plugin en a le droit ; `null` sinon. */
  function describe(key: ElementKey): ElementToCopy | null {
    const e = deps.element(key);
    if (!e || e.download !== true || e.open.kind !== 'file' || !isHttpUrl(e.open.path)) return null;
    let url: URL;
    try {
      url = new URL(e.open.path);
    } catch {
      return null;
    }
    if (!deps.allows(e.source.plugin, url)) return null;
    return { key, name: e.name, url: url.href, plugin: e.source.plugin, group: textInfo(e.infos.series) || textInfo(e.infos.album) };
  }

  /** De la place pour un lien de plus ; les liens dont le fichier manque sont oubliés s'il en faut. */
  async function room(): Promise<boolean> {
    if (links.list().length < max) return true;
    const gone: ElementKey[] = [];
    for (const l of links.list()) if (!(await usable(l.file))) gone.push(l.key);
    links.remove(gone);
    return links.list().length < max;
  }

  return {
    describe,

    /** Ce que l'interface propose pour cet élément ; `null` : ni copie, ni téléchargement possible. */
    async state(key: unknown): Promise<ElementCopy | null> {
      if (typeof key !== 'string') return null;
      const file = await copyOf(key);
      if (file) return { state: 'copied', file };
      if (deps.downloads().elementActive(key)) return { state: 'copying' };
      return describe(key) ? { state: 'offered' } : null;
    },

    /** Lance la copie ; un élément déjà copié ou en cours de copie n'est pas repris (`duplicate`). */
    async download(key: unknown): Promise<AddResult> {
      if (typeof key !== 'string') return { ok: false, error: t('copies.errors.notOffered') };
      if (await copyOf(key)) return { ok: true, duplicate: true };
      if (!(await room())) return { ok: false, error: t('copies.errors.tooManyCopies') };
      return deps.downloads().addElement(key);
    },

    /** Met la copie à la corbeille : la lecture revient en ligne. */
    async remove(key: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
      const link = typeof key === 'string' ? links.ofKey(key) : null;
      if (!link) return { ok: false, error: t('copies.errors.noCopy') };
      const r = await deps.trash(link.file);
      if (!r.ok && r.code !== 'missing') return { ok: false, error: t(`files.errors.${r.code}`, { reason: r.reason ?? '' }) };
      links.remove([link.key]);
      return { ok: true };
    },

    /**
     * Ce qu'un lecteur doit ouvrir pour ce chemin ou cette adresse : la copie si elle est lisible, sinon ce qui a été
     * demandé. L'adresse d'un élément peut changer d'une analyse à l'autre : à défaut, la copie se retrouve par sa clé.
     */
    async playPath(target: string): Promise<string> {
      if (!isHttpUrl(target) || !links.list().length) return target;
      const key = deps.find(target, ['file']);
      const link = links.ofUrl(target) ?? (key ? links.ofKey(key) : null);
      return link && (await usable(link.file)) ? path.resolve(link.file) : target;
    },
  };
}

export type Copies = ReturnType<typeof createCopies>;
