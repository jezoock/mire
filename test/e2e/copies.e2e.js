'use strict';
/**
 * Télécharger un élément distant, puis lire la copie (P7-08), de bout en bout dans Electron : une source d'essai
 * (`test/e2e/copies/`, dans l'hôte isolé) propose les épisodes d'un serveur local ; depuis l'explorateur, l'épisode est
 * téléchargé dans le dossier de la bibliothèque, lu par `media://` sans plus rien demander au serveur, puis sa copie est
 * effacée et la lecture revient en ligne. Une page à la place d'un son, ou une redirection vers un hôte que le plugin n'a
 * pas déclaré, ne laissent rien. Accord de l'utilisateur (P7-08b) : chaque hôte non déclaré est demandé, nommé, puis
 * retiré dans les Réglages.
 * Lancement : npm run test:e2e, ou seul : node --test test/e2e/copies.e2e.js après npm run build (sous Linux sans
 * écran : xvfb-run -a -s "-screen 0 1920x1080x24" …). Le `fetch` de Node est coupé hors de la boucle locale (offline.js).
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { _electron: electron } = require('playwright-core');
const { TMP } = require('./machine');
const { installFrenchPack } = require('./french-pack.js');

const ROOT = path.join(__dirname, '..', '..');
const SOUND = fs.readFileSync(path.join(__dirname, 'fixtures', 'media', 'Morceau un.opus'));
const KEY = (id) => `plugin:org.exemple.copie|${id}`;
const COPY = '.mire-explorer-view__preview ds-trigger[data-preview-action="copy"]';

const seen = [];
let tmp;
let library;
let server;
let base;
let app;
let page;

const call = (method, ...args) => page.evaluate(([m, a]) => window.api[m](...a), [method, args]);
const copyIs = (state) => page.locator(`${COPY}[data-copy="${state}"].hydrated`).waitFor();
const files = (dir = library) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).flatMap((e) => (e.isFile() ? [e.name] : []));

/** Sources → la source d'essai → l'épisode : son aperçu. */
async function showEpisode(name = 'Épisode : 1') {
  for (const text of ['Sources', 'org.exemple.copie', name]) await page.locator('.mire-explorer-view__row.hydrated', { hasText: text }).click();
}

/** Fiche d'un téléchargement une fois arrêtée. */
async function ended(id) {
  for (let i = 0; i < 100; i++) {
    const { items } = await call('downloadsList');
    const it = items.find((x) => x.id === id);
    if (it && ['done', 'error'].includes(it.state)) return it;
    await new Promise((r) => setTimeout(r, 50));
  }
  return assert.fail('téléchargement jamais fini');
}

