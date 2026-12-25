// Fin de lecture pour les plugins (P7-07) : seulement les champs prévus, bornés ; seulement pour un plugin qui déclare
// la permission `playback` et que l'utilisateur a accepté (refusé par défaut, accord retiré aussitôt suivi d'effet).
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MessageChannel } from 'node:worker_threads';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PlaybackEnded } from '@mire/plugin-sdk';
import type { Element } from '@mire/shared';
import { createRegistry } from '../../src/main/catalog/tags/registry.ts';
import { pluginsHandlers } from '../../src/main/ipc/handlers/plugins.ts';
import { usageHandlers } from '../../src/main/ipc/handlers/usage.ts';
import type { MainContext } from '../../src/main/ipc/context.ts';
import { BRIDGE_LIMITS } from '../../src/main/plugins/bridges.ts';
import { fileBase, startInProcess } from '../../src/main/plugins/in-process.ts';
import { createJournal } from '../../src/main/plugins/journal.ts';
import { grantedPermissions } from '../../src/main/plugins/permissions.ts';
import { createPlaybackEnds, playbackPayload, PLAYBACK_ENDED } from '../../src/main/plugins/playback.ts';
import { createPluginService } from '../../src/main/plugins/service.ts';
import { createPluginState, normalizeState } from '../../src/main/plugins/state.ts';

const root = mkdtempSync(path.join(os.tmpdir(), 'mire-playback-'));
after(() => rmSync(root, { recursive: true, force: true }));

const element = (more: Partial<Element> = {}): Element => ({
  key: 'local:/films/dune.mkv',
  source: { plugin: 'mire.source.local', instance: 'films' },
  name: 'dune.mkv',
  open: { kind: 'file', path: '/films/dune.mkv' },
  tags: ['video', 'local'],
  infos: {},
  images: {},
  added: 1,
  ...more,
});

describe('fin de lecture : ce qui part', () => {
  it('un épisode : les champs du SDK, et rien d’autre de l’élément', () => {
    const el = element({
      tags: ['video', 'series'],
      infos: {
        title: ' Pilote ',
        series: 'Lost',
        season: 1,
        episode: 0,
        imdbId: 'tt0411008',
        tmdbId: 4607,
        overview: 'Un avion…',
        folder: 'Privé',
        genres: ['Drame'],
        year: 2004,
      },
      images: { poster: '/images/lost.jpg' },
    });
    assert.deepEqual(playbackPayload(el, 2400.4, 2500.6), {
      key: 'local:/films/dune.mkv',
      kind: 'episode',
      title: 'Pilote',
      series: 'Lost',
      season: 1,
      episode: 0,
      ids: { imdb: 'tt0411008', tmdb: '4607' },
      position: 2400,
      duration: 2501,
    });
  });

  it('nature d’après les tags ; sans titre, le nom sans son extension', () => {
    const of = (more: Partial<Element>) => playbackPayload(element(more), 60, 100)!;
    assert.deepEqual(of({}), { key: 'local:/films/dune.mkv', kind: 'video', title: 'dune', position: 60, duration: 100 });
    assert.equal(of({ tags: ['video', 'movie'] }).kind, 'movie');
    assert.equal(of({ tags: ['audio', 'remote'] }).kind, 'audio');
    assert.equal(of({ name: 'Radio Vol. 2' }).title, 'Radio Vol. 2');
  });

  it('direct sans durée ; position jamais au-delà de la fin ; rien si rien n’a été lu', () => {
    const el = element();
    assert.equal(playbackPayload(el, 90, null)!.duration, null);
    assert.equal(playbackPayload(el, 90, Infinity)!.duration, null);
    assert.equal(playbackPayload(el, 101, 100)!.position, 100);
    for (const position of [0, 0.2, -5, NaN, Infinity, '60', undefined, BRIDGE_LIMITS.playbackSeconds + 1])
      assert.equal(playbackPayload(el, position, 100), null);
  });

  it('tailles et types bornés ; un identifiant ou une clé trop longs sont écartés, jamais coupés', () => {
    const long = 'x'.repeat(5000);
    const p = playbackPayload(
      element({ infos: { title: long, series: long, season: 1.5, episode: 1e9, imdbId: long, tmdbId: '', tvdbId: ['1'] } }),
      BRIDGE_LIMITS.playbackSeconds,
      BRIDGE_LIMITS.playbackSeconds + 1,
    )!;
    assert.equal(p.title.length, BRIDGE_LIMITS.playbackText);
    assert.equal(p.series!.length, BRIDGE_LIMITS.playbackText);
    assert.deepEqual(Object.keys(p).sort(), ['duration', 'key', 'kind', 'position', 'series', 'title']);
    assert.equal(p.duration, null);
    assert.equal(playbackPayload(element({ key: `local:/${long}` }), 60, 100), null);
  });

  it('élément retrouvé par son chemin, ou par ce qui l’ouvre ; hors de la bibliothèque, ou sans destinataire : rien', () => {
    const film = element();
    const radio = element({ key: 'plugin:mire.radios|fip', tags: ['audio'], open: { kind: 'stream', url: 'https://fip.example/live' } });
    const sent: PlaybackEnded[] = [];
    let listens = true;
    let lookups = 0;
    const ended = createPlaybackEnds({
      element: (key) => (lookups++, [film, radio].find((e) => e.key === key) ?? null),
      find: (target) => (target === 'https://fip.example/live' ? radio.key : null),
      listens: (name) => name === PLAYBACK_ENDED && listens,
      emit: (name, payload) => (assert.equal(name, PLAYBACK_ENDED), sent.push(payload)),
      platform: 'linux',
    });
    assert.equal(ended('/films/dune.mkv', 60, 100), true);
    assert.equal(ended('https://fip.example/live', 60, null), true);
    assert.deepEqual(
      sent.map((p) => p.key),
      [film.key, radio.key],
    );
    for (const target of ['/ailleurs/prive.mkv', '', null, 42, `/${'x'.repeat(5000)}`]) assert.equal(ended(target, 60, 100), false);
    listens = false;
    lookups = 0;
    assert.equal(ended('/films/dune.mkv', 60, 100), false);
    assert.equal(lookups, 0);
    assert.equal(sent.length, 2);
  });
});

