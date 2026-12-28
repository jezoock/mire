'use strict';
// Diagnostic temporaire : node test/e2e/diag.js <dossier de Mire construit> <étiquette>
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { _electron: electron } = require('playwright-core');
const ROOT = path.resolve(process.argv[2]);
const LABEL = process.argv[3];
const only = process.argv[4];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cases = {
  'sans site': { open: false },
  'http, app.quit': { url: 'http' },
  'http, app.close (Playwright)': { url: 'http', how: 'playwright' },
  'http, fenêtre fermée': { url: 'http', how: 'window' },
  'http, site fermé avant': { url: 'http', before: 'close' },
  'https factice, app.quit': { url: 'https' },
  'https factice, app.close (Playwright)': { url: 'https', how: 'playwright' },
  'https factice avec cadres, app.quit': { url: 'https', frames: true },
  'https factice avec cadres, app.close (Playwright)': { url: 'https', frames: true, how: 'playwright' },
  'https factice, unhandle avant': { url: 'https', before: 'unhandle' },
  'https factice, site fermé avant': { url: 'https', before: 'close' },
};
async function run(name, c, port) {
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'mire-diag-'));
  const log = path.join(tmp, 'evenements.log');
  const url = c.url === 'http' ? `http://127.0.0.1:${port}/` : 'https://jeux.example/';
  fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify({ version: 10, web: [{ id: 'essai', name: 'Essai', url, mode: 'integrated', search: '' }] }));
  const app = await electron.launch({ cwd: ROOT, args: ['-r', path.join(ROOT, 'test', 'e2e', 'offline.js'), ROOT, '--no-sandbox'], env: { ...process.env, MIRE_USER_DATA: tmp }, timeout: 60000 });
  const proc = app.process();
  let exited = null;
  proc.on('exit', (code) => (exited = code ?? 'signal'));
  const page = await app.firstWindow();
  await page.waitForFunction(() => !!window.api);
  await app.evaluate(({ app: a, session, webContents, BrowserWindow }, { file, https, frames }) => {
    const f = process.getBuiltinModule('fs');
    const t0 = Date.now();
    const say = (m) => f.appendFileSync(file, `${Date.now() - t0} ${m}\n`);
    globalThis.__say = say;
    for (const e of ['before-quit', 'will-quit', 'quit', 'window-all-closed']) a.on(e, () => say(e));
    process.on('exit', () => say('process exit'));
    const win = BrowserWindow.getAllWindows();
    win.forEach((w, i) => { w.on('close', () => say(`close fenêtre ${i} ${w.isVisible()}`)); w.on('closed', () => say(`closed fenêtre ${i}`)); });
    a.on('web-contents-created', (_e, wc) => wc.on('destroyed', () => say('vue détruite')));
    setInterval(() => say(`vivant : fenêtres ${BrowserWindow.getAllWindows().length}, pages ${webContents.getAllWebContents().length}`), 2500);
    if (https) session.fromPartition('persist:web').protocol.handle('https', (req) =>
      new Response(`<!doctype html>jeu${frames && new URL(req.url).host === 'jeux.example' ? '<iframe src="https://pub.example/"></iframe><iframe src="https://cadre.jeux.example/"></iframe>' : ''}`, { headers: { 'content-type': 'text/html' } }));
  }, { file: log, https: c.url === 'https', frames: !!c.frames });
  await sleep(1500);
  if (c.open !== false) {
    await page.evaluate(() => window.api.webOpen('essai'));
    await page.evaluate(() => window.api.webShow('essai', { x: 300, y: 100, width: 800, height: 600 }, true));
    await sleep(1500);
  }
  const loaded = await app.evaluate(({ webContents }) => webContents.getAllWebContents().map((w) => `${w.getURL().slice(0, 40)} ${w.isLoading()}`));
  if (c.before === 'close') await page.evaluate(() => window.api.webClose('essai'));
  if (c.before === 'unhandle') await app.evaluate(({ session }) => session.fromPartition('persist:web').protocol.unhandle('https'));
  if (c.before) await sleep(500);
  const t = Date.now();
  await app.evaluate(() => globalThis.__say('--- fermeture demandée'));
  if (c.how === 'playwright') app.close().catch(() => {});
  else await app.evaluate(({ app: a, BrowserWindow }, w) => { setTimeout(() => (w ? BrowserWindow.getAllWindows().find((x) => x.isVisible()).close() : a.quit()), 50); }, c.how === 'window').catch(() => {});
  while (exited === null && Date.now() - t < 11000) await sleep(100);
  const ok = exited !== null;
  console.log(`\n#### [${LABEL}] ${name} : ${ok ? `fermée en ${Date.now() - t} ms (code ${exited})` : 'BLOQUÉE'}`);
  if (!ok || only) console.log(`pages : ${loaded.join(' | ')}\n${fs.readFileSync(log, 'utf8').split('--- ')[1]}`);
  if (!ok) { try { process.platform === 'win32' ? require('node:child_process').execSync(`taskkill /F /T /PID ${proc.pid}`, { stdio: 'ignore' }) : proc.kill('SIGKILL'); } catch {} await sleep(500); }
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch {}
}
(async () => {
  const server = http.createServer((_q, r) => r.setHeader('content-type', 'text/html').end('<!doctype html>site')).listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));
  for (const [name, c] of Object.entries(cases)) if (!only || name === only) await run(name, c, server.address().port).catch((e) => console.log(`#### [${LABEL}] ${name} : erreur ${e.message.slice(0, 300)}`));
  process.exit(0);
})();
