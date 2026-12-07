// Bloqueur de publicités (repris de test/web/adblock.test.js de Mire avant P5-17b), testé sur sa sortie construite
// (ce qui part dans le paquet) avec un contexte factice : listes téléchargées par `ctx.http`, moteur en cache dans
// `ctx.storage`, blocage, compteur, sites autorisés et bouclier (`ctx.settings.set`), redirections publicitaires,
// scripts correcteurs, masquage d'après la page, règles `$csp` ; sans connexion, aucune erreur.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { URL } from 'node:url';

const createAdblock = (await import('../dist/adblock.mjs')).default;
const { CHUNK, LIST_HOSTS, RESOURCES_URL, listAllowed, pageAllowed, siteOf } = await import('../dist/adblock.mjs');

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const manifest = JSON.parse(read('../mire-plugin.json'));
const RESOURCES = read('./fixtures/resources.json');
const LIST = [
  '||regie.example^',
  '||regie.example/neutre.js$script,redirect=noopjs',
  'site.example##.pub',
  '##.banniere-generique',
  'site.example##+js(window.name-defuser)',
  "||site.example^$csp=script-src-attr 'none'",
].join('\n');

const pages = { 7: 'https://site.example/', 8: 'https://autorise.example/' };
// Session telle que Mire la donne (ExtensionSession).
const session = Object.freeze({ pageUrl: (id) => pages[id] ?? '', nativeUserAgent: 'UA' });

/** Contexte factice : `online` (listes lues), stockage en mémoire, réglages déclarés avec `set` et `onChange`. */
function context({ online = true, settings = {}, storage = new Map() } = {}) {
  const fetched = [];
  const listeners = new Set();
  const values = { allowlist: [], customLists: [], ...settings };
  const logs = [];
  const ctx = {
    id: 'mire.adblock',
    version: '1.0.0',
    locale: 'fr',
    http: {
      getText: async (url) => {
        fetched.push(url);
        if (!online) throw new Error('hors ligne');
        return url === RESOURCES_URL ? RESOURCES : LIST;
      },
    },
    storage: {
      get: async (k) => structuredClone(storage.get(k)),
      set: async (k, v) => {
        assert.ok(JSON.stringify([k, v]).length < 1024 * 1024, 'un message du contexte fait 1 Mio au plus');
        storage.set(k, structuredClone(v));
      },
      delete: async (k) => void storage.delete(k),
      keys: async () => [...storage.keys()],
    },
    settings: {
      get: (k) => structuredClone(values[k]),
      set: async (k, v) => {
        assert.ok(k in values, `réglage déclaré : ${k}`);
        values[k] = v ?? [];
        for (const l of listeners) l(k);
      },
      onChange: (l) => (listeners.add(l), () => listeners.delete(l)),
    },
    log: { info() {}, warn: (m) => logs.push(m), error: (m) => logs.push(m) },
    events: { on: () => () => {} },
  };
  return { ctx, fetched, storage, values, logs };
}

async function started(options) {
  const t = context(options);
  const adblock = await createAdblock(t.ctx);
  adblock.attach(session);
  await adblock.refresh();
  return { ...t, adblock };
}

describe('manifeste', () => {
  test('code sensible pour les vues web, hôtes des listes seulement, deux réglages', () => {
    assert.equal(manifest.id, 'mire.adblock');
    assert.equal(manifest.version, '1.0.0');
    assert.equal(manifest.level, 'privileged');
    assert.deepEqual(manifest.contributes, { webExtensions: [{ id: 'adblock', main: 'dist/adblock.mjs' }] });
    assert.deepEqual(Object.keys(manifest.permissions).sort(), ['hosts', 'webViews']);
    assert.equal(manifest.permissions.webViews, true);
    assert.deepEqual(manifest.permissions.hosts, LIST_HOSTS);
    assert.deepEqual(
      manifest.settings.map((s) => [s.key, s.type]),
      [
        ['allowlist', 'list'],
        ['customLists', 'list'],
      ],
    );
  });

  test('textes en français et en anglais, mêmes clés', () => {
    const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
    const fr = JSON.parse(read('../i18n/fr.json')).messages;
    const en = JSON.parse(read('../i18n/en.json')).messages;
    assert.deepEqual(keys(fr).sort(), keys(en).sort());
    for (const s of manifest.settings) assert.ok(fr.settings[s.key].label && en.settings[s.key].label);
  });
});