describe('fin de lecture : qui la reçoit', () => {
  const MAIN = `export default (ctx) => { const vus = []; ctx.events.on('playback.ended', (p) => vus.push(p)); return { id: 'suivi', compute: () => null, vus: () => vus }; };`;

  function write(dir: string, id: string, permissions?: object, more: object = {}) {
    const files: Record<string, string> = {
      'mire-plugin.json': JSON.stringify({
        id,
        version: '1.0.0',
        engines: { mire: '^1.0.0' },
        level: 'code',
        contributes: { taggers: [{ id: 'suivi', main: 'suivi.mjs' }] },
        ...(permissions ? { permissions } : {}),
        ...more,
        i18n: 'i18n/',
      }),
      'suivi.mjs': MAIN,
      't.json': '{}',
      'index.html': '<!doctype html>',
      'i18n/en.json': JSON.stringify({ meta: { code: 'en', name: 'English', app: '1.0.0' }, messages: { plugin: { name: id } } }),
      'i18n/fr.json': JSON.stringify({ meta: { code: 'fr', name: 'Français', app: '1.0.0' }, messages: { plugin: { name: id } } }),
    };
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      writeFileSync(path.join(dir, rel), text);
    }
  }

  const ASKS = 'org.exemple.demande';
  const SILENT = 'org.exemple.muet';
  let n = 0;

  function open(t: { after(fn: () => unknown): void }, installed: string, bundled: string | null = null) {
    const runner = (_p: unknown, endpoint: Parameters<typeof startInProcess>[0], timeout: number) =>
      Promise.resolve(startInProcess(endpoint, timeout, () => new MessageChannel()));
    const state = createPluginState(path.join(installed, 'state.json'));
    const service = createPluginService({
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
      refresh: () => {},
    });
    t.after(() => service.stop());
    const film = element({ infos: { title: 'Dune (secret)' } });
    const ctx = { plugins: service, repos: {}, tags: { element: (key: string) => (key === film.key ? film : null) }, findTarget: () => null };
    const ipc = { ...pluginsHandlers(ctx as unknown as MainContext), ...usageHandlers(ctx as unknown as MainContext) };
    const seen = async (id: string) => (await service.call(id, 'taggers', 'suivi', 'vus')) as PlaybackEnded[];
    const play = () => ipc.usagePlaybackEnded('/films/dune.mkv', 60, 100);
    const consent = (id: string) => service.list().find((p) => p.id === id)?.playback;
    return { service, state, ipc, seen, play, consent };
  }

  function installedDir(): string {
    const installed = path.join(root, `p${++n}`);
    write(path.join(installed, ASKS, '1.0.0'), ASKS, { playback: true });
    write(path.join(installed, SILENT, '1.0.0'), SILENT);
    return installed;
  }

  it('refusé par défaut ; reçu après l’accord ; plus rien une fois l’accord retiré ; jamais sans déclaration', async (t) => {
    const { service, ipc, seen, play, consent } = open(t, installedDir());
    await service.start();
    assert.equal(consent(ASKS), 'ask');
    assert.equal(consent(SILENT), undefined);
    assert.equal(play(), false);
    assert.deepEqual(await seen(ASKS), []);

    assert.equal(ipc.pluginsSetPlayback(ASKS, true)?.playback, 'allowed');
    // Un plugin qui ne l'a pas déclarée ne peut pas être accepté ; une réponse qui n'est pas oui ou non est ignorée.
    assert.equal(ipc.pluginsSetPlayback(SILENT, true), null);
    assert.equal(ipc.pluginsSetPlayback('org.exemple.inconnu', true), null);
    assert.equal(ipc.pluginsSetPlayback(ASKS, 'false' as never), null);
    assert.equal(play(), true);
    assert.deepEqual(await seen(ASKS), [{ key: 'local:/films/dune.mkv', kind: 'video', title: 'Dune (secret)', position: 60, duration: 100 }]);

    assert.equal(ipc.pluginsSetPlayback(ASKS, false)?.playback, 'refused');
    assert.equal(play(), false);
    assert.equal((await seen(ASKS)).length, 1);
    assert.deepEqual(await seen(SILENT), []);
    // Les autres événements de Mire arrivent comme avant.
    assert.equal(service.listens('language'), true);
  });

  it('un état modifié à la main n’accorde rien à un plugin qui n’a rien déclaré', async (t) => {
    const { service, state, seen, play } = open(t, installedDir());
    await service.start();
    state.setPlayback(SILENT, true);
    assert.equal(play(), false);
    assert.deepEqual(await seen(SILENT), []);
  });

  it('réglages : le plugin y figure sans réglage déclaré ; l’accord est gardé quand on le désactive, et au redémarrage', async (t) => {
    const installed = installedDir();
    const a = open(t, installed);
    await a.service.start();
    assert.deepEqual(
      a.service.settingsList().map((p) => [p.id, p.settings.length, p.playback]),
      [[ASKS, 0, false]],
    );
    a.service.setPlayback(ASKS, true);
    assert.equal(a.service.settingsList()[0]!.playback, true);
    await a.service.setEnabled(ASKS, false);
    assert.equal(a.play(), false);
    await a.service.setEnabled(ASKS, true);
    assert.equal(a.play(), true);
    await a.service.stop();
    // Rien de ce qui a été lu ne reste sur le disque : ni l'état, ni les journaux.
    const logs = path.join(installed, 'logs');
    const kept = [path.join(installed, 'state.json'), ...readdirSync(logs).map((f) => path.join(logs, f))].map((f) => readFileSync(f, 'utf8')).join('\n');
    assert.ok(!/dune/i.test(kept));

    const b = open(t, installed);
    await b.service.start();
    assert.equal(b.consent(ASKS), 'allowed');
    assert.equal(b.play(), true);
  });

  it('désinstallé, même en gardant ses données : l’accord est oublié, aussi quand la version livrée revient', async (t) => {
    const installed = installedDir();
    const bundled = path.join(root, `inclus${n}`);
    cpSync(path.join(installed, ASKS, '1.0.0'), path.join(bundled, ASKS), { recursive: true });
    // La version installée passe devant celle livrée avec Mire.
    cpSync(path.join(installed, ASKS, '1.0.0'), path.join(installed, ASKS, '1.1.0'), { recursive: true });
    const manifest = path.join(installed, ASKS, '1.1.0', 'mire-plugin.json');
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace('"version":"1.0.0"', '"version":"1.1.0"'));
    const { service, play, consent } = open(t, installed, bundled);
    await service.start();
    assert.equal(service.list().find((p) => p.id === ASKS)?.origin, 'installed');
    service.setPlayback(ASKS, true);
    assert.equal(play(), true);
    const r = await service.uninstall(ASKS, { keepData: true });
    assert.ok(r?.ok && r.restored);
    assert.equal(consent(ASKS), 'ask');
    assert.equal(play(), false);
  });

  it('un thème avec sa page, sans code à faire tourner, ne la demande pas', async (t) => {
    const installed = installedDir();
    const id = 'org.exemple.theme';
    write(path.join(installed, id, '1.0.0'), id, { playback: true }, { contributes: { themes: [{ id: 'nuit', file: 't.json', entry: 'index.html' }] } });
    const { service, consent } = open(t, installed);
    await service.start();
    assert.equal(service.list().find((p) => p.id === id)?.status, 'active');
    assert.equal(consent(id), undefined);
    assert.equal(service.setPlayback(id, true), null);
  });
});