describe('télécharger un élément distant (P7-08)', () => {
  before(async () => {
    server = http.createServer((req, res) => {
      seen.push(req.url);
      if (req.url === '/podcast/ep/1') return res.writeHead(200, { 'content-type': 'audio/ogg', 'content-length': SOUND.length }).end(SOUND);
      if (req.url === '/podcast/ep/page.mp3') return res.writeHead(200, { 'content-type': 'text/html' }).end('<p>Connexion</p>');
      if (req.url === '/podcast/ep/ailleurs.mp3') return res.writeHead(302, { location: '/prive/secret.mp3' }).end();
      return res.writeHead(200, { 'content-type': 'audio/mpeg' }).end('secret');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}/podcast`;
    tmp = fs.mkdtempSync(path.join(TMP, 'mire-e2e-copies-'));
    const data = path.join(tmp, 'data');
    library = path.join(tmp, 'Musique');
    fs.mkdirSync(data, { recursive: true });
    fs.mkdirSync(library);
    const config = {
      version: 10,
      ui: { language: 'fr' },
      library: { sources: [{ id: 'bib', kind: 'audio', location: library }] },
      plugins: { 'org.exemple.copie': { serveur: { $url: base } } },
    };
    fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
    fs.cpSync(path.join(__dirname, 'copies', 'org.exemple.copie'), path.join(data, 'plugins', 'org.exemple.copie', '1.0.0'), { recursive: true });
    installFrenchPack(data);
    app = await electron.launch({
      cwd: ROOT,
      args: ['-r', path.join(__dirname, 'offline.js'), '-r', path.join(__dirname, 'copies', 'hosts.js'), ROOT, '--no-sandbox'],
      env: { ...process.env, MIRE_USER_DATA: data },
      timeout: 60000,
    });
    app.process().stderr.on('data', (d) => process.stderr.write(d));
    // Pas de corbeille dans un conteneur : le fichier est effacé à la place.
    await app.evaluate(({ shell }) => {
      shell.trashItem = async (p) => process.getBuiltinModule('node:fs').promises.unlink(p);
    });
    page = await app.firstWindow();
    page.setDefaultTimeout(15000);
    await page.waitForFunction(() => !!window.api && document.documentElement.lang === 'fr' && !!document.querySelector('mire-home-view.hydrated'));
    for (let i = 0; i < 150 && !(await call('catalogElement', KEY('un'))); i++) await new Promise((r) => setTimeout(r, 100));
  });

  after(async () => {
    await app?.close();
    server?.close();
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('proposé pour un hôte que le plugin peut joindre, pas pour un autre', async () => {
    assert.deepEqual(await call('copiesState', KEY('un')), { state: 'offered' });
    assert.equal(await call('copiesState', KEY('hors')), null);
    assert.equal((await call('copiesDownload', KEY('hors'))).ok, false);
    assert.deepEqual(seen, []);
  });

  it('téléchargé depuis l’explorateur, dans le dossier de la bibliothèque', async () => {
    await page.evaluate(() => document.querySelector('mire-app').open({ target: 'screen:explorer' }));
    await showEpisode();
    await copyIs('offered');
    assert.equal((await page.locator(COPY).textContent()).trim(), 'Télécharger');
    await page.locator(COPY).click();
    await copyIs('copied');
    assert.equal((await page.locator(COPY).textContent()).trim(), 'Effacer la copie');
    const file = path.join(library, 'Mire', 'Émission', 'Épisode _ 1.ogg');
    assert.deepEqual(files(), ['Épisode _ 1.ogg']);
    assert.ok(fs.readFileSync(file).equals(SOUND));
    assert.deepEqual(await call('copiesState', KEY('un')), { state: 'copied', file });
    assert.equal(await call('copiesPlayPath', `${base}/ep/1`), file);
    assert.deepEqual(seen, ['/podcast/ep/1']);
    const { items } = await call('downloadsList');
    assert.deepEqual(
      items.map((d) => [d.kind, d.state, d.file]),
      [['element', 'done', file]],
    );
  });

  it('la lecture prend la copie, par media://, sans rien demander au serveur', async () => {
    await page.locator('.mire-explorer-view__preview ds-trigger[data-preview-action="play"]').click();
    await page.waitForFunction(() => {
      const mini = document.querySelector('mire-mini-player');
      return !mini.hidden && mini.playing && mini.position > 0;
    });
    // Le son avance alors que le serveur n'a eu que la demande du téléchargement.
    assert.deepEqual(seen, ['/podcast/ep/1']);
    await page.locator('mire-mini-player ds-trigger[action="stop"] button').click();
    // Le mini-lecteur fermé, le focus revient à la première colonne, qui ouvre sa première ligne.
    await page.waitForFunction(() => !document.querySelector('.mire-explorer-view__preview'));
  });

  it('copie effacée après confirmation : la lecture revient en ligne, le téléchargement est proposé de nouveau', async () => {
    await showEpisode();
    await copyIs('copied');
    await page.locator(COPY).click();
    await page.locator('mire-dialogs mire-form .mire-form__actions ds-trigger.hydrated', { hasText: 'Effacer la copie' }).click();
    await copyIs('offered');
    assert.deepEqual(files(), []);
    assert.equal(await call('copiesPlayPath', `${base}/ep/1`), `${base}/ep/1`);
  });

  it('une page à la place d’un son, ou une redirection hors de l’adresse accordée : rien n’est gardé', async () => {
    seen.length = 0;
    const html = await ended((await call('copiesDownload', KEY('page'))).id);
    assert.match(html.error, /rien n’a été gardé/);
    const moved = await ended((await call('copiesDownload', KEY('ailleurs'))).id);
    assert.match(moved.error, /127\.0\.0\.1.*n’a pas le droit de joindre/);
    assert.deepEqual(seen, ['/podcast/ep/page.mp3', '/podcast/ep/ailleurs.mp3']);
    assert.deepEqual(files(), []);
  });

  it('hôte non déclaré (P7-08b) : demandé à chaque étape, nommé, refusé par défaut ; retiré dans les Réglages', async () => {
    const FORM = 'mire-dialogs mire-form';
    const asked = () => app.evaluate(() => globalThis.fakeHosts);
    const answer = (text) => page.locator(`${FORM} .mire-form__actions ds-trigger.hydrated`, { hasText: text }).click();
    const boxFor = (host) => page.waitForFunction(([f, h]) => document.querySelector(f)?.textContent.includes(`Télécharger depuis ${h} ?`), [FORM, host]);
    const closed = () => page.waitForFunction((f) => !document.querySelector(f), FORM);
    await showEpisode('À accepter');
    await copyIs('offered');

    // Refusé : rien n'est demandé au site, rien n'est retenu.
    await page.locator(COPY).click();
    await boxFor('mesure.exemple.org');
    await page.waitForFunction((f) => document.activeElement?.closest(`${f} .mire-form__actions ds-trigger`)?.textContent.includes('Refuser'), FORM);
    await answer('Refuser');
    await closed();
    assert.deepEqual(await asked(), []);

    // Accepté : la redirection mène à un second hôte, demandé à son tour.
    await page.locator(COPY).click();
    await boxFor('mesure.exemple.org');
    await answer('Accepter');
    await boxFor('media.exemple.org');
    assert.deepEqual(await asked(), ['mesure.exemple.org']);
    await answer('Accepter');
    await copyIs('copied');
    assert.deepEqual(files(), ['À accepter.ogg']);
    assert.deepEqual(await asked(), ['mesure.exemple.org', 'mesure.exemple.org', 'media.exemple.org']);

    await page.evaluate(() => document.querySelector('mire-app').open({ target: 'screen:settings' }));
    const toggles = page.locator('[id^="set-plugin-org-exemple-copie--download"]');
    await toggles.first().waitFor();
    assert.equal(await toggles.count(), 2);
    await toggles.first().click();
    await page.waitForFunction(() => document.querySelectorAll('[id^="set-plugin-org-exemple-copie--download"]').length === 1);
    const [plugin] = (await call('pluginsSettings')).filter((p) => p.id === 'org.exemple.copie');
    assert.deepEqual(plugin.downloadHosts, ['media.exemple.org']);
  });
});
