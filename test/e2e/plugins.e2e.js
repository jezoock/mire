'use strict';
/**
 * Hôte de plugins (P3-03), de bout en bout : des plugins posés à la main dans userData/plugins (MIRE_USER_DATA) sont
 * découverts, vérifiés, activés, utilisés et désactivés ; un plugin qui boucle et un plugin qui lève une exception
 * sont désactivés, et Mire continue. Contexte (P3-04) : un plugin de code limité lit le dossier accordé, se voit refuser
 * un hôte non déclaré et un fichier hors du dossier, reçoit son réglage secret, qui ne sort pas vers l'interface.
 * Plugins d'essai : test/e2e/plugins/. Plugins inclus (P3-05) : le plugin d'exemple de plugins/, copié dans
 * resources/plugins/ par la construction, est installé au premier lancement ; avec un installateur décompressé
 * (`npm run dist`, ou MIRE_E2E_PACKAGED=<exécutable de Mire empaqueté>), il est aussi cherché dans l'application
 * empaquetée (process.resourcesPath/plugins), sinon cette partie est sautée.
 * Lancement : npm run test:e2e (après le test de fumée), ou seul : node --test test/e2e/plugins.e2e.js après
 * npm run build (sous Linux sans écran : xvfb-run -a -s "-screen 0 1920x1080x24" …).
 */
const { installFrenchPack } = require('./french-pack.js');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { _electron: electron } = require('playwright-core');

const ROOT = path.join(__dirname, '..', '..');
const FIXTURES = path.join(__dirname, 'fixtures');
const PLUGINS = path.join(__dirname, 'plugins');

let tmp;
let data;
let app;
let page;
let proxy;
const chromiumRequests = [];
let started;
let granted;
let pcGames;
let pcGame;
let episode;
/** Jeu posé dans le dossier de jeux PC, selon le système (le programme n'est jamais lancé). */
const PC_GAME_FILE = { win32: 'Celeste\\Celeste.exe', darwin: 'Celeste.app/Contents/Info.plist', linux: 'Celeste/Celeste.x86_64' };

// Proxy de Chromium : note chaque requête et la refuse, pour qu'aucune ne sorte réellement.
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
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-e2e-plugins-'));
  const fixtures = path.join(tmp, 'fixtures');
  data = path.join(tmp, 'data');
  fs.cpSync(FIXTURES, fixtures, { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  installFrenchPack(data);
  const prefix = JSON.stringify(fixtures).slice(1, -1);
  const config = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'config.json'), 'utf8').replaceAll('@FIXTURES@', prefix));
  // Dossier accordé à org.exemple.dossier (mémorisé dans l'état des plugins) ; un fichier hors de lui ; réglages, dont
  // un secret gardé en clair (pas de trousseau du système sous xvfb).
  granted = path.join(tmp, 'accorde');
  fs.mkdirSync(granted);
  fs.writeFileSync(path.join(granted, 'note.txt'), 'bonjour du dossier\n');
  fs.writeFileSync(path.join(granted, 'film.mkv'), '');
  fs.writeFileSync(path.join(tmp, 'hors.txt'), 'interdit');
  // Dossier de jeux PC (P5-13) : lu par le plugin inclus mire.games.pc ; un jeu par sous-dossier.
  pcGames = path.join(tmp, 'jeux-pc');
  pcGame = PC_GAME_FILE[process.platform] ?? PC_GAME_FILE.linux;
  fs.mkdirSync(path.dirname(path.join(pcGames, pcGame)), { recursive: true });
  fs.writeFileSync(path.join(pcGames, pcGame), '');
  // Épisode de la bibliothèque, lu par le vrai lecteur (fin de lecture, P7-07).
  episode = path.join(fixtures, 'bibliotheque', 'Vidéos', 'Démo', 'Démo S01E02.webm');
  fs.mkdirSync(path.dirname(episode), { recursive: true });
  fs.copyFileSync(path.join(FIXTURES, 'media', 'Démonstration.webm'), episode);
  config.gameSources = [{ id: 'e2e-pc', location: pcGames }];
  config.plugins = { 'org.exemple.dossier': { dossier: granted, cle: { $secret: 'CLE-E2E', encrypted: false } } };
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config, null, 2));
  fs.mkdirSync(path.join(data, 'plugins'), { recursive: true });
  const state = { version: 1, plugins: { 'org.exemple.dossier': { enabled: true, folders: [granted] } } };
  fs.writeFileSync(path.join(data, 'plugins', 'state.json'), JSON.stringify(state));
  // Plugins posés à la main : userData/plugins/<id>/<version>/.
  for (const id of fs.readdirSync(PLUGINS)) {
    const { version } = JSON.parse(fs.readFileSync(path.join(PLUGINS, id, 'mire-plugin.json'), 'utf8'));
    fs.cpSync(path.join(PLUGINS, id), path.join(data, 'plugins', id, version), { recursive: true });
  }
}

