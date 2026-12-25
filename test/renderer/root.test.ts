// Racine de composition de l'interface (P4-24a2) : logique reprise d'app.js dans src/renderer/root/model.ts, mêmes
// résultats qu'avant (« Reprendre », recherches, migration de l'usage, bibliothèque, sources, récupération d'infos,
// réglage enregistré, liste à lire, télévision, marque-pages).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { MireConfig, RecentEntry } from '@mire/shared/ipc';
import {
  channelsState,
  contextOf,
  isLegacyUsageKey,
  legacyUsageOf,
  readableUrl,
  recentEntry,
  scrapeDoneMessage,
  scrapeJobs,
  selectionOf,
  splitLibrary,
  titleOfPage,
  withQuery,
  withRecent,
  withSetting,
  withSource,
  withoutSource,
} from '../../src/renderer/root/model.ts';

// Traduction et pluriel factices : la clé et ses variables, pour vérifier ce qui est demandé aux catalogues.
const t = (key: string, vars?: Record<string, string | number>) => (vars ? `${key}${JSON.stringify(vars)}` : key);
const plural = (key: string, n: number) => `${key}#${n}`;

const entry = (path: string) => recentEntry({ path, name: path });

describe('« Reprendre » et recherches récentes', () => {
  test('une entrée garde les champs connus, à null quand ils manquent', () => {
    const e = recentEntry({ path: '/f/a.mkv', name: 'a', kind: 'video', size: 12, folder: 'f' });
    assert.deepEqual(e, {
      path: '/f/a.mkv',
      name: 'a',
      kind: 'video',
      ext: null,
      cover: null,
      fanart: null,
      native: null,
      folder: 'f',
      dir: null,
      remote: null,
    });
  });

  test('l’entrée lue passe en tête, une seule fois par chemin, 18 au plus', () => {
    const list = Array.from({ length: 18 }, (_, i) => entry(`/f/${i}`)) as RecentEntry[];
    const next = withRecent(list, entry('/f/5'));
    assert.equal(next.length, 18);
    assert.equal(next[0]!.path, '/f/5');
    assert.equal(next.filter((x) => x.path === '/f/5').length, 1);
    const more = withRecent(list, entry('/f/nouveau'));
    assert.equal(more.length, 18);
    assert.equal(more.at(-1)!.path, '/f/16');
  });

  test('une recherche passe en tête, sans doublon (casse et accents ignorés), 10 au plus', () => {
    const list = ['Amelie', 'alien', ...Array.from({ length: 8 }, (_, i) => `q${i}`)];
    const next = withQuery(list, 'Amélie');
    assert.deepEqual(next.slice(0, 2), ['Amélie', 'alien']);
    assert.equal(next.length, 10);
    assert.equal(withQuery(list, 'neuf').length, 10);
  });
});

describe('données d’usage d’une version précédente (localStorage)', () => {
  const storage = (data: Record<string, string>) => ({ getItem: (k: string) => data[k] ?? null });

  test('clés reconnues : recent, queries, volume, resume:…', () => {
    assert.ok(['recent', 'queries', 'volume', 'resume:/f/a.mkv'].every(isLegacyUsageKey));
    assert.ok(!isLegacyUsageKey('theme'));
  });

  test('rien à migrer sans ces clés', () => {
    assert.equal(legacyUsageOf(storage({ theme: 'x' }), ['theme']), null);
  });

  test('lues telles quelles ; un JSON abîmé donne null', () => {
    const data = { recent: '[{"path":"/f/a"}]', queries: '{abîmé', volume: '0.4', 'resume:/f/a': '12.5' };
    assert.deepEqual(legacyUsageOf(storage(data), Object.keys(data)), {
      recent: [{ path: '/f/a' }],
      queries: null,
      volume: '0.4',
      resume: { '/f/a': '12.5' },
    });
  });
});

