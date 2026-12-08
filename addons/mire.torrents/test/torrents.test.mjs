// Fournisseur des torrents (P5-18), testé sur sa sortie construite (ce qui part dans le paquet) : manifeste, paquets
// remplacés absents de la sortie, empreinte et entrée du client, puis un vrai transfert entre deux clients WebTorrent
// sur cet ordinateur (sans traqueur, DHT ni Internet) : avancement, données de reprise, fin avec des chemins relatifs
// au dossier donné par Mire, partage après téléchargement, pause et annulation.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { URL } from 'node:url';

const dist = await import('../dist/torrents.mjs');
const { WebTorrent, infoHashOf, magnetTrackers, torrentInput } = dist;
const createTorrents = dist.default;

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const manifest = JSON.parse(read('../mire-plugin.json'));
const HASH = '08ada5a7a6183aae1e09d831df6748d566095a10';
const MAGNET = `magnet:?xt=urn:btih:${HASH}&dn=Sintel&tr=udp%3A%2F%2Ftracker.example%3A1337&tr=javascript%3Aalert(1)`;

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-torrents-'));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
let n = 0;
const freshDir = () => fs.mkdtempSync(path.join(root, `essai-${++n}-`));

/** Client local seulement : ni traqueur, ni DHT, ni découverte sur le réseau, ni uTP. */
const localClient = () => new WebTorrent({ dht: false, tracker: false, lsd: false, utp: false, natUpnp: false, natPmp: false, webSeeds: false });

/** Un second client partage un fichier ; rend son .torrent et l'adresse où le joindre. */
async function seeder(name, content) {
  const dir = freshDir();
  const file = path.join(dir, name);
  fs.writeFileSync(file, content);
  const client = localClient();
  const torrent = await new Promise((resolve) => client.seed(file, { announce: [] }, resolve));
  await new Promise((resolve) => (client.listening ? resolve() : client.once('listening', resolve)));
  return { client, torrent, torrentFile: new Uint8Array(torrent.torrentFile), peer: `127.0.0.1:${client.address().port}` };
}

/** Plugin avec un client local qui se relie au client qui partage. */
function plugin(peer, settings = {}) {
  const events = [];
  const logs = [];
  const ctx = { settings: { get: (k) => settings[k] }, log: { error: (m) => logs.push(m), warn() {}, info() {} } };
  const p = createTorrents(ctx, {
    createClient: () => {
      const c = localClient();
      const add = c.add.bind(c);
      c.add = (input, opts) => {
        const t = add(input, opts);
        t.once('infoHash', () => t.addPeer(peer));
        return t;
      };
      return c;
    },
  });
  let resolveDone;
  const finished = new Promise((resolve) => (resolveDone = resolve));
  p.attach({
    progress: (id, x) => events.push(['progress', id, x]),
    done: async (id, files) => {
      events.push(['done', id, files]);
      resolveDone(files);
    },
    failed: (id, m) => events.push(['failed', id, m]),
    saveResume: (id, d) => events.push(['resume', id, d]),
  });
  return { p, events, logs, finished };
}

describe('manifeste et sortie construite', () => {
  test('fournisseur de téléchargements privileged : liens magnet et fichiers .torrent, aucune permission', () => {
    assert.equal(manifest.level, 'privileged');
    assert.deepEqual(manifest.contributes.downloaders, [{ id: 'torrents', main: 'dist/torrents.mjs', schemes: ['magnet'], fileTypes: ['.torrent'] }]);
    assert.equal(manifest.permissions, undefined);
    assert.deepEqual(manifest.settings, [{ key: 'seed', type: 'toggle', default: false }]);
    assert.equal(createTorrents({ settings: { get: () => undefined }, log: {} }).id, 'torrents');
  });

  test('paquets remplacés absents de la sortie (alias de build.mjs) ; GHSA-2p57-rm9w-gvfp ne touche pas le code livré', () => {
    const code = read('../dist/torrents.mjs');
    const licenses = read('../dist/THIRD-PARTY-LICENSES.txt');
    for (const name of ['ip', 'webrtc-polyfill', 'node-datachannel', 'utp-native', 'bufferutil', 'utf-8-validate', 'node-domexception']) {
      assert.doesNotMatch(licenses, new RegExp(`^${name.replace(/[.-]/g, '\\$&')}@`, 'm'), name);
      assert.ok(!code.includes(`node_modules/${name}/`), name);
    }
    // Fonctions du paquet `ip` concernées par la faille, et module natif de WebRTC : absents.
    for (const marker of ['isPublic', 'node-datachannel', 'node-gyp-build']) assert.ok(!code.includes(marker), marker);
    // Remplaçants intégrés, et `ip-set` repris du registre.
    assert.match(code, /src\/shims\/ip\.cjs/);
    assert.match(code, /src\/shims\/webrtc\.mjs/);
    assert.match(licenses, /^ip-set@3\.0\.0 \(MIT\)/m);
    assert.match(licenses, /^webtorrent@3\.0\.21 \(MIT\)/m);
  });
});

