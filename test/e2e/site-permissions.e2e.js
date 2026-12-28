'use strict';
/**
 * Jeux dans le cloud (P7-11), de bout en bout dans Electron : un site factice décrit par un plugin du dépôt officiel
 * demande la souris, le clavier et le micro. Vérifie ce qui dépend du moteur : qui reçoit quoi (site, cadres d'une autre
 * origine), Échap et F9 qui rendent la souris et le clavier, le micro demandé dans une boîte de Mire, puis retiré.
 * Le site est servi par le test à la place du réseau (`https://jeux.example`, session des vues web).
 * Lancement : npm run test:e2e, ou seul : node --test test/e2e/site-permissions.e2e.js après npm run build (sous Linux
 * sans écran : xvfb-run -a -s "-screen 0 1920x1080x24" …).
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');
const { installFrenchPack } = require('./french-pack.js');
const { TMP, fixWindow } = require('./machine');

const ROOT = path.join(__dirname, '..', '..');
const ORIGIN = 'https://jeux.example';
const FORM = 'mire-dialogs mire-form';

let tmp;
let data;
let app;
let page;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(check, label, timeout = 15000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Attente dépassée : ${label}`);
    await sleep(50);
  }
}

function writePlugin(id, repository) {
  const dir = path.join(data, 'plugins', id, '1.0.0');
  const texts = (code) => ({ meta: { code, name: code, app: '1.0.0' }, messages: { plugin: { name: `Jeux ${id}` } } });
  const site = { name: 'Essai Jeux', url: `${ORIGIN}/play`, color: '#107C10', permissions: ['pointerLock', 'keyboardLock', 'media'] };
  const files = {
    'mire-plugin.json': {
      id,
      version: '1.0.0',
      engines: { mire: '^1.0.0' },
      level: 'data',
      contributes: { webApps: [{ id: 'essai-jeux', file: 'site.json' }] },
      i18n: 'i18n/',
    },
    'site.json': site,
    'i18n/en.json': texts('en'),
    'i18n/fr.json': texts('fr'),
  };
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), JSON.stringify(content));
  }
  if (repository) fs.writeFileSync(path.join(data, 'plugins', id, 'origin.json'), JSON.stringify({ repository, version: '1.0.0' }));
}

/** Exécute `code` dans la page du site, ou dans son cadre venu de `host`, comme après un geste de l'utilisateur. */
const inSite = (code, host = 'jeux.example') =>
  app.evaluate(
    ({ webContents }, [source, wanted]) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL().startsWith('https://jeux.example/'));
      const frame = wc.mainFrame.framesInSubtree.find((f) => URL.parse(f.url)?.host === wanted);
      return frame.executeJavaScript(source, true);
    },
    [code, host],
  );

/** Touche tenue `ms` millisecondes, envoyée au site par le chemin des vraies touches (avant la page). */
const hold = (keyCode, ms = 30) =>
  app.evaluate(
    async ({ webContents }, [key, time]) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL().startsWith('https://jeux.example/'));
      wc.sendInputEvent({ type: 'keyDown', keyCode: key });
      await new Promise((r) => setTimeout(r, time));
      wc.sendInputEvent({ type: 'keyUp', keyCode: key });
    },
    [keyCode, ms],
  );

const RESULT = ".then(() => 'ok', (e) => e.name)";
const lockMouse = (host) => inSite(`Promise.resolve(document.getElementById('jeu').requestPointerLock())${RESULT}`, host);
const locked = () => inSite('!!document.pointerLockElement');
const fullscreen = () => inSite('!!document.fullscreenElement');
const keys = () => inSite('window.touches.splice(0)');
/** La page et ses deux cadres sont-ils chargés ? Un cadre qui n'a encore rien chargé n'a pas d'adresse. */
const siteLoaded = () =>
  app.evaluate(({ webContents }) => {
    const wc = webContents.getAllWebContents().find((w) => w.getURL().startsWith('https://jeux.example/'));
    return !!wc && !wc.isLoading() && wc.mainFrame.framesInSubtree.filter((f) => f.url.startsWith('https://')).length === 3;
  });
