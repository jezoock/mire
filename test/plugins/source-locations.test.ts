// Sources de fichiers des plugins (P5-11a) : emplacements de la bibliothèque passés à une source factice, dossiers
// accordés tant qu'ils restent dans la configuration, clés `local:` et images locales vérifiées (chemin écrit puis
// chemin réel), plugin désactivé puis réactivé, emplacement pris au cœur.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ElementSourceRef } from '@mire/shared';
import type { SourceLocation } from '@mire/plugin-sdk';
import { checkElements, createPluginBridges, keepReal, type BridgeService } from '../../src/main/plugins/bridges.ts';
import { localFileKey } from '../../src/main/catalog/keys.ts';
import { isInside } from '../../src/main/lib/paths.ts';
import { libraryLocations } from '../../src/main/library/locations.ts';
import { createLibraryService } from '../../src/main/library/service.ts';
import type { ContributionEntry } from '../../src/main/plugins/registry.ts';

const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'mire-sources-')));
after(() => rmSync(root, { recursive: true, force: true }));

const films = path.join(root, 'Films');
const outside = path.join(root, 'Prive');
mkdirSync(films, { recursive: true });
mkdirSync(outside, { recursive: true });
writeFileSync(path.join(films, 'Alien.mkv'), 'film');
writeFileSync(path.join(films, 'Alien.jpg'), 'affiche');
writeFileSync(path.join(outside, 'secret.mkv'), 'non');
symlinkSync(path.join(outside, 'secret.mkv'), path.join(films, 'lien.mkv'));
symlinkSync(path.join(outside, 'secret.mkv'), path.join(films, 'lien.jpg'));

const P = 'mire.source.test';
const fileOf = (file: string, extra: object = {}) => ({ key: localFileKey(file), name: path.basename(file), open: { kind: 'file', path: file }, ...extra });

