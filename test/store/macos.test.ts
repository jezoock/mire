// Émulateurs sous macOS (P7-12) : archives `.zip`, `.tar.gz` et `.dmg` contenant un `.app`, fabriquées ici. Les outils
// de macOS (`ditto`, `tar`, `hdiutil`, `plutil`) sont remplacés par des faux : il n'y a pas d'image disque sous Linux
// (l'image d'essai est une archive `.tar.gz`, « montée » en l'extrayant dans le point de montage). `xattr` aussi : ses
// appels sont relevés, la quarantaine ne se pose que sur un vrai Mac.
import '../i18n/french-default.ts';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createArchive } from '../../src/main/archive/index.ts';
import { createStore } from '../../src/main/store/index.ts';
import { biosDir } from '../../src/main/store/bios.ts';
import type { StoreEmulator } from '../../src/main/store/catalog/index.ts';
import { readEmulatorData } from '../../src/main/store/catalog/read.ts';
import type { InstallContext } from '../../src/main/store/installers/files.ts';
import { appExecutable, extractMacArchive, quarantineValue, runTool, TOOLS, type RunTool } from '../../src/main/store/installers/macos.ts';
import { installRetroArch } from '../../src/main/store/installers/retroarch.ts';
import { installStandalone } from '../../src/main/store/installers/standalone.ts';
import { emulatorEntry } from './emulator-fixtures.ts';

const { path7za } = createRequire(import.meta.url)('7zip-bin') as { path7za: string };

// Les archives d'essai ont des droits Unix et des liens symboliques.
const skip = process.platform === 'win32' ? 'droits Unix et liens symboliques' : false;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-macos-'));
const realFetch = globalThis.fetch;
const archive = createArchive({ sevenZipPath: path7za, copyPath: path.join(root, 'bin', '7za') });

before(() => {
  if (process.platform !== 'win32') fs.chmodSync(path7za, 0o755);
});

after(() => {
  globalThis.fetch = realFetch;
  fs.rmSync(root, { recursive: true, force: true });
});

const plist = (executable?: string) => `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Essai</string>
${executable === undefined ? '' : `<key>CFBundleExecutable</key>\n\t<string>${executable}</string>`}
</dict></plist>`;

/** Écrit un faux `.app` (les « programmes » ne sont que du texte) et rend son chemin. */
function makeApp(dir: string, name: string, { info, files = [name] }: { info?: string; files?: string[] } = {}): string {
  const app = path.join(dir, `${name}.app`);
  fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
  for (const f of files) fs.writeFileSync(path.join(app, 'Contents', 'MacOS', f), `programme ${f}`);
  if (info !== undefined) fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), info);
  return app;
}

/** Archive d'essai du contenu d'un dossier préparé par `fill`, au format du nom demandé. */
function makeArchive(name: string, fill: (dir: string) => void): Uint8Array<ArrayBuffer> {
  const src = fs.mkdtempSync(path.join(root, 'src-'));
  fill(src);
  const out = path.join(fs.mkdtempSync(path.join(root, 'out-')), name);
  if (name.endsWith('.zip')) execFileSync(path7za, ['a', '-y', out, '.'], { cwd: src, stdio: 'ignore' });
  else execFileSync('tar', ['-czf', out, '-C', src, '.']);
  return new Uint8Array(fs.readFileSync(out));
}

interface FakeOptions {
  /** Appel qui échoue (début de la ligne de commande). */
  fail?: (tool: string, args: string[]) => boolean;
}

