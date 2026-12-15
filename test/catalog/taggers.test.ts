// Tags automatiques branchés sur le moteur (P2-05, puis plugins depuis P5-09). Les tags automatiques de séries, films,
// musique, consoles et photos sont des plugins inclus (`plugins/mire.tags.*`, leurs tests dans leur dossier) ; le cœur
// garde ici des tests avec un tag automatique factice, passé par le pont des plugins (`src/main/plugins/taggers.ts`) :
// résultat filtré, tags d'un plugin désactivé qui disparaissent, tags et infos saisis à la main qui restent.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Element, ElementSourceRef } from '@mire/shared';
import { createCatalog } from '../../src/main/catalog/index.ts';
import { localFileKey } from '../../src/main/catalog/keys.ts';
import { metadataContributors } from '../../src/main/catalog/metadata.ts';
import { createOverrides } from '../../src/main/catalog/overrides.ts';
import { createTagEngine, type TagEngine } from '../../src/main/catalog/tags/engine.ts';
import { fileTagRules } from '../../src/main/catalog/tags/file-rules.ts';
import { createRegistry } from '../../src/main/catalog/tags/registry.ts';
import type { ElementInput } from '../../src/main/catalog/types.ts';
import { translatorFor } from '../i18n/catalogs-fr.ts';
import { createPluginTaggers, sanitizeTaggerResult } from '../../src/main/plugins/taggers.ts';
import { bundledTaggers } from './bundled-taggers.ts';

const SERIES: ElementSourceRef = { plugin: 'src-local', instance: '/series' };
const PLUGIN = 'org.exemple.episodes';
const DECLARED = { tags: ['episode-tag'], infos: { saison: { type: 'number' as const } } };

/** Tag automatique factice : « S01E03 » dans le nom → tag `episode-tag`, info `saison` ; et un tag non déclaré. */
const fakeCompute = (e: Readonly<Element>) => {
  const m = /S(\d+)E\d+/.exec(e.name);
  return m && e.tags.includes('video') ? { tags: ['episode-tag', 'non-declare'], infos: { saison: m[1], autre: 'x' } } : null;
};

const input = (p: string): ElementInput => ({
  key: localFileKey(p, 'linux'),
  name: path.parse(p).name,
  open: { kind: 'file', path: p },
  tags: ['local'],
  infos: { folder: 'series' },
  images: {},
});

/** Moteur avec le pont des plugins ; `enable()` active le plugin factice, `disable()` le désactive (comme le service). */
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-taggers-'));
  const catalog = createCatalog({ dir: path.join(dir, 'sources'), debounceMs: 0, onIgnored: () => {} });
  catalog.load();
  const overrides = createOverrides({ file: path.join(dir, 'overrides.json') });
  overrides.load();
  const registry = createRegistry(translatorFor('fr').t);
  let engine: TagEngine | null = null;
  let batches = 0;
  const bridge = createPluginTaggers({ refresh: (keys) => engine?.refresh(keys), onError: () => {} });
  engine = createTagEngine({ catalog, overrides, registry, rules: () => fileTagRules(undefined) });
  const e = engine;
  return {
    dir,
    catalog,
    engine: e,
    batches: () => batches,
    enable() {
      registry.declarePlugin(PLUGIN, { ...DECLARED, textPrefix: 'pluginTexts.org_exemple_episodes.' });
      bridge.add({
        pluginId: PLUGIN,
        id: 'episodes',
        ...DECLARED,
        computeBatch: async (elements) => {
          batches++;
          return elements.map(fakeCompute);
        },
      });
      e.setContributors(bridge.contributors());
    },
    disable() {
      bridge.remove(PLUGIN);
      registry.removePlugin(PLUGIN);
      e.setContributors(bridge.contributors());
    },
  };
}