const list = () => page.evaluate(() => window.api.pluginsList());
const byId = async () => Object.fromEntries((await list()).map((p) => [p.id, p]));
const search = (q) => page.evaluate((query) => window.api.catalogSearch(query), q);
const journal = (id) => {
  try {
    return fs.readFileSync(path.join(data, 'plugins', 'logs', `${id}.log`), 'utf8');
  } catch {
    return '';
  }
};

/** Attend qu'une condition soit vraie (états asynchrones : démarrage des plugins, lots de tags, chien de garde). */
async function until(what, check, timeout = 20000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    last = await check();
    if (last) return last;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`${what} : délai dépassé`);
}

describe('Hôte de plugins', () => {
  before(async () => {
    prepareData();
    proxy = await startProxy();
    started = Date.now();
    app = await electron.launch({
      cwd: ROOT,
      // --no-sandbox : le bac à sable de Chromium n'est pas disponible sous root ni dans les conteneurs de CI.
      args: [ROOT, '--no-sandbox', `--proxy-server=http://127.0.0.1:${proxy.address().port}`],
      env: { ...process.env, MIRE_USER_DATA: data, TZ: 'Europe/Paris' },
      timeout: 60000,
    });
    app.process().stderr.on('data', (d) => process.stderr.write(d));
    page = await app.firstWindow();
    await page.waitForFunction(() => !!window.api);
    // Pack français actif (P5-08c) : l'interface démarre en anglais et bascule quand les plugins sont démarrés.
    await page.waitForFunction(() => document.documentElement.lang === 'fr', null, { timeout: 30000 });
  });

  after(async () => {
    await app?.close();
    proxy?.close();
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('découvre les plugins, active les valides, refuse les autres avec un message clair', async () => {
    const p = await until('plugins activés', async () => {
      const all = await byId();
      return all['org.exemple.palette']?.status === 'active' && all['org.exemple.annees']?.status === 'active' ? all : null;
    });
    console.log(`Plugins actifs ${Date.now() - started} ms après le lancement de Mire.`);
    assert.equal(p['org.exemple.palette'].level, 'data');
    assert.equal(p['org.exemple.palette'].name, 'Palette de nuit');
    assert.deepEqual(p['org.exemple.palette'].contributions, [{ kind: 'palettes', id: 'nuit' }]);
    assert.equal(p['org.exemple.annees'].level, 'code');
    assert.equal(p['org.exemple.futur'].status, 'refused');
    assert.match(p['org.exemple.futur'].message, /autre version de Mire \(\^9\.0\.0\)/);
    assert.equal(p['org.exemple.sensible'].status, 'refused');
    assert.match(p['org.exemple.sensible'].message, /seuls les plugins livrés avec Mire/);
  });

  it('installe le plugin d’exemple inclus au premier lancement', async () => {
    const p = await until('plugin inclus actif', async () => {
      const all = await byId();
      return all['mire.exemple.inclus']?.status === 'active' ? all['mire.exemple.inclus'] : null;
    });
    assert.equal(p.origin, 'bundled');
    assert.equal(p.level, 'data');
    assert.equal(p.name, 'Exemple de plugin inclus');
    assert.deepEqual(p.contributions, [{ kind: 'packs', id: 'vide' }]);
    await until('installation mémorisée', async () => {
      const state = JSON.parse(fs.readFileSync(path.join(data, 'plugins', 'state.json'), 'utf8'));
      return state.plugins['mire.exemple.inclus']?.bundled === '1.0.0';
    });
    assert.match(journal('mire.exemple.inclus'), /Installé \(livré avec Mire\)/);
  });

  it('charge les textes des plugins dans le moteur de traduction', async () => {
    const info = await page.evaluate(() => window.api.i18nGet());
    const texts = info.catalogs.fr.messages.pluginTexts;
    assert.equal(texts.org_exemple_palette.plugin.name, 'Palette de nuit');
    assert.equal(texts.org_exemple_annees.tags.date, 'Daté');
  });

  it('un plugin de code limité tague les éléments ; ses infos sont cherchables', async () => {
    await page.evaluate(() => window.api.scanLibrary());
    const found = await until('éléments tagués', async () => {
      const r = await search('millesime1902');
      return r.total > 0 ? r : null;
    });
    const key = found.groups[0].elements[0].key;
    const element = await page.evaluate((k) => window.api.catalogElement(k), key);
    assert.ok(element.tags.includes('date'));
    // Seuls les tags déclarés par la contribution sont gardés.
    assert.ok(!element.tags.includes('non-declare'));
    assert.equal(element.infos.millesime, 'millesime1902');
    // Le réseau est refusé dans l'hôte isolé.
    assert.match(journal('org.exemple.annees'), /INFO réseau refusé/);
  });

  it('un plugin qui boucle ou lève une exception est désactivé, Mire continue', async () => {
    const p = await until('plugins fautifs désactivés', async () => {
      const all = await byId();
      return all['org.exemple.boucle']?.status === 'fault' && all['org.exemple.erreur']?.status === 'fault' ? all : null;
    });
    assert.equal(p['org.exemple.boucle'].enabled, false);
    assert.match(p['org.exemple.boucle'].message, /ne répondait plus/);
    assert.match(p['org.exemple.erreur'].message, /panne voulue/);
    assert.match(journal('org.exemple.boucle'), /ERROR/);
    // L'état est mémorisé avec l'erreur (pour le futur Centre).
    const state = JSON.parse(fs.readFileSync(path.join(data, 'plugins', 'state.json'), 'utf8'));
    assert.equal(state.plugins['org.exemple.boucle'].fault.code, 'timeout');
    assert.equal(state.plugins['org.exemple.erreur'].fault.code, 'exception');
    // Les autres plugins et Mire continuent.
    assert.equal(p['org.exemple.annees'].status, 'active');
    assert.ok((await search('millesime2001')).total > 0);
  });

  it('désactive et réactive un plugin sans redémarrer', async () => {
    const off = await page.evaluate(() => window.api.pluginsSetEnabled('org.exemple.annees', false));
    assert.equal(off.status, 'disabled');
    await until('tags retirés', async () => (await search('millesime1902')).total === 0);
    const on = await page.evaluate(() => window.api.pluginsSetEnabled('org.exemple.annees', true));
    assert.equal(on.status, 'active');
    await until('tags revenus', async () => (await search('millesime1902')).total > 0);
    const dataOff = await page.evaluate(() => window.api.pluginsSetEnabled('org.exemple.palette', false));
    assert.equal(dataOff.status, 'disabled');
    const info = await page.evaluate(() => window.api.i18nGet());
    assert.equal(info.catalogs.fr.messages.pluginTexts.org_exemple_palette, undefined);
  });

  it('contexte : un plugin de code limité lit son dossier accordé, se voit refuser le reste', async () => {
    const log = await until('dossier analysé', async () => {
      const j = journal('org.exemple.dossier');
      return /hôte déclaré :/.test(j) ? j : null;
    });
    assert.match(log, /secret reçu/);
    assert.match(log, /lu : bonjour du dossier/);
    assert.match(log, /hors du dossier : refused/);
    assert.match(log, /hôte non déclaré : refused/);
    // Hôte déclaré : la permission passe (le nom en .invalid ne se résout pas, d'où une erreur réseau, pas un refus).
    assert.match(log, /hôte déclaré : http-error/);
    assert.ok(!log.includes('CLE-E2E'));
    // Ses éléments sont au catalogue, sous des clés à lui.
    const found = await until('éléments du plugin', async () => {
      const r = await search('dossierplugin');
      return r.total > 0 ? r : null;
    });
    assert.ok(found.groups[0].elements[0].key.startsWith('plugin:org.exemple.dossier|'));
    // Stockage : userData/plugin-data/<id>/.
    await until('stockage écrit', async () => fs.existsSync(path.join(data, 'plugin-data', 'org.exemple.dossier', 'storage.json')));
    // Le secret ne sort pas vers l'interface ; les autres réglages, si.
    const { config } = await page.evaluate(() => window.api.getConfig());
    assert.deepEqual(config.plugins['org.exemple.dossier'], { dossier: granted });
    assert.ok(!JSON.stringify(config).includes('CLE-E2E'));
  });

  it('Centre (P4-19) : la fiche d’un plugin montre les permissions qu’il demande, et son refus s’il est refusé', async () => {
    const VIEW = '#view mire-centre mire-centre-view';
    // Démarrage terminé : l'horloge n'est remplie qu'après l'affichage de l'Accueil, qui remplacerait le Centre ; les
    // actions de mire-app lui sont ajoutées par le registre des contrôleurs, après sa connexion.
    await page.waitForFunction(() => !!document.getElementById('clock')?.textContent, null, { timeout: 30000 });
    await page.waitForFunction(() => typeof document.querySelector('mire-app')?.open === 'function');
    await page.evaluate(() => document.querySelector('mire-app').open({ target: 'screen:center' }));
    await page.waitForFunction(() => document.querySelector('#view mire-centre')?.showTab);
    await page.evaluate(() => document.querySelector('#view mire-centre').showTab({ tab: 'plugins' }));
    const card = page.locator(`${VIEW} .mire-centre-view__plugin[data-key="org.exemple.dossier"]`);
    await card.waitFor();
    assert.match(await card.locator('.mire-centre-view__meta').textContent(), /Installé à la main · Code limité/);
    await card.locator('ds-trigger.--openPlugin.hydrated').click();
    const sheet = page.locator(`${VIEW} .mire-centre-view__sheet[data-key="org.exemple.dossier"]`);
    await sheet.waitFor();
    assert.deepEqual(await sheet.locator('[data-part="permissions"] li').allTextContents(), [
      'Vous demander l’accès à des dossiers de votre choix',
      'Se connecter à : api.exemple.invalid',
    ]);
    assert.deepEqual(await sheet.locator('[data-part="contributes"] li').allTextContents(), ['Des sources de contenus']);
    await sheet.locator('ds-trigger.mire-centre-view__sheet-back.hydrated').click();
    // Un plugin refusé : son message, et pas de bouton pour l'activer.
    const futur = page.locator(`${VIEW} .mire-centre-view__plugin[data-key="org.exemple.futur"]`);
    await futur.waitFor();
    assert.equal(await futur.locator('.mire-centre-view__state').textContent(), 'Refusé');
    await futur.locator('ds-trigger.--openPlugin.hydrated').click();
    await page.locator(`${VIEW} .mire-centre-view__sheet .mire-centre-view__error`, { hasText: 'autre version de Mire' }).waitFor();
    assert.equal(await page.locator(`${VIEW} .mire-centre-view__sheet-action`).count(), 1, 'désinstaller seulement');
    await page.locator(`${VIEW} ds-trigger.mire-centre-view__sheet-back.hydrated`).click();
  });

  it('fin de lecture (P7-07) : rien sans accord ; reçue une fois accepté dans le Centre ; plus rien une fois l’accord retiré', async () => {
    const ID = 'org.exemple.suivi';
    const PLAYER = 'mire-video-player';
    const VIEW = '#view mire-centre mire-centre-view';
    const FORM = 'mire-dialogs mire-form';
    const received = () => {
      try {
        return JSON.parse(fs.readFileSync(path.join(data, 'plugin-data', ID, 'storage.json'), 'utf8')).values.lues ?? [];
      } catch {
        return [];
      }
    };
    const key = process.platform === 'win32' ? `local:${episode.replace(/\\/g, '/').toLowerCase()}` : `local:${episode}`;
    // Tag et infos posés par le plugin inclus des séries.
    await until('épisode au catalogue', async () => (await page.evaluate((k) => window.api.catalogElement(k), key))?.tags.includes('series'));
    /** Lit l'épisode jusqu'à la 45e seconde, puis ferme le lecteur. */
    const watch = async () => {
      await app.evaluate(({ app: a }, file) => a.emit('second-instance', {}, ['electron', '.', file]), episode);
      await page.waitForFunction((sel) => !document.querySelector(sel).hidden && document.querySelector(`${sel} video`).currentTime > 0, PLAYER);
      await page.evaluate((sel) => {
        const v = document.querySelector(`${sel} video`);
        v.pause();
        v.currentTime = 45;
      }, PLAYER);
      await page.waitForFunction((sel) => !document.querySelector(`${sel} video`).seeking, PLAYER);
      await page.keyboard.press('Escape');
      await page.waitForFunction((sel) => document.querySelector(sel).hidden, PLAYER);
    };
    assert.equal((await byId())[ID].playback, 'ask');
    await watch();

    // Activé dans le Centre : l'accord est demandé, « Refuser » a le focus.
    await page.evaluate(() => document.querySelector('mire-app').open({ target: 'screen:center' }));
    await page.waitForFunction(() => document.querySelector('#view mire-centre')?.showTab);
    await page.evaluate(() => document.querySelector('#view mire-centre').showTab({ tab: 'plugins' }));
    const card = page.locator(`${VIEW} .mire-centre-view__plugin[data-key="${ID}"]`);
    await card.locator('ds-trigger.--disablePlugin.hydrated').click();
    await card.locator('ds-trigger.--enablePlugin.hydrated').click();
    const allow = page.locator(`${FORM} .mire-form__actions ds-trigger.hydrated`, { hasText: 'Accepter' });
    await allow.waitFor();
    assert.match(await page.locator(FORM).textContent(), /« Suivi » veut savoir ce que vous regardez|l’emplacement du fichier/);
    await page.waitForFunction((f) => document.activeElement?.closest(`${f} .mire-form__actions ds-trigger`)?.textContent.includes('Refuser'), FORM);
    await allow.click();
    await until('accord noté', async () => (await byId())[ID].playback === 'allowed');
    await page.waitForFunction((f) => !document.querySelector(f), FORM);

    await watch();
    const [first, ...others] = await until('fin de lecture reçue', async () => (received().length ? received() : null));
    assert.deepEqual(others, [], 'rien de la lecture faite avant l’accord');
    assert.deepEqual(first, { key, kind: 'episode', title: 'Démo S01E02', series: 'Démo', season: 1, episode: 2, position: 45, duration: 360 });

    // Retiré dans les Réglages.
    await page.evaluate(() => document.querySelector('mire-app').open({ target: 'screen:settings' }));
    const toggle = page.locator(`#set-plugin-org-exemple-suivi--playback`);
    await toggle.waitFor();
    await toggle.click();
    await until('accord retiré', async () => (await byId())[ID].playback === 'refused');
    await watch();
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(received().length, 1);
  });

  it('jeux PC (P5-13) : le plugin inclus lit le dossier de jeux ; désactivé, ses jeux partent, réactivé, ils reviennent', async () => {
    const p = await until('plugin des jeux PC actif', async () => {
      const all = await byId();
      return all['mire.games.pc']?.status === 'active' ? all['mire.games.pc'] : null;
    });
    assert.equal(p.origin, 'bundled');
    assert.equal(p.level, 'privileged');
    const games = () => page.evaluate(() => window.api.scanGameSources());
    const found = await until('jeu trouvé', async () => {
      const r = await games();
      return r.games.length ? r : null;
    });
    assert.deepEqual(
      found.games.map((g) => [g.name, g.source]),
      [['Celeste', 'e2e-pc']],
    );
    assert.deepEqual(found.status['e2e-pc'], { ok: true, error: null, count: 1 });
    // Même clé qu'avant l'extraction (`pc:<chemin>`, sans casse sous Windows) : favoris et temps de jeu retrouvés.
    const file = found.games[0].path;
    const key = process.platform === 'win32' ? `pc:${file.replace(/\\/g, '/').toLowerCase()}` : `pc:${file}`;
    const el = await page.evaluate((k) => window.api.catalogElement(k), key);
    assert.deepEqual([el?.name, el?.open], ['Celeste', { kind: 'program', path: file }]);
    assert.equal((await page.evaluate(() => window.api.pluginsSetEnabled('mire.games.pc', false))).status, 'disabled');
    const off = await games();
    assert.deepEqual(off.games, []);
    assert.equal(off.status['e2e-pc'].ok, false);
    assert.equal((await page.evaluate(() => window.api.pluginsSetEnabled('mire.games.pc', true))).status, 'active');
    await until('jeu revenu', async () => ((await games()).games.length === 1 ? true : null));
  });

  it('jeux de console (P5-14a) : le plugin inclus lit le dossier de la console ; jeux de démonstration inchangés ; désactivé puis réactivé', async () => {
    const p = await until('plugin des jeux de console actif', async () => {
      const all = await byId();
      return all['mire.games.roms']?.status === 'active' ? all['mire.games.roms'] : null;
    });
    assert.equal(p.origin, 'bundled');
    assert.equal(p.level, 'code');
    const SNES = 'super-nintendo-631512';
    const roms = () => page.evaluate((id) => window.api.listRoms(id), SNES);
    const found = await until('jeux de la console', async () => {
      const r = await roms();
      return r.ok && r.roms.length ? r : null;
    });
    assert.deepEqual(
      found.roms.map((r) => [r.displayName, path.basename(r.path), r.remote]),
      [
        ['Course de karts', 'Course de karts (Europe).sfc', false],
        ['Jeu de plateforme', 'Jeu de plateforme (France).sfc', false],
      ],
    );
    // Même clé qu'avant l'extraction (`rom:<console>|<chemin>`) : favoris, temps de jeu et fiches retrouvés.
    const file = found.roms[0].path;
    const key = `rom:${SNES}|${process.platform === 'win32' ? file.replace(/\\/g, '/').toLowerCase() : file}`;
    const el = await page.evaluate((k) => window.api.catalogElement(k), key);
    assert.deepEqual([el?.name, el?.open], ['Course de karts', { kind: 'game', console: SNES, path: file }]);
    assert.equal((await page.evaluate(() => window.api.pluginsSetEnabled('mire.games.roms', false))).status, 'disabled');
    const off = await roms();
    assert.equal(off.ok, false);
    assert.equal(await page.evaluate((k) => window.api.catalogElement(k), key), null);
    assert.equal((await page.evaluate(() => window.api.pluginsSetEnabled('mire.games.roms', true))).status, 'active');
    await until('jeux revenus', async () => {
      const r = await roms();
      return r.ok && r.roms.length === 2 ? true : null;
    });
  });
});

// Application empaquetée : le plugin d'exemple doit être dans process.resourcesPath/plugins (`extraResources`).
const PACKAGED =
  process.env.MIRE_E2E_PACKAGED ||
  { linux: path.join(ROOT, 'release', 'linux-unpacked', 'mire'), win32: path.join(ROOT, 'release', 'win-unpacked', 'Mire.exe') }[process.platform];

describe(
  'Plugins inclus dans l’application empaquetée',
  { skip: !PACKAGED || !fs.existsSync(PACKAGED) ? 'pas d’application empaquetée (npm run dist)' : false },
  () => {
    let packaged;
    let dir;

    after(async () => {
      await packaged?.close();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    });

    it('le plugin d’exemple est livré et installé', async () => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-e2e-paquet-'));
      packaged = await electron.launch({
        executablePath: PACKAGED,
        args: ['--no-sandbox'],
        env: { ...process.env, MIRE_USER_DATA: dir },
        timeout: 60000,
      });
      const win = await packaged.firstWindow();
      await win.waitForFunction(() => !!window.api);
      const resources = await packaged.evaluate(() => process.resourcesPath);
      assert.ok(fs.existsSync(path.join(resources, 'plugins', 'mire.exemple.inclus', 'mire-plugin.json')));
      const end = Date.now() + 20000;
      let p;
      while (Date.now() < end && p?.status !== 'active') {
        p = (await win.evaluate(() => window.api.pluginsList())).find((x) => x.id === 'mire.exemple.inclus');
        if (p?.status !== 'active') await new Promise((r) => setTimeout(r, 100));
      }
      assert.equal(p?.status, 'active');
      assert.equal(p.origin, 'bundled');
    });
  },
);