describe('bibliothèque et sources', () => {
  test('fichiers rangés par genre, puis par dossier et par nom (chiffres comme des nombres)', () => {
    const items = [
      { kind: 'video', dir: 'B', name: 'x' },
      { kind: 'audio', dir: 'A', name: 'Piste 10' },
      { kind: 'video', dir: 'A', name: 'Épisode 10' },
      { kind: 'audio', dir: 'A', name: 'Piste 2' },
      { kind: 'video', dir: 'A', name: 'Épisode 2' },
      { kind: 'image', dir: 'C', name: 'i' },
      { kind: 'other', dir: 'C', name: 'o' },
    ];
    const { videos, tracks, images } = splitLibrary(items);
    assert.deepEqual(
      videos.map((x) => x.name),
      ['Épisode 2', 'Épisode 10', 'x'],
    );
    assert.deepEqual(
      tracks.map((x) => x.name),
      ['Piste 2', 'Piste 10'],
    );
    assert.equal(images.length, 1);
  });

  const config = () =>
    ({
      library: { sources: [{ id: 's1', kind: 'video', location: '/films' }] },
      gameSources: [{ id: 'g1', location: '/jeux' }],
    }) as unknown as MireConfig;

  test('ajout d’une source : copie modifiée ; déjà présente pour ce genre : null', () => {
    const cfg = config();
    const next = withSource(cfg, 'audio', '/films')!;
    assert.deepEqual(next.library.sources.at(-1), { kind: 'audio', location: '/films' });
    assert.equal(cfg.library.sources.length, 1);
    assert.equal(withSource(cfg, 'video', '/films'), null);
    assert.equal(withSource(cfg, 'game', '/jeux'), null);
    assert.deepEqual(withSource(cfg, 'game', '/autres')!.gameSources.at(-1), { location: '/autres' });
  });

  test('stockage WebDAV (P6-12a) : son genre est gardé avec l’adresse', () => {
    const dav = 'https://cloud.exemple.org/remote.php/dav/files/moi/Films';
    assert.deepEqual(withSource(config(), 'video', dav, 'webdav')!.library.sources.at(-1), { kind: 'video', location: dav, protocol: 'webdav' });
  });

  test('serveur Jellyfin ou Plex, flux de podcast (P6-09a) : son genre est gardé avec l’adresse', () => {
    for (const protocol of ['jellyfin', 'plex', 'podcast'] as const)
      assert.deepEqual(withSource(config(), 'video', 'http://192.168.1.10:8096', protocol)!.library.sources.at(-1), {
        kind: 'video',
        location: 'http://192.168.1.10:8096',
        protocol,
      });
  });

  test('retrait d’une source par son identifiant', () => {
    const cfg = config();
    assert.equal(withoutSource(cfg, 'video', 's1').library.sources.length, 0);
    assert.equal(withoutSource(cfg, 'game', 'g1').gameSources.length, 0);
    assert.equal(cfg.gameSources.length, 1);
  });
});

describe('récupération des infos', () => {
  const data = {
    videos: [{ path: '/f/a.mkv', name: 'a', dir: '/f', size: 1 }],
    tracks: [
      { dir: '/m/A', folder: 'A', path: '/m/A/1.mp3' },
      { dir: '/m/A', folder: 'A', path: '/m/A/2.mp3' },
      { dir: '/m/B', folder: 'B', path: '/m/B/1.mp3' },
    ],
    games: [{ name: 'Zelda', path: '/j/zelda.exe', args: [] }],
    autoGames: [
      { name: 'Zelda (dossier)', path: '/j/zelda.exe' },
      { name: 'Aladdin', path: '/j/aladdin.exe' },
    ],
  };

  test('vidéos, un album par dossier, jeux PC (ajoutés à la main d’abord, sans doublon), par ordre alphabétique', () => {
    assert.deepEqual(scrapeJobs(['videos', 'music', 'games'], data), {
      kinds: ['videos', 'music', 'games'],
      videos: [{ path: '/f/a.mkv', name: 'a', dir: '/f' }],
      albums: [
        { dir: '/m/A', folder: 'A' },
        { dir: '/m/B', folder: 'B' },
      ],
      pcGames: [
        { name: 'Aladdin', path: '/j/aladdin.exe' },
        { name: 'Zelda', path: '/j/zelda.exe' },
      ],
    });
  });

  test('seulement les genres demandés', () => {
    const jobs = scrapeJobs(['music'], data);
    assert.equal(jobs.videos.length, 0);
    assert.equal(jobs.pcGames.length, 0);
    assert.equal(jobs.albums.length, 2);
  });

  test('message de fin : rien à faire, trouvés et introuvables, sources ignorées', () => {
    assert.equal(scrapeDoneMessage({ total: 0 }, t, plural), 'app.scrape.upToDate');
    assert.equal(
      scrapeDoneMessage({ total: 3, found: 2, missing: 1 }, t, plural),
      'app.scrape.done{"found":"app.scrape.found#2","missing":"app.scrape.missing#1"}',
    );
    assert.equal(scrapeDoneMessage({ total: 1, skipped: ['TMDB', 'Libretro'] }, t, plural).endsWith('app.scrape.skipped{"list":"TMDB, Libretro"}'), true);
  });
});

