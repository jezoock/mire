'use strict';
/**
 * Mesures du démarrage et de la mémoire (P5-21), hors du test de fumée et de la CI :
 *
 *   npm run build && node test/perf/startup.perf.js [--runs=7] [dossier de Mire…]
 *
 * (sous Linux sans écran : xvfb-run -a -s "-screen 0 1920x1080x24" devant). Sans dossier, mesure ce dépôt ; avec
 * plusieurs dossiers (par exemple un `git worktree` d'un autre commit, déjà construit), les lancements alternent
 * d'un dossier à l'autre, pour comparer sur la même machine dans la même session.
 *
 * Pour chaque dossier : un dossier de données temporaire (MIRE_USER_DATA) avec une configuration minimale (aucune
 * source, assistant déjà passé, anglais) ; un premier lancement, non compté, installe les plugins inclus ; puis
 * `--runs` lancements mesurés :
 * - fenêtre affichée : de l'appel du lancement à l'événement `show` de la fenêtre principale (`startup-probe.js`) ;
 * - composants hydratés : jusqu'à ce que la coquille et l'accueil soient rendus (`mire-app`, `mire-home-view` et un
 *   `ds-trigger` de l'accueil avec la classe `hydrated`), image suivante comprise ;
 * - mémoire, 5 s après, déchets ramassés dans le rendu : processus principal (mémoire résidente et tas), rendu de la
 *   fenêtre principale, autres processus (hôte des plugins, GPU…) et total ; sous Linux, aussi la PSS (pages
 *   partagées réparties entre les processus qui les partagent).
 * Résultat : médiane (et extrêmes) par dossier, en tableau Markdown ; `--json=<fichier>` écrit aussi les mesures.
 *
 * Aucune requête ne sort : le `fetch` de Node est coupé (`test/e2e/offline.js`) et Chromium passe par un proxy qui
 * refuse tout.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { _electron: electron } = require('playwright-core');

const HERE = path.join(__dirname, '..', '..');
const args = process.argv.slice(2);
const option = (name, fallback) =>
  args
    .find((a) => a.startsWith(`--${name}=`))
    ?.split('=')
    .slice(1)
    .join('=') ?? fallback;
const RUNS = Number(option('runs', 7)) || 7;
const JSON_OUT = option('json', '');
const ROOTS = args.filter((a) => !a.startsWith('--')).map((r) => path.resolve(r));
if (!ROOTS.length) ROOTS.push(HERE);

const mb = (bytes) => Math.round(bytes / 1048576);
const sorted = (list) => [...list].sort((a, b) => a - b);
const median = (list) => {
  const s = sorted(list);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
};

function prepare(dir) {
  const data = path.join(dir, 'data');
  fs.mkdirSync(data, { recursive: true });
  const config = {
    version: 10,
    library: { sources: [] },
    gameSources: [],
    ui: { theme: 'ecran', start: 'home', language: 'en' },
    scrape: { auto: false },
  };
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config, null, 2));
  fs.writeFileSync(path.join(data, 'assistant.json'), JSON.stringify({ pending: false }));
  return data;
}

function refusingProxy() {
  const server = http.createServer((_req, res) => res.writeHead(403).end());
  server.on('connect', (_req, socket) => socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'));
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// PSS d'un processus (Linux seulement) ; 0 ailleurs ou si le fichier est illisible.
function pss(pid) {
  try {
    const line = fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8').match(/^Pss:\s+(\d+) kB/m);
    return line ? Number(line[1]) * 1024 : 0;
  } catch {
    return 0;
  }
}

async function memory(app, page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.detach();
  const info = await app.evaluate(({ app: a, BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().startsWith('mire-plugin:'));
    return {
      usage: process.memoryUsage(),
      mainPid: process.pid,
      rendererPid: win ? win.webContents.getOSProcessId() : 0,
      processes: a.getAppMetrics().map((p) => ({ pid: p.pid, type: p.type, rss: p.memory.workingSetSize * 1024 })),
    };
  });
  const sum = (list, field) => list.reduce((n, p) => n + p[field], 0);
  const withPss = info.processes.map((p) => ({ ...p, pss: pss(p.pid) }));
  const main = withPss.filter((p) => p.pid === info.mainPid);
  const renderer = withPss.filter((p) => p.pid === info.rendererPid);
  const others = withPss.filter((p) => p.pid !== info.mainPid && p.pid !== info.rendererPid);
  return {
    mainRss: mb(info.usage.rss),
    mainHeap: mb(info.usage.heapUsed),
    mainPss: mb(sum(main, 'pss')),
    rendererRss: mb(sum(renderer, 'rss')),
    rendererPss: mb(sum(renderer, 'pss')),
    othersRss: mb(sum(others, 'rss')),
    totalRss: mb(sum(withPss, 'rss')),
    totalPss: mb(sum(withPss, 'pss')),
    processes: withPss.length,
  };
}

async function run(root, data, proxy) {
  const started = Date.now();
  const app = await electron.launch({
    cwd: root,
    executablePath: require(path.join(root, 'node_modules', 'electron')),
    args: [
      '-r',
      path.join(HERE, 'test', 'e2e', 'offline.js'),
      '-r',
      path.join(__dirname, 'startup-probe.js'),
      root,
      '--no-sandbox',
      `--proxy-server=http://127.0.0.1:${proxy.address().port}`,
    ],
    env: { ...process.env, MIRE_USER_DATA: data },
    timeout: 120000,
  });
  try {
    const page = await app.firstWindow();
    const hydrated = await page.waitForFunction(
      () =>
        document.querySelector('mire-app.hydrated') &&
        document.querySelector('mire-home-view.hydrated') &&
        document.querySelector('#view ds-trigger.hydrated') &&
        new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(Date.now())))),
      null,
      { timeout: 120000, polling: 'raf' },
    );
    const hydratedAt = await hydrated.jsonValue();
    const shownAt = await app.evaluate(() => globalThis.__mirePerf?.shownAt ?? 0);
    await page.waitForTimeout(5000);
    const mem = await memory(app, page);
    return { windowMs: shownAt ? shownAt - started : null, hydratedMs: hydratedAt - started, ...mem };
  } finally {
    await app.close();
  }
}

function summary(rows) {
  const fields = Object.keys(rows[0]).filter((k) => typeof rows[0][k] === 'number');
  return Object.fromEntries(
    fields.map((f) => {
      const values = rows.map((r) => r[f]).filter((v) => typeof v === 'number');
      const s = sorted(values);
      return [f, { median: median(values), min: s[0], max: s[s.length - 1] }];
    }),
  );
}

const LABELS = {
  windowMs: 'Fenêtre affichée (ms)',
  hydratedMs: 'Composants hydratés (ms)',
  mainRss: 'Processus principal, mémoire résidente (Mo)',
  mainHeap: 'Processus principal, tas JS (Mo)',
  mainPss: 'Processus principal, PSS (Mo)',
  rendererRss: 'Rendu de la fenêtre, mémoire résidente (Mo)',
  rendererPss: 'Rendu de la fenêtre, PSS (Mo)',
  othersRss: 'Autres processus, mémoire résidente (Mo)',
  totalRss: 'Total, mémoire résidente (Mo)',
  totalPss: 'Total, PSS (Mo)',
  processes: 'Processus',
};

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-startup-'));
  const proxy = await refusingProxy();
  const results = ROOTS.map((root, i) => ({ root, data: prepare(path.join(tmp, String(i))), rows: [] }));
  try {
    for (const r of results) await run(r.root, r.data, proxy); // premier lancement : plugins inclus installés
    for (let n = 0; n < RUNS; n++) {
      for (const r of results) {
        const row = await run(r.root, r.data, proxy);
        r.rows.push(row);
        console.error(
          `${path.basename(r.root)} #${n + 1} : fenêtre ${row.windowMs} ms, hydraté ${row.hydratedMs} ms, principal ${row.mainRss} Mo, rendu ${row.rendererRss} Mo`,
        );
      }
    }
  } finally {
    proxy.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const sums = results.map((r) => summary(r.rows));
  const head = `| Mesure (médiane de ${RUNS}, extrêmes) | ${results.map((r) => path.basename(r.root)).join(' | ')} |`;
  console.log([head, `| --- |${results.map(() => ' --- |').join('')}`].join('\n'));
  for (const [field, label] of Object.entries(LABELS)) {
    const cells = sums.map((s) => (s[field] ? `${s[field].median} (${s[field].min}–${s[field].max})` : '—'));
    console.log(`| ${label} | ${cells.join(' | ')} |`);
  }
  if (JSON_OUT)
    fs.writeFileSync(
      JSON_OUT,
      JSON.stringify(
        results.map((r) => ({ root: r.root, rows: r.rows })),
        null,
        2,
      ),
    );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
