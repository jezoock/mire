// Services de télévision des packs de box (P5-06) : lecture des packs `tvService` par le cœur (données vérifiées,
// invalides ignorées), synchronisation avec les services de la configuration (ajout, reprise, adresse de
// l'utilisateur gardée, pack désactivé, premier service choisi).
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Config, TvService } from '@mire/shared';
import type { ContributionEntry } from '../../src/main/plugins/registry.ts';
import { readTvServicePack, syncTvServices, tvServicesOf, withTvServices, type TvPackService } from '../../src/main/plugins/tv-services.ts';
import { createJournal } from '../../src/main/plugins/journal.ts';
import { createPluginService } from '../../src/main/plugins/service.ts';
import { createPluginState } from '../../src/main/plugins/state.ts';
import { createRegistry } from '../../src/main/catalog/tags/registry.ts';

const FREEBOX = { kind: 'tvService', name: 'Freebox TV', type: 'playlist', url: 'http://mafreebox.freebox.fr/freeboxtv/playlist.m3u', localNetwork: true };
const ORANGE = { kind: 'tvService', name: 'Orange TV', type: 'playlist', url: 'https://lafibre.info/images/orange/TV_sur_PC_Orange.m3u' };
const entry = (data: unknown, pluginId = 'mire.tv.freebox', id = 'freebox', kind: ContributionEntry['kind'] = 'packs'): ContributionEntry => ({
  pluginId,
  kind,
  id,
  declaration: { id, file: `packs/${id}.json` },
  data,
});
const pack = (id: string, plugin: string, url: string): TvPackService => ({ id, plugin, name: id.toUpperCase(), kind: 'playlist', url });
const FB = pack('freebox', 'mire.tv.freebox', 'http://mafreebox.freebox.fr/freeboxtv/playlist.m3u');

describe('lecture des packs de box', () => {
  it('lit le service : nom, type, adresse (`http:` seulement pour le réseau de la box déclaré)', () => {
    assert.deepEqual(readTvServicePack(entry(FREEBOX)), {
      id: 'freebox',
      plugin: 'mire.tv.freebox',
      name: 'Freebox TV',
      kind: 'playlist',
      url: 'http://mafreebox.freebox.fr/freeboxtv/playlist.m3u',
    });
    assert.equal(readTvServicePack(entry(ORANGE, 'mire.tv.orange', 'orange'))?.url, ORANGE.url);
    assert.equal(readTvServicePack(entry({ ...FREEBOX, type: 'web', url: 'https://tv.sfr.fr/', localNetwork: undefined }))?.kind, 'web');
  });

  it('refuse un pack mal formé : autre genre, nom ou type absent, adresse refusée, identifiant invalide', () => {
    const bad = [
      { ...FREEBOX, kind: 'romSites' },
      { ...FREEBOX, name: '' },
      { ...FREEBOX, name: '<b>Freebox</b>' },
      { ...FREEBOX, name: 'x'.repeat(81) },
      { ...FREEBOX, type: 'iptv' },
      { ...FREEBOX, localNetwork: false },
      { ...FREEBOX, localNetwork: 'oui' },
      // Un portail est toujours en https, même déclaré sur le réseau de la box.
      { ...FREEBOX, type: 'web' },
      { ...FREEBOX, url: 'http://moi:secret@box/tv.m3u' },
      { ...ORANGE, url: 'https://moi:secret@lafibre.info/tv.m3u' },
      { ...FREEBOX, url: 'file:///etc/passwd' },
      { ...FREEBOX, url: 'rtsp://box/tv' },
      { ...FREEBOX, url: `https://x.example/${'a'.repeat(500)}` },
      { ...FREEBOX, url: 'https://x.example/a b' },
      null,
      [],
      'texte',
    ];
    for (const data of bad) assert.equal(readTvServicePack(entry(data)), null, JSON.stringify(data));
    assert.equal(readTvServicePack(entry(FREEBOX, 'mire.tv.freebox', 'Free Box')), null);
    assert.equal(readTvServicePack(entry(FREEBOX, 'mire.tv.freebox', 'freebox', 'webApps')), null);
  });

  it('services des packs actifs : les autres packs ignorés, le premier plugin activé l’emporte', () => {
    const list = tvServicesOf([
      entry({ kind: 'freeGames', games: [] }, 'mire.free-games', 'free-games'),
      entry(FREEBOX),
      entry({ ...FREEBOX, name: 'Autre' }, 'org.exemple.box'),
      entry(ORANGE, 'mire.tv.orange', 'orange'),
    ]);
    assert.deepEqual(
      list.map((s) => [s.id, s.plugin, s.name]),
      [
        ['freebox', 'mire.tv.freebox', 'Freebox TV'],
        ['orange', 'mire.tv.orange', 'Orange TV'],
      ],
    );
  });
});

