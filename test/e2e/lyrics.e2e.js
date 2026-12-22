'use strict';
/**
 * Paroles du morceau en cours (P6-18a), de bout en bout dans Electron : un vrai plugin d'infos de nature `track`
 * (`test/e2e/lyrics/`, factice et sans réseau, dans l'hôte isolé) rend des paroles ; le mini-lecteur les montre, met la
 * ligne en cours en avant et la suit ; la zone se parcourt au clavier et à la manette. Un morceau sans paroles ne change
 * rien au mini-lecteur.
 * Lancement : npm run test:e2e, ou seul : node --test test/e2e/lyrics.e2e.js après npm run build (sous Linux sans
 * écran : xvfb-run -a -s "-screen 0 1920x1080x24" …). Le `fetch` de Node est coupé hors de la boucle locale (offline.js).
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');
const { createMatcher, RENDER_ARGS } = require('./screenshots');
const { installFrenchPack } = require('./french-pack.js');

const ROOT = path.join(__dirname, '..', '..');
const MEDIA = path.join(__dirname, 'fixtures', 'media');
const MINI = 'mire-mini-player';
const PANEL = '#mire-lyrics';
const LINE = `.${MINI}__line`;
const PAD = { a: 0, b: 1, up: 12, down: 13 };
const shots = createMatcher(path.join(__dirname, '__screenshots__'));

let tmp;
let app;
let page;
let tracks;
const errors = [];

const toggle = () => page.locator(`${MINI} ds-trigger[action="toggleLyrics"] button`);
const button = (action) => page.locator(`${MINI} ds-trigger[action="${action}"] button`);
const panelShown = (state) => page.locator(PANEL).waitFor({ state });
const inPanel = () => page.waitForFunction((p) => document.activeElement === document.querySelector(p), PANEL);
const onToggle = () => page.waitForFunction(() => document.activeElement?.closest('ds-trigger')?.getAttribute('action') === 'toggleLyrics');
const titleIs = (title, timeout = 30000) =>
  page.waitForFunction(([m, t]) => document.querySelector(`${m} .${m}__title`)?.textContent === t, [MINI, title], { timeout });
const playingIs = (value) => page.waitForFunction(([m, v]) => document.querySelector(m).playing === v, [MINI, value]);
const lineIs = (text) => page.waitForFunction(([l, t]) => document.querySelector(`${l}[aria-current="true"]`)?.textContent === t, [LINE, text]);

/** La ligne en cours est entièrement visible dans la zone. */
const lineSeen = () =>
  page.waitForFunction(
    ([p, l]) => {
      const box = document.querySelector(p).getBoundingClientRect();
      const line = document.querySelector(`${l}[aria-current="true"]`)?.getBoundingClientRect();
      return !!line && line.top >= box.top && line.bottom <= box.bottom;
    },
    [PANEL, LINE],
  );