/** Laisse le pont calculer ses lots (microtâches, puis promesses de l'hôte factice). */
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('tags automatiques d’un plugin, branchés sur le moteur', () => {
  it('résultat ramené à ce que la contribution déclare (tags, infos et leur type)', () => {
    assert.deepEqual(sanitizeTaggerResult(fakeCompute({ name: 'X S02E01', tags: ['video'] } as Element), DECLARED), {
      tags: ['episode-tag'],
      infos: { saison: 2 },
    });
    assert.equal(sanitizeTaggerResult({ tags: ['non-declare'], infos: { autre: 'x' } }, DECLARED), null);
  });

  it('calculé par lots dans l’hôte, puis posé sur l’élément ; rien sur ce qui ne le concerne pas', async () => {
    const t = setup();
    t.catalog.setSource(SERIES, [input('/series/Friends S01E03.mkv'), input('/series/Amélie.mkv')]);
    const key = localFileKey('/series/Friends S01E03.mkv', 'linux');
    t.enable();
    // Avant le premier lot : rien encore.
    assert.equal(t.engine.element(key)!.tags.includes('episode-tag'), false);
    await settle();
    const e = t.engine.element(key)!;
    assert.ok(e.tags.includes('episode-tag'), e.tags.join());
    assert.equal(e.tags.includes('non-declare'), false);
    assert.equal(e.infos.saison, 1);
    assert.equal(e.infos.autre, undefined);
    assert.deepEqual(t.engine.query(['episode-tag']), [key]);
    assert.equal(t.batches(), 1);
    // Le tag du plugin a son nom (textes du plugin) et son origine dans la liste des tags.
    assert.deepEqual(
      t.engine.tagsList().find((x) => x.id === 'episode-tag'),
      { id: 'episode-tag', name: 'pluginTexts.org_exemple_episodes.tags.episode-tag', origin: 'plugin', count: 1 },
    );
    fs.rmSync(t.dir, { recursive: true, force: true });
  });

  it('plugin désactivé : ses tags et ses infos disparaissent ; les tags et infos saisis à la main restent', async () => {
    const t = setup();
    t.catalog.setSource(SERIES, [input('/series/Friends S01E03.mkv'), input('/series/Lost S02E01.mkv')]);
    const friends = localFileKey('/series/Friends S01E03.mkv', 'linux');
    const lost = localFileKey('/series/Lost S02E01.mkv', 'linux');
    t.enable();
    await settle();
    t.engine.setTags(friends, { 'Vus en 2024': true });
    t.engine.setInfos(friends, { saison: 7 });
    // Retiré à la main sur Lost : il le reste, plugin actif ou non.
    t.engine.setTags(lost, { 'episode-tag': false });
    assert.equal(t.engine.element(friends)!.infos.saison, 7);
    t.disable();
    const f = t.engine.element(friends)!;
    assert.equal(f.tags.includes('episode-tag'), false);
    assert.ok(f.tags.includes('vus-en-2024'));
    assert.equal(f.infos.saison, 7);
    assert.deepEqual(t.engine.query(['episode-tag']), []);
    assert.equal(t.engine.element(lost)!.infos.saison, undefined);
    // Le tag du plugin quitte la liste ; celui de l'utilisateur y reste.
    const list = t.engine.tagsList();
    assert.equal(
      list.some((x) => x.id === 'episode-tag'),
      false,
    );
    assert.deepEqual(
      list.find((x) => x.id === 'vus-en-2024'),
      { id: 'vus-en-2024', name: 'Vus en 2024', origin: 'user', count: 1 },
    );
    // Réactivé : ses tags reviennent, sauf là où l'utilisateur l'a retiré.
    t.enable();
    await settle();
    assert.ok(t.engine.element(friends)!.tags.includes('episode-tag'));
    assert.equal(t.engine.element(lost)!.tags.includes('episode-tag'), false);
    fs.rmSync(t.dir, { recursive: true, force: true });
  });

  it('un tag d’un plugin actif ajouté à la main n’est pas un nouveau tag de l’utilisateur', async () => {
    const t = setup();
    t.catalog.setSource(SERIES, [input('/series/Amélie.mkv')]);
    const key = localFileKey('/series/Amélie.mkv', 'linux');
    t.enable();
    await settle();
    t.engine.setTags(key, { 'episode-tag': true });
    assert.ok(t.engine.element(key)!.tags.includes('episode-tag'));
    assert.equal(
      t.engine.tagsList().some((x) => x.id === 'episode-tag' && x.origin === 'user'),
      false,
    );
    fs.rmSync(t.dir, { recursive: true, force: true });
  });
});

