// Analyse de la bibliothèque (P1-14) : regroupement des sources, nombre maximal d'éléments, état des sources (dossier
// ou partage introuvable), marque-pages, fichiers ouverts. Les dossiers et les partages réseau sont lus par les plugins
// inclus `mire.source.local` (P5-11c) et `mire.source.network` (P5-11d), testés dans plugins/<id>/test/ et
// test/library/plugin-folders.test.ts ; ici, le cœur est vérifié avec des fichiers rendus par `pluginItems`, comme
// le fait la bibliothèque pour un emplacement lu par un plugin.
import '../i18n/french-default.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { scanLibrary as scanWith, itemFromPath, MAX_ITEMS, resolveLocation } from '../../src/main/library/index.ts';
import type { LibraryItem, ScanOptions } from '../../src/main/library/index.ts';
import { KIND, NATIVE, type Bookmark, type LibrarySource } from '@mire/shared';
import { libraryTree } from './fixtures.ts';
import { NO_LINKS } from '../security/links.ts';

const { root, remove } = libraryTree();
test.after(remove);

/** Médias d'un dossier (fichiers cachés écartés, sans affiches), comme les rendrait un plugin ; `null` hors de l'arborescence. */
const folderItems: NonNullable<ScanOptions['pluginItems']> = (target, kinds) => {
  if (target.resolved.type !== 'path' || !target.resolved.path.startsWith(root) || !fs.existsSync(target.resolved.path)) return null;
  const dir = target.resolved.path;
  const rels = (fs.readdirSync(dir, { recursive: true }) as string[]).sort();
  return rels.flatMap((rel): LibraryItem[] => {
    const file = path.join(dir, rel);
    const ext = path.extname(file).toLowerCase();
    const kind = KIND[ext];
    if (rel.split(path.sep).some((p) => p.startsWith('.') || p.startsWith('$')) || !kind || !kinds.has(kind) || !fs.statSync(file).isFile()) return [];
    const parent = path.dirname(file);
    return [
      { path: file, name: path.basename(file, ext), ext, kind, folder: path.basename(parent), dir: parent, native: NATIVE.has(ext), cover: null, fanart: null },
    ];
  });
};
const scanLibrary = (o: ScanOptions) => scanWith({ pluginItems: folderItems, ...o });

const src = (id: string, kind: LibrarySource['kind'], rel: string): LibrarySource => ({ id, kind, location: path.join(root, rel) });

test('une même source pour deux types n’est parcourue qu’une fois ; chaque type compte les siens', async () => {
  let scans = 0;
  const counting: NonNullable<ScanOptions['pluginItems']> = (...a) => (scans++, folderItems(...a));
  const { items, status } = await scanWith({ pluginItems: counting, sources: [src('films', 'video', 'Films'), src('photos', 'image', 'Films')] });
  assert.equal(scans, 1);
  // Les affiches ne sont pas mises à part ici : toutes les images comptent.
  assert.deepEqual(
    items.filter((i) => i.kind === 'video').map((i) => i.name),
    ['Amélie (2001)', 'Sans affiche (1999)'],
  );
  assert.deepEqual(status, { films: { ok: true, error: null, count: 2 }, photos: { ok: true, error: null, count: 5 } });
});

test('nombre maximal d’éléments', async () => {
  const { items } = await scanLibrary({ sources: [src('films', 'video', 'Films')], maxItems: 1 });
  assert.equal(items.length, 1);
  assert.equal(MAX_ITEMS, 150000);
});

test('source en échec : erreur affichable, les autres sources continuent', async () => {
  const failing: NonNullable<ScanOptions['pluginItems']> = (target, kinds) => {
    if (target.location.endsWith('Absent')) throw new Error(`Introuvable : ${target.location}`);
    return folderItems(target, kinds);
  };
  const { items, status } = await scanWith({ pluginItems: failing, sources: [src('x', 'video', 'Absent'), src('m', 'audio', 'Musique')] });
  assert.equal(items.length, 1);
  assert.deepEqual(status.x, { ok: false, error: `Introuvable : ${path.join(root, 'Absent')}`, count: 0 });
  assert.equal(status.m.count, 1);
});

test('emplacement qu’aucune source ne lit (plugin absent ou désactivé) : ni élément ni erreur, l’état le dit', async () => {
  // Le cœur ne lit rien : dossiers, partages, serveurs web et listes M3U sont lus par des plugins (P5-12).
  const sources: LibrarySource[] = [
    src('films', 'video', 'Films'),
    { id: 'nas', kind: 'video', location: '\\\\NAS-absent\\Films' },
    { id: 'web', kind: 'video', location: 'http://192.168.1.10/films/' },
    { id: 'm3u', kind: 'audio', location: 'https://box.exemple.org/radios.m3u' },
  ];
  const { items, status } = await scanWith({ sources });
  assert.deepEqual(items, []);
  const none = { ok: true, error: null, count: 0, note: 'Rien à afficher : aucun plugin activé ne lit cet emplacement. Ajoutez-en un depuis le Centre.' };
  assert.deepEqual(status, { films: none, nas: none, web: none, m3u: none });
});