describe('checkElements et keepReal : fichiers locaux d’un plugin de code', () => {
  it('garde la clé `local:` du fichier vérifié, préfixe toute autre clé', () => {
    const alien = path.join(films, 'Alien.mkv');
    const raw = [
      fileOf(alien),
      { ...fileOf(alien), key: localFileKey(path.join(films, 'Autre.mkv')) },
      { ...fileOf(path.join(outside, 'secret.mkv')) },
      { key: 'radio', name: 'Radio', open: { kind: 'stream', url: 'https://r.exemple.org/flux' } },
    ];
    const r = checkElements(P, 'code', [films], raw);
    assert.deepEqual(
      r.elements.map((e) => e.key),
      [localFileKey(alien), `plugin:${P}|${localFileKey(path.join(films, 'Autre.mkv'))}`, `plugin:${P}|radio`],
    );
    assert.equal(r.dropped, 1);
  });

  it('dossiers accordés : même règle que `isInside` (racine, voisin au même début de nom, `..`, chemin relatif)', () => {
    const at = (rel: string) => path.join(films, rel);
    const paths = [
      films,
      at('a.mkv'),
      at('sous/b.mkv'),
      `${films}2/c.mkv`,
      at('../Prive/secret.mkv'),
      path.join(outside, 'x.mkv'),
      'relatif.mkv',
      `${films}${path.sep}`,
      // Chemins qui ne sont pas sous leur forme normale (résolus en entier) ou qui y ressemblent (gardés tels quels).
      `${films}//d.mkv`,
      `${films}/./e.mkv`,
      `${films}/sous/../f.mkv`,
      `${films}/..`,
      `${films}/.`,
      `${films}/..g.mkv`,
      `${films}/h..mkv`,
      `${films}/.../i.mkv`,
      `${films}x/../Films/j.mkv`,
    ];
    const kept = (list: string[]) =>
      checkElements(
        P,
        'code',
        [films],
        list.map((f) => fileOf(f)),
      ).elements.map((e) => e.open.kind === 'file' && e.open.path);
    const expected = paths.filter((f) => path.isAbsolute(f) && (path.resolve(f) === path.resolve(films) || isInside(f, [films])));
    assert.deepEqual(kept(paths), expected);
    assert.deepEqual(expected, [
      films,
      at('a.mkv'),
      at('sous/b.mkv'),
      `${films}${path.sep}`,
      `${films}//d.mkv`,
      `${films}/./e.mkv`,
      `${films}/.`,
      `${films}/..g.mkv`,
      `${films}/h..mkv`,
      `${films}/.../i.mkv`,
    ]);
  });

  it('accepte une image locale d’un dossier accordé, pas une autre', () => {
    const raw = [
      fileOf(path.join(films, 'Alien.mkv'), {
        images: { poster: path.join(films, 'Alien.jpg'), background: path.join(outside, 'x.jpg'), logo: 'file:///etc/passwd' },
      }),
    ];
    assert.deepEqual(checkElements(P, 'code', [films], raw).elements[0].images, { poster: path.join(films, 'Alien.jpg') });
    assert.deepEqual(Object.keys(checkElements(P, 'privileged', [], raw).elements[0].images).sort(), ['background', 'poster']);
  });

  it('écarte, sur le chemin réel, un fichier ou une image qui mène hors des dossiers accordés', async () => {
    const written = checkElements(
      P,
      'code',
      [films],
      [
        fileOf(path.join(films, 'Alien.mkv'), { images: { poster: path.join(films, 'lien.jpg') } }),
        fileOf(path.join(films, 'lien.mkv')),
        fileOf(path.join(films, 'disparu.mkv')),
      ],
    );
    assert.equal(written.elements.length, 3);
    const real = await keepReal(written.elements, 'code', [films]);
    assert.deepEqual(
      real.elements.map((e) => [e.name, e.images]),
      [['Alien.mkv', {}]],
    );
    assert.equal(real.dropped, 2);
    assert.equal((await keepReal(written.elements, 'privileged', [])).elements.length, 3);
  });

  it('dossier accordé sans rapport (partage absent) : pas lu, sauf si un fichier mène hors des dossiers qui le contiennent', async () => {
    const other = path.join(root, 'Autre');
    mkdirSync(other, { recursive: true });
    writeFileSync(path.join(other, 'b.mkv'), 'b');
    symlinkSync(path.join(other, 'b.mkv'), path.join(films, 'vers-autre.mkv'));
    const absent = path.join(root, 'Partage absent');
    const asked: string[] = [];
    const realpath = async (p: string) => (asked.push(p), (await import('node:fs/promises')).realpath(p));
    const granted = [films, absent, other];
    const alien = checkElements(P, 'code', granted, [fileOf(path.join(films, 'Alien.mkv'))]).elements;
    assert.equal((await keepReal(alien, 'code', granted, realpath)).elements.length, 1);
    assert.ok(!asked.includes(absent) && !asked.includes(other), asked.join(', '));
    // Un lien vers un autre dossier accordé reste permis : les autres dossiers sont alors lus.
    const linked = checkElements(P, 'code', granted, [fileOf(path.join(films, 'vers-autre.mkv'))]).elements;
    assert.equal((await keepReal(linked, 'code', granted, realpath)).elements.length, 1);
    assert.ok(asked.includes(absent) && asked.includes(other));
    rmSync(path.join(films, 'vers-autre.mkv'));
  });
});

/** Service de plugins factice : une source de dossiers (`mire.source.test`) et ce qu'elle a reçu. */
function fakeService(opts: { trusted?: boolean; folders?: boolean; handles?: (l: SourceLocation) => boolean } = {}) {
  const listeners: Array<(k: string[]) => void> = [];
  let entries: ContributionEntry[] = [{ pluginId: P, kind: 'sources', id: 'dossiers', declaration: {} }];
  const calls: Array<[string, unknown]> = [];
  const service: BridgeService = {
    contributions: (kind) => (kind === 'sources' ? entries : []),
    onContributionsChange: (l) => (listeners.push(l as never), () => {}),
    call: async (_id, _kind, _c, method, args) => {
      const location = args?.[0] as SourceLocation | null;
      calls.push([method, location]);
      if (method === 'handles') return (opts.handles ?? ((l) => !!l.path))(location as SourceLocation);
      if (!location?.path) return [];
      return [fileOf(path.join(location.path, 'Alien.mkv'), { images: { poster: path.join(location.path, 'Alien.jpg') } })];
    },
    levelOf: (id) => (entries.some((e) => e.pluginId === id) ? 'code' : null),
    folders: () => [],
    hosts: () => [],
    sourceRights: () => ({ trusted: opts.trusted ?? true, folders: opts.folders ?? true }),
  };
  const set = (list: ContributionEntry[]) => {
    entries = list;
    for (const l of listeners) l(['sources']);
  };
  return { service, calls, enable: () => set([{ pluginId: P, kind: 'sources', id: 'dossiers', declaration: {} }]), disable: () => set([]) };
}