describe('tags automatiques des plugins inclus dans le moteur', () => {
  function engineWith(contributors: ReturnType<typeof bundledTaggers>) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-taggers-'));
    const catalog = createCatalog({ dir: path.join(dir, 'sources'), debounceMs: 0, onIgnored: () => {} });
    catalog.load();
    const overrides = createOverrides({ file: path.join(dir, 'overrides.json') });
    overrides.load();
    const registry = createRegistry(translatorFor('fr').t);
    return { dir, catalog, engine: createTagEngine({ catalog, overrides, registry, rules: () => fileTagRules(undefined), contributors }) };
  }

  it('« Friends S01E03.mkv » porte `video`, `series`, série « Friends », saison 1, épisode 3', () => {
    const { dir, catalog, engine } = engineWith(bundledTaggers());
    const key = localFileKey('/series/Friends/Friends S01E03.mkv', 'linux');
    catalog.setSource(SERIES, [input('/series/Friends/Friends S01E03.mkv')]);
    const e = engine.element(key)!;
    assert.ok(e.tags.includes('video') && e.tags.includes('series'), e.tags.join());
    assert.equal(e.tags.includes('movie'), false);
    assert.deepEqual([e.infos.series, e.infos.season, e.infos.episode], ['Friends', 1, 3]);
    assert.deepEqual(engine.query(['video', 'series']), [key]);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('les infos en ligne passent avant celles des tags automatiques, quel que soit l’ordre ; la main avant tout', () => {
    const p = '/films/Amelie (2001).mkv';
    const key = localFileKey(p, 'linux');
    // Fiche TMDB factice : titre en ligne, sans année.
    const store = { forElement: (k: string) => (k === key ? new Map([['tmdb', { infos: { title: 'Le Fabuleux Destin d’Amélie Poulain' } }]]) : undefined) };
    const online = metadataContributors(store, ['tmdb']);
    const automatic = bundledTaggers();
    const { dir, catalog, engine } = engineWith([...online, ...automatic]);
    catalog.setSource({ plugin: 'src-local', instance: '/films' }, [
      { key, name: 'Amelie (2001)', open: { kind: 'file', path: p }, tags: ['local'], infos: { folder: 'films' }, images: {} },
    ]);
    let e = engine.element(key)!;
    assert.equal(e.infos.title, 'Le Fabuleux Destin d’Amélie Poulain');
    // Ce que la fiche ne donne pas vient des tags automatiques.
    assert.equal(e.infos.year, 2001);
    assert.ok(e.tags.includes('movie'));
    engine.setContributors([...automatic, ...online]);
    assert.equal(engine.element(key)!.infos.title, 'Le Fabuleux Destin d’Amélie Poulain');
    engine.setInfos(key, { title: 'Amélie' });
    e = engine.element(key)!;
    assert.equal(e.infos.title, 'Amélie');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('tag automatique qui lit les fichiers (P6-01)', () => {
  const MUSIC: ElementSourceRef = { plugin: 'src-local', instance: '/musique' };
  const song = (p: string): ElementInput => ({ ...input(p), infos: { folder: 'Daft Punk - Discovery' } });

  function setupReading(saveImage?: (pluginId: string, image: { id: string; data?: Uint8Array }) => Promise<string | null>) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-reading-'));
    const catalog = createCatalog({ dir: path.join(dir, 'sources'), debounceMs: 0, onIgnored: () => {} });
    catalog.load();
    const overrides = createOverrides({ file: path.join(dir, 'overrides.json') });
    overrides.load();
    const registry = createRegistry(translatorFor('fr').t);
    let engine: TagEngine | null = null;
    const sizes: number[] = [];
    const bridge = createPluginTaggers({ refresh: (keys) => engine?.refresh(keys), onError: () => {}, saveImage });
    engine = createTagEngine({ catalog, overrides, registry, rules: () => fileTagRules(undefined) });
    const infos = { artist: { type: 'text' as const }, album: { type: 'text' as const } };
    // D'après le nom (activé d'abord) : album du dossier ; d'après le fichier : ce que dit le tag, et la pochette.
    bridge.add({
      pluginId: 'org.exemple.noms',
      id: 'noms',
      tags: [],
      infos,
      computeBatch: async (els) => els.map(() => ({ infos: { artist: 'Dossier', album: 'Dossier' } })),
    });
    bridge.add({
      pluginId: 'org.exemple.fichiers',
      id: 'fichiers',
      tags: [],
      infos,
      readsFiles: true,
      computeBatch: async (els) => {
        sizes.push(els.length);
        return els.map((e) => {
          const n = Number(/(\d+)/.exec(e.name)?.[1] ?? 0);
          if (n % 5 === 0) return null; // sans tags : les infos devinées des noms restent
          const poster = n === 3 ? { id: 'c1', data: Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]) } : { id: 'c1' };
          return { infos: { album: 'Discovery' }, images: { poster } };
        });
      },
    });
    engine.setContributors(bridge.contributors());
    return { dir, catalog, engine, sizes };
  }

  it('passe avant les tags automatiques qui ne regardent que les noms, par petits lots ; un fichier sans tags garde les noms', async () => {
    const t = setupReading();
    t.catalog.setSource(
      MUSIC,
      Array.from({ length: 40 }, (_, i) => song(`/musique/${i + 1} - Titre.mp3`)),
    );
    for (let i = 0; i < 10; i++) await settle();
    assert.ok(t.sizes.length >= 3 && t.sizes.every((n) => n <= 16), t.sizes.join());
    const tagged = t.engine.element(localFileKey('/musique/1 - Titre.mp3', 'linux'))!;
    assert.equal(tagged.infos.album, 'Discovery', 'le tag du fichier l’emporte');
    assert.equal(tagged.infos.artist, 'Dossier', 'ce que le fichier ne dit pas vient des noms');
    assert.equal(t.engine.element(localFileKey('/musique/5 - Titre.mp3', 'linux'))!.infos.album, 'Dossier');
    fs.rmSync(t.dir, { recursive: true, force: true });
  });

  it('pochette : celles qui ont leurs octets sont rangées d’abord, puis celles désignées par leur identifiant ; refusée, le reste demeure', async () => {
    const stored = new Map<string, string>();
    const asked: string[] = [];
    const t = setupReading(async (pluginId, image) => {
      asked.push(`${image.id}:${image.data ? 'octets' : 'id'}`);
      if (image.data) stored.set(image.id, `/donnees/meta/img/tags/${pluginId}-${image.id}.jpg`);
      return stored.get(image.id) ?? null;
    });
    t.catalog.setSource(MUSIC, [song('/musique/1 - A.mp3'), song('/musique/3 - B.mp3'), song('/musique/4 - C.mp3')]);
    for (let i = 0; i < 5; i++) await settle();
    assert.deepEqual(asked, ['c1:octets', 'c1:id', 'c1:id']);
    for (const n of ['1 - A', '3 - B', '4 - C'])
      assert.equal(t.engine.element(localFileKey(`/musique/${n}.mp3`, 'linux'))!.images.poster, '/donnees/meta/img/tags/org.exemple.fichiers-c1.jpg', n);
    fs.rmSync(t.dir, { recursive: true, force: true });
  });

  it('sans rangement des images (tag automatique qui ne lit pas les fichiers) : aucune pochette', async () => {
    const t = setupReading();
    t.catalog.setSource(MUSIC, [song('/musique/3 - B.mp3')]);
    for (let i = 0; i < 5; i++) await settle();
    const e = t.engine.element(localFileKey('/musique/3 - B.mp3', 'linux'))!;
    assert.equal(e.images.poster, undefined);
    assert.equal(e.infos.album, 'Discovery');
    fs.rmSync(t.dir, { recursive: true, force: true });
  });
});