test('emplacement lu par un plugin : le cœur donne son état (dossier introuvable, partage inaccessible)', async () => {
  const nas = 'smb://nas-absent.invalid/films';
  const sources: LibrarySource[] = [src('x', 'video', 'Absent'), src('films', 'video', 'Films'), { id: 'nas', kind: 'video', location: nas }];
  const { status } = await scanWith({ sources, pluginItems: () => [] });
  assert.deepEqual(status.x, { ok: false, error: `Dossier introuvable : ${path.join(root, 'Absent')}`, count: 0 });
  assert.deepEqual(status.films, { ok: true, error: null, count: 0 });
  assert.equal(resolveLocation(nas).type, 'path');
  assert.deepEqual(status.nas, {
    ok: false,
    error: `Partage réseau inaccessible : ${nas}. Vérifiez que l’ordinateur du partage est allumé et que vous y êtes connecté.`,
    count: 0,
  });
  // État déjà vérifié (pendant les analyses des plugins) : pas de seconde vérification.
  const asked: string[] = [];
  const again = await scanWith({ sources, pluginItems: () => [], unreachable: async (t) => (asked.push(t.location), null) });
  assert.deepEqual(asked, [path.join(root, 'Absent'), path.join(root, 'Films'), nas]);
  assert.ok(Object.values(again.status).every((s) => s.ok));
});

test('marque-pages de streaming ajoutés comme des vidéos', async () => {
  const bookmarks: Bookmark[] = [
    { id: 'b1', url: 'https://site/serie', title: 'Une série', type: 'tv', season: 2, episode: 3, site: 'Site', added: 0 },
    { id: 'b2', url: 'https://site/film', title: '', type: 'movie', season: null, episode: null, site: '', added: 0 },
  ];
  const { items } = await scanLibrary({ sources: [], bookmarks });
  assert.deepEqual(items[0], {
    path: 'https://site/serie',
    name: 'Une série',
    ext: '',
    kind: 'video',
    folder: 'Site',
    dir: 'Site',
    native: false,
    cover: null,
    fanart: null,
    bookmark: true,
    bookmarkId: 'b1',
    series: true,
    seriesTitle: 'Une série',
    season: 2,
    episode: 3,
    bookmarkType: 'tv',
  });
  assert.equal(items[1].name, 'https://site/film');
  assert.equal(items[1].folder, 'Streaming');
  assert.equal(items[1].seriesTitle, undefined);
  assert.equal(items[1].season, null);
});

// Sous-titres posés à côté d'une vidéo : plugin inclus mire.subtitles (P5-11b), testé dans
// plugins/mire.subtitles/test/ et test/plugins/subtitles.test.ts.

test('fichier ouvert : élément, pochette autorisée avec lui', async () => {
  const allowed: string[] = [];
  const allowFile = (f: string) => allowed.push(f);
  const item = await itemFromPath(path.join(root, 'Musique/Album/01 - Début.mp3'), { allowFile });
  assert.equal(item?.kind, 'audio');
  assert.equal(item?.cover, path.join(root, 'Musique/Album/cover.jpg'));
  assert.deepEqual(allowed, [path.join(root, 'Musique/Album/01 - Début.mp3'), path.join(root, 'Musique/Album/cover.jpg')]);
  assert.equal(await itemFromPath(path.join(root, 'Films/notes.txt'), { allowFile }), null);
  assert.equal(await itemFromPath(path.join(root, 'Films'), { allowFile }), null);
  assert.equal(await itemFromPath(42, { allowFile }), null);
});

test('fichier ouvert : une pochette qui est un lien vers l’extérieur du dossier est ignorée', { skip: NO_LINKS }, async () => {
  const dir = path.join(root, 'Ouvert');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'titre.mp3'), '');
  fs.symlinkSync(path.join(root, 'Musique/Album/cover.jpg'), path.join(dir, 'cover.jpg'), 'file');
  const allowed: string[] = [];
  const item = await itemFromPath(path.join(dir, 'titre.mp3'), { allowFile: (f) => allowed.push(f) });
  fs.rmSync(dir, { recursive: true });
  assert.equal(item?.cover, null);
  assert.deepEqual(allowed, [path.join(dir, 'titre.mp3')]);
});

// Bibliothèque factice du test de fumée (P0-09) : lue par le plugin `mire.source.local`
// (test/library/plugin-folders.test.ts).
