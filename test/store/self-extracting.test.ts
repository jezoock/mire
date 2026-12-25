// Émulateur livré dans un `.exe` auto-extractible (P7-09, MAME) : extrait avec 7za quand ses données le déclarent,
// gardé tel quel sinon. L'archive d'essai est fabriquée ici (un faux programme, puis une archive 7z).
import '../i18n/french-default.ts';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createArchive } from '../../src/main/archive/index.ts';
import type { StoreEmulator } from '../../src/main/store/catalog/index.ts';
import { readEmulatorData } from '../../src/main/store/catalog/read.ts';
import type { InstallContext } from '../../src/main/store/installers/files.ts';
import { installStandalone } from '../../src/main/store/installers/standalone.ts';

const { path7za } = createRequire(import.meta.url)('7zip-bin') as { path7za: string };

const REPO = 'https://github.com/mamedev/mame';
const ASSET = 'mame0282b_x64.exe';
const DATA = {
  kind: 'emulator',
  site: 'https://www.mamedev.org',
  source: { github: 'mamedev/mame', files: { windows: 'mame*_x64.exe' } },
  program: { windows: 'mame.exe' },
  args: ['{rom}'],
  // Une console du cœur : « MAME » est ajoutée par le plugin, absent ici.
  consoles: [{ id: 'ps1', libretro: 'Sony - PlayStation', folder: 'PlayStation', extensions: ['.cue'] }],
};
const read = (extra: object = {}): StoreEmulator => readEmulatorData({ id: 'mame', name: 'MAME', texts: { desc: 'd', bios: 'b' } }, { ...DATA, ...extra })!;

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-sfx-'));
const realFetch = globalThis.fetch;
const archive = createArchive({ sevenZipPath: path7za, copyPath: path.join(root, 'bin', '7za') });
let sfx: Uint8Array<ArrayBuffer>;

before(() => {
  const src = path.join(root, 'src');
  fs.mkdirSync(path.join(src, 'roms'), { recursive: true });
  fs.writeFileSync(path.join(src, 'mame.exe'), 'programme');
  fs.writeFileSync(path.join(src, 'roms', 'lisez-moi.txt'), 'roms');
  if (process.platform !== 'win32') fs.chmodSync(path7za, 0o755);
  const sevenZ = path.join(root, 'mame.7z');
  execFileSync(path7za, ['a', '-y', sevenZ, 'mame.exe', 'roms'], { cwd: src, stdio: 'ignore' });
  // Comme un module auto-extractible : un programme (en-tête `MZ`) précède l'archive.
  sfx = new Uint8Array(Buffer.concat([Buffer.from('MZ'), Buffer.alloc(4096, 0x90), fs.readFileSync(sevenZ)]));
});

after(() => {
  globalThis.fetch = realFetch;
  fs.rmSync(root, { recursive: true, force: true });
});

/** GitHub simulé : la dernière version publie un seul fichier, au contenu donné. */
function mockRelease(asset: string, content: Uint8Array<ArrayBuffer>) {
  globalThis.fetch = (async (url: string | URL) => {
    const u = String(url);
    if (u === `${REPO}/releases/latest`) return new Response(null, { status: 302, headers: { location: `${REPO}/releases/tag/mame0282` } });
    if (u === `${REPO}/releases/expanded_assets/mame0282`) return new Response(`<a href="/mamedev/mame/releases/download/mame0282/${asset}">`);
    if (u === `${REPO}/releases/download/mame0282/${asset}`) return new Response(content, { headers: { 'content-length': String(content.length) } });
    throw new Error(`accès réseau inattendu : ${u}`);
  }) as typeof fetch;
}

/** Installation sous Windows (le cas de MAME), quelle que soit la machine de test. */
function context(name: string) {
  const extracted: string[] = [];
  const registered: string[] = [];
  const ctx: InstallContext = {
    platform: 'win32',
    emuRoot: path.join(root, name, 'emulators'),
    tmpRoot: path.join(root, name, 'tmp'),
    meta: {},
    extract: (file, dir) => (extracted.push(path.basename(file)), archive.extract(file, dir)),
    progress: () => {},
    registerConsoles: (_emu, _systems, exe) => void registered.push(exe),
  };
  const dir = path.join(ctx.emuRoot, 'mame');
  return { ctx, dir, extracted, registered };
}

describe('émulateur livré dans un `.exe` auto-extractible', () => {
  it('déclaration : `selfExtracting: true` seulement', () => {
    assert.equal(read({ selfExtracting: true }).selfExtracting, true);
    for (const v of [undefined, false, 'true', 1, {}]) assert.equal(read({ selfExtracting: v }).selfExtracting, undefined, String(v));
  });

  it('déclaré : extrait avec 7za, programme trouvé, `.exe` téléchargé retiré', async () => {
    mockRelease(ASSET, sfx);
    const { ctx, dir, extracted, registered } = context('declare');
    await installStandalone(ctx, read({ selfExtracting: true }));
    assert.deepEqual(extracted, [ASSET]);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['mame.exe', 'roms']);
    assert.equal(fs.readFileSync(path.join(dir, 'mame.exe'), 'utf8'), 'programme');
    assert.deepEqual(registered, [path.join(dir, 'mame.exe')]);
    assert.deepEqual(fs.readdirSync(ctx.tmpRoot), []);
  });

  it('non déclaré : pas extrait, le `.exe` est gardé tel quel', async () => {
    mockRelease(ASSET, sfx);
    const { ctx, dir, extracted, registered } = context('non-declare');
    await assert.rejects(installStandalone(ctx, read()), /introuvable/);
    assert.deepEqual(extracted, []);
    assert.deepEqual(registered, []);
    assert.deepEqual(fs.readdirSync(dir), [ASSET]);
    assert.deepEqual(new Uint8Array(fs.readFileSync(path.join(dir, ASSET))), sfx);
  });

  it('déclaré mais sans archive dedans : l’installation échoue, rien n’est enregistré', async () => {
    mockRelease(ASSET, new Uint8Array(Buffer.from('MZ pas une archive')));
    const { ctx, registered } = context('abime');
    await assert.rejects(installStandalone(ctx, read({ selfExtracting: true })), /Extraction impossible/);
    assert.deepEqual(registered, []);
    assert.deepEqual(ctx.meta, {});
  });
});