/** Faux outils de macOS ; `calls` : les commandes demandées. */
function fakeTools({ fail }: FakeOptions = {}) {
  const calls: string[][] = [];
  const mounts: string[] = [];
  const run: RunTool = async (tool, args) => {
    calls.push([tool, ...args]);
    if (fail?.(tool, args)) throw new Error('échec simulé');
    if (tool === TOOLS.ditto && args[0] === '-x') execFileSync(path7za, ['x', '-y', `-o${args[3]}`, args[2]], { stdio: 'ignore' });
    else if (tool === TOOLS.ditto) fs.cpSync(args[0], args[1], { recursive: true, verbatimSymlinks: true });
    else if (tool === TOOLS.tar) execFileSync('tar', args);
    else if (tool === TOOLS.xattr) {
      // Le vrai `xattr` refuse un fichier en lecture seule : le `.app` doit déjà être accessible en écriture.
      for (const f of fs.readdirSync(args.at(-1)!, { recursive: true, withFileTypes: true })) {
        if (!f.isSymbolicLink()) assert.ok(fs.statSync(path.join(f.parentPath, f.name)).mode & 0o200, f.name);
      }
    } else if (tool === TOOLS.plutil) fs.writeFileSync(args[3], fs.readFileSync(args[4], 'utf8').replace(/^bplist00/, ''));
    else if (tool === TOOLS.hdiutil && args[0] === 'attach') {
      const mount = args[args.indexOf('-mountpoint') + 1];
      mounts.push(mount);
      execFileSync('tar', ['-xzf', args.at(-1)!, '-C', mount]);
    } else if (tool === TOOLS.hdiutil && args[0] === 'detach') {
      const mount = args.at(-1)!;
      for (const f of fs.readdirSync(mount)) fs.rmSync(path.join(mount, f), { recursive: true, force: true });
    } else throw new Error(`outil inattendu : ${tool}`);
  };
  const of = (tool: string) => calls.filter((c) => c[0] === tool).map((c) => c.slice(1));
  return { run, calls, mounts, hdiutil: () => of(TOOLS.hdiutil), xattr: () => of(TOOLS.xattr) };
}

const DATA = {
  kind: 'emulator',
  site: 'https://www.duckstation.org',
  source: { github: 'stenzek/duckstation', files: { windows: 'duckstation-windows-x64-release.zip', macos: 'duckstation-mac-release.*' } },
  program: { windows: 'duckstation-qt.exe', macos: 'DuckStation.app' },
  args: ['-batch', '{rom}'],
  consoles: [{ id: 'ps1', libretro: 'Sony - PlayStation', folder: 'PlayStation', extensions: ['.cue'] }],
  bios: { windows: ['documents', 'DuckStation', 'bios'], linux: ['xdgData', 'duckstation', 'bios'], macos: ['appData', 'DuckStation', 'bios'] },
};
const read = (extra: object = {}): StoreEmulator | null =>
  readEmulatorData({ id: 'duckstation', name: 'DuckStation', texts: { desc: 'd', bios: 'b' } }, { ...DATA, ...extra });

/** GitHub simulé : la dernière version publie les fichiers donnés ; `extra` : autres adresses. */
function mockRelease(repo: string, tag: string, assets: Record<string, Uint8Array<ArrayBuffer>>, extra: Record<string, Uint8Array<ArrayBuffer>> = {}) {
  const base = `https://github.com/${repo}`;
  const requested: string[] = [];
  const file = (content: Uint8Array<ArrayBuffer>) => new Response(content, { headers: { 'content-length': String(content.length) } });
  globalThis.fetch = (async (url: string | URL) => {
    const u = String(url);
    requested.push(u);
    if (u === `${base}/releases/latest`) return new Response(null, { status: 302, headers: { location: `${base}/releases/tag/${tag}` } });
    if (u === `${base}/releases/expanded_assets/${tag}`)
      return new Response(
        Object.keys(assets)
          .map((a) => `<a href="/${repo}/releases/download/${tag}/${a}">`)
          .join(''),
      );
    const asset = assets[u.slice(`${base}/releases/download/${tag}/`.length)] ?? extra[u];
    if (asset) return file(asset);
    throw new Error(`accès réseau inattendu : ${u}`);
  }) as typeof fetch;
  return requested;
}

function context(name: string, run: RunTool) {
  const registered: { exe: string; args: string[][] }[] = [];
  const ctx: InstallContext = {
    platform: 'darwin',
    arch: 'arm64',
    emuRoot: path.join(root, name, 'emulators'),
    tmpRoot: path.join(root, name, 'tmp'),
    meta: {},
    extract: archive.extract,
    run,
    progress: () => {},
    registerConsoles: (_emu, systems, exe, argsFor) => void registered.push({ exe, args: systems.map(argsFor) }),
  };
  return { ctx, registered };
}

async function install(name: string, asset: string, content: Uint8Array<ArrayBuffer>, tools = fakeTools()) {
  mockRelease('stenzek/duckstation', 'v1', { [asset]: content });
  const { ctx, registered } = context(name, tools.run);
  const dir = path.join(ctx.emuRoot, 'duckstation');
  const done = installStandalone(ctx, read()!);
  return { ctx, registered, dir, done, tools };
}

