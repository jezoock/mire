/**
 * Catalogue d'éléments (P2-01), moteur de tags et d'infos (P2-04), pages (P2-07), listes (P2-08) et recherche (P2-09) : nouvelles méthodes, sans usage dans
 * l'interface historique.
 */
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { listIdOfPage } from '@mire/shared';
import type { MainContext } from '../context.ts';
import { editGroup, groupFacts, groupOf, setGroupImages } from '../../catalog/groups.ts';
import { IMAGE_FIELDS } from '../../catalog/tags/engine.ts';
import { createLyrics } from '../../catalog/lyrics.ts';
import { createPlaySequence } from '../../catalog/play-sequence.ts';
import { t } from '../../i18n/current.ts';
import type { IpcImplementations } from '../register.ts';

// Image choisie sur le disque (image d'un élément ou d'un regroupement) : copiée dans les données de Mire.
async function pickImageFile(ctx: MainContext, title?: string) {
  const r = await ctx.electron.dialog.showOpenDialog(ctx.mainWindow, {
    title: title || t('dialogs.chooseAnImage'),
    properties: ['openFile'],
    filters: [{ name: t('dialogs.filters.images'), extensions: ['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const src = r.filePaths[0];
  const dest = path.join(ctx.metaDir(), 'img', `${crypto.createHash('sha1').update(`${src}|${Date.now()}`).digest('hex')}${path.extname(src).toLowerCase()}`);
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  await fsp.copyFile(src, dest);
  return dest;
}

export function catalogHandlers(ctx: MainContext) {
  // Paroles du morceau lu (P6-18a) : info `lyrics` de l'élément, sinon fiche du fournisseur de nature `track`.
  const lyrics = createLyrics({ element: (key) => ctx.tags.element(key), ensure: (job) => ctx.scraper.ensure(job) });
  // Suite de lecture d'un fichier (P7-06), d'après les infos effectives de ses voisins.
  const playSequence = createPlaySequence({
    keys: () => ctx.catalog.keys(),
    get: (key) => ctx.catalog.get(key),
    peek: (key) => ctx.tags.peek(key),
    withInfo: (id, value) => ctx.tags.withInfo(id, value),
  });
  return {
    // L'élément avec ses tags, infos et images effectifs.
    catalogElement: (key) => ctx.tags.element(key),
    catalogLyrics: (target, duration) => lyrics(target, duration),
    catalogPlaySequence: (file, level) => playSequence(file, level),
    catalogSetTags: (key, changes) => ctx.tags.setTags(key, changes),
    catalogSetInfos: (key, changes) => ctx.tags.setInfos(key, changes),
    tagsList: () => ctx.tags.tagsList(),
    // Administration des tags (P4-21) : identifiants, noms et apparence vérifiés par le moteur de tags.
    tagsOverview: () => ctx.tags.tagsOverview(),
    tagsRename: (id, name) => ctx.tags.renameTag(id, name),
    tagsMerge: (from, into) => ctx.tags.mergeTags(from, into),
    tagsRemove: (id) => ctx.tags.removeTag(id),
    tagsSetLook: (id, look) => ctx.tags.setTagLook(id, look),
    // Éditeurs (P4-22) : image choisie sur le disque (copiée dans les données de Mire), images effacées, réinitialisation.
    catalogPickImage: async (key, field) => {
      if (!ctx.tags.element(key) || !IMAGE_FIELDS.includes(field)) return null;
      const file = await pickImageFile(ctx, t('dialogs.chooseAnImage'));
      return file ? ctx.tags.setImage(key, field, file) : null;
    },
    catalogClearImages: (key, fields) => ctx.tags.clearImages(key, fields),
    catalogReset: (key) => ctx.tags.reset(key),
    // Éditeurs des regroupements (P4-22) : chaque modification vaut pour tous les éléments du regroupement.
    catalogGroup: (pageId, path) => groupOf(ctx, pageId, path),
    catalogEditGroup: (pageId, path, edit) => editGroup(ctx, pageId, path, edit),
    catalogGroupPickImage: async (pageId, path, field) => {
      if (!ctx.pages.group(pageId, path) || !IMAGE_FIELDS.includes(field)) return null;
      const file = await pickImageFile(ctx, t('dialogs.chooseAnImage'));
      return file ? setGroupImages(ctx, pageId, path, { [field]: file }) : null;
    },
    catalogGroupFetch: async (pageId, path, job) => {
      const g = ctx.pages.group(pageId, path);
      const pick = job?.pick as { id?: unknown } | undefined;
      if (!g || !job || typeof job.kind !== 'string' || typeof pick?.id !== 'string') return { ok: false };
      // Les images de la fiche sont copiées par le moteur de récupération, sous un nom tiré du regroupement.
      const key = `group:${g.page}:${JSON.stringify(g.path)}:${pick.id}`;
      const r = await ctx.scraper.lookup({ kind: job.kind, item: job.item ?? {}, override: { pick }, key });
      if (!r?.ok) return { ok: false, ...(r?.error ? { error: String(r.error) } : {}) };
      const { image, backdrop } = r.facts as { image?: string | null; backdrop?: string | null };
      const group = setGroupImages(ctx, pageId, path, { ...(image ? { poster: image } : {}), ...(backdrop ? { background: backdrop } : {}) });
      return { ok: true, facts: groupFacts(r.facts), group };
    },
    // Pages et regroupements (P2-07).
    pagesList: () => ctx.pages.list(),
    pagesGet: (id) => ctx.pages.get(id),
    pagesSave: (page) => ctx.pages.save(page),
    pagesRemove: (id) => ctx.pages.remove(id),
    // Administration des pages (P4-21) : la définition est vérifiée par `validatePage` (forme, tailles, valeurs permises).
    pagesOverview: () => ctx.pages.overview(),
    pagesPreview: (page) => ctx.pages.preview(page),
    pagesReset: (id) => ctx.pages.reset(id),
    catalogPage: (pageId, path, cursor) => (listIdOfPage(pageId) === null ? ctx.pages : ctx.lists).page(pageId, path, cursor),
    // Parcours par source et par dossier (explorateur, P4-08).
    catalogSources: () => ctx.folders.sources(),
    catalogFolder: (source, path, cursor) => ctx.folders.folder(source, path, cursor),
    // Listes (P2-08).
    listsList: () => ctx.lists.list(),
    listsCreate: (name) => ctx.lists.create(name),
    listsRename: (id, name) => ctx.lists.rename(id, name),
    listsRemove: (id) => ctx.lists.remove(id),
    listsReorder: (ids) => ctx.lists.reorder(ids),
    listsAdd: (id, keys, at?: number) => ctx.lists.add(id, keys, at),
    // Recherche dans le catalogue (P2-09).
    catalogSearch: (query, options?) => ctx.search.search(query, options),
  } satisfies Partial<IpcImplementations>;
}