/** Position réglée à la souris, de 0 à 1 (morceaux de 40 s). */
const seekTo = (ratio) =>
  page.evaluate(
    ([m, v]) => {
      const input = document.querySelector(`${m} .${m}__seek input`);
      input.value = String(v);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    [MINI, ratio * 1000],
  );

/** Fichiers ouverts comme depuis le système (seconde instance de Mire). */
const open = async (files, title) => {
  const send = () => app.evaluate(({ app: a }, list) => a.emit('second-instance', {}, ['electron', '.', ...list]), files);
  await send();
  // Interface encore en train de démarrer : le premier envoi a pu se perdre.
  await titleIs(title, 5000).catch(async () => {
    await send();
    await titleIs(title);
  });
  await playingIs(true);
};

const frames = (n) =>
  page.evaluate(
    (k) =>
      new Promise((resolve) =>
        (function next(i) {
          if (!i) resolve();
          else requestAnimationFrame(() => next(i - 1));
        })(k),
      ),
    n,
  );
const padPress = async (name) => {
  await page.evaluate((n) => (window.__pad.buttons[n] = { pressed: true, value: 1 }), PAD[name]);
  await frames(3);
  await page.evaluate((n) => (window.__pad.buttons[n] = { pressed: false, value: 0 }), PAD[name]);
  await frames(2);
};

describe('paroles du morceau en cours (P6-18a)', () => {
  before(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-e2e-paroles-'));
    const data = path.join(tmp, 'data');
    const media = path.join(tmp, 'media');
    fs.mkdirSync(data, { recursive: true });
    fs.mkdirSync(media, { recursive: true });
    for (const name of ['Morceau un.opus', 'Morceau deux.opus']) fs.copyFileSync(path.join(MEDIA, name), path.join(media, name));
    fs.copyFileSync(path.join(MEDIA, 'Morceau un.opus'), path.join(media, 'Morceau trois.opus'));
    tracks = ['un', 'deux', 'trois'].map((n) => path.join(media, `Morceau ${n}.opus`));
    fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ version: 10, ui: { language: 'fr' } }));
    fs.cpSync(path.join(__dirname, 'lyrics', 'org.exemple.paroles'), path.join(data, 'plugins', 'org.exemple.paroles', '1.0.0'), { recursive: true });
    installFrenchPack(data);
    app = await electron.launch({
      cwd: ROOT,
      args: ['-r', path.join(__dirname, 'offline.js'), ROOT, '--no-sandbox', ...RENDER_ARGS],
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
    page.on('pageerror', (e) => errors.push(e.message));
    // L'interface n'écoute les fichiers ouverts qu'une fois démarrée : l'accueil est alors affiché.
    await page.waitForFunction(() => document.body.dataset.section === 'home' && !!document.querySelector('mire-home-view.hydrated'));
  });

  after(async () => {
    shots.writeReport('lyrics');
    await app?.close();
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('le bouton ouvre les paroles ; la ligne en cours est mise en avant et suivie', async () => {
    await open(tracks, 'Morceau un');
    await toggle().waitFor();
    assert.equal(await toggle().getAttribute('aria-label'), 'Paroles');
    assert.equal(await toggle().getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator(PANEL).isVisible(), false);
    // La ligne avance toute seule pendant la lecture.
    await lineIs('Ligne 2');
    await button('togglePlay').click();
    await playingIs(false);
    await seekTo(0.5);
    await toggle().focus();
    await page.keyboard.press('Enter');
    await panelShown('visible');
    assert.equal(await toggle().getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator(PANEL).getAttribute('aria-label'), 'Paroles');
    // Un balisage dans les paroles reste du texte.
    await lineIs('Ligne <b>onze</b>');
    assert.equal(await page.locator(`${LINE} b`).count(), 0);
    assert.equal(await page.locator(`${LINE}[aria-current]`).count(), 1);
    await lineSeen();
    await page.waitForFunction(() => !document.querySelector('.toast.show'), null, { timeout: 8000 });
    await page.waitForTimeout(400);
    const box = await page.locator(PANEL).boundingBox();
    shots.check('lecteur-paroles', await page.screenshot({ clip: { x: box.x - 20, y: box.y - 20, width: 1600 - box.x + 20, height: 900 - box.y + 20 } }));
  });

  it('le plugin reçoit le morceau sans son chemin ; la ligne est suivie jusqu’à la fin, et en arrière', async () => {
    await seekTo(0.97);
    await page.waitForFunction((l) => document.querySelector(`${l}[aria-current="true"]`)?.textContent.startsWith('{'), LINE);
    const received = JSON.parse(await page.locator(`${LINE}[aria-current="true"]`).textContent());
    assert.deepEqual(received, { name: 'Morceau un.opus', title: 'Morceau un', duration: 40 });
    await lineSeen();
    await seekTo(0);
    await lineIs('Ligne 1');
    await page.waitForFunction((p) => document.querySelector(p).scrollTop === 0, PANEL);
  });

  it('clavier : haut entre dans la zone, bas la fait défiler, Échap la ferme', async () => {
    await toggle().focus();
    await page.keyboard.press('ArrowUp');
    await inPanel();
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction((p) => document.querySelector(p).scrollTop > 0, PANEL);
    await inPanel();
    await page.keyboard.press('Escape');
    await panelShown('hidden');
    await onToggle();
  });

  it('manette : A ouvre, la croix entre et fait défiler, B ferme', async () => {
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
    await padPress('a');
    await panelShown('visible');
    await page.waitForFunction((p) => document.querySelector(p).scrollTop === 0, PANEL);
    await padPress('up');
    await inPanel();
    await padPress('down');
    await page.waitForFunction((p) => document.querySelector(p).scrollTop > 0, PANEL);
    await padPress('b');
    await panelShown('hidden');
    await onToggle();
    await page.evaluate(() => {
      navigator.getGamepads = () => [];
      window.dispatchEvent(new Event('gamepaddisconnected'));
    });
  });

  it('morceau suivant : paroles sans temps (du texte, sans ligne en cours), puis aucune (plus de bouton, focus gardé)', async () => {
    await toggle().click();
    await panelShown('visible');
    await button('next').click();
    await titleIs('Morceau deux');
    await page.locator(`.${MINI}__lyrics-note`).waitFor({ state: 'visible' });
    assert.deepEqual(await page.locator(LINE).allTextContents(), ['Première ligne', '', 'Seconde ligne']);
    assert.equal(await page.locator(`${LINE}[aria-current]`).count(), 0);
    await toggle().focus();
    // Fin du morceau, sans toucher au focus : le lecteur passe au suivant.
    await page.evaluate((m) => document.querySelector(`${m} ds-trigger[action="next"] button`).click(), MINI);
    await titleIs('Morceau trois');
    await toggle().waitFor({ state: 'detached' });
    assert.equal(await page.locator(PANEL).count(), 0);
    assert.ok(await page.evaluate((m) => document.querySelector(m).contains(document.activeElement), MINI));
    await button('stop').click();
    await page.waitForFunction((m) => document.querySelector(m).hidden, MINI);
    assert.deepEqual(errors, []);
  });

  it('capture : pas d’écart avec la référence', () => {
    console.log(shots.summary());
    assert.deepEqual(
      shots.failures().map((f) => `${f.name} : ${(f.ratio * 100).toFixed(3)} %`),
      [],
    );
  });
});
