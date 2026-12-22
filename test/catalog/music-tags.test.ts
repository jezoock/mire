// Page Musique d'après les tags des fichiers audio (P6-01) : le tag automatique qui lit les fichiers
// (`mire.tags.audio`, ici sur des fichiers fabriqués) passe avant celui qui devine d'après les dossiers
// (`mire.tags.music`) ; un fichier sans tags garde le rangement par dossiers ; une bibliothèque sans tags ne change pas.
import '../i18n/french-default.ts';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Element, ElementSourceRef, PageLevel } from '@mire/shared';
import { createCatalog } from '../../src/main/catalog/index.ts';
import { localFileKey } from '../../src/main/catalog/keys.ts';
import { createOverrides } from '../../src/main/catalog/overrides.ts';
import { createPages } from '../../src/main/catalog/pages/index.ts';
import { createTagEngine, type Contributor } from '../../src/main/catalog/tags/engine.ts';
import { fileTagRules } from '../../src/main/catalog/tags/file-rules.ts';
import { createRegistry } from '../../src/main/catalog/tags/registry.ts';
import type { ElementInput } from '../../src/main/catalog/types.ts';
import { BUILTIN_PAGES } from '../fixtures/builtin-pages.ts';
import { translatorFor } from '../i18n/catalogs-fr.ts';
import { bundledTaggers } from './bundled-taggers.ts';
import * as F from '../../plugins/mire.tags.audio/test/fixtures.mjs';
import { readAudioTags } from '../../plugins/mire.tags.audio/src/tags.mjs';

const LIB: ElementSourceRef = { plugin: 'src-local', instance: '/musique' };

const file = (p: string): ElementInput => ({
  key: localFileKey(p, 'linux'),
  name: path.basename(p, path.extname(p)),
  open: { kind: 'file', path: p },
  tags: ['local'],
  infos: { folder: path.basename(path.dirname(p)) },
  images: {},
});

/** Infos lues dans chaque fichier fabriqué, comme les rendrait `mire.tags.audio` une fois son lot calculé. */
async function audioTagger(files: Record<string, Uint8Array>): Promise<Contributor> {
  const read = new Map<string, Record<string, unknown>>();
  for (const [p, bytes] of Object.entries(files)) {
    const tags = await readAudioTags(F.memorySource(bytes));
    if (tags && Object.keys(tags.infos).length) read.set(localFileKey(p, 'linux'), tags.infos);
  }
  return { id: 'mire.tags.audio/audio', origin: 'tagger', compute: (e: Readonly<Element>) => (read.has(e.key) ? { infos: read.get(e.key) as never } : null) };
}