const appContent = (dir: string) => void makeApp(dir, 'DuckStation', { info: plist('DuckStation'), files: ['DuckStation', 'aide'] });
const exeOf = (dir: string) => path.join(dir, 'DuckStation.app', 'Contents', 'MacOS', 'DuckStation');

describe('données d’un émulateur : clé `macos`', () => {
  it('source, programme et BIOS lus', () => {
    const emu = read()!;
    assert.ok(emu.source!.darwin!.test('duckstation-mac-release.zip'));
    assert.ok(emu.exe.darwin!.test('DuckStation.app'));
    assert.deepEqual(emu.bios!.darwin, ['appData', 'DuckStation', 'bios']);
  });

  it('sans `macos`, ou avec un programme qui n’est pas un `.app` : rien pour macOS', () => {
    assert.equal(read({ program: { windows: 'duckstation-qt.exe' } })!.exe.darwin, undefined);
    for (const macos of ['DuckStation', 'DuckStation.app/Contents/MacOS/DuckStation', 'x.sh', 1]) {
      assert.equal(read({ program: { windows: 'duckstation-qt.exe', macos } })!.exe.darwin, undefined, String(macos));
    }
    const bios = { windows: DATA.bios.windows, linux: DATA.bios.linux };
    assert.equal(read({ bios })!.bios!.darwin, undefined);
  });
});

