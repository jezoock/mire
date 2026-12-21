'use strict';
/**
 * Identifiants d'un emplacement (P6-12a), de bout en bout dans Electron : un emplacement de la bibliothèque protégé par
 * un mot de passe (fichier des identifiants posé à la main, comme après une saisie) ; la page de l'interface lit une
 * image sous son adresse (le cœur ajoute `Authorization` par la session de la fenêtre), pas au-dessus, et l'en-tête ne
 * suit pas une redirection vers une autre origine. La configuration rendue dit seulement qu'il y en a ; l'emplacement
 * retiré, ses identifiants partent. Jeton d'un serveur Jellyfin (P6-09a) : ajouté de même, dans `X-Emby-Token`.
 * Lancement : npm run test:e2e, ou seul : node --test test/e2e/credentials.e2e.js après npm run build (sous Linux sans
 * écran : xvfb-run -a -s "-screen 0 1920x1080x24" …). Le `fetch` de Node est coupé hors de la boucle locale (offline.js).
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { _electron: electron } = require('playwright-core');

const ROOT = path.join(__dirname, '..', '..');
// Image PNG de 1 × 1.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const AUTH = `Basic ${Buffer.from('moi:mot de passe').toString('base64')}`;
const TOKEN = '0123456789abcdef0123456789abcdef';

const seen = [];
let tmp;
let dav;
let other;
let jellyfin;
let base;
let jf;
let app;
let page;

const listen = (handler) =>
  new Promise((resolve) => {
    const s = http.createServer(handler);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });

/** Charge une image dans la page ; `ok` si elle s'affiche. */
const load = (src) =>
  page.evaluate(
    (s) =>
      new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve('ok');
        img.onerror = () => resolve('erreur');
        img.src = s;
      }),
    src,
  );

describe('identifiants d’un emplacement (P6-12a)', () => {
  before(async () => {
    other = await listen((req, res) => {
      seen.push(['autre', req.url, req.headers.authorization ?? null]);
      res.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
    });
    dav = await listen((req, res) => {
      seen.push(['dav', req.url, req.headers.authorization ?? null]);
      if (req.url === '/dav/vers-ailleurs.png') return res.writeHead(302, { location: `http://127.0.0.1:${other.address().port}/vol.png` }).end();
      if (req.headers.authorization !== AUTH) return res.writeHead(401, { 'www-authenticate': 'Basic realm="Mire"' }).end();
      return res.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
    });
    jellyfin = await listen((req, res) => {
      seen.push(['jellyfin', req.url, req.headers['x-emby-token'] ?? null, req.headers.authorization ?? null]);
      if (req.url === '/jf/vers-ailleurs.png') return res.writeHead(302, { location: `http://127.0.0.1:${other.address().port}/vol-jf.png` }).end();
      if (req.headers['x-emby-token'] !== TOKEN) return res.writeHead(401).end();
      return res.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
    });
    base = `http://127.0.0.1:${dav.address().port}/dav`;
    jf = `http://127.0.0.1:${jellyfin.address().port}/jf`;
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-e2e-credentials-'));
    const data = path.join(tmp, 'data');
    fs.mkdirSync(data, { recursive: true });
    const config = {
      version: 10,
      library: {
        sources: [
          { id: 'dav', kind: 'image', location: base, protocol: 'webdav' },
          { id: 'jf', kind: 'video', location: jf, protocol: 'jellyfin' },
        ],
      },
    };
    fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
    // Rangés sans chiffrement (comme quand le système ne chiffre pas) : lisibles quel que soit le trousseau de la machine.
    const secret = JSON.stringify({ user: 'moi', password: 'mot de passe' });
    const token = JSON.stringify({ scheme: 'jellyfin', token: TOKEN });
    const locations = { [base]: { $secret: secret, encrypted: false }, [jf]: { $secret: token, encrypted: false } };
    fs.writeFileSync(path.join(data, 'library-credentials.json'), JSON.stringify({ version: 1, locations }));
    app = await electron.launch({
      cwd: ROOT,
      args: ['-r', path.join(__dirname, 'offline.js'), ROOT, '--no-sandbox'],
      env: { ...process.env, MIRE_USER_DATA: data },
      timeout: 60000,
    });
    app.process().stderr.on('data', (d) => process.stderr.write(d));
    page = await app.firstWindow();
    await page.waitForFunction(() => !!window.api);
  });

  after(async () => {
    await app?.close();
    dav?.close();
    other?.close();
    jellyfin?.close();
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('la page lit une image sous l’adresse de l’emplacement, avec les identifiants ajoutés par le cœur', async () => {
    assert.equal(await load(`${base}/photo.png`), 'ok');
    assert.deepEqual(seen.at(-1), ['dav', '/dav/photo.png', AUTH]);
  });

  it('jamais au-dessus du chemin de l’emplacement, ni après une redirection vers une autre origine', async () => {
    assert.equal(await load(`http://127.0.0.1:${dav.address().port}/autre.png`), 'erreur');
    assert.deepEqual(seen.at(-1), ['dav', '/autre.png', null]);
    await load(`${base}/vers-ailleurs.png`);
    assert.deepEqual(seen.slice(-2), [
      ['dav', '/dav/vers-ailleurs.png', AUTH],
      ['autre', '/vol.png', null],
    ]);
  });

  it('serveur Jellyfin (P6-09a) : le jeton dans X-Emby-Token sous son adresse, jamais après une redirection ailleurs', async () => {
    assert.equal(await load(`${jf}/Items/42/Images/Primary`), 'ok');
    assert.deepEqual(seen.at(-1), ['jellyfin', '/jf/Items/42/Images/Primary', TOKEN, null]);
    assert.equal(await load(`http://127.0.0.1:${jellyfin.address().port}/System/Info`), 'erreur');
    assert.deepEqual(seen.at(-1), ['jellyfin', '/System/Info', null, null]);
    await load(`${jf}/vers-ailleurs.png`);
    assert.deepEqual(seen.slice(-2), [
      ['jellyfin', '/jf/vers-ailleurs.png', TOKEN, null],
      ['autre', '/vol-jf.png', null],
    ]);
  });

  it('l’interface sait seulement qu’il y en a', async () => {
    const { config } = await page.evaluate(() => window.api.getConfig());
    assert.deepEqual(config.library.sources, [
      { id: 'dav', kind: 'image', location: base, protocol: 'webdav', credentials: true },
      { id: 'jf', kind: 'video', location: jf, protocol: 'jellyfin', credentials: true },
    ]);
    assert.ok(!JSON.stringify(config).includes('mot de passe') && !JSON.stringify(config).includes(TOKEN));
  });

  it('l’emplacement retiré emporte ses identifiants', async () => {
    await page.evaluate(async () => {
      const { config } = await window.api.getConfig();
      await window.api.saveConfig({ ...config, library: { ...config.library, sources: [] } });
    });
    const stored = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'library-credentials.json'), 'utf8'));
    assert.deepEqual(stored.locations, {});
    assert.equal(await load(`${base}/photo-2.png`), 'erreur');
    assert.deepEqual(seen.at(-1), ['dav', '/dav/photo-2.png', null]);
    assert.equal(await load(`${jf}/Items/43/Images/Primary`), 'erreur');
    assert.deepEqual(seen.at(-1), ['jellyfin', '/jf/Items/43/Images/Primary', null, null]);
  });
});
