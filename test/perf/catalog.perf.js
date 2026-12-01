'use strict';
/**
 * Mesures de performance (P4-24b) sur un catalogue factice : `npm run perf` (construit dist/, puis lance ce script ;
 * sous Linux sans écran : xvfb-run -a -s "-screen 0 1920x1080x24" npm run perf). Hors du test de fumée et de la CI.
 *
 * Un dossier de données temporaire (MIRE_USER_DATA) reçoit une configuration avec une seule source de vidéos, remplie
 * de fichiers vides générés (« Film 00001 (1950).mkv »…) : aucune donnée réelle. Premier lancement : analyse de la
 * source (le catalogue est écrit). Second lancement, mesuré : premier affichage de l'accueil, page des films et ses
 * 20 000 éléments, défilement au clavier, recherche, mémoire du rendu et du processus principal.
 *
 * MIRE_PERF_COUNT : nombre d'éléments (20 000 par défaut). Aucune requête ne sort : le `fetch` de Node est coupé et
 * Chromium passe par un proxy qui refuse tout.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { _electron: electron } = require('playwright-core');

const ROOT = path.join(__dirname, '..', '..');
const COUNT = Number(process.env.MIRE_PERF_COUNT) || 20000;
const STEPS = 80;

const round = (v) => Math.round(v * 10) / 10;
const mb = (bytes) => Math.round(bytes / 1048576);
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const nextFrames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

function prepare(dir) {
  const films = path.join(dir, 'films');
  const data = path.join(dir, 'data');
  fs.mkdirSync(films, { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  for (let i = 1; i <= COUNT; i++) fs.writeFileSync(path.join(films, `Film ${String(i).padStart(5, '0')} (${1920 + (i % 100)}).mkv`), '');
  const config = {
    version: 10,
    library: { sources: [{ id: 'perf-films', kind: 'video', location: films }] },
    gameSources: [],
    ui: { theme: 'ecran', start: 'home', language: 'fr' },
    scrape: { auto: false },
    adblock: { enabled: false, allowlist: [], customLists: [] },
  };
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config, null, 2));
  return data;
}

function refusingProxy() {
  const server = http.createServer((_req, res) => res.writeHead(403).end());
  server.on('connect', (_req, socket) => socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'));
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function launch(data, proxy) {
  const started = Date.now();
  const app = await electron.launch({
    cwd: ROOT,
    args: ['-r', path.join(ROOT, 'test', 'e2e', 'offline.js'), ROOT, '--no-sandbox', `--proxy-server=http://127.0.0.1:${proxy.address().port}`],
    env: { ...process.env, MIRE_USER_DATA: data },
    timeout: 120000,
  });
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().startsWith('mire-plugin:'));
    win.setFullScreen(false);
    win.setContentSize(1600, 900);
  });
  return { app, page, started };
}

// Mémoire : tas JavaScript et nœuds du rendu (protocole de Chromium), processus principal, tous les processus.
async function memory(app, page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('Performance.enable');
  const { metrics } = await cdp.send('Performance.getMetrics');
  await cdp.detach();
  const metric = (name) => metrics.find((m) => m.name === name)?.value ?? 0;
  const main = await app.evaluate(({ app: a }) => ({ usage: process.memoryUsage(), processes: a.getAppMetrics() }));
  const byType = {};
  for (const p of main.processes) byType[p.type] = (byType[p.type] ?? 0) + p.memory.workingSetSize * 1024;
  return {
    rendererHeapMb: mb(metric('JSHeapUsedSize')),
    domNodes: metric('Nodes'),
    mainHeapMb: mb(main.usage.heapUsed),
    mainRssMb: mb(main.usage.rss),
    processesMb: Object.fromEntries(Object.entries(byType).map(([k, v]) => [k, mb(v)])),
  };
}

// Temps d'un appui de touche (vraie touche, envoyée par le protocole de Chromium : son trajet compte, quelques ms) :
// jusqu'à ce que le focus soit sur un autre élément du catalogue (la grille réemploie ses cartes : on compare les clés)
// et que l'image suivante soit rendue (3 s au plus).
async function keyStep(page, key) {
  await page.evaluate(() => {
    const key = () => document.activeElement?.closest('[data-key]')?.getAttribute('data-key') ?? null;
    window.__perf = { key, from: key(), t0: performance.now() };
  });
  await page.keyboard.press(key);
  return page.evaluate(async () => {
    const { key, from, t0 } = window.__perf;
    while (key() === from && performance.now() - t0 < 3000) await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => requestAnimationFrame(r));
    return performance.now() - t0;
  });
}

async function measure(app, page, started) {
  const results = {};
  await page.locator('.mire-home-view__bar ds-trigger.hydrated, .mire-home-view__bar.hydrated, mire-home-view.hydrated').first().waitFor({ timeout: 120000 });
  await nextFrames(page);
  results.homeMs = Date.now() - started;
  await page.waitForTimeout(2000);
  results.memoryHome = await memory(app, page);

  // Page des films : premier affichage, puis le regroupement qui contient les éléments s'il y en a un.
  let t0 = Date.now();
  await page.evaluate(() => document.querySelector('mire-app').open({ target: 'movies' }));
  await page.locator('#view mire-page-view :is(mire-card, mire-group-card) ds-trigger.hydrated').first().waitFor({ timeout: 120000 });
  await nextFrames(page);
  results.pageMs = Date.now() - t0;
  const groups = await page.locator('#view mire-page-view mire-group-card ds-trigger.hydrated').count();
  if (groups) {
    t0 = Date.now();
    await page.locator('#view mire-page-view mire-group-card ds-trigger.hydrated').first().click();
    await page.locator('#view mire-page-view mire-card ds-trigger.hydrated').first().waitFor({ timeout: 120000 });
    await nextFrames(page);
    results.groupMs = Date.now() - t0;
  }
  results.cards = await page.evaluate(() => ({
    rendered: document.querySelectorAll('#view mire-page-view mire-card').length,
    title: document.getElementById('title')?.textContent ?? '',
    count: document.querySelector('#view mire-page-view [data-count]')?.getAttribute('data-count') ?? null,
  }));
  results.memoryPage = await memory(app, page);

  // Défilement au clavier : flèche bas, comme un appui tenu (une touche par 100 ms) ; sur « Afficher plus » (la vue de
  // page montre les éléments par tranches), Entrée, qui rend la tranche suivante et y place le focus.
  await page.locator('#view mire-page-view mire-card ds-trigger.hydrated').first().focus();
  const down = [];
  for (let i = 0; i < STEPS; i++) {
    if (await page.evaluate(() => !!document.activeElement?.closest('.mire-page-view__more'))) break;
    down.push(await keyStep(page, 'ArrowDown'));
    await page.waitForTimeout(100);
  }
  // « Afficher plus » : temps jusqu'à ce que la tranche suivante soit rendue (taille annoncée de la grille).
  const more = [];
  const shownSize = () => page.evaluate(() => Number(document.querySelector('#view mire-page-view mire-card')?.getAttribute('aria-setsize') ?? 0));
  const before = await shownSize();
  for (let i = 0; i < 10 && (await page.evaluate(() => !!document.activeElement?.closest('.mire-page-view__more'))); i++) {
    const size = await shownSize();
    const t = Date.now();
    await page.keyboard.press('Enter');
    await page.waitForFunction((n) => Number(document.querySelector('#view mire-page-view mire-card')?.getAttribute('aria-setsize') ?? 0) > n, size, {
      timeout: 30000,
    });
    await nextFrames(page);
    more.push(Date.now() - t);
    await page.waitForTimeout(100);
  }
  const after = await shownSize();
  const stats = (list) => (list.length ? { count: list.length, medianMs: round(median(list)), maxMs: round(Math.max(...list)) } : null);
  results.scroll = {
    arrow: stats(down),
    showMore: stats(more),
    shownBefore: before,
    shownAfter: after,
    reached: await page.evaluate(() => document.activeElement?.closest('[data-key]')?.getAttribute('aria-label') ?? null),
    renderedAfter: await page.evaluate(() => document.querySelectorAll('#view mire-page-view mire-card').length),
  };
  results.memoryScroll = await memory(app, page);

  // Recherche : par le processus principal (catalogSearch), puis par l'écran Rechercher jusqu'au résultat affiché.
  const wanted = `Film ${String(Math.ceil(COUNT * 0.7)).padStart(5, '0')}`;
  results.searchApiMs = await page.evaluate(async (q) => {
    const t = performance.now();
    await window.api.catalogSearch(q);
    return Math.round(performance.now() - t);
  }, wanted);
  await page.evaluate(() => document.querySelector('mire-app').open({ target: 'screen:search' }));
  await page.waitForFunction(() => document.querySelector('#view mire-search-view.hydrated'));
  t0 = Date.now();
  await page.locator('#view .mire-search-view__input').fill(wanted);
  await page.waitForFunction(
    (q) => [...document.querySelectorAll('#view mire-search-view .mire-card__title')].some((el) => el.textContent.startsWith(q)),
    wanted,
    {
      timeout: 60000,
    },
  );
  results.searchScreenMs = Date.now() - t0;
  results.memoryEnd = await memory(app, page);
  return results;
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-perf-'));
  const proxy = await refusingProxy();
  try {
    let t0 = Date.now();
    const data = prepare(dir);
    const report = { count: COUNT, generateMs: Date.now() - t0 };

    // Premier lancement : analyse de la source, le catalogue est écrit.
    let { app, page } = await launch(data, proxy);
    await page.locator('#rail .rail-item[data-key="movies"]').waitFor({ timeout: 120000 });
    t0 = Date.now();
    await page.evaluate(() => window.api.scanLibrary());
    report.scanMs = Date.now() - t0;
    await app.close();

    // Second lancement, mesuré.
    let started;
    ({ app, page, started } = await launch(data, proxy));
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    Object.assign(report, await measure(app, page, started));
    report.versions = await app.evaluate(() => ({ electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node }));
    report.errors = errors;
    await app.close();
    report.machine = {
      cpu: os.cpus()[0]?.model ?? '?',
      cores: os.cpus().length,
      memoryGb: Math.round(os.totalmem() / 1073741824),
      system: `${os.type()} ${os.release()} ${os.arch()}`,
    };
    console.log(JSON.stringify(report, null, 2));
  } finally {
    proxy.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
