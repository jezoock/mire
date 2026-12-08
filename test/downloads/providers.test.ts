// Fournisseurs de téléchargements des plugins (P5-18) : contrat tenu par le cœur avec un fournisseur factice (le moteur
// des torrents est dans le plugin `mire.torrents`, avec ses propres tests). Liens magnet et fichiers .torrent proposés
// au fournisseur, au logiciel du système, ou à l'installation d'un plugin ; chemins désignés et vérifiés par le cœur ;
// branchement à chaud ; reprise des fiches d'avant P5-18.
import '../i18n/french-default.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DownloadJob, DownloadProviderHost } from '@mire/plugin-sdk';
import { createDownloads, type DownloadRecord } from '../../src/main/downloads/index.ts';
import { cleanProgress, declaredTargets, filesInside, safeEntryName } from '../../src/main/downloads/providers.ts';
import { dataPaths } from '../../src/main/storage/paths.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-providers-'));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
let n = 0;
const freshDir = () => {
  const dir = path.join(root, `essai-${++n}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};
const tick = () => new Promise((resolve) => setImmediate(resolve));

/** Fournisseur factice : note ce qu'on lui demande ; le test fait avancer ses fiches par l'hôte reçu. */
function fakeProvider(id = 'torrents') {
  const calls: string[] = [];
  const jobs: DownloadJob[] = [];
  const live = new Set<string>();
  let host: DownloadProviderHost | null = null;
  const instance = {
    id,
    attach(h: DownloadProviderHost) {
      host = h;
      calls.push('attach');
    },
    identify: ({ source, file }: { source: string; file?: Uint8Array }) =>
      file ? `fichier-${file.byteLength}` : (/btih:([a-z0-9]+)/i.exec(source)?.[1]?.toLowerCase() ?? null),
    start(job: DownloadJob) {
      jobs.push(job);
      live.add(job.id);
      calls.push(`start ${job.source}`);
    },
    pause(jobId: string) {
      live.delete(jobId);
      calls.push(`pause ${jobId}`);
    },
    cancel(jobId: string, removeFiles: boolean) {
      live.delete(jobId);
      calls.push(`cancel ${jobId} ${removeFiles}`);
    },
    isLive: (jobId: string) => live.has(jobId),
    stop() {
      live.clear();
      calls.push('stop');
    },
  };
  return { instance, calls, jobs, host: () => host!, entry: { schemes: ['magnet'], fileTypes: ['.torrent'] } };
}

function setup({ torrentClient = 'mire', fiches = [] as Array<Record<string, unknown>> } = {}) {
  const dataDir = freshDir();
  const opened: string[] = [];
  const failed: unknown[] = [];
  const finished: DownloadRecord[] = [];
  if (fiches.length) {
    fs.mkdirSync(path.dirname(dataPaths(dataDir).downloads), { recursive: true });
    fs.writeFileSync(dataPaths(dataDir).downloads, JSON.stringify({ items: fiches }));
  }
  const downloads = createDownloads({
    dataDir,
    getConfig: () => ({ emulators: [], downloads: { torrentClient: torrentClient as 'mire' } }),
    getSession: () => ({ downloadURL: () => {}, fetch: () => Promise.reject(new Error('hors ligne')) }) as never,
    extract: async () => {},
    shell: {
      openExternal: async (u: string) => void opened.push(u),
      openPath: async (f: string) => (opened.push(f), ''),
      showItemInFolder: () => {},
    },
    defaultDir: path.join(dataDir, 'Téléchargements'),
    onChange: () => {},
    onFinished: (it) => finished.push(it),
    onAddFailed: (r) => failed.push(r),
  });
  return { dataDir, downloads, opened, failed, finished, keepDir: dataPaths(dataDir).torrents };
}

const plug = (p: ReturnType<typeof fakeProvider>, pluginId = 'mire.torrents') => [{ pluginId, id: p.instance.id, instance: p.instance, entry: p.entry }];
const magnet = 'magnet:?xt=urn:btih:ABC123&dn=Film%20libre';

test('déclaration : schémas et types de fichiers du manifeste, sans ceux que Mire garde', () => {
  assert.deepEqual(declaredTargets({ schemes: ['magnet', 'http', 'https', 'file', 'M'], fileTypes: ['.torrent', 'torrent', '.TOR'] }), {
    schemes: ['magnet'],
    fileTypes: ['.torrent'],
  });
  assert.deepEqual(declaredTargets(undefined), { schemes: [], fileTypes: [] });
});

test('valeurs rendues par un fournisseur : vérifiées champ par champ', () => {
  assert.deepEqual(cleanProgress({ received: 10, total: 100, speed: -1, peers: Infinity, eta: '3', name: '../x', other: 1 }), { received: 10, total: 100 });
  assert.deepEqual(cleanProgress({ name: 'Film libre' }), { name: 'Film libre' });
  for (const bad of ['', '.', '..', 'a/b', 'a\\b', 'a\0b', 'x'.repeat(256), 42]) assert.equal(safeEntryName(bad), null);
});

test('fichiers annoncés à la fin : dans le dossier de la demande seulement, liens symboliques refusés', async () => {
  const dir = freshDir();
  const outside = freshDir();
  fs.mkdirSync(path.join(dir, 'Film'));
  fs.writeFileSync(path.join(dir, 'Film', 'a.mkv'), 'x');
  fs.writeFileSync(path.join(outside, 'secret'), 'x');
  assert.deepEqual(await filesInside(dir, ['Film/a.mkv']), [path.join(dir, 'Film', 'a.mkv')]);
  assert.equal(await filesInside(dir, ['../' + path.basename(outside) + '/secret']), null);
  assert.equal(await filesInside(dir, [path.join(outside, 'secret')]), null);
  assert.equal(await filesInside(dir, 'Film/a.mkv'), null);
  assert.equal(await filesInside(dir, [42]), null);
  fs.symlinkSync(outside, path.join(dir, 'lien'));
  assert.equal(await filesInside(dir, ['lien/secret']), null);
  assert.equal(await filesInside(dir, ['lien']), null);
});

test('lien magnet : confié au fournisseur, dossier désigné par le cœur, fin vérifiée puis post-traitement', async () => {
  const { downloads, finished } = setup();
  await downloads.start();
  const p = fakeProvider();
  assert.equal(await downloads.setProviders(plug(p)), 1);
  const r = await downloads.add(magnet);
  assert.ok(r.ok);
  const it = downloads.list()[0];
  assert.deepEqual([it.kind, it.name, it.state], ['plugin:mire.torrents/torrents', 'Film libre', 'waiting']);
  assert.deepEqual(p.jobs[0], { id: it.id, source: magnet, dir: it.dir });
  // Avancement : seulement les champs du SDK, nom sans chemin.
  p.host().progress(it.id, { received: 5, total: 10, peers: 3, name: 'Film libre', speed: 2 });
  p.host().progress(it.id, { name: '../../ailleurs' } as never);
  const now = downloads.list()[0];
  assert.deepEqual([now.state, now.received, now.total, now.peers, now.name], ['downloading', 5, 10, 3, 'Film libre']);
  // Fichiers hors du dossier : refusés, la fiche passe en erreur.
  fs.mkdirSync(path.join(it.dir, 'Film libre'), { recursive: true });
  fs.writeFileSync(path.join(it.dir, 'Film libre', 'film.mkv'), 'x');
  await p.host().done(it.id, ['Film libre/film.mkv']);
  assert.equal(downloads.list()[0].state, 'done');
  assert.equal(finished.length, 1);
  // Même lien de nouveau : la fiche existante (même contenu) plutôt qu'une seconde.
  const again = await downloads.add(magnet);
  assert.ok(again.ok && again.id === it.id);
  assert.equal(downloads.list().length, 1);
  await downloads.stop();
});

test('fin hors du dossier : erreur, rien n’est traité ; l’hôte ignore les fiches d’un autre moteur', async () => {
  const { downloads, finished } = setup();
  await downloads.start();
  const p = fakeProvider();
  await downloads.setProviders(plug(p));
  const r = await downloads.add(magnet);
  assert.ok(r.ok);
  await p.host().done(r.id!, ['../../../etc/passwd']);
  assert.equal(downloads.list()[0].state, 'error');
  assert.equal(finished.length, 0);
  downloads.addPending('https://a.test/b.zip');
  const web = downloads.list().find((x) => x.kind === 'http')!;
  p.host().progress(web.id, { received: 99 });
  p.host().failed(web.id, 'non');
  await p.host().done(web.id, []);
  assert.deepEqual([web.state, web.received], ['pending', 0]);
  await downloads.stop();
});

test('fichier .torrent : lu par le cœur et donné par son contenu, copie gardée pour la reprise', async () => {
  const { downloads, keepDir } = setup();
  await downloads.start();
  const p = fakeProvider();
  await downloads.setProviders(plug(p));
  const file = path.join(freshDir(), 'Distribution libre.torrent');
  fs.writeFileSync(file, 'd4:infod4:name3:abcee');
  const r = await downloads.add(file);
  assert.ok(r.ok);
  const job = p.jobs[0];
  assert.equal(job.source, 'Distribution libre.torrent');
  assert.equal(Buffer.from(job.file!).toString(), 'd4:infod4:name3:abcee');
  const it = downloads.list()[0];
  assert.equal(it.name, 'Distribution libre');
  assert.ok(typeof it.sourceFile === 'string' && it.sourceFile.startsWith(keepDir));
  // Données de reprise : gardées par le cœur (bornées), rendues à la relance même si le fichier demandé a disparu.
  p.host().saveResume(it.id, new Uint8Array([1, 2, 3]));
  p.host().saveResume(it.id, 'pas des octets' as never);
  fs.rmSync(file);
  await downloads.pause(it.id);
  assert.equal(downloads.list()[0].state, 'paused');
  await downloads.resume(it.id);
  const relaunched = p.jobs[1];
  assert.equal(Buffer.from(relaunched.file!).toString(), 'd4:infod4:name3:abcee');
  assert.deepEqual([...relaunched.resume!], [1, 2, 3]);
  // Fiche retirée : ses copies aussi.
  await downloads.cancel(it.id, false);
  downloads.remove(it.id);
  for (let i = 0; i < 100 && fs.readdirSync(keepDir).length; i++) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(fs.readdirSync(keepDir), []);
  await downloads.stop();
});

test('sans plugin : un lien torrent propose d’installer un plugin, sans erreur ; un chemin venu de l’interface est refusé', async () => {
  const { downloads, failed } = setup();
  await downloads.start();
  const r = await downloads.add(magnet);
  assert.equal(r.ok, false);
  assert.ok(!r.ok && 'missingProvider' in r && r.missingProvider);
  assert.equal(downloads.list().length, 0);
  const link = await downloads.addLink(magnet);
  assert.ok(!link.ok && 'missingProvider' in link);
  for (const bad of ['/etc/passwd.torrent', 'C:\\x.torrent', 'rien']) assert.equal((await downloads.addLink(bad)).ok, false);
  // Marque-page torrent lancé sans plugin : l'interface est prévenue, la fiche attend.
  const pending = downloads.addPending(magnet);
  assert.ok(pending.ok);
  downloads.startPending(pending.id!);
  await tick();
  assert.equal(failed.length, 1);
  assert.equal(downloads.list().find((x) => x.id === pending.id)!.state, 'pending');
  await downloads.stop();
});

test('logiciel de torrent du système : choisi, il reçoit le lien ou le fichier, même avec le plugin', async () => {
  const { downloads, opened } = setup({ torrentClient: 'system' });
  await downloads.start();
  const p = fakeProvider();
  await downloads.setProviders(plug(p));
  const r = await downloads.add(magnet);
  assert.ok(r.ok && r.external);
  assert.deepEqual(opened, [magnet]);
  assert.equal(downloads.list()[0].state, 'external');
  assert.equal(p.jobs.length, 0);
  await downloads.stop();
});

test('logiciel du système : seulement un lien magnet ou un .torrent de l’ordinateur, jamais une adresse d’un autre schéma', async () => {
  const { downloads, opened } = setup({ torrentClient: 'system' });
  await downloads.start();
  for (const link of ['foo:x.torrent', 'file:///etc/x.torrent', 'smb://nas/x.torrent', 'javascript:x.torrent']) {
    assert.equal((await downloads.addLink(link)).ok, false, link);
    assert.equal((await downloads.add(link)).ok, false, link);
  }
  assert.deepEqual(opened, []);
  assert.deepEqual(downloads.list(), []);
  // Un vrai fichier .torrent choisi dans le processus principal (chemin absolu) part bien au logiciel.
  const file = path.join(freshDir(), 'Libre.torrent');
  fs.writeFileSync(file, 'x');
  assert.ok((await downloads.add(file)).ok);
  assert.deepEqual(opened, [file]);
  await downloads.stop();
});

test('liens torrent : un .torrent est un chemin absolu, pas une adresse', async () => {
  const { isTorrentFile, isTorrentLink, openWithSystem } = await import('../../src/main/downloads/torrent-links.ts');
  assert.deepEqual(['/a/b.torrent', 'C:\\a\\b.TORRENT', 'foo:x.torrent', 'b.torrent', 'https://x/b.torrent'].map(isTorrentFile), [
    true,
    true,
    false,
    false,
    false,
  ]);
  assert.equal(isTorrentLink(magnet), true);
  const calls: string[] = [];
  const shell = { openExternal: async (u: string) => void calls.push(u), openPath: async (f: string) => (calls.push(f), '') };
  assert.ok(await openWithSystem(shell, 'foo:x.torrent'));
  assert.equal(await openWithSystem(shell, magnet), null);
  assert.deepEqual(calls, [magnet]);
});

test('branchement à chaud : plugin désactivé, ses fiches attendent ; réactivé, elles reprennent', async () => {
  const { downloads } = setup();
  await downloads.start();
  const p = fakeProvider();
  await downloads.setProviders(plug(p));
  const r = await downloads.add(magnet);
  assert.ok(r.ok);
  await downloads.setProviders([]);
  assert.ok(p.calls.includes('stop'));
  assert.equal(downloads.list()[0].state, 'waiting');
  // Plugin réactivé (nouvelle instance) : la fiche reprend.
  const p2 = fakeProvider();
  await downloads.setProviders(plug(p2));
  assert.deepEqual(
    p2.jobs.map((j) => j.id),
    [r.id],
  );
  await downloads.stop();
});

test('reprise des fiches d’avant P5-18 (moteur intégré) : adoptées par le fournisseur qui prend leur lien', async () => {
  const keep = freshDir();
  const base = { createdAt: 1, consoleName: '', console: null, received: 5, total: 10, speed: 0, error: '', installers: [] };
  const { downloads, dataDir } = setup({
    fiches: [
      { ...base, id: 't1', kind: 'torrent', name: 'Film', source: magnet, dir: keep, state: 'downloading', infoHash: 'abc123' },
      { ...base, id: 't2', kind: 'torrent', name: 'Autre', source: 'magnet:?xt=urn:btih:def', dir: keep, state: 'paused' },
      { ...base, id: 't3', kind: 'torrent', name: 'Fini', source: 'magnet:?xt=urn:btih:fed', dir: keep, state: 'done' },
    ],
  });
  // Fichier .torrent gardé par l'ancien moteur, dans le dossier du cœur : donné comme données de reprise.
  const legacy = path.join(dataPaths(dataDir).torrents, 'abc123.torrent');
  fs.mkdirSync(path.dirname(legacy), { recursive: true });
  fs.writeFileSync(legacy, 'ancien');
  const file = dataPaths(dataDir).downloads;
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  raw.items[0].torrentFile = legacy;
  fs.writeFileSync(file, JSON.stringify(raw));
  await downloads.start();
  assert.equal(downloads.list().find((x) => x.id === 't1')!.state, 'waiting');
  const p = fakeProvider();
  await downloads.setProviders(plug(p));
  await tick();
  assert.deepEqual(
    p.jobs.map((j) => [j.id, j.dir, Buffer.from(j.resume ?? []).toString()]),
    [['t1', keep, 'ancien']],
  );
  assert.equal(downloads.list().find((x) => x.id === 't1')!.kind, 'plugin:mire.torrents/torrents');
  // En pause : reprise à la demande, par le même fournisseur.
  await downloads.resume('t2');
  assert.deepEqual(
    p.jobs.map((j) => j.id),
    ['t1', 't2'],
  );
  assert.equal(downloads.list().find((x) => x.id === 't3')!.kind, 'torrent');
  await downloads.stop();
});

test('fournisseur mal formé ou sans rien de déclaré : écarté', async () => {
  const { downloads } = setup();
  await downloads.start();
  assert.equal(await downloads.setProviders([{ pluginId: 'mire.x', id: 'x', instance: { id: 'x' }, entry: { schemes: ['magnet'] } }]), 0);
  const p = fakeProvider();
  assert.equal(await downloads.setProviders([{ ...plug(p)[0], entry: { schemes: ['https'] } }]), 0);
  await downloads.stop();
});