const askMic = (constraints = '{ audio: true }', host) =>
  inSite(`navigator.mediaDevices.getUserMedia(${constraints}).then((s) => { window.flux = s; return 'ok'; }, (e) => e.name)`, host);
const siteFocused = () =>
  app.evaluate(({ webContents }) =>
    webContents
      .getAllWebContents()
      .find((w) => w.getURL().startsWith('https://jeux.example/'))
      .isFocused(),
  );
const micButton = () => page.locator('mire-webbar button[data-web="toggleMicrophone"]');
const answer = (n) => page.locator(`${FORM} ds-trigger`).nth(n).click();
// Chromium refuse une nouvelle capture juste après qu'Échap l'a rendue.
const afterEscape = () => sleep(1500);

describe('souris, clavier et micro d’un jeu dans le cloud (P7-11)', () => {
  before(async () => {
    tmp = fs.mkdtempSync(path.join(TMP, 'mire-e2e-permissions-'));
    data = path.join(tmp, 'data');
    fs.mkdirSync(data, { recursive: true });
    // Site déjà connu de la configuration, comme après un premier lancement avec le plugin.
    const web = [{ id: 'essai-jeux', name: 'Essai Jeux', url: `${ORIGIN}/play`, mode: 'integrated', search: '', app: 'mire.web.essai' }];
    fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ version: 10, ui: { language: 'fr' }, web }));
    writePlugin('mire.web.essai', 'official');
    writePlugin('org.exemple.essai', null);
    installFrenchPack(data);
    app = await electron.launch({
      cwd: ROOT,
      args: ['-r', path.join(__dirname, 'offline.js'), ROOT, '--no-sandbox', ...(process.env.DIAG_NOFAKE ? [] : ['--use-fake-device-for-media-stream'])],
      env: { ...process.env, MIRE_USER_DATA: data },
      timeout: 60000,
    });
    app.process().stderr.on('data', (d) => process.stderr.write(d));
    page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    await page.waitForFunction(() => !!window.api);
    await fixWindow(app, page);
    await app.evaluate(({ session }) => {
      const html = (body) => new Response(`<!doctype html><meta charset="utf-8">${body}`, { headers: { 'content-type': 'text/html' } });
      const game = '<div id="jeu" style="height:200px">jeu</div>';
      session.fromPartition('persist:web').protocol.handle('https', (req) => {
        const { host } = new URL(req.url);
        if (host !== 'jeux.example') return html(game);
        const frames = ['pub.example', 'cadre.jeux.example'].map((h) => `<iframe allow="microphone" src="https://${h}/"></iframe>`);
        const script = "window.touches = []; addEventListener('keydown', (e) => touches.push(e.code));";
        return html(`${game}${frames.join('')}<script>${script}</script>`);
      });
    });
    await until(() => page.evaluate(() => window.api.getConfig().then((r) => r.config.web[0].color === '#107C10')), 'plugin démarré');
    await page.locator('#rail .rail-item[data-key="streaming"]').click();
    // Page Streaming : les sites sont rangés par catégorie.
    await page.locator('mire-group-card ds-trigger.hydrated').first().click();
    await page.locator('mire-card ds-trigger.hydrated', { hasText: 'Essai Jeux' }).first().click();
    // Le premier site attend Widevine (15 s au plus), injoignable ici.
    await micButton().waitFor({ timeout: 25000 });
    await until(siteLoaded, 'page et cadres chargés');
    await until(siteFocused, 'site au premier plan');
  });

  after(async () => {
    const file = path.join(TMP, `mire-diag-${process.pid}.log`);
    await app.evaluate(({ app: a, webContents, BrowserWindow }, f) => {
      const fs2 = process.getBuiltinModule('fs');
      const say = (m) => fs2.appendFileSync(f, `${Date.now() % 100000} ${m}\n`);
      for (const e of ['before-quit', 'will-quit', 'quit', 'window-all-closed']) a.on(e, () => say(e));
      process.on('exit', () => say('process exit'));
      BrowserWindow.getAllWindows().forEach((w, i) => { w.on('close', () => say(`close fenêtre ${i} ${w.isVisible()}`)); w.on('closed', () => say(`closed fenêtre ${i}`)); });
      webContents.getAllWebContents().forEach((w, i) => { say(`page ${i} ${w.getURL().slice(0, 40)}`); w.on('destroyed', () => say(`page ${i} détruite`)); });
      setInterval(() => say(`vivant : fenêtres ${BrowserWindow.getAllWindows().length}, pages ${webContents.getAllWebContents().length}`), 4000);
    }, file);
    const variant = process.env.DIAG_BEFORE;
    if (variant === 'close') await page.evaluate(() => window.api.webClose('essai-jeux'));
    if (variant === 'unhandle') await app.evaluate(({ session }) => session.fromPartition('persist:web').protocol.unhandle('https'));
    if (variant === 'focus') await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.isVisible()).webContents.focus());
    if (variant) await sleep(500);
    const t0 = Date.now();
    const pid = app.process().pid;
    const closed = await Promise.race([app.close().then(() => true, (e) => `erreur ${e.message}`), sleep(10000).then(() => false)]);
    console.log(`DIAG fermeture=${closed} ${Date.now() - t0} ms`);
    console.log(fs.readFileSync(file, 'utf8').split('\n').map((l) => `DIAG ${l}`).join('\n'));
    if (closed !== true) {
      const { execSync } = require('node:child_process');
      const ps = "Get-CimInstance Win32_Process -Filter \"name='electron.exe'\" | ForEach-Object { \"$($_.ProcessId) parent=$($_.ParentProcessId) \" + ($_.CommandLine -replace '^.*?(--type=\\S+).*?(--utility-sub-type=\\S+)?.*$', '$1 $2') }";
      try {
        console.log(`DIAG pid=${pid}\n${execSync(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"')}"`, { encoding: 'utf8' })}`);
      } catch (e) {
        console.log('DIAG liste impossible', e.message.slice(0, 300));
      }
      try { execSync(`taskkill /F /T /PID ${pid}`); } catch {}
      setTimeout(() => process.exit(9), 500);
    }
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('un plugin d’une autre provenance qui les déclare est refusé', async () => {
    const list = await page.evaluate(() => window.api.pluginsList());
    const status = Object.fromEntries(list.map((p) => [p.id, p.status]));
    assert.equal(status['mire.web.essai'], 'active');
    assert.equal(status['org.exemple.essai'], 'refused');
  });

  it('en arrivant sur le site, Mire dit comment reprendre la souris', async () => {
    assert.match(await page.locator('#toast').textContent(), /Échap rend la souris/);
  });

  it('la souris va au site, pas à un cadre d’une autre origine ; Échap la rend sans passer par la page', async () => {
    for (const host of ['pub.example', 'cadre.jeux.example']) assert.notEqual(await lockMouse(host), 'ok', host);
    assert.equal(await lockMouse(), 'ok');
    assert.equal(await locked(), true);
    await keys();
    await hold('Escape');
    await until(async () => !(await locked()), 'souris rendue par Échap');
    assert.deepEqual(await keys(), [], 'la page n’a pas vu la touche');
    await afterEscape();
  });

  it('plein écran, clavier capturé : Échap court va au jeu, Échap tenu rend la souris, le clavier et le plein écran', async () => {
    assert.equal(await inSite(`navigator.keyboard.lock().then(() => document.documentElement.requestFullscreen())${RESULT}`), 'ok');
    await until(fullscreen, 'plein écran');
    await sleep(500);
    assert.equal(await lockMouse(), 'ok');
    await keys();
    await hold('Escape');
    await sleep(300);
    assert.deepEqual(await keys(), ['Escape']);
    assert.equal(await locked(), true);
    await hold('Escape', 2000);
    await until(async () => !(await locked()) && !(await fullscreen()), 'souris et plein écran rendus par Échap tenu');
    await afterEscape();
  });

  it('plein écran sans capture du clavier : un seul Échap rend tout', async () => {
    await inSite('navigator.keyboard.unlock()');
    assert.equal(await inSite(`document.documentElement.requestFullscreen()${RESULT}`), 'ok');
    await until(fullscreen, 'plein écran');
    await sleep(500);
    assert.equal(await lockMouse(), 'ok');
    await hold('Escape');
    await until(async () => !(await locked()) && !(await fullscreen()), 'souris et plein écran rendus');
    await afterEscape();
  });

  it('F9 rend la souris et le clavier à Mire ; la page ne peut pas les reprendre', async () => {
    assert.equal(await lockMouse(), 'ok');
    await hold('F9');
    await until(async () => !(await locked()) && !(await siteFocused()), 'F9');
    assert.notEqual(await lockMouse(), 'ok');
    await page.evaluate(() => window.api.webFocus());
    await until(siteFocused, 'retour au site');
  });

  it('le micro est refusé d’office aux cadres et à la caméra, et le nom des appareils reste caché', async () => {
    for (const host of ['pub.example', 'cadre.jeux.example']) assert.equal(await askMic('{ audio: true }', host), 'NotAllowedError', host);
    for (const c of ['{ video: true }', '{ audio: true, video: true }']) assert.equal(await askMic(c), 'NotAllowedError', c);
    assert.deepEqual(await inSite('navigator.mediaDevices.enumerateDevices().then((l) => l.filter((d) => d.kind !== "audiooutput" && d.label))'), []);
    assert.equal(await page.locator(FORM).count(), 0, 'aucune question');
    assert.equal(await micButton().getAttribute('aria-pressed'), 'false');
  });

  it('le micro est demandé dans une boîte : « Non » a le focus, et le refus est retenu', async () => {
    const asked = askMic();
    await page.locator(`${FORM} ds-trigger`).first().waitFor();
    assert.match(await page.locator(FORM).textContent(), /Autoriser Essai Jeux à utiliser votre micro/);
    await until(() => page.evaluate((f) => /Non/.test(document.activeElement?.closest(`${f} ds-trigger`)?.textContent ?? ''), FORM), 'focus sur « Non »');
    await answer(0);
    assert.equal(await asked, 'NotAllowedError');
    await until(siteFocused, 'le site reprend la main');
    assert.equal(await askMic(), 'NotAllowedError');
    // La première boîte s'efface en animation ; une question reposée, elle, resterait ouverte.
    await until(async () => (await page.locator(FORM).count()) === 0, 'boîte fermée, question non reposée');
  });

  it('accordé par le bouton de la barre, puis retiré : la page est rechargée, la capture coupée', async () => {
    await micButton().click();
    await until(async () => (await micButton().getAttribute('aria-pressed')) === 'true', 'micro accordé');
    assert.equal(await askMic(), 'ok');
    assert.equal(await inSite('window.flux.getTracks().map((t) => t.kind + t.readyState).join()'), 'audiolive');
    assert.equal(await askMic('{ audio: true, video: true }'), 'NotAllowedError', 'toujours pas la caméra');
    assert.equal(await askMic('{ audio: true }', 'cadre.jeux.example'), 'NotAllowedError', 'toujours pas un cadre');
    await micButton().click();
    await until(async () => (await micButton().getAttribute('aria-pressed')) === 'false', 'micro retiré');
    await until(() => inSite("typeof window.flux === 'undefined' && document.readyState === 'complete'").catch(() => false), 'page rechargée');
    assert.equal(await askMic(), 'NotAllowedError');
    const kept = JSON.parse(fs.readFileSync(path.join(data, 'site-permissions.json'), 'utf8'));
    assert.deepEqual(kept, { microphone: { [ORIGIN]: false } });
  });

  it('plugin désactivé : le site ouvert perd aussitôt ses permissions', async () => {
    await page.evaluate(() => window.api.webFocus());
    await until(siteFocused, 'site au premier plan');
    assert.equal(await lockMouse(), 'ok');
    await hold('Escape');
    await afterEscape();
    await page.evaluate(() => window.api.pluginsSetEnabled('mire.web.essai', false));
    await micButton().waitFor({ state: 'detached' });
    assert.notEqual(await lockMouse(), 'ok');
    assert.equal(await askMic(), 'NotAllowedError');
  });
});