describe('installation sous macOS', { skip }, () => {
  it('`.zip` : extrait avec `ditto`, l’exécutable du `.app` est enregistré', async () => {
    const { ctx, registered, dir, done, tools } = await install('zip', 'duckstation-mac-release.zip', makeArchive('a.zip', appContent));
    await done;
    assert.deepEqual(registered, [{ exe: exeOf(dir), args: [['-batch', '{rom}']] }]);
    assert.equal(fs.statSync(exeOf(dir)).mode & 0o111, 0o111);
    assert.equal(ctx.meta.duckstation.exe, exeOf(dir));
    assert.deepEqual(
      tools.calls.map((c) => c.slice(0, 3)),
      [
        [TOOLS.ditto, '-x', '-k'],
        [TOOLS.xattr, '-w', '-r'],
      ],
    );
    assert.deepEqual(fs.readdirSync(ctx.tmpRoot), []);
  });

  it('`.tar.gz` : extrait avec `tar`, même dans un sous-dossier', async () => {
    const content = makeArchive('a.tar.gz', (d) => appContent(path.join(d, 'DuckStation')));
    const { registered, dir, done, tools } = await install('tar', 'duckstation-mac-release.tar.gz', content);
    await done;
    assert.equal(registered[0].exe, exeOf(path.join(dir, 'DuckStation')));
    assert.equal(tools.calls[0][0], TOOLS.tar);
  });

  const image = () =>
    makeArchive('image.tar.gz', (d) => {
      appContent(d);
      fs.writeFileSync(path.join(d, 'Lisez-moi.txt'), 'licence');
      fs.symlinkSync('/Applications', path.join(d, 'Applications'));
    });

  it('`.dmg` : monté en lecture seule, seul le `.app` est copié, puis démonté', async () => {
    const { ctx, registered, dir, done, tools } = await install('dmg', 'duckstation-mac-release.dmg', image());
    await done;
    assert.deepEqual(registered[0].exe, exeOf(dir));
    assert.deepEqual(fs.readdirSync(dir), ['DuckStation.app']);
    const [attach, detach] = tools.hdiutil();
    assert.deepEqual(attach.slice(0, -1), ['attach', '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', tools.mounts[0]]);
    assert.deepEqual(detach, ['detach', tools.mounts[0]]);
    assert.equal(tools.hdiutil().length, 2);
    assert.deepEqual(fs.readdirSync(ctx.tmpRoot), []);
    // Seuls des outils du système sont lancés : jamais un fichier de l'image.
    for (const c of tools.calls) assert.ok(Object.values(TOOLS).includes(c[0] as (typeof TOOLS)['ditto']), c[0]);
  });

  it('`.dmg` : démonté même si la copie échoue, rien n’est enregistré', async () => {
    const tools = fakeTools({ fail: (tool) => tool === TOOLS.ditto });
    const { ctx, registered, done } = await install('dmg-copie', 'duckstation-mac-release.dmg', image(), tools);
    await assert.rejects(done, /échec simulé/);
    assert.deepEqual(
      tools.hdiutil().map((a) => a[0]),
      ['attach', 'detach'],
    );
    assert.equal(fs.existsSync(tools.mounts[0]), false);
    assert.deepEqual(registered, []);
    assert.deepEqual(ctx.meta, {});
  });

  it('`.dmg` : un démontage refusé est forcé', async () => {
    const tools = fakeTools({ fail: (_tool, args) => args[0] === 'detach' && args[1] !== '-force' });
    const { done } = await install('dmg-force', 'duckstation-mac-release.dmg', image(), tools);
    await done;
    assert.deepEqual(tools.hdiutil().at(-1), ['detach', '-force', tools.mounts[0]]);
    assert.equal(fs.existsSync(tools.mounts[0]), false);
  });

  it('`.dmg` qui ne se monte pas : l’installation échoue, le démontage est tout de même tenté', async () => {
    const tools = fakeTools({ fail: (tool) => tool === TOOLS.hdiutil });
    const { done } = await install('dmg-abime', 'duckstation-mac-release.dmg', image(), tools);
    await assert.rejects(done, /échec simulé/);
    assert.deepEqual(
      tools.hdiutil().map((a) => a[0]),
      ['attach', 'detach', 'detach'],
    );
  });

  it('archive sans le `.app` attendu : programme introuvable', async () => {
    const content = makeArchive('a.zip', (d) => void makeApp(d, 'Autre'));
    const { registered, done } = await install('autre', 'duckstation-mac-release.zip', content);
    await assert.rejects(done, /introuvable/);
    assert.deepEqual(registered, []);
  });

  /** Le seul appel à `xattr` : la marque d'un téléchargement, sur le `.app` installé. */
  function assertQuarantined(tools: ReturnType<typeof fakeTools>, app: string) {
    const [args, ...others] = tools.xattr();
    assert.deepEqual(others, []);
    assert.deepEqual(args.toSpliced(4, 1), ['-w', '-r', '-s', 'com.apple.quarantine', app]);
    assert.match(args[4], /^0083;[0-9a-f]{8};Mire;$/);
    assert.ok(Math.abs(Number.parseInt(args[4].split(';')[1], 16) - Date.now() / 1000) < 60);
  }

  it('quarantaine posée sur le `.app` installé, même avec des fichiers en lecture seule', async () => {
    assert.equal(quarantineValue(0x60000000 * 1000), '0083;60000000;Mire;');
    const content = makeArchive('a.tar.gz', (d) => {
      appContent(d);
      fs.chmodSync(path.join(d, 'DuckStation.app', 'Contents', 'Info.plist'), 0o444);
    });
    const { dir, done, tools } = await install('marque', 'duckstation-mac-release.tar.gz', content);
    await done;
    assertQuarantined(tools, path.join(dir, 'DuckStation.app'));
  });

  it('quarantaine impossible : installation annulée, `.app` retiré, rien n’est enregistré', async () => {
    const tools = fakeTools({ fail: (tool) => tool === TOOLS.xattr });
    const { ctx, registered, dir, done } = await install('sans-marque', 'duckstation-mac-release.zip', makeArchive('a.zip', appContent), tools);
    await assert.rejects(done, /n’a pas pu demander à macOS de vérifier DuckStation : il n’est pas installé/);
    assert.equal(fs.existsSync(path.join(dir, 'DuckStation.app')), false);
    assert.deepEqual(registered, []);
    assert.deepEqual(ctx.meta, {});
  });

  it('mise à jour sans quarantaine : l’émulateur n’est plus compté comme installé', async () => {
    mockRelease('stenzek/duckstation', 'v1', { 'duckstation-mac-release.zip': makeArchive('a.zip', appContent) });
    let refuse = false;
    const tools = fakeTools({ fail: (tool) => refuse && tool === TOOLS.xattr });
    const emu = read()!;
    let config = { emulators: [] as unknown[] };
    const dataDir = path.join(root, 'maj');
    const store = createStore({
      dataDir,
      defaultRomsRoot: path.join(dataDir, 'roms'),
      getConfig: () => config,
      saveConfig: (next) => (config = next),
      onProgress: () => {},
      extract: archive.extract,
      emulators: () => [emu],
      platform: 'darwin',
      run: tools.run,
    });
    const installed = () => store.catalog().emulators[0].installed;
    assert.equal((await store.install('duckstation')).ok, true);
    assert.equal(installed(), true);
    refuse = true;
    assert.equal((await store.install('duckstation')).ok, false);
    assert.equal(installed(), false);
  });

  it('autre format : refusé, sans rien lancer', async () => {
    const tools = fakeTools();
    const { done } = await install('sept', 'duckstation-mac-release.7z', new Uint8Array([1, 2, 3]), tools);
    await assert.rejects(done, /ne sait pas ouvrir ce fichier : duckstation-mac-release\.7z/);
    assert.deepEqual(tools.calls, []);
    await assert.rejects(extractMacArchive('a.pkg', path.join(root, 'pkg'), { pattern: /x/, tmpRoot: root, run: tools.run }), /a\.pkg/);
  });
});