describe('bloqueur', () => {
  test('sans connexion ni cache : aucune erreur, rien n’est bloqué ; nouvel essai plus tard', async () => {
    const t = context({ online: false });
    const adblock = await createAdblock(t.ctx);
    adblock.attach(session);
    assert.equal(await adblock.refresh(), false);
    assert.equal(adblock.ready(), false);
    assert.deepEqual(await adblock.webRequest.onBeforeRequest({ url: 'https://regie.example/x.js', resourceType: 'script', webContentsId: 7 }), {});
    assert.equal(adblock.beforePageScript('https://site.example/'), '');
    assert.equal(adblock.guardNavigation('https://regie.example/', 'https://site.example/'), false);
    assert.equal(adblock.cosmetics({ url: 'https://site.example/', first: true, classes: [], ids: [], hrefs: [] }), undefined);
    assert.ok(t.logs.some((l) => /Listes non mises à jour/.test(l)));
  });

  test('listes téléchargées : blocage, ressource neutre, compteur, sites autorisés, redirection publicitaire', async () => {
    const { adblock, fetched } = await started({ settings: { allowlist: ['autorise.example'] } });
    assert.ok(fetched.includes('https://easylist-downloads.adblockplus.org/liste_fr.txt'));
    assert.ok(fetched.includes(RESOURCES_URL));
    const req = (d) => adblock.webRequest.onBeforeRequest(d);
    assert.deepEqual(req({ url: 'https://regie.example/x.js', resourceType: 'script', webContentsId: 7 }), { cancel: true });
    assert.deepEqual(req({ url: 'https://cdn.example/x.js', resourceType: 'script', webContentsId: 7 }), {});
    assert.match(req({ url: 'https://regie.example/neutre.js', resourceType: 'script', webContentsId: 7 }).redirectURL, /^data:application\/javascript/);
    assert.deepEqual(req({ url: 'https://regie.example/', resourceType: 'mainFrame', webContentsId: 7 }), {});
    assert.equal(adblock.blockedCount(7), 1);
    // Site autorisé : rien n'est bloqué ni compté.
    assert.deepEqual(req({ url: 'https://regie.example/y.js', resourceType: 'script', webContentsId: 8 }), {});
    assert.equal(adblock.blockedCount(8), 0);
    assert.equal(adblock.activeOn(pages[8]), false);
    assert.equal(adblock.activeOn(pages[7]), true);
    adblock.resetPage(7);
    assert.equal(adblock.blockedCount(7), 0);
    // Redirection publicitaire vers une régie, mais pas une navigation dans le même site, ni depuis un site autorisé.
    assert.equal(adblock.guardNavigation('https://regie.example/clic', 'https://site.example/'), true);
    assert.equal(adblock.guardNavigation('https://site.example/2', 'https://site.example/'), false);
    assert.equal(adblock.guardNavigation('https://regie.example/clic', 'https://autorise.example/'), false);
    assert.equal(siteOf('https://www.site.example/a'), 'site.example');
    assert.equal(pageAllowed(['autorise.example'], 'https://www.autorise.example/'), true);
  });

  test('scripts correcteurs dans la page, chacun dans son bloc ; pas sur un site autorisé', async () => {
    const { adblock } = await started({ settings: { allowlist: ['autorise.example'] } });
    const code = adblock.beforePageScript('https://site.example/');
    assert.match(code, /^try \{\n/);
    assert.match(code, /window\.name=""/);
    assert.equal(adblock.beforePageScript('https://autorise.example/'), '');
    assert.equal(adblock.beforePageScript('file:///x'), '');
  });

  test('masquage d’après la page : règles du site au début, puis celles qui visent ce que la page contient', async () => {
    const { adblock } = await started({ settings: { allowlist: ['autorise.example'] } });
    const first = adblock.cosmetics({ url: 'https://site.example/', first: true, classes: [], ids: [], hrefs: [] });
    assert.match(first.css, /\.pub/);
    const dom = adblock.cosmetics({ url: 'https://autre.example/', first: false, classes: ['banniere-generique'], ids: [], hrefs: [] });
    assert.match(dom.css, /\.banniere-generique/);
    assert.equal(adblock.cosmetics({ url: 'https://autorise.example/', first: true, classes: [], ids: [], hrefs: [] }), undefined);
  });

  test('règle $csp : politique ajoutée à la page, en plus de celle du site', async () => {
    const { adblock } = await started();
    const r = adblock.webRequest.onHeadersReceived({
      url: 'https://site.example/',
      resourceType: 'mainFrame',
      webContentsId: 7,
      responseHeaders: { 'Content-Security-Policy': ['default-src *'] },
    });
    assert.deepEqual(r, { responseHeaders: { 'content-security-policy': ["script-src-attr 'none';default-src *"] } });
    assert.deepEqual(adblock.webRequest.onHeadersReceived({ url: 'https://site.example/a.js', resourceType: 'script', webContentsId: 7 }), {});
  });

  test('bouclier : le site affiché entre dans les sites autorisés (réglage du plugin), puis en sort', async () => {
    const { adblock, values } = await started();
    assert.equal(await adblock.toggleSite('https://www.site.example/video'), false);
    assert.deepEqual(values.allowlist, ['site.example']);
    assert.equal(adblock.activeOn('https://site.example/'), false);
    assert.deepEqual(adblock.webRequest.onBeforeRequest({ url: 'https://regie.example/x.js', resourceType: 'script', webContentsId: 7 }), {});
    assert.equal(await adblock.toggleSite('https://site.example/'), true);
    assert.deepEqual(values.allowlist, []);
  });

  test('listes de l’utilisateur : seulement sur un hôte permis ; un changement reconstruit le moteur', async () => {
    assert.equal(listAllowed('https://filters.adtidy.org/x.txt'), true);
    assert.equal(listAllowed('http://filters.adtidy.org/x.txt'), false);
    assert.equal(listAllowed('https://listes.example/a.txt'), false);
    const { ctx, fetched, logs, adblock } = await started({ settings: { customLists: ['https://listes.example/a.txt', 'https://easylist.to/x.txt'] } });
    assert.ok(fetched.includes('https://easylist.to/x.txt'));
    assert.ok(!fetched.includes('https://listes.example/a.txt'));
    assert.ok(logs.some((l) => /hôte non permis.*listes\.example/.test(l)));
    fetched.length = 0;
    await ctx.settings.set('customLists', ['https://pgl.yoyo.org/y.txt']);
    await adblock.refresh();
    assert.ok(fetched.includes('https://pgl.yoyo.org/y.txt'));
  });

  test('moteur en cache, par morceaux : rien n’est retéléchargé au lancement suivant ; autre version : reconstruit', async () => {
    const first = await started();
    const meta = first.storage.get('cache');
    assert.equal(meta.key.startsWith('1.0.0/'), true);
    assert.ok(meta.chunks >= 1);
    for (let i = 0; i < meta.chunks; i++) assert.ok(first.storage.get(`cache/${i}`).length <= CHUNK);
    const again = context({ online: false, storage: first.storage });
    const adblock = await createAdblock(again.ctx);
    adblock.attach(session);
    assert.equal(adblock.ready(), true);
    assert.deepEqual(again.fetched, []);
    assert.deepEqual(adblock.webRequest.onBeforeRequest({ url: 'https://regie.example/x.js', resourceType: 'script', webContentsId: 7 }), { cancel: true });
    // Autre version du plugin : cache ignoré.
    const other = context({ online: false, storage: first.storage });
    other.ctx.version = '1.0.1';
    const stale = await createAdblock(other.ctx);
    assert.equal(stale.ready(), false);
  });

  test('détaché (plugin désactivé) : plus rien n’est bloqué', async () => {
    const { adblock } = await started();
    adblock.detach();
    assert.deepEqual(adblock.webRequest.onBeforeRequest({ url: 'https://regie.example/x.js', resourceType: 'script', webContentsId: 7 }), {});
  });
});
