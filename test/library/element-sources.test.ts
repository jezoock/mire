// Catalogue d'éléments et bibliothèque (P2-02, repris en P5-22) : un élément par fichier, analyses répétées sans doublon
// ni réécriture, emplacements qui se recouvrent, emplacement inaccessible ou retiré, erreur du catalogue, et anciennes
// sources du cœur (`src-http`, `src-m3u`…) retirées du catalogue.
//
// Le cœur ne lit plus aucun emplacement : les dossiers et les partages sont lus par les plugins `mire.source.local`
// (P5-11c) et `mire.source.network` (P5-11d), les serveurs web et les listes M3U par des plugins à installer (P5-12).
// La mécanique du catalogue est vérifiée ici avec le plugin des dossiers, branché comme dans Mire
// (test/library/plugin-folders.ts), sur des dossiers temporaires.
import '../i18n/french-default.ts';
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Config, LibrarySource } from '@mire/shared';
import { createCatalog, type CatalogChange } from '../../src/main/catalog/index.ts';
import { localFileKey, m3uEntryKey, remoteFileKey } from '../../src/main/catalog/keys.ts';
import { sourceFileName } from '../../src/main/catalog/persistence.ts';
import { createLibraryService } from '../../src/main/library/service.ts';
import { indexServer, libraryTree } from './fixtures.ts';
import { wireLocalPlugin } from './plugin-folders.ts';

const tree = libraryTree();
// Chemin réel : sous macOS, le dossier temporaire passe par un lien (/var → /private/var).
const root = fs.realpathSync(tree.root);
const { touch } = tree;
const server = await indexServer();
after(() => {
  tree.remove();
  server.close();
});

const PLATFORM = process.platform;
const at = (rel: string) => path.join(root, rel);
const src = (id: string, kind: LibrarySource['kind'], location: string): LibrarySource => ({ id, kind, location });

function setup(sources: LibrarySource[]) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mire-catalog-')), 'sources');
  const changes: CatalogChange[] = [];
  const catalog = createCatalog({ dir, debounceMs: 0, onIgnored: () => {} });
  catalog.onChange((c) => changes.push(c));
  const cfg = { library: { sources }, bookmarks: [] } as unknown as Config;
  const errors: Error[] = [];
  const library = createLibraryService({
    config: { get: () => cfg },
    access: { allowFile: () => {}, isAllowed: () => true },
    catalog,
    onCatalogError: (err) => errors.push(err),
  });
  return { dir, catalog, changes, cfg, config: { get: () => cfg }, library, errors };
}

/** Bibliothèque dont les dossiers sont lus par le plugin `mire.source.local`. */
async function setupPlugin(sources: LibrarySource[]) {
  const s = setup(sources);
  const plugin = await wireLocalPlugin({ config: s.config, catalog: s.catalog });
  return { ...s, library: plugin.library, syncLocations: plugin.syncLocations };
}