describe('demandes', () => {
  test('empreinte d’un lien magnet ou d’un .torrent ; null si illisible', async () => {
    assert.equal(await infoHashOf({ source: MAGNET }), HASH);
    assert.equal(await infoHashOf({ source: 'magnet:?xt=urn:btih:BCW2LJ5GDA5K4HQJ3AY56Z2I2VTASWQQ' }), '08ada5a7a6183aae1e09d831df6748d566095a10');
    assert.equal(await infoHashOf({ source: 'pas un torrent' }), null);
    assert.equal(await infoHashOf({ source: 'x.torrent', file: new Uint8Array([1, 2, 3]) }), null);
    const s = await seeder('a.bin', 'abc');
    assert.equal(await infoHashOf({ source: 'a.torrent', file: s.torrentFile }), s.torrent.infoHash);
    await new Promise((resolve) => s.client.destroy(resolve));
  });

  test('entrée du client : le fichier, sinon le .torrent gardé d’un lien magnet (avec ses traqueurs), sinon le lien', () => {
    assert.deepEqual(magnetTrackers(MAGNET), ['udp://tracker.example:1337']);
    const file = new Uint8Array([1]);
    const resume = new Uint8Array([2]);
    assert.deepEqual(torrentInput({ source: 'a.torrent', file, resume }).input, Buffer.from(file));
    const fromResume = torrentInput({ source: MAGNET, resume });
    assert.deepEqual([fromResume.input, fromResume.opts], [Buffer.from(resume), { announce: ['udp://tracker.example:1337'] }]);
    assert.deepEqual(torrentInput({ source: MAGNET }), { input: MAGNET, opts: {} });
  });
});

describe('transfert entre deux clients sur cet ordinateur', () => {
  const content = Buffer.alloc(300 * 1024, 7);

  test('fichier .torrent : avancement, données de reprise, fin avec des chemins relatifs au dossier donné', async () => {
    const s = await seeder('Film libre.mkv', content);
    const dir = freshDir();
    const { p, events, finished } = plugin(s.peer);
    await p.start({ id: 'f1', source: 'Film libre.torrent', file: s.torrentFile, dir });
    assert.equal(p.isLive('f1'), true);
    const files = await finished;
    assert.deepEqual(files, ['Film libre.mkv']);
    assert.deepEqual(fs.readFileSync(path.join(dir, 'Film libre.mkv')), content);
    const progress = events.filter((e) => e[0] === 'progress').map((e) => e[2]);
    assert.ok(progress.some((x) => x.name === 'Film libre.mkv' && x.total === content.length));
    assert.ok(events.some((e) => e[0] === 'resume' && e[2] instanceof Uint8Array && e[2].byteLength > 0));
    // Sans partage après téléchargement : le torrent quitte le client.
    assert.equal(p.isLive('f1'), false);
    await p.stop();
    await new Promise((resolve) => s.client.destroy(resolve));
  });

  test('partage activé : le torrent reste ; annulation avec suppression des fichiers', async () => {
    const s = await seeder('Partage.bin', content);
    const dir = freshDir();
    const { p, finished } = plugin(s.peer, { seed: true });
    await p.start({ id: 'f2', source: 'Partage.torrent', file: s.torrentFile, dir });
    await finished;
    assert.equal(p.isLive('f2'), true);
    await p.cancel('f2', true);
    assert.equal(p.isLive('f2'), false);
    assert.equal(fs.existsSync(path.join(dir, 'Partage.bin')), false);
    await p.stop();
    await new Promise((resolve) => s.client.destroy(resolve));
  });

  test('pause : le transfert s’arrête, les fichiers restent ; arrêt sans erreur', async () => {
    const dir = freshDir();
    const { p, events } = plugin('127.0.0.1:9');
    await p.start({ id: 'f3', source: MAGNET, dir });
    assert.equal(p.isLive('f3'), true);
    await p.pause('f3');
    assert.equal(p.isLive('f3'), false);
    await p.stop();
    assert.ok(!events.some((e) => e[0] === 'failed'));
  });
});
