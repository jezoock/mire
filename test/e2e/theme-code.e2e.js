'use strict';
/**
 * Thème avec son propre code (P4-27a), de bout en bout : le thème d'essai (test/fixtures/themes/org.exemple.theme-neon),
 * posé comme un plugin installé dans un dossier de données temporaire (MIRE_USER_DATA), est choisi dans la
 * configuration. Son cadre dessine son menu et son accueil à partir du catalogue lu par l'API ; il n'a ni `window.api`,
 * ni accès au parent ; la CSP de son cadre bloque un hôte non déclaré et le script en ligne ; le protocole
 * `mire-theme://` refuse `..`, les liens et les autres thèmes ; la navigation du cadre reste sur son thème ; le mode
 * secours passe malgré un cadre qui avale toutes les touches, et l'explorateur s'affiche à la place du cadre.
 * Version 2 (P4-27b) : le cadre reçoit le clavier, les touches reçues par Mire et la manette ; Affichage reste au cœur ;
 * le thème ouvre un élément, lance une lecture et la pilote ; il reçoit les images des éléments par des adresses du
 * cœur, garde son stockage d'un chargement à l'autre et lit ses réglages déclarés.
 * Lancement : npm run test:e2e, ou seul après npm run build (sous Linux sans écran : xvfb-run -a …).
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const esbuild = require('esbuild');
const { _electron: electron } = require('playwright-core');

const ROOT = path.join(__dirname, '..', '..');
const FIXTURES = path.join(__dirname, 'fixtures');
const THEME = path.join(ROOT, 'test', 'fixtures', 'themes', 'org.exemple.theme-neon');
const THEME_URL = 'mire-theme://neon/web/index.html';

let tmp;
let app;
let page;
let proxy;
const chromiumRequests = [];

function startProxy() {
  const server = http.createServer((req, res) => {
    chromiumRequests.push(req.url);
    res.writeHead(403).end();
  });
  server.on('connect', (req, socket) => {
    chromiumRequests.push(`https://${req.url}`);
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function prepareData() {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-e2e-theme-code-'));
  const fixtures = path.join(tmp, 'fixtures');
  const data = path.join(tmp, 'data');
  fs.cpSync(FIXTURES, fixtures, { recursive: true });
  // Une vraie vidéo dans la bibliothèque : le thème la lance (P4-27b).
  fs.copyFileSync(path.join(FIXTURES, 'media', 'Démonstration.webm'), path.join(fixtures, 'bibliotheque', 'Vidéos', 'Démonstration.webm'));
  // Son affiche (image du même nom) : servie au thème par une adresse du cœur.
  fs.copyFileSync(path.join(FIXTURES, 'bibliotheque', 'Images', 'Vacances', 'Plage.png'), path.join(fixtures, 'bibliotheque', 'Vidéos', 'Démonstration.png'));
  fs.mkdirSync(data, { recursive: true });
  const prefix = JSON.stringify(fixtures).slice(1, -1);
  const config = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'config.json'), 'utf8').replaceAll('@FIXTURES@', prefix));
  config.ui = { ...config.ui, pageTheme: 'neon' };
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config, null, 2));
  // Le thème, installé à la main (userData/plugins/<id>/<version>/), avec le client du SDK construit à côté de son code.
  const dir = path.join(data, 'plugins', 'org.exemple.theme-neon', '1.0.0');
  fs.cpSync(THEME, dir, { recursive: true });
  esbuild.buildSync({
    entryPoints: [path.join(ROOT, 'packages', 'plugin-sdk', 'src', 'theme-client.ts')],
    outfile: path.join(dir, 'web', 'mire-theme-client.js'),
    bundle: true,
    format: 'esm',
    logLevel: 'silent',
  });
  // Lien vers un fichier du thème lui-même : refusé quand même par le protocole.
  fs.symlinkSync('style.css', path.join(dir, 'web', 'lien.css'));
  return data;
}

before(async () => {
  proxy = await startProxy();
  const data = prepareData();
  app = await electron.launch({
    cwd: ROOT,
    args: [ROOT, '--no-sandbox', `--proxy-server=http://127.0.0.1:${proxy.address().port}`],
    env: { ...process.env, MIRE_USER_DATA: data, TZ: 'Europe/Paris' },
    timeout: 60000,
  });
  app.process().stderr.on('data', (d) => process.stderr.write(d));
  page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().startsWith('mire-plugin:'));
    win.setFullScreen(false);
    win.setContentSize(1600, 900);
  });
});

after(async () => {
  await app?.close();
  proxy?.close();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

const themeFrame = () => page.frames().find((f) => f.url().startsWith('mire-theme://neon/'));

async function until(check, { timeout = 30000 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Attente dépassée (${timeout} ms) : ${check.toString().slice(0, 160)}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** Requête `mire-theme://` faite par le processus principal, sur la session de la fenêtre : son statut. */
const status = (url) => app.evaluate(async ({ session }, u) => (await session.defaultSession.fetch(u)).status, url);

