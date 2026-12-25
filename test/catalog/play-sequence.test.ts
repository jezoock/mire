// Suite de lecture d'après les infos (P7-06) : saison d'une série, album d'un artiste, niveau de page pour un fichier
// d'un serveur ; adresses de Plex (`/library/parts/<n>/`) et de Jellyfin (`/Videos/<id>/`), un dossier par fichier.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Element, InfoValue } from '@mire/shared';
import { createPlaySequence } from '../../src/main/catalog/play-sequence.ts';
import { localFileKey, remoteFileKey } from '../../src/main/catalog/keys.ts';

const plex = (n: number) => `http://plex.local:32400/library/parts/${n}/1700000000/file.mkv`;
const jellyfin = (id: string, ext = 'mkv') => `http://jellyfin.local:8096/Videos/${id}/stream.${ext}?static=true`;

interface Given {
  path: string;
  name?: string;
  tags?: string[];
  infos?: Record<string, InfoValue>;
  key?: string;
  open?: Element['open'];
}

function catalogOf(given: Given[]) {
  const elements = new Map<string, Element>();
  for (const g of given) {
    const key = g.key ?? (/^https?:/.test(g.path) ? remoteFileKey(g.path) : localFileKey(g.path, 'linux'));
    elements.set(key, {
      key,
      source: { plugin: 'p', instance: 'i' },
      name: g.name ?? g.path,
      open: g.open ?? { kind: 'file', path: g.path },
      tags: g.tags ?? ['video'],
      infos: g.infos ?? {},
      images: {},
      added: 0,
    });
  }
  const sequence = createPlaySequence(
    {
      keys: () => [...elements.keys()],
      get: (key) => elements.get(key),
      peek: (key) => elements.get(key),
      withInfo: (id, value) => [...elements.values()].filter((e) => e.infos[id] === value).map((e) => e.key),
    },
    'linux',
  );
  const paths = (file: string, level?: string[]) => sequence(file, level)?.map((x) => x.path) ?? null;
  return { sequence, paths };
}

const episode = (path: string, season: number, ep: number, series = 'Friends'): Given => ({
  path,
  name: `Titre ${season}x${ep}`,
  infos: { series, season, episode: ep },
});

const audio = (path: string, infos: Record<string, InfoValue>, name?: string): Given => ({ path, name, tags: ['audio'], infos });

describe('suite de lecture : séries', () => {
  test('Plex : les épisodes de la même saison, dans l’ordre des épisodes', () => {
    const { sequence } = catalogOf([
      episode(plex(30), 1, 10),
      episode(plex(10), 1, 2),
      episode(plex(20), 1, 1),
      episode(plex(40), 2, 1),
      episode(plex(50), 1, 3, 'Dexter'),
    ]);
    assert.deepEqual(sequence(plex(10)), [
      { path: plex(20), name: 'Titre 1x1' },
      { path: plex(10), name: 'Titre 1x2' },
      { path: plex(30), name: 'Titre 1x10' },
    ]);
  });

  test('Jellyfin : la même chose avec les adresses /Videos/<id>/', () => {
    const { paths } = catalogOf([episode(jellyfin('b'), 3, 2), episode(jellyfin('a'), 3, 1)]);
    assert.deepEqual(paths(jellyfin('a')), [jellyfin('a'), jellyfin('b')]);
  });

  test('la saison 0 (épisodes spéciaux) et un épisode sans saison restent à part', () => {
    const { paths } = catalogOf([
      episode(plex(1), 0, 1),
      episode(plex(2), 0, 2),
      episode(plex(3), 1, 1),
      { path: plex(4), infos: { series: 'Friends', episode: 1 } },
      { path: plex(5), infos: { series: 'Friends', episode: 2 } },
    ]);
    assert.deepEqual(paths(plex(1)), [plex(1), plex(2)]);
    assert.deepEqual(paths(plex(5)), [plex(4), plex(5)]);
    assert.equal(paths(plex(3)), null);
  });

  test('un épisode rangé à deux endroits n’est lu qu’une fois, de préférence dans le dossier du fichier ouvert', () => {
    const { paths } = catalogOf([
      episode('/hd/S01E01.mkv', 1, 1),
      episode('/hd/S01E02.mkv', 1, 2),
      episode('/sd/S01E01.mkv', 1, 1),
      episode('/sd/S01E02.mkv', 1, 2),
      episode('/sd/S01E03.mkv', 1, 3),
    ]);
    assert.deepEqual(paths('/sd/S01E01.mkv'), ['/sd/S01E01.mkv', '/sd/S01E02.mkv', '/sd/S01E03.mkv']);
    assert.deepEqual(paths('/hd/S01E02.mkv'), ['/hd/S01E01.mkv', '/hd/S01E02.mkv', '/sd/S01E03.mkv']);
  });

  test('un épisode en deux fichiers du même dossier : les deux sont lus', () => {
    const { paths } = catalogOf([episode('/s/a-cd2.mkv', 1, 1), episode('/s/a-cd1.mkv', 1, 1), episode('/s/b.mkv', 1, 2)]);
    assert.deepEqual(paths('/s/a-cd1.mkv'), ['/s/a-cd1.mkv', '/s/a-cd2.mkv', '/s/b.mkv']);
  });
});