function setup(first: Contributor[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-music-tags-'));
  const catalog = createCatalog({ dir: path.join(dir, 'sources'), debounceMs: 0, onIgnored: () => {} });
  const overrides = createOverrides({ file: path.join(dir, 'overrides.json') });
  overrides.load();
  const { t } = translatorFor('fr');
  // Ordre du pont des plugins : ceux qui lisent les fichiers d'abord.
  const engine = createTagEngine({
    catalog,
    overrides,
    registry: createRegistry(t),
    rules: () => fileTagRules(undefined),
    contributors: [...first, ...bundledTaggers()],
  });
  const pages = createPages({ builtin: BUILTIN_PAGES, file: path.join(dir, 'pages.json'), engine, catalog, translate: t, onIgnored: () => {} });
  pages.load();
  return { dir, catalog, pages };
}

const groups = (lvl: PageLevel | null) => (lvl?.kind === 'groups' ? lvl.groups.map((g) => [g.value, g.count]) : assert.fail('regroupements attendus'));
const names = (lvl: PageLevel | null) => (lvl?.kind === 'elements' ? lvl.elements.map((e) => e.name) : assert.fail('éléments attendus'));

/** Niveau d'une page sans la date d'ajout des éléments (deux catalogues, deux dates). */
const withoutDates = (lvl: PageLevel | null) => JSON.parse(JSON.stringify(lvl, (k, v) => (k === 'added' ? undefined : v)));

/** Bibliothèque rangée par dossiers « Artiste - Album », sans aucun tag dans les fichiers. */
const UNTAGGED = [
  '/musique/Daft Punk - Discovery/01 - One More Time.mp3',
  '/musique/Daft Punk - Discovery/02 - Aerodynamic.mp3',
  '/musique/Air - Moon Safari/01 - La femme d’argent.mp3',
];

describe('page Musique d’après les tags des fichiers (P6-01)', () => {
  it('bibliothèque sans tags : mêmes regroupements qu’avec les seuls dossiers', async () => {
    const empty = await audioTagger(Object.fromEntries(UNTAGGED.map((p) => [p, F.bytes(new Uint8Array(200))])));
    const before = setup([]);
    const after = setup([empty]);
    for (const t of [before, after]) t.catalog.setSource(LIB, UNTAGGED.map(file));
    for (const p of [[], ['Daft Punk'], ['Daft Punk', 'Discovery'], ['Air', 'Moon Safari']] as string[][])
      assert.deepEqual(withoutDates(after.pages.page('music', p, null)), withoutDates(before.pages.page('music', p, null)), p.join(' / '));
    assert.deepEqual(groups(after.pages.page('music', [], null)), [
      ['Air', 1],
      ['Daft Punk', 2],
    ]);
    for (const t of [before, after]) fs.rmSync(t.dir, { recursive: true, force: true });
  });

  it('avec tags : artiste de l’album, album et disque des tags ; une compilation reste entière ; un fichier sans tags garde ses dossiers', async () => {
    const id3 = (title: string, artist: string, album: string, track: string, extra: [string, string][] = []) =>
      F.id3v2(4, [
        F.textFrame('TIT2', title),
        F.textFrame('TPE1', artist),
        F.textFrame('TALB', album),
        F.textFrame('TRCK', track),
        ...extra.map(([id, v]) => F.textFrame(id, v)),
      ]);
    const files = {
      // Dossier mal nommé : les tags l'emportent.
      '/musique/divers/piste1.mp3': id3('Get Lucky', 'Daft Punk', 'Random Access Memories', '8'),
      // Compilation : artistes différents, même artiste de l'album, deux disques.
      '/musique/Hits 2001/CD2/01.flac': F.flac({
        comments: [
          ['TITLE', 'B1'],
          ['ARTIST', 'Kylie'],
          ['ALBUMARTIST', 'Various Artists'],
          ['ALBUM', 'Hits 2001'],
          ['TRACKNUMBER', '1'],
          ['DISCNUMBER', '2'],
        ],
      }),
      '/musique/Hits 2001/CD1/02.mp3': id3('A2', 'Shakira', 'Hits 2001', '2', [
        ['TPE2', 'Various Artists'],
        ['TPOS', '1/2'],
      ]),
      '/musique/Hits 2001/CD1/01.m4a': F.m4a(
        [
          F.textItem('©nam', 'A1'),
          F.textItem('©ART', 'Moby'),
          F.textItem('aART', 'Various Artists'),
          F.textItem('©alb', 'Hits 2001'),
          F.atom('trkn', F.dataAtom(0, F.bytes([0, 0, 0, 1, 0, 9, 0, 0]))),
          F.atom('disk', F.dataAtom(0, F.bytes([0, 0, 0, 1, 0, 2]))),
        ],
        { mdatSize: 10 },
      ),
      // Sans tags : rangé d'après son dossier.
      '/musique/Air - Moon Safari/01 - La femme d’argent.mp3': F.bytes(new Uint8Array(200)),
    };
    const t = setup([await audioTagger(files)]);
    t.catalog.setSource(LIB, Object.keys(files).map(file));
    assert.deepEqual(groups(t.pages.page('music', [], null)), [
      ['Air', 1],
      ['Daft Punk', 1],
      ['Various Artists', 3],
    ]);
    assert.deepEqual(groups(t.pages.page('music', ['Daft Punk'], null)), [['Random Access Memories', 1]]);
    assert.deepEqual(groups(t.pages.page('music', ['Various Artists'], null)), [['Hits 2001', 3]]);
    // Disque 1 puis disque 2, chacun par piste (noms des fichiers).
    assert.deepEqual(names(t.pages.page('music', ['Various Artists', 'Hits 2001'], null)), ['01', '02', '01']);
    const air = t.pages.page('music', ['Air', 'Moon Safari'], null);
    assert.deepEqual(names(air), ['01 - La femme d’argent']);
    fs.rmSync(t.dir, { recursive: true, force: true });
  });
});