describe('Thème avec son propre code', () => {
  it('le cadre isolé remplace l’accueil et dessine son menu et son accueil à partir du catalogue', async () => {
    const iframe = page.locator('iframe.mire-theme-frame');
    await iframe.waitFor({ timeout: 30000 });
    assert.equal(await iframe.getAttribute('sandbox'), 'allow-scripts');
    assert.equal(await iframe.getAttribute('allow'), 'gamepad; autoplay; fullscreen');
    assert.equal(await iframe.getAttribute('src'), THEME_URL);
    assert.equal(await page.evaluate(() => document.body.dataset.codeTheme), 'neon');
    assert.equal(await page.locator('mire-app .app').evaluate((el) => el.inert), true);
    const frame = await until(themeFrame);
    // Menu : les pages épinglées ; accueil : une rangée par page, avec les éléments du catalogue.
    await frame.locator('#menu button', { hasText: 'Films' }).waitFor({ timeout: 30000 });
    await frame.locator('#home li', { hasText: 'Voyage dans la Lune' }).waitFor({ timeout: 30000 });
    const ids = await frame.locator('#home li[data-element]').evaluateAll((els) => els.map((e) => e.dataset.element));
    assert.ok(ids.length > 0 && ids.every((id) => /^e[0-9a-f]{32}$/.test(id)), 'identifiants opaques');
    const html = await frame.locator('body').innerHTML();
    assert.doesNotMatch(html, /mire-e2e-theme-code|media:|local:/, 'aucun chemin ni clé du catalogue');
  });

  it('le cadre n’a ni window.api ni window.mire, ni accès au parent ; sa CSP bloque le script en ligne et un hôte non déclaré', async () => {
    const frame = themeFrame();
    const probes = JSON.parse(await until(() => frame.evaluate(() => document.body.dataset.probes)));
    assert.equal(probes.version, 2);
    assert.equal(probes.api, 'undefined');
    assert.equal(probes.mire, 'undefined');
    assert.equal(probes.parent, 'blocked');
    assert.equal(probes.top, 'blocked');
    assert.equal(probes.origin, 'null');
    assert.ok(
      probes.cspBlocked.some((u) => u.startsWith('https://non-declare.exemple.com')),
      `hôte non déclaré bloqué : ${probes.cspBlocked}`,
    );
    assert.ok(!probes.cspBlocked.some((u) => u.includes('api.exemple.org')), 'hôte déclaré permis');
    assert.equal(await frame.evaluate(() => document.body.dataset.inline), undefined, 'script en ligne bloqué');
    // L'hôte déclaré a bien été demandé (au proxy du test, qui refuse tout) ; l'autre jamais.
    assert.ok(chromiumRequests.some((u) => u.includes('api.exemple.org')));
    assert.ok(!chromiumRequests.some((u) => u.includes('non-declare.exemple.com')));
  });

  it('mire-theme:// refuse `..`, les liens, les types inconnus et les autres thèmes', async () => {
    assert.equal(await status(THEME_URL), 200);
    assert.equal(await status('mire-theme://neon/web/..%2Fmire-plugin.json'), 403);
    assert.equal(await status('mire-theme://neon/web/lien.css'), 403);
    assert.equal(await status('mire-theme://neon/i18n/fr.json'), 200);
    assert.equal(await status('mire-theme://autre/web/index.html'), 404);
    assert.equal(await status('mire-theme://mire/index.html'), 404);
  });

  it('la navigation du cadre reste sur son thème', async () => {
    const frame = themeFrame();
    await frame.evaluate(() => {
      location.href = 'mire-theme://autre/web/index.html';
    });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('iframe.mire-theme-frame').evaluate((f) => f.contentWindow !== null), true);
    assert.ok(themeFrame(), 'le cadre est toujours sur mire-theme://neon/');
    assert.ok(!page.frames().some((f) => f.url().startsWith('mire-theme://autre/')));
  });

  it('un message de Mire passe par-dessus le cadre', async () => {
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().startsWith('mire-plugin:'));
      win.webContents.send('plugins:continuity-changed', { notice: 'Message par-dessus le thème', items: [] });
    });
    const toast = page.locator('#toast, ds-toast', { hasText: 'Message par-dessus le thème' }).first();
    await toast.waitFor({ timeout: 10000 });
    const onTop = await toast.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && !hit.closest('iframe') && el.contains(hit);
    });
    assert.equal(onTop, true);
  });

  it('le mode secours passe malgré un cadre qui avale les touches ; l’explorateur s’affiche à la place du cadre', async () => {
    const frame = themeFrame();
    await frame.locator('#menu button').first().focus();
    await frame.evaluate(() => document.activeElement?.tagName).then((tag) => assert.equal(tag, 'BUTTON'));
    // Le cadre reçoit bien les touches ordinaires (et les avale).
    await page.keyboard.press('ArrowDown');
    await until(() => frame.evaluate(() => Number(document.body.dataset.keys ?? 0) > 0));
    // Touche envoyée par la fenêtre, comme le clavier (et non injectée dans la page) : le focus est dans le cadre, qui
    // avale tout ; le processus principal la lit avant (`before-input-event`).
    await app.evaluate(({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().startsWith('mire-plugin:')).webContents;
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode: 'E', modifiers: ['control', 'shift'] });
    });
    await until(() => page.evaluate(() => document.body.dataset.section === 'explorer'), { timeout: 10000 });
    await page
      .locator('#view mire-rescue mire-rescue-view .mire-rescue-view__message', { hasText: 'Explorateur ouvert par le raccourci du mode secours.' })
      .waitFor({ timeout: 10000 });
    assert.equal(await page.locator('iframe.mire-theme-frame').isHidden(), true);
    assert.equal(await page.evaluate(() => document.body.dataset.codeTheme), undefined);
    assert.equal(await page.locator('mire-app .app').evaluate((el) => el.inert), false);
  });

  // ---------- Version 2 (P4-27b) : entrées et actions ----------

  /** Bouton de la manette factice (lue par Mire à chaque image), pressé puis relâché. */
  const PAD = { a: 0, b: 1, down: 13, select: 8 };
  const padPress = async (button) => {
    await page.evaluate((n) => {
      window.__pad.buttons[n] = { pressed: true, value: 1 };
      return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    }, PAD[button]);
    await page.evaluate((n) => (window.__pad.buttons[n] = { pressed: false, value: 0 }), PAD[button]);
  };
  const inputs = () => themeFrame().evaluate(() => JSON.parse(document.body.dataset.inputs ?? '[]'));
  const section = () => page.evaluate(() => document.body.dataset.section);

  /** Retour à l'accueil : le cadre du thème s'affiche de nouveau. */
  async function backHome() {
    for (let n = 0; n < 6 && (await section()) !== 'home'; n++) {
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
    }
    await until(async () => (await section()) === 'home' && (await page.locator('iframe.mire-theme-frame').isVisible()));
  }

  it('de retour sur le thème, le cadre reçoit le clavier ; une touche reçue par Mire lui est transmise', async () => {
    await backHome();
    const frame = themeFrame();
    await until(() => frame.evaluate(() => document.body.dataset.visible === 'true'));
    await until(() => page.evaluate(() => document.activeElement?.matches('iframe.mire-theme-frame')));
    // Le focus revient à la page de Mire (clic sur un bord) : la touche suivante est transmise au thème, qui reprend le clavier.
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('ArrowRight');
    await until(async () => (await inputs()).some((i) => i.device === 'key' && i.key === 'ArrowRight'));
    await until(() => page.evaluate(() => document.activeElement?.matches('iframe.mire-theme-frame')));
    assert.equal(await section(), 'home', 'la touche n’a pas été traitée par Mire');
  });

  it('la manette est transmise au thème ; Affichage reste au cœur et ouvre les Réglages', async () => {
    await page.evaluate(() => {
      window.__pad = {
        id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)',
        index: 0,
        connected: true,
        mapping: 'standard',
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
        axes: [0, 0, 0, 0],
      };
      navigator.getGamepads = () => [window.__pad];
    });
    const frame = themeFrame();
    await frame.locator('#menu button').first().focus();
    await padPress('down');
    await until(async () => (await inputs()).some((i) => i.device === 'pad' && i.button === 'down'));
    // Le thème déplace son focus d'après le bouton reçu.
    assert.equal(await frame.evaluate(() => document.activeElement === document.querySelectorAll('button')[1]), true);
    await padPress('b');
    await until(async () => (await inputs()).some((i) => i.device === 'pad' && i.button === 'b'));
    assert.equal(await section(), 'home');
    await padPress('select');
    await until(async () => (await section()) === 'settings');
    assert.ok(!(await inputs()).some((i) => i.button === 'select'), 'Affichage n’est jamais transmis');
    assert.equal(await page.locator('iframe.mire-theme-frame').isHidden(), true);
    await until(() => frame.evaluate(() => document.body.dataset.visible === 'false'));
    await page.evaluate(() => {
      navigator.getGamepads = () => [];
      window.dispatchEvent(new Event('gamepaddisconnected'));
    });
    await backHome();
  });

  it('le thème lance une lecture et la pilote (pause, avance, volume, arrêt)', async () => {
    const frame = themeFrame();
    const player = page.locator('mire-video-player');
    assert.equal(await frame.evaluate(() => globalThis.themeTest.play('Démonstration')), true);
    await player.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForFunction(() => {
      const v = document.querySelector('mire-video-player video');
      return v && !v.paused && v.currentTime > 0;
    });
    const state = await frame.evaluate(() => globalThis.themeTest.mire.playback.state());
    assert.equal(state.kind, 'video');
    assert.equal(state.playing, true);
    assert.equal(state.title, 'Démonstration');
    assert.doesNotMatch(JSON.stringify(state), /mire-e2e-theme-code|media:/, 'aucun chemin');
    assert.equal(await frame.evaluate(() => globalThis.themeTest.mire.playback.pause()), true);
    await page.waitForFunction(() => document.querySelector('mire-video-player video').paused);
    await until(() => frame.evaluate(() => JSON.parse(document.body.dataset.playback ?? '{}').playing === false));
    assert.equal(await frame.evaluate(() => globalThis.themeTest.mire.playback.volume(0.5)), true);
    await page.waitForFunction(() => document.querySelector('mire-video-player video').volume === 0.5);
    const before = await page.evaluate(() => document.querySelector('mire-video-player video').currentTime);
    assert.equal(await frame.evaluate(() => globalThis.themeTest.mire.playback.seek(2)), true);
    await page.waitForFunction((t) => document.querySelector('mire-video-player video').currentTime > t + 1, before);
    assert.equal(await frame.evaluate(() => globalThis.themeTest.mire.playback.control('stop')), true);
    await player.waitFor({ state: 'hidden', timeout: 10000 });
    assert.equal((await frame.evaluate(() => globalThis.themeTest.mire.playback.state())).kind, null);
  });

  it('les actions du thème sont refusées quand un écran du cœur est affiché à sa place', async () => {
    const frame = themeFrame();
    assert.equal(await frame.evaluate(() => globalThis.themeTest.mire.screens.open('centre')), true);
    await until(async () => (await section()) === 'downloads');
    const refused = await frame.evaluate(() =>
      globalThis.themeTest.mire.screens.open('settings').then(
        () => 'ok',
        (e) => e.code,
      ),
    );
    assert.equal(refused, 'inactive');
    assert.equal(await section(), 'downloads');
    await backHome();
  });

  // ---------- Ressources (P4-27b) ----------

  it('les images des éléments arrivent par une adresse du cœur ; un autre thème ou un jeton inventé : 404', async () => {
    const frame = themeFrame();
    const poster = await frame.evaluate(async () => {
      const r = await globalThis.themeTest.mire.search('Démonstration');
      return r.groups.flatMap((g) => g.elements).find((e) => e.images?.poster)?.images.poster ?? null;
    });
    assert.match(poster ?? '', /^mire-theme:\/\/neon\/_core\/image\/[0-9a-f]{32}$/);
    const width = await frame.evaluate(
      (src) =>
        new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve(img.naturalWidth);
          img.onerror = () => resolve(-1);
          img.src = src;
        }),
      poster,
    );
    assert.ok(width > 0, 'l’image se charge dans le cadre');
    assert.equal(await status(poster), 200);
    assert.equal(await status(poster.replace('//neon/', '//autre/')), 404);
    assert.equal(await status(`mire-theme://neon/_core/image/${'0'.repeat(32)}`), 404);
  });

  it('le stockage du thème est gardé d’un chargement à l’autre ; ses réglages déclarés, sans les secrets', async () => {
    let frame = themeFrame();
    const before = Number(await until(() => frame.evaluate(() => document.body.dataset.visits)));
    assert.deepEqual(JSON.parse(await frame.evaluate(() => document.body.dataset.settings)), { accent: 'rose' });
    await frame.evaluate(() => location.reload());
    await until(async () => {
      frame = themeFrame();
      return Number(await frame?.evaluate(() => document.body.dataset.visits ?? 0).catch(() => 0)) === before + 1;
    });
    // Gardé par Mire, dans sa fenêtre, sous l'identifiant du thème ; le cadre n'y a pas accès.
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('mire.themeStorage.neon')).visites), before + 1);
    assert.equal(await frame.evaluate(() => typeof window.localStorage === 'object' && window.localStorage !== null).catch(() => false), false);
  });
});