describe('catalogue de la bibliothèque : dossiers lus par un plugin', () => {
  it('un élément par fichier, avec sa source, ses tags et sa clé', async () => {
    const { catalog, library } = await setupPlugin([src('films', 'video', at('Films')), src('photos', 'image', at('Films'))]);
    const { items } = await library.scan();
    assert.deepEqual(catalog.keys().sort(), items.map((i) => localFileKey(i.path, PLATFORM)).sort());
    const amelie = catalog.element(localFileKey(at('Films/Amélie (2001).mkv'), PLATFORM));
    assert.equal(amelie?.name, 'Amélie (2001)');
    assert.deepEqual(amelie?.source, { plugin: 'mire.source.local', instance: localFileKey(at('Films'), PLATFORM).slice('local:'.length) });
    assert.deepEqual(amelie?.open, { kind: 'file', path: at('Films/Amélie (2001).mkv') });
    assert.deepEqual(amelie?.tags, ['local']);
  });

  it('analyses répétées : mêmes éléments, aucun doublon, aucun changement annoncé, fichier non réécrit', async () => {
    const { dir, catalog, changes, library } = await setupPlugin([src('films', 'video', at('Films')), src('m', 'audio', at('Musique'))]);
    await library.scan();
    await catalog.flush();
    const size = catalog.size();
    const files = fs.readdirSync(dir).sort();
    assert.equal(files.length, 2);
    // Fichiers supprimés : une analyse qui ne change rien ne doit pas les réécrire.
    for (const f of files) fs.rmSync(path.join(dir, f));
    changes.splice(0);
    await library.scan();
    await library.scan();
    await catalog.flush();
    assert.equal(catalog.size(), size);
    assert.deepEqual(changes, []);
    assert.deepEqual(fs.readdirSync(dir), []);
    // Un fichier ajouté : seul l'emplacement concerné est réécrit.
    const added = touch('Musique/Album/02 - Suite.mp3');
    await library.scan();
    await catalog.flush();
    assert.deepEqual(changes, [{ added: [localFileKey(added, PLATFORM)], changed: [], removed: [] }]);
    assert.equal(fs.readdirSync(dir).length, 1);
    fs.rmSync(added);
  });

  it('emplacements qui se recouvrent (dossier inclus dans un autre) : ni doublon, ni retrait intempestif', async () => {
    const { catalog, changes, cfg, library, syncLocations } = await setupPlugin([src('tout', 'video', root), src('films', 'video', at('Films'))]);
    const { items } = await library.scan();
    // Les vidéos de Films sont deux fois dans les `LibraryItem` (comportement inchangé), une fois dans le catalogue.
    assert.ok(items.length > new Set(items.map((i) => i.path)).size);
    assert.equal(catalog.size(), new Set(items.map((i) => i.path)).size);
    assert.equal(catalog.sources().length, 2);
    const filmKey = localFileKey(at('Films/Amélie (2001).mkv'), PLATFORM);
    // Le dossier englobant quitte la configuration : les vidéos de Films restent, les autres partent.
    cfg.library.sources = [src('films', 'video', at('Films'))];
    changes.splice(0);
    await syncLocations();
    await library.scan();
    assert.ok(catalog.element(filmKey));
    assert.ok(changes.length > 0);
    assert.ok(changes.flatMap((c) => c.removed).length > 0);
    assert.ok(changes.flatMap((c) => c.removed).every((k) => !k.startsWith(localFileKey(at('Films'), PLATFORM) + '/')));
    assert.deepEqual(
      changes.flatMap((c) => c.added),
      [],
    );
    // Il revient : les vidéos de Films ne sont ni ajoutées une deuxième fois ni retirées.
    cfg.library.sources = [src('films', 'video', at('Films')), src('tout', 'video', root)];
    changes.splice(0);
    await syncLocations();
    await library.scan();
    assert.equal(catalog.size(), new Set(items.map((i) => i.path)).size);
    assert.ok(changes.flatMap((c) => c.added).every((k) => !k.startsWith(localFileKey(at('Films'), PLATFORM) + '/')));
    assert.deepEqual(
      changes.flatMap((c) => c.removed),
      [],
    );
  });

  it('un emplacement inaccessible garde ses éléments ; retiré de la configuration, il les retire', async () => {
    const moved = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mire-moved-')));
    fs.writeFileSync(path.join(moved, 'Film.mkv'), '');
    const { catalog, cfg, library, syncLocations } = await setupPlugin([src('x', 'video', moved)]);
    await library.scan();
    const key = localFileKey(path.join(moved, 'Film.mkv'), PLATFORM);
    assert.ok(catalog.element(key));
    fs.renameSync(moved, `${moved}-ailleurs`);
    const { status } = await library.scan();
    assert.equal(status.x.ok, false);
    assert.ok(catalog.element(key));
    cfg.library.sources = [];
    await syncLocations();
    await library.scan();
    assert.equal(catalog.element(key), null);
    assert.equal(catalog.size(), 0);
    fs.rmSync(`${moved}-ailleurs`, { recursive: true, force: true });
  });

  it('une erreur du catalogue n’empêche pas la bibliothèque de répondre', async () => {
    const errors: Error[] = [];
    const library = createLibraryService({
      config: { get: () => ({ library: { sources: [src('films', 'video', at('Films'))] }, bookmarks: [] }) as never },
      access: { allowFile: () => {}, isAllowed: () => true },
      catalog: {
        setSource: () => ({ added: [], changed: [], removed: [] }),
        // Une ancienne source du cœur à retirer : le catalogue refuse.
        removeSource: () => {
          throw new Error('disque plein');
        },
        sources: () => [{ plugin: 'src-local', instance: at('Films') }],
        keysOf: () => [],
        get: () => undefined,
      },
      onCatalogError: (err) => errors.push(err),
    });
    const { status } = await library.scan();
    assert.equal(status.films.ok, true);
    assert.deepEqual(
      errors.map((e) => e.message),
      ['disque plein'],
    );
  });
});

describe('sources de la bibliothèque : serveur web et liste M3U lus par des plugins (P5-12)', () => {
  it('sans plugin qui les lit : rien n’est montré, sans erreur, et l’état le dit', async () => {
    const web = src('web', 'video', `${server.base}/films/`);
    const liste = src('liste', 'audio', `${server.base}/listes/chaines.m3u`);
    const { catalog, library } = setup([web, liste]);
    const { items, status } = await library.scan();
    assert.deepEqual(items, []);
    const note = 'Rien à afficher : aucun plugin activé ne lit cet emplacement. Ajoutez-en un depuis le Centre.';
    assert.deepEqual(status, { web: { ok: true, error: null, count: 0, note }, liste: { ok: true, error: null, count: 0, note } });
    assert.equal(catalog.size(), 0);
  });

  it('les éléments que le cœur avait rangés sous `src-http` et `src-m3u` quittent le catalogue', async () => {
    const { catalog, library } = setup([src('web', 'video', `${server.base}/films/`)]);
    const video = `${server.base}/films/a.mkv`;
    const list = `${server.base}/listes/chaines.m3u`;
    catalog.setSource({ plugin: 'src-http', instance: `${server.base}/films/` }, [
      { key: remoteFileKey(video), name: 'a', open: { kind: 'file', path: video }, tags: ['remote'], infos: {}, images: {} },
    ]);
    catalog.setSource({ plugin: 'src-m3u', instance: list }, [
      { key: m3uEntryKey(list, 'http://flux/a', PLATFORM), name: 'A', open: { kind: 'stream', url: 'http://flux/a' }, tags: ['remote'], infos: {}, images: {} },
    ]);
    assert.equal(catalog.size(), 2);
    await library.scan();
    assert.equal(catalog.size(), 0);
    assert.deepEqual(catalog.sources(), []);
  });
});

describe('catalogue de la bibliothèque : fichiers du catalogue', () => {
  it('nom du fichier d’un emplacement : lisible', () => {
    assert.match(sourceFileName({ plugin: 'src-local', instance: '/home/moi/Films' }), /^src-local--home-moi-films-[0-9a-f]{10}\.json$/);
  });
});