describe('exécutable d’un `.app`', { skip }, () => {
  const fresh = () => fs.mkdtempSync(path.join(root, 'app-'));
  const find = (app: string, tools = fakeTools()) => appExecutable(app, { tmpRoot: path.join(root, 'tmp-plist'), run: tools.run });
  const binary = (app: string, name: string) => path.join(app, 'Contents', 'MacOS', name);

  it('celui que désigne `Info.plist`, entités comprises', async () => {
    const app = makeApp(fresh(), 'A', { info: plist('Tom &amp; Jerry'), files: ['autre', 'Tom & Jerry'] });
    assert.equal(await find(app), binary(app, 'Tom & Jerry'));
  });

  it('`Info.plist` binaire : converti par `plutil`, sans toucher au `.app`', async () => {
    const app = makeApp(fresh(), 'B', { info: `bplist00${plist('b')}`, files: ['a', 'b'] });
    const tools = fakeTools();
    assert.equal(await find(app, tools), binary(app, 'b'));
    assert.deepEqual(tools.calls[0].slice(0, 4), [TOOLS.plutil, '-convert', 'xml1', '-o']);
    assert.equal(fs.readFileSync(path.join(app, 'Contents', 'Info.plist'), 'utf8').slice(0, 8), 'bplist00');
    assert.deepEqual(fs.readdirSync(path.join(root, 'tmp-plist')), []);
  });

  it('sans `Info.plist`, ou sans nom lisible : le seul fichier de `Contents/MacOS`', async () => {
    for (const info of [undefined, plist(), plist('absent'), 'bplist00 illisible']) {
      const app = makeApp(fresh(), 'C', { info, files: ['seul', '.DS_Store'] });
      assert.equal(await find(app), binary(app, 'seul'), info);
    }
  });

  it('plusieurs fichiers sans nom, ou aucun : rien', async () => {
    assert.equal(await find(makeApp(fresh(), 'D', { files: ['a', 'b'] })), null);
    assert.equal(await find(makeApp(fresh(), 'E', { files: [] })), null);
    assert.equal(await find(path.join(root, 'absent.app')), null);
  });

  it('jamais un programme hors du `.app` (chemin dans `Info.plist`, lien symbolique)', async () => {
    const dir = fresh();
    fs.writeFileSync(path.join(dir, 'dehors'), 'x');
    const traversal = makeApp(dir, 'F', { info: plist('../../../dehors'), files: ['a', 'b'] });
    assert.equal(await find(traversal), null);
    const linked = makeApp(dir, 'G', { info: plist('lien'), files: [] });
    fs.symlinkSync(path.join(dir, 'dehors'), binary(linked, 'lien'));
    assert.equal(await find(linked), null);
  });

  it('outil du système en échec : erreur', async () => {
    await assert.rejects(runTool(process.execPath, ['-e', 'process.exit(3)']), /code 3/);
    await runTool(process.execPath, ['-e', '']);
  });
});