describe('réglage enregistré', () => {
  test('le champ désigné par son chemin prend la valeur ; les niveaux manquants sont créés ; l’original ne change pas', () => {
    const cfg = { tv: { active: 'demo' } } as unknown as MireConfig;
    const next = withSetting(cfg, 'tv.playlist', '/c.m3u') as unknown as { tv: Record<string, string>; a?: { b: { c: number } } };
    assert.deepEqual(next.tv, { active: 'demo', playlist: '/c.m3u' });
    assert.equal((withSetting(cfg, 'a.b.c', 1) as unknown as { a: { b: { c: number } } }).a.b.c, 1);
    assert.equal((cfg as unknown as { tv: Record<string, string> }).tv.playlist, undefined);
  });
});

describe('lecture', () => {
  const pool = [
    { path: '/f/1', dir: '/f' },
    { path: '/g/1', dir: '/g' },
    { path: '/f/2', dir: '/f' },
  ];

  test('un fichier est lu avec ceux de son dossier, à sa place ; seul s’il n’y est pas', () => {
    assert.deepEqual(contextOf({ path: '/f/2', dir: '/f' }, pool), { list: [pool[0], pool[2]], index: 1 });
    const alone = { path: '/h/1', dir: '/f' };
    assert.deepEqual(contextOf(alone, pool), { list: [alone], index: 0 });
  });

  test('la suite du catalogue (P7-06) passe avant le dossier : adresses de Plex et de Jellyfin', () => {
    const plex = { path: 'http://p/library/parts/1/9/a.mkv', dir: 'http://p/library/parts/1/9/', kind: 'video', name: 'un' };
    const next = { path: 'http://j/Videos/2/stream.mkv?static=true', dir: 'http://j/Videos/2/', kind: 'video', name: 'deux' };
    const sequence = [
      { path: plex.path, name: 'un' },
      { path: next.path, name: 'deux' },
      { path: 'http://dlna/3.mkv', name: 'trois' },
    ];
    // L'élément demandé est gardé tel quel ; un fichier que la bibliothèque n'a pas est décrit par la suite.
    assert.deepEqual(contextOf(plex, [plex, next], sequence), {
      list: [plex, next, { path: 'http://dlna/3.mkv', name: 'trois', kind: 'video' }],
      index: 0,
    });
    assert.equal(contextOf(next, [plex, next], sequence).index, 1);
  });

  test('sans suite, ou sans le fichier demandé dans la suite : son dossier', () => {
    const folder = { list: [pool[0], pool[2]], index: 1 };
    const item = { path: '/f/2', dir: '/f' };
    assert.deepEqual(contextOf(item, pool, null), folder);
    assert.deepEqual(contextOf(item, pool, [{ path: '/f/2', name: '2' }]), folder);
    assert.deepEqual(
      contextOf(item, pool, [
        { path: '/x', name: 'x' },
        { path: '/y', name: 'y' },
      ]),
      folder,
    );
    assert.deepEqual(contextOf(item, pool, { error: 'échec' } as never), folder);
  });

  test('une sélection garde le genre du premier fichier ; un seul fichier : lu dans son contexte', () => {
    const items = [
      { kind: 'audio', path: 'a' },
      { kind: 'video', path: 'v' },
      { kind: 'audio', path: 'b' },
    ];
    assert.deepEqual(selectionOf(items), { list: [items[0], items[2]], context: false });
    assert.deepEqual(selectionOf([items[1]!]), { list: [items[1]], context: true });
  });
});

describe('télévision et marque-pages', () => {
  test('liste des chaînes, portail web ou erreur', () => {
    assert.deepEqual(channelsState({ ok: true, channels: [{ key: 'c1' }] }, '?'), { channels: [{ key: 'c1' }], tvWeb: null, tvError: null });
    assert.deepEqual(channelsState({ ok: true, web: [{ id: 'sfr' }] }, '?'), { channels: null, tvWeb: [{ id: 'sfr' }], tvError: null });
    assert.deepEqual(channelsState({ ok: false, error: 'Box injoignable.' }, '?'), { channels: null, tvWeb: null, tvError: 'Box injoignable.' });
    assert.deepEqual(channelsState(null, 'Erreur inconnue.'), { channels: null, tvWeb: null, tvError: 'Erreur inconnue.' });
  });

  test('titre proposé : sans le nom du site ; adresse lisible, telle quelle si elle ne se décode pas', () => {
    assert.equal(titleOfPage('Le Film - Site de streaming'), 'Le Film');
    assert.equal(titleOfPage('Série | Épisode 3'), 'Série');
    assert.equal(titleOfPage(undefined), '');
    assert.equal(readableUrl('https://x.test/f%C3%A9e'), 'https://x.test/fée');
    assert.equal(readableUrl('https://x.test/%E0%A4%A'), 'https://x.test/%E0%A4%A');
  });
});