describe('services de la configuration', () => {
  const tv = (services: TvService[], active = '') => ({ services, active });

  it('nouvelle installation : le service du pack est ajouté et devient le service choisi', () => {
    const out = syncTvServices(tv([]), [FB]);
    assert.deepEqual(out, {
      services: [{ id: 'freebox', name: 'FREEBOX', kind: 'playlist', url: FB.url, plugin: 'mire.tv.freebox', packUrl: FB.url }],
      active: 'freebox',
    });
    // Un service déjà choisi reste choisi.
    const sfr: TvService = { id: 'sfr', name: 'SFR TV', kind: 'web', url: 'https://tv.sfr.fr/' };
    assert.equal(syncTvServices(tv([sfr], 'sfr'), [FB]).active, 'sfr');
  });

  it('service d’avant l’extraction : repris par le pack officiel, son adresse gardée (changée ou non par l’utilisateur)', () => {
    const legacy: TvService = { id: 'freebox', name: 'Freebox TV', kind: 'playlist', url: 'http://192.168.0.254/freeboxtv/playlist.m3u', quality: 'hd' };
    const out = syncTvServices(tv([legacy], 'freebox'), [FB]);
    assert.deepEqual(out.services, [{ ...legacy, name: 'FREEBOX', plugin: 'mire.tv.freebox', packUrl: FB.url }]);
    assert.equal(out.active, 'freebox');
    // Un pack d'un autre dépôt ne reprend pas le service de l'utilisateur, ni n'en ajoute un de même identifiant.
    assert.deepEqual(syncTvServices(tv([legacy], 'freebox'), [{ ...FB, plugin: 'org.exemple.box' }]).services, [legacy]);
  });

  it('mise à jour du pack : nouvelle adresse prise, sauf celle que l’utilisateur a changée', () => {
    const first = syncTvServices(tv([]), [FB]);
    const moved = { ...FB, url: 'http://mafreebox.freebox.fr/tv/liste.m3u' };
    assert.equal(syncTvServices(first, [moved]).services[0].url, moved.url);
    const edited = { ...first, services: [{ ...first.services[0], url: 'http://192.168.0.254/tv.m3u' }] };
    const out = syncTvServices(edited, [moved]).services[0];
    assert.deepEqual([out.url, out.packUrl], ['http://192.168.0.254/tv.m3u', moved.url]);
  });

  it('pack désactivé ou absent : service masqué (rien d’effacé), il revient avec son pack ; le service choisi reste', () => {
    const first = syncTvServices(tv([]), [FB]);
    const off = syncTvServices(first, []);
    assert.deepEqual(off.services, [{ ...first.services[0], inactive: true }]);
    assert.equal(off.active, 'freebox');
    const back = syncTvServices(off, [FB]);
    assert.deepEqual(back, first);
    // Un autre pack ajouté pendant ce temps devient le service choisi.
    const orange = pack('orange', 'mire.tv.orange', ORANGE.url);
    assert.equal(syncTvServices(off, [orange]).active, 'orange');
  });

  it('service de l’utilisateur sans pack : gardé tel quel', () => {
    const own: TvService = { id: 'maison', name: 'Ma liste', kind: 'playlist', url: '/home/moi/tv.m3u' };
    assert.deepEqual(syncTvServices(tv([own], 'maison'), []), tv([own], 'maison'));
  });

  it('`withTvServices` : la même configuration si rien ne change', () => {
    const cfg = { tv: syncTvServices(tv([]), [FB]) } as Config;
    assert.equal(withTvServices(cfg, [FB]), cfg);
    assert.notEqual(withTvServices(cfg, []), cfg);
  });
});

describe('packs de box dans le service des plugins', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'mire-tv-packs-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  const catalog = (code: string) => JSON.stringify({ meta: { code, name: code, app: '1.0.0' }, messages: { plugin: { name: 'Box' } } });

  /** Pack de box `id` (service `service`) écrit dans `dir`. */
  function pack(dir: string, id: string, service: string) {
    const files: Record<string, string> = {
      'mire-plugin.json': JSON.stringify({
        id,
        version: '1.0.0',
        engines: { mire: '^1.0.0' },
        level: 'data',
        contributes: { packs: [{ id: service, file: 'pack.json' }] },
        i18n: 'i18n/',
      }),
      'pack.json': JSON.stringify(FREEBOX),
      'i18n/en.json': catalog('en'),
      'i18n/fr.json': catalog('fr'),
    };
    for (const [rel, c] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      writeFileSync(path.join(dir, rel), c);
    }
  }

  it('seuls les packs des plugins inclus ou du dépôt officiel donnent un service (leur adresse est accordée)', async () => {
    const bundled = path.join(root, 'resources', 'plugins');
    const installed = path.join(root, 'userData', 'plugins');
    mkdirSync(installed, { recursive: true });
    pack(path.join(bundled, 'org.essai.inclus'), 'org.essai.inclus', 'inclus');
    pack(path.join(installed, 'org.essai.local', '1.0.0'), 'org.essai.local', 'local');
    const s = createPluginService({
      roots: { bundled, installed },
      appVersion: '1.0.0',
      languages: ['fr', 'en'],
      state: createPluginState(path.join(installed, 'state.json')),
      journal: createJournal({ dir: path.join(installed, 'logs') }),
      tagRegistry: createRegistry((k) => k),
      setTexts: () => {},
      translate: (k) => k,
      locale: () => 'fr',
      runners: () => ({
        isolated: () => Promise.reject(new Error('aucun code ici')),
        inProcess: () => Promise.reject(new Error('aucun code ici')),
        base: () => '',
        shutdown: () => {},
      }),
      onTaggersChange: () => {},
      refresh: () => {},
      watchdog: { interval: 0, timeout: 0 },
    });
    await s.start();
    await s.setEnabled('org.essai.local', true);
    assert.ok(s.list().some((p) => p.id === 'org.essai.local' && p.enabled));
    assert.deepEqual(
      s.tvServices().map((x) => [x.id, x.plugin]),
      [['inclus', 'org.essai.inclus']],
    );
    await s.stop();
  });
});