describe('fin de lecture : permission et état', () => {
  it('permission : niveau « code » ou plus, `true` seulement', () => {
    const of = (level: 'data' | 'code' | 'privileged', playback: unknown) => grantedPermissions({ level, permissions: { playback } as never }).playback;
    assert.deepEqual(
      [of('data', true), of('code', true), of('privileged', true), of('code', 'true'), of('code', undefined)],
      [false, true, true, false, false],
    );
  });

  it('état : la réponse survit à une panne et au retrait d’un dossier ; une valeur mal formée est ignorée', () => {
    const state = createPluginState(path.join(root, 'etat.json'));
    assert.equal(state.playback('a.b'), null);
    state.setPlayback('a.b', false);
    state.addFolder('a.b', '/films');
    state.setFault('a.b', { code: 'crashed', message: 'x', at: 1 });
    state.removeFolder('a.b', '/films');
    assert.equal(state.playback('a.b'), false);
    state.setEnabled('a.b', true);
    assert.equal(state.playback('a.b'), false);
    state.setPlayback('a.b', null);
    assert.deepEqual(state.get('a.b'), { enabled: true });
    assert.deepEqual(normalizeState({ plugins: { a: { enabled: true, playback: 'oui' }, b: { enabled: true, playback: true } } }).plugins, {
      a: { enabled: true },
      b: { enabled: true, playback: true },
    });
  });
});