describe('RetroArch sous macOS', { skip }, () => {
  // Les données publiées, avec les clés `macos` à ajouter à `mire.emulator.retroarch`.
  const published = emulatorEntry('retroarch').data as Record<string, any>;
  const data = {
    ...published,
    program: { ...published.program, macos: 'RetroArch.app' },
    bios: { ...published.bios, macos: ['appData', 'RetroArch', 'system'] },
  };
  const identity = { id: 'retroarch', name: 'RetroArch', texts: { desc: 'd', bios: 'b' } };
  const buildbot = 'https://buildbot.libretro.com';

  it('image disque universelle, cœurs de l’architecture, consoles créées', async () => {
    const dmg = makeArchive('image.tar.gz', (d) => void makeApp(d, 'RetroArch', { info: plist('RetroArch') }));
    const core = makeArchive('core.zip', (d) => fs.writeFileSync(path.join(d, 'fceumm_libretro.dylib'), 'coeur'));
    const urls = {
      [`${buildbot}/stable/1.21.0/apple/osx/universal/RetroArch_Metal.dmg`]: dmg,
      [`${buildbot}/nightly/apple/osx/arm64/latest/fceumm_libretro.dylib.zip`]: core,
    };
    const requested = mockRelease('libretro/RetroArch', 'v1.21.0', {}, urls);
    const tools = fakeTools();
    const { ctx, registered } = context('retroarch', tools.run);
    await installRetroArch(ctx, readEmulatorData(identity, data)!, ['nes']);
    const dir = path.join(ctx.emuRoot, 'retroarch');
    const coreFile = path.join(dir, 'cores', 'fceumm_libretro.dylib');
    assert.equal(fs.readFileSync(coreFile, 'utf8'), 'coeur');
    assert.deepEqual(registered, [{ exe: path.join(dir, 'RetroArch.app', 'Contents', 'MacOS', 'RetroArch'), args: [['-f', '-L', coreFile, '{rom}']] }]);
    for (const url of Object.keys(urls)) assert.ok(requested.includes(url), url);
    assert.deepEqual(
      tools.hdiutil().map((a) => a[0]),
      ['attach', 'detach'],
    );
    assert.equal(tools.xattr()[0].at(-1), path.join(dir, 'RetroArch.app'));
    // Une console de plus : le programme déjà installé n'est pas marqué de nouveau (macOS a pu l'approuver).
    await installRetroArch(ctx, readEmulatorData(identity, data)!, ['nes']);
    assert.equal(tools.xattr().length, 1);
  });

  it('données sans `macos` : refusé avant tout téléchargement', async () => {
    const requested = mockRelease('libretro/RetroArch', 'v1.21.0', {});
    const { ctx } = context('retroarch-sans', fakeTools().run);
    await assert.rejects(installRetroArch(ctx, readEmulatorData(identity, published)!, ['nes']), /pas proposé pour ce système/);
    assert.deepEqual(requested, []);
  });
});

describe('boutique sous macOS', () => {
  const store = (emulators: StoreEmulator[]) =>
    createStore({
      dataDir: path.join(root, 'store'),
      defaultRomsRoot: path.join(root, 'roms'),
      getConfig: () => ({ emulators: [] }),
      saveConfig: () => {},
      onProgress: () => {},
      extract: archive.extract,
      emulators: () => emulators,
      platform: 'darwin',
    });

  it('propose les émulateurs décrits pour macOS, pas les autres', () => {
    const other = { ...read({ program: { windows: 'duckstation-qt.exe' } })!, id: 'autre' };
    const catalog = store([read()!, other]).catalog();
    assert.equal(catalog.platform, 'darwin');
    assert.deepEqual(
      catalog.emulators.map((e) => e.available),
      [true, false],
    );
  });

  const loc = read()!.bios!;
  const opts = { platform: 'darwin' as const, emuRoot: '/emus', paths: { home: '/Users/a' }, env: {}, exists: () => false };

  it('BIOS dans `Application Support`', () => {
    assert.equal(biosDir('duckstation', loc, opts), path.join('/Users/a', 'Library', 'Application Support', 'DuckStation', 'bios'));
    assert.equal(biosDir('duckstation', { win32: loc.win32, linux: loc.linux }, opts), null);
  });

  it('mode portable à côté du `.app`, jamais dedans', () => {
    const portable = { ...loc, portable: { markers: ['portable.txt'], dir: ['bios'] } };
    const exe = path.join('/emus', 'duckstation', 'DuckStation.app', 'Contents', 'MacOS', 'DuckStation');
    const marker = path.join('/emus', 'duckstation', 'portable.txt');
    assert.equal(biosDir('duckstation', portable, { ...opts, exe, exists: (f) => f === marker }), path.join('/emus', 'duckstation', 'bios'));
  });
});