describe('suite de lecture : albums', () => {
  const track = (n: number) => `http://plex.local:32400/library/parts/${n}/1700000000/file.flac`;
  const song = (n: number, num: number, more: Record<string, InfoValue> = {}): Given =>
    audio(track(n), { artist: 'Daft Punk', album: 'Discovery', track: num, ...more }, `Morceau ${n}`);

  test('les morceaux du même artiste et du même album, par piste', () => {
    const { paths } = catalogOf([song(1, 3), song(2, 1), song(3, 2), song(4, 1, { artist: 'Autre' }), song(5, 4, { album: 'Homework' })]);
    assert.deepEqual(paths(track(1)), [track(2), track(3), track(1)]);
  });

  test('par disque puis piste quand la source donne le disque', () => {
    const { paths } = catalogOf([song(1, 1, { disc: 2 }), song(2, 2, { disc: 1 }), song(3, 1, { disc: 1 })]);
    assert.deepEqual(paths(track(1)), [track(3), track(2), track(1)]);
  });

  test('sans info de disque, les dossiers CD1 et CD2 d’un fichier local ne se mélangent pas', () => {
    const at = (cd: number, n: number) => audio(`/m/Album/CD${cd}/0${n}.mp3`, { artist: 'A', album: 'Album', track: n }, `Piste ${cd}-${n}`);
    const { paths } = catalogOf([at(1, 1), at(1, 2), at(2, 1), at(2, 2)]);
    assert.deepEqual(paths('/m/Album/CD1/01.mp3'), ['/m/Album/CD1/01.mp3', '/m/Album/CD1/02.mp3', '/m/Album/CD2/01.mp3', '/m/Album/CD2/02.mp3']);
  });

  test('une compilation d’un même dossier sans artiste d’album reste entière', () => {
    const { paths } = catalogOf([
      audio('/m/Compil/1.mp3', { artist: 'A', album: 'Compil', track: 1 }),
      audio('/m/Compil/2.mp3', { artist: 'B', album: 'Compil', track: 2 }),
      audio('/m/Autre/1.mp3', { artist: 'C', album: 'Compil', track: 3 }),
    ]);
    assert.deepEqual(paths('/m/Compil/2.mp3'), ['/m/Compil/1.mp3', '/m/Compil/2.mp3']);
  });

  test('deux copies d’un album : une seule est lue', () => {
    const at = (dir: string, n: number, ext: string) => audio(`/m/${dir}/${n}.${ext}`, { artist: 'A', album: 'X', track: n }, `Titre ${n}`);
    const { paths } = catalogOf([at('flac', 1, 'flac'), at('flac', 2, 'flac'), at('mp3', 1, 'mp3'), at('mp3', 2, 'mp3')]);
    assert.deepEqual(paths('/m/mp3/2.mp3'), ['/m/mp3/1.mp3', '/m/mp3/2.mp3']);
  });
});

describe('suite de lecture : niveau de page et repli', () => {
  const film = (n: number): Given => ({ path: plex(n), name: `Film ${n}` });
  const keys = (...n: number[]) => n.map((i) => remoteFileKey(plex(i)));

  test('un fichier d’un serveur sans série ni album suit le niveau de page, dans son ordre', () => {
    const { paths } = catalogOf([film(1), film(2), film(3), audio('http://s/a.mp3', {})]);
    assert.deepEqual(paths(plex(1), [...keys(3, 1, 2), remoteFileKey('http://s/a.mp3'), 'web:arte']), [plex(3), plex(1), plex(2)]);
    assert.equal(paths(plex(1)), null);
    assert.equal(paths(plex(1), keys(2, 3)), null);
  });

  test('les infos passent avant le niveau de page', () => {
    const { paths } = catalogOf([episode(plex(1), 1, 1), episode(plex(2), 1, 2), film(3)]);
    assert.deepEqual(paths(plex(1), keys(3, 1, 2)), [plex(1), plex(2)]);
  });

  test('un fichier local sans série ni album garde son dossier, même ouvert depuis une page', () => {
    const { paths } = catalogOf([{ path: '/f/a.mkv' }, { path: '/f/b.mkv' }]);
    assert.equal(paths('/f/a.mkv', [localFileKey('/f/a.mkv', 'linux'), localFileKey('/f/b.mkv', 'linux')]), null);
  });

  test('une clé propre au plugin : l’élément est retrouvé par son adresse', () => {
    const { paths } = catalogOf([
      { ...episode(plex(1), 1, 1), key: 'remote:plugin:p|1' },
      { ...episode(plex(2), 1, 2), key: 'remote:plugin:p|2' },
    ]);
    assert.deepEqual(paths(plex(2)), [plex(1), plex(2)]);
  });

  test('flux, fichier inconnu et demande mal formée : rien', () => {
    const stream: Given = { ...episode(plex(1), 1, 1), open: { kind: 'stream', url: plex(1) } };
    const { sequence } = catalogOf([stream, episode(plex(2), 1, 2)]);
    assert.equal(sequence(plex(1)), null);
    assert.equal(sequence('/ailleurs.mkv'), null);
    assert.equal(sequence(undefined), null);
    assert.equal(sequence(plex(2), 'pas une liste'), null);
  });
});
