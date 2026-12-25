// Tags automatiques qui lisent des fichiers (P6-02) : le plugin inclus `mire.tags.exif`, chargé par le service des
// plugins (runtime dans ce processus, relié par des ports), lit la date et l'appareil d'une photo fabriquée par le
// test. Le cœur lui prête le fichier de chaque image du lot, le temps du lot seulement, et le recalcule quand son
// réglage de position change. Le même plugin installé hors du dépôt officiel ne reçoit aucun fichier.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MessageChannel } from 'node:worker_threads';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Element } from '@mire/shared';
import { createContextHandler } from '../../src/main/plugins/context.ts';
import { fileBase, startInProcess } from '../../src/main/plugins/in-process.ts';
import { createJournal } from '../../src/main/plugins/journal.ts';
import { createPluginService } from '../../src/main/plugins/service.ts';
import { createPluginSettings } from '../../src/main/plugins/settings.ts';
import { createPluginState } from '../../src/main/plugins/state.ts';
import { createPluginStorage } from '../../src/main/plugins/plugin-storage.ts';
import { createRegistry } from '../../src/main/catalog/tags/registry.ts';
import { createAccessPolicy } from '../../src/main/security/access-policy.ts';
import { NO_LINKS } from '../security/links.ts';
import { ascii, jpeg, rational, tiff } from '../../plugins/mire.tags.exif/test/build.mjs';

const ID = 'mire.tags.exif';
const OTHER = 'org.exemple.exif';
const root = mkdtempSync(path.join(os.tmpdir(), 'mire-tagger-reads-'));
after(() => rmSync(root, { recursive: true, force: true }));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Photo fictive : position au large, aucune personne réelle.
const photos = path.join(root, 'photos');
mkdirSync(photos, { recursive: true });
const photo = path.join(photos, 'IMG_0001.jpg');
writeFileSync(
  photo,
  jpeg(
    tiff({
      ifd0: [ascii(0x010f, 'Canon'), ascii(0x0110, 'Canon EOS R6')],
      exif: [ascii(0x9003, '2022:05:06 07:08:09')],
      gps: [
        ascii(0x0001, 'N'),
        rational(0x0002, [
          [5, 1],
          [0, 1],
          [0, 1],
        ]),
        ascii(0x0003, 'W'),
        rational(0x0004, [
          [30, 1],
          [0, 1],
          [0, 1],
        ]),
      ],
    }),
  ),
);

const el = (p: string, tags = ['image', 'local']) =>
  ({
    key: `local:${p}`,
    source: { plugin: 'mire.source.local', instance: photos },
    name: 'IMG_0001',
    open: { kind: 'file', path: p },
    tags,
    infos: {},
    images: {},
    added: 0,
  }) as unknown as Element;

/** Service avec `mire.tags.exif` inclus (copié du dépôt) ou installé (hors dépôt officiel). */
function setup(origin: 'bundled' | 'installed', { folders = [photos], name = origin as string }: { folders?: string[] | null; name?: string } = {}) {
  const access = createAccessPolicy({ roots: () => [] });
  const base = path.join(root, name);
  const installed = path.join(base, 'plugins');
  const bundled = path.join(base, 'bundled');
  // Hors du dépôt officiel, le préfixe `mire.` est réservé : même code sous un autre identifiant.
  const id = origin === 'bundled' ? ID : OTHER;
  const target = origin === 'bundled' ? path.join(bundled, id) : path.join(installed, id, '1.0.0');
  mkdirSync(bundled, { recursive: true });
  cpSync(path.join(import.meta.dirname, '..', '..', 'plugins', ID), target, { recursive: true });
  const manifest = path.join(target, 'mire-plugin.json');
  writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, 'utf8')), id }));
  let section: Record<string, Record<string, unknown>> = {};
  const settings = createPluginSettings({
    read: () => section as never,
    write: (id, values) => void (section = { ...section, [id]: values }),
    box: { available: () => false, encrypt: (x) => x, decrypt: (x) => x },
  });
  const refreshed: string[] = [];
  /** Fichiers prêtés vus par le contexte pendant les lots. */
  const lent = new Set<string>();
  const state = createPluginState(path.join(installed, 'state.json'));
  // Les dossiers d'un plugin : ici, seulement les fichiers prêtés par le service (comme `src/main/index.ts`).
  let service!: ReturnType<typeof createPluginService>;
  const context = createContextHandler({
    pickFolder: async () => null,
    folders: {
      list: (id) => {
        const files = service.lentFiles(id);
        files.forEach((f) => lent.add(f));
        return files;
      },
      add: () => {},
    },
    storage: (id) => createPluginStorage(path.join(base, 'data', id)),
  });
  const runner = (_p: unknown, endpoint: Parameters<typeof startInProcess>[0], timeout: number) =>
    Promise.resolve(startInProcess(endpoint, timeout, () => new MessageChannel()));
  service = createPluginService({
    roots: { bundled, installed },
    appVersion: '1.0.0',
    languages: ['fr', 'en'],
    state,
    journal: createJournal({ dir: path.join(installed, 'logs') }),
    tagRegistry: createRegistry((k) => k),
    setTexts: () => {},
    translate: (k) => k,
    locale: () => 'fr',
    runners: () => ({ isolated: runner, inProcess: runner, base: (p) => fileBase(p.dir), shutdown: () => {} }),
    onTaggersChange: () => {},
    refresh: (keys) => refreshed.push(...keys),
    settings,
    context,
    // Comme `src/main/index.ts`, avec les dossiers du test pour bibliothèque.
    ...(folders ? { lendable: async (f: string) => (await access.realInside(f, folders)).ok } : {}),
  });
  return { service, refreshed, lent };
}

