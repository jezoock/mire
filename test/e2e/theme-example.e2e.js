'use strict';
/**
 * Thème d'exemple avec code « Étagère » (P4-28), de bout en bout : le dossier `examples/themes/org.example.theme.etagere`,
 * copié tel quel dans le dossier de données du test (comme un plugin installé à la main, sans réseau), est choisi dans la
 * configuration. Au clavier et à la manette seulement, le parcours traverse chaque page de la bibliothèque factice
 * (jusqu'à ses regroupements), puis ouvre un film, une musique et un jeu : la lecture démarre, le jeu est demandé au cœur.
 * Une seule capture, celle du thème sur la page des films.
 * Lancement : npm run test:e2e, ou seul après npm run build (sous Linux sans écran : xvfb-run -a …).
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { _electron: electron } = require('playwright-core');
const { createMatcher, RENDER_ARGS } = require('./screenshots');
const { installFrenchPack } = require('./french-pack.js');

const ROOT = path.join(__dirname, '..', '..');
const FIXTURES = path.join(__dirname, 'fixtures');
const THEME = path.join(ROOT, 'examples', 'themes', 'org.example.theme.etagere');

let tmp;
let app;
let page;
let proxy;
let shots;

function startProxy() {
  const server = http.createServer((_req, res) => res.writeHead(403).end());
  server.on('connect', (_req, socket) => socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'));
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// Les faux programmes du dépôt sont des scripts `.sh`, que Windows ne lance pas. Dans la copie des fichiers d'essai :
// un jeu PC devient un script `.cmd` vide, confié au système ; l'émulateur, lancé directement (ce qui exclut un script),
// devient le Node du test avec un programme qui ne fait rien.
function windowsPrograms(config) {
  for (const game of config.games) {
    game.path = game.path.replace(/\.sh$/, '.cmd');
    fs.writeFileSync(game.path, '@exit /b 0\r\n');
  }
  for (const emulator of config.emulators) Object.assign(emulator, { path: process.execPath, args: ['--eval', '0', '{rom}'] });
}

function prepareData() {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-e2e-theme-example-'));
  const fixtures = path.join(tmp, 'fixtures');
  const data = path.join(tmp, 'data');
  fs.cpSync(FIXTURES, fixtures, { recursive: true });
  const library = path.join(fixtures, 'bibliotheque');
  // Un vrai film et un vrai morceau, avec l'affiche du film : la lecture démarre vraiment.
  fs.copyFileSync(path.join(FIXTURES, 'media', 'Démonstration.webm'), path.join(library, 'Vidéos', 'Démonstration.webm'));
  fs.copyFileSync(path.join(FIXTURES, 'bibliotheque', 'Images', 'Vacances', 'Plage.png'), path.join(library, 'Vidéos', 'Démonstration.png'));
  fs.copyFileSync(
    path.join(FIXTURES, 'media', 'Morceau un.opus'),
    path.join(library, 'Musique', 'Orchestre de démonstration', 'Premier album', 'Morceau un.opus'),
  );
  fs.mkdirSync(data, { recursive: true });
  const prefix = JSON.stringify(fixtures).slice(1, -1);
  const config = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'config.json'), 'utf8').replaceAll('@FIXTURES@', prefix));
  config.ui = { ...config.ui, pageTheme: 'etagere' };
  if (process.platform === 'win32') windowsPrograms(config);
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config, null, 2));
  // Le français n'est plus au cœur (P5-08c) : sans son pack, l'interface démarre en anglais.
  installFrenchPack(data);
  // Le dossier du thème, tel quel (hors tests et dépendances), posé comme un plugin installé : userData/plugins/<id>/<version>/.
  fs.cpSync(THEME, path.join(data, 'plugins', 'org.example.theme.etagere', '1.0.0'), {
    recursive: true,
    filter: (src) => !['test', 'node_modules'].includes(path.basename(src)),
  });
  return data;
}

before(async () => {
  shots = createMatcher(path.join(__dirname, '__screenshots__'));
  proxy = await startProxy();
  const data = prepareData();
  app = await electron.launch({
    cwd: ROOT,
    args: [ROOT, '--no-sandbox', ...RENDER_ARGS, `--proxy-server=http://127.0.0.1:${proxy.address().port}`],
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
  await page.clock.setFixedTime(new Date('2026-10-30T20:45:00+01:00'));
});

after(async () => {
  await app?.close();
  proxy?.close();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

const themeFrame = () => page.frames().find((f) => f.url().startsWith('mire-theme://etagere/'));

async function until(check, { timeout = 30000 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Attente dépassée (${timeout} ms) : ${check.toString().slice(0, 160)}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe('Thème d’exemple « Étagère »', () => {
  let frame;
  const key = (name) => page.keyboard.press(name);
  const shelf = () => frame.locator('#shelf');
  const depth = () =>
    frame
      .locator('#crumbs li')
      .count()
      .then((n) => n - 1);
  /** Carte qui a le focus dans le cadre (ou `null`). */
  const focusedCard = () =>
    frame.evaluate(() => {
      const a = document.activeElement;
      return a?.classList.contains('card') ? { name: a.querySelector('.card__name').textContent, kind: a.dataset.kind, index: Number(a.dataset.index) } : null;
    });
  /** Le niveau demandé est affiché : bon nombre de regroupements ouverts, étagère chargée. */
  const settled = (level) => until(async () => (await depth()) === level && (await shelf().getAttribute('aria-busy')) === 'false');
  const currentPage = () => frame.locator('#pages [aria-current="true"]').textContent();

  /** Revient à l'index par la touche Retour, puis choisit la page par les flèches haut et bas. */
  async function goPage(name) {
    for (let n = 0; n < 8 && !(await frame.evaluate(() => document.activeElement?.classList.contains('index__page'))); n++) await key('Escape');
    const names = await frame.locator('#pages button').allTextContents();
    const delta = names.indexOf(name) - names.indexOf(await currentPage());
    for (let n = 0; n < Math.abs(delta); n++) await key(delta > 0 ? 'ArrowDown' : 'ArrowUp');
    await until(async () => (await currentPage()) === name);
    await settled(0);
  }

  /** Entre dans l'étagère, puis avance jusqu'à la carte nommée. */
  async function reach(name) {
    if (!(await focusedCard())) await key('ArrowRight');
    for (let n = 0; n < 60 && (await focusedCard())?.name !== name; n++) await key('ArrowRight');
    assert.equal((await focusedCard())?.name, name);
  }

  /** Ouvre le regroupement qui a le focus. */
  async function stepIn() {
    const level = await depth();
    await key('Enter');
    await settled(level + 1);
    await until(async () => (await focusedCard())?.index === 0);
  }

  before(async () => {
    frame = await until(themeFrame);
    await until(() => frame.evaluate(() => document.body.dataset.ready));
  });

  it('le cadre isolé remplace l’accueil ; l’index propose toutes les pages, en langue de Mire', async () => {
    assert.equal(await page.locator('iframe.mire-theme-frame').getAttribute('sandbox'), 'allow-scripts');
    const names = await frame.locator('#pages button').allTextContents();
    for (const name of ['Films', 'Séries', 'Musique', 'Images', 'Jeux']) assert.ok(names.includes(name), `page ${name} : ${names}`);
    assert.equal(await frame.locator('#index-title').textContent(), 'Pages');
    assert.equal(await frame.evaluate(() => document.documentElement.lang), 'fr');
    assert.equal(await frame.evaluate(() => document.activeElement?.classList.contains('index__page')), true, 'le focus est sur l’index');
  });

  it('au clavier, parcourt toute la bibliothèque : chaque page, chaque regroupement, chaque élément', async () => {
    const seen = [];
    const levels = [];
    async function walk() {
      const total = Number(await shelf().getAttribute('data-total'));
      assert.equal(Number(await shelf().getAttribute('data-loaded')), total, 'tout le niveau est chargé');
      assert.equal(await frame.locator('#shelf .card').count(), total);
      levels.push(total);
      for (let i = 0; i < total; i++) {
        const card = await focusedCard();
        assert.equal(card?.index, i, 'le focus suit les flèches');
        if (card.kind === 'group') {
          const level = await depth();
          await stepIn();
          await walk();
          await key('Escape');
          await settled(level);
          await until(async () => (await focusedCard())?.index === i);
          assert.equal((await focusedCard()).name, card.name, 'retour du regroupement : la même carte a le focus');
        } else seen.push(card.name);
        if (i < total - 1) await key('ArrowRight');
      }
    }
    const pages = (await frame.locator('#pages button').allTextContents()).length;
    for (let p = 0; p < pages; p++) {
      await key('ArrowRight');
      if (await focusedCard()) await walk();
      await key('Escape');
      assert.equal(await frame.evaluate(() => document.activeElement?.classList.contains('index__page')), true, 'Retour ramène à l’index');
      if (p < pages - 1) {
        await key('ArrowDown');
        await settled(0);
      }
    }
    for (const name of ['Démonstration', 'Morceau un', 'Aventure de démonstration', 'Puzzle de démonstration', 'S01E01', 'Plage']) {
      assert.ok(
        seen.some((n) => n.includes(name)),
        `${name} parcouru : ${seen}`,
      );
    }
    assert.ok(levels.length >= 12, `niveaux parcourus : ${levels}`);
  });

  it('un film : on l’ouvre depuis l’étagère, la lecture démarre ; Échap ferme le lecteur, et la touche suivante revient au thème', async () => {
    await goPage('Films');
    await key('ArrowRight');
    await stepIn();
    await reach('Démonstration');
    await frame.locator('#detail-name', { hasText: 'Démonstration' }).waitFor();
    await frame.locator('.card--group, .card__cover').first().waitFor();
    await until(() => frame.evaluate(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0)));
    // La couverture qui a le focus monte en 150 ms : on attend la fin du mouvement.
    await page.waitForTimeout(500);
    shots.check('theme-exemple-etagere', await page.screenshot());
    const before = (await focusedCard()).index;
    await key('Enter');
    await page.locator('mire-video-player').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForFunction(() => {
      const v = document.querySelector('mire-video-player video');
      return v && !v.paused && v.currentTime > 0;
    });
    for (let n = 0; n < 5 && (await page.locator('mire-video-player').isVisible()); n++) {
      await key('Escape');
      await page.waitForTimeout(150);
    }
    await page.locator('mire-video-player').waitFor({ state: 'hidden', timeout: 10000 });
    // Mire ne rend pas le clavier au cadre à la fermeture du lecteur : la touche suivante est reçue par Mire, qui la
    // transmet au thème (événement `input`) et lui rend le clavier ; le thème la traite comme si elle venait du cadre.
    await key('ArrowLeft');
    if (before > 0) await until(async () => (await focusedCard())?.index === before - 1);
    else await until(() => frame.evaluate(() => document.activeElement?.classList.contains('index__page')));
    await key('ArrowRight');
    await until(async () => (await focusedCard())?.name === 'Démonstration');
  });

  it('une musique : on descend jusqu’aux morceaux, on revient d’un niveau, puis le lecteur de musique démarre', async () => {
    await goPage('Musique');
    await key('ArrowRight');
    while ((await focusedCard())?.kind === 'group') await stepIn();
    assert.ok((await depth()) >= 2, 'artiste, album, morceaux');
    const level = await depth();
    await key('Escape');
    await settled(level - 1);
    await stepIn();
    await reach('Morceau un');
    await key('Enter');
    await page.locator('mire-mini-player').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('mire-mini-player .mire-mini-player__title')?.textContent === 'Morceau un');
    await page.waitForFunction(() => document.querySelector('mire-mini-player').playing);
  });

  async function toast(text) {
    await page.locator('#toast, ds-toast', { hasText: text }).first().waitFor({ timeout: 10000 });
  }

  it('un jeu : Entrée demande son lancement au cœur de Mire', async () => {
    await goPage('Jeux');
    await key('ArrowRight');
    await reach('pc');
    await stepIn();
    await reach('Aventure de démonstration');
    await key('Enter');
    await toast('Lancement de Aventure de démonstration…');
    await frame.locator('#status:empty').waitFor({ state: 'attached' });
  });

  it('à la manette : B remonte, la croix déplace, A entre et lance un jeu de console', async () => {
    const PAD = { a: 0, b: 1, right: 15, left: 14 };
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
    const press = async (button) => {
      await page.evaluate((n) => {
        window.__pad.buttons[n] = { pressed: true, value: 1 };
        return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      }, PAD[button]);
      await page.evaluate((n) => (window.__pad.buttons[n] = { pressed: false, value: 0 }), PAD[button]);
    };
    await press('b');
    await settled(0);
    await until(async () => (await focusedCard())?.name === 'pc');
    await press('left');
    await until(async () => (await focusedCard())?.index === 0);
    await press('a');
    await settled(1);
    await until(async () => (await focusedCard())?.index === 0);
    await press('right');
    await until(async () => (await focusedCard())?.index === 1);
    const name = (await focusedCard()).name;
    await press('a');
    await toast(`Lancement de ${name}…`);
    await page.evaluate(() => {
      navigator.getGamepads = () => [];
      window.dispatchEvent(new Event('gamepaddisconnected'));
    });
  });

  it('la capture ressemble à sa référence', () => {
    shots.writeReport('theme-exemple');
    console.log(shots.summary());
    assert.deepEqual(
      shots.failures().map((f) => `${f.name} : ${(f.ratio * 100).toFixed(3)} %`),
      [],
    );
  });
});