function fakeCatalog() {
  const sources = new Map<string, unknown[]>();
  const id = (ref: ElementSourceRef) => `${ref.plugin}|${ref.instance}`;
  return {
    sources,
    setSource: (ref: ElementSourceRef, els: Iterable<unknown>) => void sources.set(id(ref), [...els]),
    removeSource: (ref: ElementSourceRef) => void sources.delete(id(ref)),
  };
}

const settle = () => new Promise((r) => setTimeout(r, 20));

describe('sources des plugins : emplacements de la bibliothèque', () => {
  const locations = libraryLocations([
    { id: 'a', kind: 'video', location: films },
    { id: 'b', kind: 'image', location: `${films}/` },
    { id: 'c', kind: 'audio', location: 'https://nas.exemple.org/musique/' },
  ]);
  const key = locations[0].key;

  it('regroupe un même emplacement et ses types, avec la clé de la bibliothèque du cœur', () => {
    assert.equal(locations.length, 2);
    assert.deepEqual(locations[0].location, { location: films, path: films, network: false, kinds: ['video', 'image'] });
    assert.equal(locations[1].location.url, 'https://nas.exemple.org/musique/');
    assert.deepEqual(libraryLocations([{ id: 'r', kind: 'video', location: 'relatif/films' }]), []);
  });

  it('stockage WebDAV (P6-12a) : son genre va à la source, sans rien des identifiants', () => {
    const dav = 'https://cloud.exemple.org/remote.php/dav/files/moi/Films';
    const [l] = libraryLocations([
      { id: 'a', kind: 'video', location: dav, credentials: true },
      { id: 'b', kind: 'image', location: dav, protocol: 'webdav' },
    ]);
    assert.deepEqual(l.location, { location: dav, url: dav, network: false, kinds: ['video', 'image'], protocol: 'webdav' });
    assert.equal(locations[1].location.protocol, undefined);
  });

  it('serveur Jellyfin ou Plex, flux de podcast (P6-09a) : le genre va à la source, sans le jeton', () => {
    const jf = 'http://192.168.1.10:8096';
    const [j, f] = libraryLocations([
      { id: 'a', kind: 'video', location: jf, protocol: 'jellyfin', credentials: true },
      { id: 'b', kind: 'audio', location: jf },
      { id: 'c', kind: 'audio', location: 'https://flux.exemple.org/podcast.xml', protocol: 'podcast' },
    ]);
    assert.deepEqual(j.location, { location: jf, url: jf, network: false, kinds: ['video', 'audio'], protocol: 'jellyfin' });
    assert.equal(f.location.protocol, 'podcast');
  });

  it('un dossier accepté est analysé, accordé au plugin et pris au cœur ; ses clés et affiches locales restent', async () => {
    const { service, calls } = fakeService();
    const catalog = fakeCatalog();
    let claims = 0;
    const b = createPluginBridges({ service, catalog, log: () => {}, onClaimsChange: () => claims++ });
    await b.setLocations(locations);
    assert.deepEqual(
      calls.filter(([m]) => m === 'scan'),
      [['scan', locations[0].location]],
    );
    assert.ok(b.claimed(key));
    assert.equal(b.claimed(locations[1].key), false);
    assert.deepEqual(b.assignedFolders(P), [films]);
    assert.equal(claims, 1);
    const [el] = (catalog.sources.get(`${P}|${key}`) ?? assert.fail([...catalog.sources.keys()].join(' ; '))) as { key: string; images: object }[];
    assert.equal(el.key, localFileKey(path.join(films, 'Alien.mkv')));
    assert.deepEqual(el.images, { poster: path.join(films, 'Alien.jpg') });
  });

  it('analyse : dix minutes, avec un emplacement comme sans (source DLNA)', async () => {
    const { service } = fakeService();
    const timeouts: Array<[unknown, number | undefined]> = [];
    const call = service.call;
    service.call = async (...args) => {
      const [, , , method, params, options] = args;
      if (method === 'scan') timeouts.push([params?.[0], options?.timeout]);
      return call(...args);
    };
    const b = createPluginBridges({ service, catalog: fakeCatalog(), log: () => {} });
    // Aucun emplacement : la source est analysée par `scan(null)`, comme `mire.source.dlna`.
    await b.setLocations([]);
    await b.setLocations([locations[0]]);
    assert.deepEqual(timeouts, [
      [null, 10 * 60000],
      [locations[0].location, 10 * 60000],
    ]);
  });

  it('un emplacement retiré de la configuration : éléments retirés, dossier plus accordé', async () => {
    const { service } = fakeService();
    const catalog = fakeCatalog();
    const b = createPluginBridges({ service, catalog, log: () => {} });
    await b.setLocations(locations);
    await b.setLocations([]);
    assert.equal(catalog.sources.has(`${P}|${key}`), false);
    assert.deepEqual(b.assignedFolders(P), []);
    assert.equal(b.claimed(key), false);
  });

  it('plugin désactivé : ses éléments disparaissent sans erreur, et reviennent à la réactivation', async () => {
    const { service, enable, disable } = fakeService();
    const catalog = fakeCatalog();
    const logs: string[] = [];
    const b = createPluginBridges({ service, catalog, log: (m) => logs.push(m) });
    await b.setLocations(locations);
    disable();
    await settle();
    assert.equal(catalog.sources.size, 0);
    assert.equal(b.claimed(key), false);
    assert.deepEqual(b.assignedFolders(P), []);
    enable();
    await settle();
    assert.equal((catalog.sources.get(`${P}|${key}`) as unknown[]).length, 1);
    assert.deepEqual(logs, []);
  });

  it('plugin tiers, ou sans la permission `folders` : aucun dossier proposé ; analysé sans emplacement', async () => {
    for (const rights of [{ trusted: false }, { folders: false }]) {
      const { service, calls } = fakeService({ ...rights, handles: () => true });
      const catalog = fakeCatalog();
      const b = createPluginBridges({ service, catalog, log: () => {} });
      await b.setLocations(locations);
      assert.ok(!calls.some(([m, l]) => m === 'handles' && (l as SourceLocation).path), JSON.stringify(rights));
      assert.deepEqual(b.assignedFolders(P), []);
      // Sans `folders` mais de confiance : l'adresse lui est proposée et il l'accepte.
      assert.equal(b.claimed(locations[1].key), rights.trusted !== false);
      if (rights.trusted === false) assert.deepEqual([...catalog.sources.keys()], [`${P}|dossiers`]);
    }
  });

  it('la bibliothèque du cœur laisse un emplacement pris par un plugin', async () => {
    const set: string[] = [];
    const removed: string[] = [];
    const library = createLibraryService({
      config: { get: () => ({ library: { sources: [{ id: 'a', kind: 'video', location: films }] }, bookmarks: [] }) as never },
      access: { allowFile: () => {}, isAllowed: () => true },
      catalog: {
        setSource: (ref: ElementSourceRef) => void set.push(ref.plugin),
        removeSource: (ref: ElementSourceRef) => void removed.push(`${ref.plugin}|${ref.instance}`),
        sources: () => [{ plugin: 'src-local', instance: key }],
      } as never,
      claimed: (k) => k === key,
    });
    await library.scan();
    assert.deepEqual(set, []);
    assert.deepEqual(removed, [`src-local|${key}`]);
  });
});