/** Résultat du tag automatique pour un élément, une fois son lot calculé. */
async function computed(service: ReturnType<typeof createPluginService>, e: Element) {
  const [c] = service.taggerContributors();
  c.compute(e);
  for (let i = 0; i < 100; i++) {
    await wait(10);
    const r = c.compute(e);
    if (r) return r;
  }
  return c.compute(e);
}

describe('tags automatiques qui lisent des fichiers (P6-02)', () => {
  const opened: { stop(): Promise<void> }[] = [];
  after(() => Promise.all(opened.map((s) => s.stop())));

  it('plugin inclus : lit la photo du lot, prêtée le temps du lot seulement ; position après le réglage', async () => {
    const { service, refreshed } = setup('bundled');
    opened.push(service);
    await service.start();
    assert.equal(service.list().find((p) => p.id === ID)?.status, 'active');
    const r = await computed(service, el(photo));
    assert.deepEqual(r, { tags: ['photo'], infos: { taken: '2022-05-06T07:08:09', year: 2022, month: '2022-05', camera: 'Canon EOS R6' } });
    assert.deepEqual(service.lentFiles(ID), [], 'plus rien de prêté une fois le lot rendu');
    // Réglage changé : l'élément est recalculé, avec la position cette fois.
    refreshed.length = 0;
    service.setSetting(ID, 'readPosition', true);
    assert.deepEqual(refreshed, [`local:${photo}`]);
    const [c] = service.taggerContributors();
    c.compute(el(photo));
    for (let i = 0; i < 100 && c.compute(el(photo))?.infos?.latitude === undefined; i++) await wait(10);
    assert.deepEqual(c.compute(el(photo))?.infos, {
      taken: '2022-05-06T07:08:09',
      year: 2022,
      month: '2022-05',
      camera: 'Canon EOS R6',
      latitude: 5,
      longitude: -30,
    });
    // Et de nouveau sans.
    service.setSetting(ID, 'readPosition', false);
    c.compute(el(photo));
    for (let i = 0; i < 100 && c.compute(el(photo))?.infos?.latitude !== undefined; i++) await wait(10);
    assert.equal(c.compute(el(photo))?.infos?.latitude, undefined);
  });

  it('une vidéo du même dossier n’est ni prêtée ni lue ; un fichier absent ne désactive pas le plugin', async () => {
    const { service } = setup('bundled');
    opened.push(service);
    await service.start();
    const [c] = service.taggerContributors();
    c.compute(el(path.join(photos, 'clip.mp4'), ['video', 'local']));
    c.compute(el(path.join(photos, 'absente.jpg')));
    await wait(100);
    assert.equal(c.compute(el(path.join(photos, 'absente.jpg'))), null);
    assert.equal(service.list().find((p) => p.id === ID)?.status, 'active');
  });

  it('photo qui est un lien : prêtée si sa cible est dans la bibliothèque, jamais si elle est ailleurs (P7-02)', { skip: NO_LINKS }, async () => {
    const outside = path.join(root, 'ailleurs');
    mkdirSync(outside);
    writeFileSync(path.join(outside, 'privee.jpg'), readFileSync(photo));
    const [alias, leak, viaFolder] = ['alias.jpg', 'fuite.jpg', path.join('dossier', 'privee.jpg')].map((f) => path.join(photos, f));
    symlinkSync(photo, alias, 'file');
    symlinkSync(path.join(outside, 'privee.jpg'), leak, 'file');
    symlinkSync(outside, path.join(photos, 'dossier'), 'dir');
    const linked = path.join(root, 'lien-photos');
    symlinkSync(photos, linked, 'dir');

    const { service, lent } = setup('bundled', { name: 'liens', folders: [photos, linked] });
    opened.push(service);
    await service.start();
    const [c] = service.taggerContributors();
    // Un même lot : les fichiers refusés n'empêchent pas les autres d'être lus.
    const inside = [photo, alias, path.join(linked, 'IMG_0001.jpg')];
    for (const f of [leak, viaFolder, ...inside]) c.compute(el(f));
    for (let i = 0; i < 100 && !inside.every((f) => c.compute(el(f))); i++) await wait(10);
    for (const f of inside) assert.equal(c.compute(el(f))?.infos?.camera, 'Canon EOS R6', f);
    for (const f of [leak, viaFolder]) assert.equal(c.compute(el(f)), null, f);
    assert.deepEqual([...lent].sort(), [...inside].sort());
    assert.equal(service.list().find((p) => p.id === ID)?.status, 'active');
  });

  it('photo hors de la bibliothèque, ou service sans vérification : rien n’est prêté', async () => {
    for (const [name, folders] of [
      ['hors', [path.join(root, 'autre')]],
      ['sans', null],
    ] as const) {
      const { service, lent } = setup('bundled', { name, folders: folders && [...folders] });
      opened.push(service);
      await service.start();
      const [c] = service.taggerContributors();
      c.compute(el(photo));
      await wait(150);
      assert.equal(c.compute(el(photo)), null);
      assert.deepEqual([...lent], []);
      assert.equal(service.list().find((p) => p.id === ID)?.status, 'active');
    }
  });

  it('installé hors du dépôt officiel : aucun fichier prêté, rien de lu', async () => {
    const { service } = setup('installed');
    opened.push(service);
    await service.start();
    assert.equal(service.list().find((p) => p.id === OTHER)?.status, 'active');
    const r = await computed(service, el(photo));
    assert.equal(r, null);
    assert.equal(service.list().find((p) => p.id === OTHER)?.status, 'active');
  });
});
