// Vues web (P1-12) : gestionnaire avec de fausses vues et une fausse fenêtre, session (permissions, extension d'un
// plugin factice, liens magnet) et Widevine. Aucune page n'est chargée.
import '../i18n/french-default.ts';
import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDrm,
  createPluginExtensions,
  createSitePermissions,
  createWebExtensions,
  createWebManager,
  NEUTRAL_COLOR,
  roundRect,
  setupWebSession,
  WEB_PREFERENCES,
} from '../../src/main/web/index.ts';
import { BOOKMARK_COLOR, ROM_COLOR, TV_COLOR } from '../../src/main/lib/web-entry.ts';

type Any = any;

function fakeContents(id: number) {
  const listeners = new Map<string, ((...args: Any[]) => void)[]>();
  const history = ['about:blank'];
  let pos = 0;
  const wc: Any = {
    id,
    log: [] as Any[],
    destroyed: false,
    openHandler: null as Any,
    navigationHistory: {
      canGoBack: () => pos > 0,
      canGoForward: () => pos < history.length - 1,
      goBack: () => (pos -= 1),
      goForward: () => (pos += 1),
    },
    mainFrame: { framesInSubtree: [{ executeJavaScript: async (code: string) => wc.log.push(['js', code]) }] },
    getTitle: () => `Titre ${id}`,
    getURL: () => history[pos],
    isLoading: () => false,
    isDestroyed: () => wc.destroyed,
    loadURL(url: string) {
      history.splice(pos + 1, Infinity, url);
      pos = history.length - 1;
      wc.log.push(['load', url]);
    },
    downloadURL: (url: string) => wc.log.push(['download', url]),
    reload: () => wc.log.push(['reload']),
    stop: () => wc.log.push(['stop']),
    focus: () => wc.log.push(['focus']),
    close: () => wc.log.push(['close']),
    sendInputEvent: (ev: Any) => wc.log.push(['input', ev.type, ev.keyCode]),
    setWindowOpenHandler: (h: Any) => (wc.openHandler = h),
    on(ev: string, fn: Any) {
      listeners.set(ev, [...(listeners.get(ev) || []), fn]);
    },
    emit: (ev: string, ...args: Any[]) => (listeners.get(ev) || []).forEach((fn) => fn(...args)),
  };
  return wc;
}

function setup(extra: Any = {}) {
  const sent: Any[] = [];
  const created: Any[] = [];
  const win: Any = {
    fullScreen: false,
    children: [] as Any[],
    focused: 0,
    isDestroyed: () => false,
    isFullScreen: () => win.fullScreen,
    setFullScreen: (on: boolean) => (win.fullScreen = on),
    getContentSize: () => [1600, 900],
    contentView: {
      addChildView: (v: Any) => win.children.push(v),
      removeChildView: (v: Any) => (win.children = win.children.filter((x: Any) => x !== v)),
    },
    webContents: { focus: () => (win.focused += 1) },
  };
  let config: Any = {
    web: [
      { id: 'netflix', name: 'Netflix', url: 'https://www.netflix.com/browse', mode: 'integrated', search: '', color: '#E50914' },
      { id: 'radio', name: 'Radio', url: 'https://radio.example/', mode: 'integrated', search: '', background: true },
      { id: 'ext', name: 'Ailleurs', url: 'https://ext.example/', mode: 'browser', search: '' },
    ],
    bookmarks: [{ id: 'b1', title: 'Film', site: 'Ex', url: 'https://ex.example/film' }],
    tv: { services: [{ id: 'sfr', name: 'SFR', kind: 'web', url: 'https://tv.sfr.fr/' }] },
    emulators: [
      {
        id: 'snes-1',
        name: 'Super Nintendo',
        romSites: [
          { name: 'A', url: 'https://a.example/' },
          { name: 'B', url: 'https://b.example/' },
        ],
      },
    ],
    pcSites: [],
  };
  const downloads = {
    log: [] as Any[],
    handleWebDownload: (item: Any, ctx: Any) => downloads.log.push(['web', item, ctx]),
    add: async (url: string, ctx: Any) => (downloads.log.push(['torrent', url, ctx]), { ok: true }),
  };
  const browser: string[] = [];
  const web = createWebManager({
    window: () => win,
    createView(prefs) {
      const wc = fakeContents(created.length + 1);
      const view: Any = {
        webContents: wc,
        prefs,
        visible: false,
        bounds: null,
        setBackgroundColor() {},
        setVisible: (v: boolean) => (view.visible = v),
        setBounds: (b: Any) => (view.bounds = b),
      };
      created.push(view);
      return view;
    },
    config: {
      get: () => config,
      update: (fn: Any) => (config = fn(config)),
    },
    defaultRomSites: () => [],
    guessSystem: () => '',
    downloads: () => downloads,
    extensions: () => null,
    whenReady: async () => {},
    openInBrowser: async (url) => (browser.push(url), { ok: true }),
    toUi: (channel, payload) => sent.push([channel, payload]),
    ...extra,
  });
  return { web, win, created, sent, downloads, browser, config: () => config };
}

let t: ReturnType<typeof setup>;
beforeEach(() => {
  t = setup();
});

const channels = (sent: Any[], name: string) => sent.filter(([c]) => c === name).map(([, p]) => p);

describe('ouverture', () => {
  test('une vue par site, isolée et dans le bac à sable ; réouverture sans rechargement', async () => {
    const r = await t.web.open('netflix');
    assert.equal(r.ok, true);
    assert.equal(t.created.length, 1);
    assert.equal(t.created[0].prefs, WEB_PREFERENCES);
    assert.deepEqual({ ...WEB_PREFERENCES }, { partition: 'persist:web', contextIsolation: true, sandbox: true, nodeIntegration: false });
    assert.deepEqual(t.created[0].webContents.log, [['load', 'https://www.netflix.com/browse']]);
    assert.deepEqual(channels(t.sent, 'web-sessions').at(-1), [{ id: 'netflix', name: 'Netflix', color: '#E50914' }]);

    await t.web.open('netflix');
    assert.equal(t.created.length, 1);
    assert.equal(t.created[0].webContents.log.length, 1);
    await t.web.open('netflix', 'https://www.netflix.com/title/1');
    assert.deepEqual(t.created[0].webContents.log.at(-1), ['load', 'https://www.netflix.com/title/1']);
  });

  test('marque-page et sites de jeux déjà ouverts : réaffichés sans rechargement', async () => {
    await t.web.open('bm:b1', null);
    await t.web.open('rom:snes-1', undefined, { site: 1 });
    assert.equal(t.created.length, 2);
    await t.web.open('bm:b1', null);
    await t.web.open('rom:snes-1');
    assert.equal(t.created[0].webContents.log.length, 1);
    assert.equal(t.created[1].webContents.log.length, 1);
    // Sans site demandé, la vue garde le site choisi.
    assert.equal((t.web.stateOf('rom:snes-1') as Any).rom.site, 1);
  });

  test('changer de site de jeux recharge la vue', async () => {
    await t.web.open('rom:snes-1');
    await t.web.open('rom:snes-1', undefined, { site: 1 });
    assert.deepEqual(t.created[0].webContents.log.at(-1), ['load', 'https://b.example/']);
    const st: Any = t.web.stateOf('rom:snes-1');
    assert.equal(st.rom.consoleName, 'Super Nintendo');
    assert.equal(st.bookmarkUrl, null);
  });

  test('site « navigateur » : ouvert dehors ; site inconnu : erreur', async () => {
    assert.deepEqual(await t.web.open('ext'), { ok: true, integrated: false });
    assert.deepEqual(t.browser, ['https://ext.example/']);
    const r: Any = await t.web.open('absent');
    assert.equal(r.ok, false);
    assert.equal(t.created.length, 0);
  });

  test('attend Widevine et le bloqueur avant la première vue', async () => {
    let release: Any;
    const s = setup({ whenReady: () => new Promise((r) => (release = r)) });
    const p = s.web.open('netflix');
    await Promise.resolve();
    assert.equal(s.created.length, 0);
    release();
    await p;
    assert.equal(s.created.length, 1);
  });
});

describe('affichage', () => {
  test('une seule vue visible ; changer de site met en pause les vidéos du précédent, pas la musique', async () => {
    await t.web.open('netflix');
    await t.web.open('radio');
    const [netflix, radio] = t.created;
    t.web.show('netflix', { x: 10.4, y: 20, width: 800, height: 600 });
    assert.equal(netflix.visible, true);
    assert.equal(radio.visible, false);
    assert.deepEqual(netflix.bounds, { x: 10, y: 20, width: 800, height: 600 });
    t.web.show('radio');
    assert.ok(netflix.webContents.log.some(([k]: Any) => k === 'js'));
    assert.equal(netflix.visible, false);
    t.web.show('netflix');
    assert.ok(!radio.webContents.log.some(([k]: Any) => k === 'js'));
  });

  test('masquer rend le focus à Mire', async () => {
    await t.web.open('netflix');
    t.web.show('netflix');
    t.web.hide();
    assert.equal(t.created[0].visible, false);
    assert.equal(t.win.focused, 1);
    assert.equal(t.web.key('Enter'), false);
  });

  test('F11 : immersif en plein écran ; Échap en sort ; F9 revient à Mire', async () => {
    await t.web.open('netflix');
    t.web.show('netflix', { x: 0, y: 60, width: 800, height: 600 });
    const wc = t.created[0].webContents;
    const press = (key: string, mods: Any = {}) => {
      let prevented = false;
      wc.emit('before-input-event', { preventDefault: () => (prevented = true) }, { type: 'keyDown', key, ...mods });
      return prevented;
    };
    assert.equal(press('F11'), true);
    assert.equal(t.win.fullScreen, true);
    assert.deepEqual(t.created[0].bounds, { x: 0, y: 0, width: 1600, height: 900 });
    assert.equal(press('Escape'), true);
    assert.equal(t.win.fullScreen, false);
    assert.deepEqual(t.created[0].bounds, { x: 0, y: 60, width: 800, height: 600 });
    assert.equal(press('a'), false);
    assert.equal(press('F9'), true);
    assert.deepEqual(channels(t.sent, 'web-focus').at(-1), false);
    assert.ok(t.sent.some(([c]) => c === 'web-mire-focus'));
  });

  test('plein écran du lecteur vidéo : Échap laissé à la page, fenêtre rétablie à la sortie', async () => {
    await t.web.open('netflix');
    t.web.show('netflix');
    const wc = t.created[0].webContents;
    wc.emit('enter-html-full-screen');
    assert.equal(t.win.fullScreen, true);
    assert.equal((t.web.stateOf('netflix') as Any).immersive, true);
    let prevented = false;
    wc.emit('before-input-event', { preventDefault: () => (prevented = true) }, { type: 'keyDown', key: 'Escape' });
    assert.equal(prevented, false);
    wc.emit('leave-html-full-screen');
    assert.equal(t.win.fullScreen, false);
  });

  test('vue fermée (Ctrl+W) pendant le plein écran de sa page : la fenêtre en sort, avec ou sans mode immersif', async () => {
    for (const immersive of [false, true]) {
      await t.web.open('netflix');
      t.web.show('netflix');
      const wc = t.created.at(-1).webContents;
      if (immersive) t.web.nav('immersive');
      wc.emit('enter-html-full-screen');
      wc.emit('before-input-event', { preventDefault() {} }, { type: 'keyDown', key: 'w', control: true });
      assert.equal(t.win.fullScreen, false);
      // La vue suivante ne reprend pas le plein écran de la précédente.
      await t.web.open('radio');
      t.web.show('radio');
      assert.equal((t.web.stateOf('radio') as Any).immersive, false);
      t.web.close('radio');
    }
  });

  test('fenêtre qui se ferme : tous les sites sont retirés et fermés, même si l’un l’est déjà', async () => {
    for (const id of ['netflix', 'radio']) {
      await t.web.open(id);
      t.web.show(id);
    }
    const [a, b] = t.created;
    a.webContents.close = () => {
      throw new Error('déjà fermée');
    };
    b.webContents.emit('enter-html-full-screen');
    t.web.onWindowClosing();
    assert.deepEqual(t.win.children, []);
    assert.deepEqual(b.webContents.log.at(-1), ['close']);
    assert.deepEqual(t.web.sessions(), []);
    assert.deepEqual(channels(t.sent, 'web-closed'), [{ id: 'netflix' }, { id: 'radio' }]);
    // macOS : la fenêtre peut être rouverte ; le site repart d'une vue neuve.
    await t.web.open('netflix');
    assert.equal(t.created.length, 3);
  });

  test('fermer une autre vue laisse le plein écran de la page affichée', async () => {
    await t.web.open('radio');
    await t.web.open('netflix');
    t.web.show('netflix');
    t.created[1].webContents.emit('enter-html-full-screen');
    t.web.close('radio');
    assert.equal(t.win.fullScreen, true);
    assert.equal((t.web.stateOf('netflix') as Any).immersive, true);
  });

  test('Ctrl+W ferme la vue et prévient l’interface', async () => {
    await t.web.open('netflix');
    t.web.show('netflix');
    t.created[0].webContents.emit('before-input-event', { preventDefault() {} }, { type: 'keyDown', key: 'w', control: true });
    assert.deepEqual(t.win.children, []);
    assert.deepEqual(t.created[0].webContents.log.at(-1), ['close']);
    assert.deepEqual(channels(t.sent, 'web-closed'), [{ id: 'netflix' }]);
    assert.deepEqual(t.web.sessions(), []);
    assert.equal(t.web.close('netflix'), false);
  });

  test('navigation et touches de la manette vers la vue affichée', async () => {
    await t.web.open('netflix');
    t.web.show('netflix');
    const wc = t.created[0].webContents;
    wc.loadURL('https://www.netflix.com/title/2');
    t.web.nav('back');
    assert.equal(wc.getURL(), 'https://www.netflix.com/browse');
    t.web.onAppCommand('browser-forward');
    assert.equal(wc.getURL(), 'https://www.netflix.com/title/2');
    t.web.nav('home');
    assert.equal(wc.getURL(), 'https://www.netflix.com/browse');
    t.web.key('Back');
    assert.equal(wc.getURL(), 'https://www.netflix.com/title/2');
    t.web.key('Space');
    assert.deepEqual(wc.log.slice(-3), [
      ['input', 'keyDown', 'Space'],
      ['input', 'char', ' '],
      ['input', 'keyUp', 'Space'],
    ]);
    t.web.nav('browser');
    assert.deepEqual(t.browser, ['https://www.netflix.com/title/2']);
  });
});

describe('recherche mémorisée', () => {
  test('site enregistré : modèle dans la configuration', async () => {
    await t.web.open('netflix', 'https://www.netflix.com/search?q=mire');
    const r: Any = t.web.learnSearch('netflix');
    assert.deepEqual([r.ok, r.template], [true, 'https://www.netflix.com/search?q={q}']);
    assert.equal(t.config().web[0].search, 'https://www.netflix.com/search?q={q}');
    assert.equal((t.web.stateOf('netflix') as Any).hasSearch, true);
  });

  test('site de jeux : modèle sur le site choisi de la console', async () => {
    await t.web.open('rom:snes-1', 'https://b.example/?s=mire', { site: 1 });
    t.web.learnSearch('rom:snes-1');
    assert.deepEqual(t.config().emulators[0].romSites, [
      { name: 'A', url: 'https://a.example/' },
      { name: 'B', url: 'https://b.example/', search: 'https://b.example/?s={q}' },
    ]);
    assert.equal((t.web.stateOf('rom:snes-1') as Any).hasSearch, true);
  });

  test('aucun site ouvert', () => {
    assert.deepEqual(t.web.learnSearch(null), { ok: false, error: 'Aucun site ouvert.' });
  });
});

describe('téléchargements', () => {
  test('depuis « Ajouter des jeux » : fichier de jeu téléchargé dans le dossier de la console', async () => {
    await t.web.open('rom:snes-1');
    const wc = t.created[0].webContents;
    assert.deepEqual(wc.openHandler({ url: 'https://cdn.example/jeu.zip?dl=1' }), { action: 'deny' });
    assert.deepEqual(wc.log.at(-1), ['download', 'https://cdn.example/jeu.zip?dl=1']);
    t.web.onDownload({}, 'élément', wc);
    assert.deepEqual(t.downloads.log.at(-1), ['web', 'élément', { console: 'snes-1' }]);
  });

  test('lien magnet : pris par le gestionnaire, depuis une fenêtre ou une navigation', async () => {
    await t.web.open('netflix');
    const wc = t.created[0].webContents;
    assert.deepEqual(wc.openHandler({ url: 'magnet:?xt=1' }), { action: 'deny' });
    let prevented = false;
    wc.emit('will-navigate', { url: 'magnet:?xt=2', preventDefault: () => (prevented = true) });
    assert.equal(prevented, true);
    assert.deepEqual(
      t.downloads.log.map(([k, u, c]: Any) => [k, u, c]),
      [
        ['torrent', 'magnet:?xt=1', {}],
        ['torrent', 'magnet:?xt=2', {}],
      ],
    );
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(channels(t.sent, 'download-added').at(-1), { ok: true, external: false });
    assert.equal(t.web.takeMagnet('https://pas-un-magnet/', wc), false);
  });

  test('configuration enregistrée : les sites ouverts reprennent leur entrée', async () => {
    await t.web.open('netflix');
    t.web.refreshEntries({ ...t.config(), web: [{ id: 'netflix', name: 'Netflix FR', url: 'https://www.netflix.com/fr', search: 'q' }] });
    assert.equal((t.web.stateOf('netflix') as Any).name, 'Netflix FR');
    assert.equal(channels(t.sent, 'web-sessions').at(-1)[0].name, 'Netflix FR');
    assert.equal(channels(t.sent, 'web-state').at(-1).name, 'Netflix FR');
  });

  test('configuration enregistrée : marque-page, console et télévision renommés ; une entrée retirée reste', async () => {
    await t.web.open('bm:b1');
    await t.web.open('rom:snes-1', null, { site: 1 });
    await t.web.open('tv:sfr');
    const next: Any = structuredClone(t.config());
    next.bookmarks[0].title = 'Film revu';
    next.emulators[0].name = 'SNES';
    next.tv.services[0].name = 'SFR TV';
    t.config().emulators = next.emulators;
    t.web.refreshEntries(next);
    const names = () => ['bm:b1', 'rom:snes-1', 'tv:sfr'].map((id) => (t.web.stateOf(id) as Any).name);
    const renamed = names();
    assert.equal(renamed[0], 'Film revu');
    assert.match(renamed[1], /SNES/);
    assert.equal(renamed[2], 'SFR TV');
    assert.equal((t.web.stateOf('rom:snes-1') as Any).rom.site, 1);
    assert.deepEqual(
      channels(t.sent, 'web-sessions')
        .at(-1)
        .map((s: Any) => s.name),
      renamed,
    );

    t.web.refreshEntries({ ...next, bookmarks: [], tv: { services: [] } });
    assert.deepEqual(names(), renamed);
  });
});

describe('extensions', () => {
  // Deux extensions : l'une bloque et compte, l'autre seulement compte ; le gestionnaire ne connaît que l'hôte.
  function withExtensions() {
    const counts = new Map<number, number>();
    const blocker = {
      id: 'bloqueur',
      attach() {},
      detach() {},
      guardNavigation: (url: string) => url.includes('regie.example'),
      blockedCount: (id: number) => counts.get(id) || 0,
      resetPage: (id: number) => counts.delete(id),
      activeOn: (url: string) => !url.includes('autorise.example'),
    };
    const other = { id: 'autre', attach() {}, detach() {}, blockedCount: () => 1 };
    const extensions = createWebExtensions([blocker, other]);
    return { counts, ...setup({ extensions: () => extensions }) };
  }

  test('compteur, bouclier et remise à zéro à la navigation', async () => {
    const x = withExtensions();
    await x.web.open('netflix');
    const wc = x.created[0].webContents;
    x.counts.set(wc.id, 4);
    assert.equal((x.web.stateOf('netflix') as Any).blocked, 5);
    assert.equal((x.web.stateOf('netflix') as Any).adOn, true);
    x.web.onBlockedCount(wc.id);
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(channels(x.sent, 'web-blocked').at(-1), { id: 'netflix', count: 5 });
    wc.loadURL('https://autorise.example/');
    wc.emit('did-navigate');
    assert.equal((x.web.stateOf('netflix') as Any).blocked, 1);
    assert.equal((x.web.stateOf('netflix') as Any).adOn, false);
  });

  test('garde de navigation : la redirection publicitaire est annulée', async () => {
    const x = withExtensions();
    await x.web.open('netflix');
    const wc = x.created[0].webContents;
    const go = (url: string, isMainFrame = true) => {
      let prevented = false;
      wc.emit('will-navigate', { url, isMainFrame, preventDefault: () => (prevented = true) });
      return prevented;
    };
    assert.equal(go('https://regie.example/pub'), true);
    assert.deepEqual(channels(x.sent, 'web-adblocked').at(-1), { id: 'netflix', host: 'regie.example' });
    assert.equal(go('https://regie.example/pub', false), false);
    assert.equal(go('https://www.netflix.com/title/1'), false);
  });

  test('sans extensions : rien de bloqué, bouclier éteint', async () => {
    await t.web.open('netflix');
    assert.equal((t.web.stateOf('netflix') as Any).blocked, 0);
    assert.equal((t.web.stateOf('netflix') as Any).adOn, false);
  });
});

describe('session', () => {
  function fakeSession() {
    const ses: Any = { handlers: {}, ipc: {}, storagePath: '/donnees/Partitions/web' };
    ses.on = (ev: string, fn: Any) => (ses.handlers[ev] = fn);
    ses.setPermissionRequestHandler = (fn: Any) => (ses.handlers.permission = fn);
    ses.setPermissionCheckHandler = (fn: Any) => (ses.handlers.check = fn);
    ses.webRequest = {
      onBeforeRequest: (fn: Any) => (ses.handlers.request = fn),
      onBeforeSendHeaders: (fn: Any) => (ses.handlers.headers = fn),
      onHeadersReceived: (fn: Any) => (ses.handlers.received = fn),
    };
    ses.registerPreloadScript = (s: Any) => (ses.preload = s);
    return ses;
  }
  const pages: Record<number, string> = { 1: 'https://accounts.google.com/signin', 2: 'https://www.youtube.com/' };
  // Plugin factice (comme mire.google-signin) : identité d'origine pour la page de connexion et ce qu'elle charge.
  function fakePlugin() {
    let ses: Any = null;
    const isSignin = (url: string) => url.startsWith('https://accounts.google.com/');
    return {
      id: 'identite',
      attach: (s: Any) => (ses = s),
      detach: () => (ses = null),
      webRequest: {
        onBeforeSendHeaders(d: Any) {
          const page = d.resourceType === 'mainFrame' ? d.url : ses.pageUrl(d.webContentsId);
          return isSignin(page) ? { requestHeaders: { ...d.requestHeaders, 'User-Agent': ses.nativeUserAgent } } : undefined;
        },
      },
      beforePageScript: (url: string, top: string) => (isSignin(url) && isSignin(top) ? `/* userAgent ${ses.nativeUserAgent} */` : ''),
    };
  }
  function wire(magnets: string[] = []) {
    const ses = fakeSession();
    const plugins = createPluginExtensions({ nativeUserAgent: 'UA-Electron', pageUrl: (id) => pages[id] ?? '' });
    const extensions = createWebExtensions([
      { id: 'scripts', attach() {}, detach() {}, beforePageScript: (url) => `/* ${url} */` },
      ...plugins.sync([{ pluginId: 'mire.exemple', id: 'identite', instance: fakePlugin() }]),
    ]);
    setupWebSession({
      session: ses,
      ipcMain: { on: (ch: string, fn: Any) => (ses.ipc[ch] = fn) },
      preloadPath: '/p/web-preload.js',
      onDownload: () => {},
      takeMagnet: (url) => (url.startsWith('magnet:') ? (magnets.push(url), true) : false),
      permissions: createSitePermissions({ sites: () => [], choices: { get: () => undefined, set() {} }, front: () => true, ask() {} }),
      extensions,
    });
    return ses;
  }

  test('permissions accordées et refusées ; lien magnet externe pris', () => {
    const magnets: string[] = [];
    const ses = wire(magnets);
    const ask = (permission: string, details?: Any) => {
      let answer: boolean | null = null;
      ses.handlers.permission(null, permission, (ok: boolean) => (answer = ok), details);
      return answer;
    };
    assert.equal(ask('protected-media-identifier'), true);
    assert.equal(ask('geolocation'), false);
    // Sans site qui les demande : souris, clavier et micro refusés (P7-11).
    for (const p of ['pointerLock', 'keyboardLock', 'media']) assert.equal(ask(p, { mediaTypes: ['audio'] }), false, p);
    assert.equal(ask('openExternal', { externalURL: 'magnet:?xt=3' }), false);
    assert.deepEqual(magnets, ['magnet:?xt=3']);
    assert.equal(ses.preload.filePath, '/p/web-preload.js');
  });

  test('extension d’un plugin : en-têtes modifiés pour la page de connexion et ce qu’elle charge, seulement', async () => {
    const ses = wire();
    assert.equal(typeof ses.handlers.headers, 'function');
    const send = (details: Any) =>
      new Promise((resolve) => {
        ses.handlers.headers({ requestHeaders: { 'User-Agent': 'UA-Chrome' }, ...details }, (r: Any) =>
          resolve(r.requestHeaders?.['User-Agent'] ?? 'UA-Chrome'),
        );
      });
    assert.equal(await send({ resourceType: 'mainFrame', url: 'https://accounts.google.com/' }), 'UA-Electron');
    assert.equal(await send({ resourceType: 'script', url: 'https://gstatic.com/x.js', webContentsId: 1 }), 'UA-Electron');
    assert.equal(await send({ resourceType: 'script', url: 'https://gstatic.com/x.js', webContentsId: 2 }), 'UA-Chrome');
    assert.equal(await send({ resourceType: 'mainFrame', url: 'https://www.google.com/' }), 'UA-Chrome');
  });

  test('script d’avant-page : un seul canal, servi aux seules vues web', () => {
    const ses = wire();
    assert.equal(ses.ipc['mire:scriptlets'], undefined);
    assert.equal(ses.ipc['mire:signin-ua'], undefined);
    const ask = (url: string, sender: Any) => {
      const ev: Any = { sender };
      ses.ipc['mire:before-page'](ev, url);
      return ev.returnValue.script as string;
    };
    const view = (url: string, session: Any = ses) => ({ getURL: () => url, isDestroyed: () => false, session });

    const google = ask(pages[1], view(pages[1]));
    assert.match(google, /\/\* https:\/\/accounts\.google\.com\/signin \*\//);
    assert.match(google, /userAgent UA-Electron/);
    const youtube = ask(pages[2], view(pages[2]));
    assert.match(youtube, /\/\* https:\/\/www\.youtube\.com\/ \*\//);
    assert.doesNotMatch(youtube, /userAgent/);
    // Même session retrouvée par son dossier (objet session différent).
    assert.notEqual(ask(pages[2], view(pages[2], { storagePath: ses.storagePath })), '');
    // Fenêtre de Mire (autre session), page fermée ou sans expéditeur : rien.
    assert.equal(ask(pages[2], view(pages[2], { storagePath: null })), '');
    assert.equal(ask(pages[2], { ...view(pages[2]), isDestroyed: () => true }), '');
    assert.equal(ask(pages[2], undefined), '');
  });
});

describe('Widevine', () => {
  test('sans castLabs : rien à attendre', async () => {
    const drm = createDrm({ components: null, platform: 'linux' });
    drm.start();
    assert.equal(await drm.whenReady(), false);
    assert.deepEqual(drm.status(), { ecs: false, platform: 'linux' });
  });

  test('prêt, en échec ou trop lent', async () => {
    const comp = (whenReady: () => Promise<unknown>): Any => ({
      whenReady,
      WIDEVINE_CDM_ID: 'wv',
      status: () => ({ wv: { status: 'ok', version: '4.10' } }),
    });
    const ok = createDrm({ components: comp(async () => {}), platform: 'win32' });
    ok.start();
    assert.equal(await ok.whenReady(), true);
    assert.deepEqual(ok.status(), { ecs: true, platform: 'win32', widevine: { status: 'ok', version: '4.10' } });

    const errors: unknown[] = [];
    const ko = createDrm({ components: comp(() => Promise.reject(new Error('non'))), onError: (e) => errors.push(e) });
    ko.start();
    assert.equal(await ko.whenReady(), false);
    assert.equal(errors.length, 1);

    const slow = createDrm({ components: comp(() => new Promise(() => {})), timeoutMs: 5 });
    slow.start();
    assert.equal(await slow.whenReady(), false);
  });
});

// P4-16 : la barre du site affiche le nom et la couleur publiés ici, sans relire la configuration.
describe('état publié (web-state)', () => {
  test('nom, couleur et genre de chaque vue viennent de son entrée', async () => {
    await t.web.open('netflix');
    await t.web.open('rom:snes-1');
    await t.web.open('bm:b1');
    await t.web.open('tv:sfr');
    const pick = (id: string) => {
      const st: Any = t.web.stateOf(id);
      return { kind: st.kind, name: st.name, color: st.color };
    };
    assert.deepEqual(pick('netflix'), { kind: 'site', name: 'Netflix', color: '#E50914' });
    assert.deepEqual(pick('rom:snes-1'), { kind: 'rom', name: 'Jeux : Super Nintendo', color: ROM_COLOR });
    assert.deepEqual(pick('bm:b1'), { kind: 'bookmark', name: 'Film', color: BOOKMARK_COLOR });
    assert.deepEqual(pick('tv:sfr'), { kind: 'tv', name: 'SFR', color: TV_COLOR });
  });

  test('une couleur mal écrite dans la configuration est remplacée par la couleur neutre', async () => {
    t.config().web.push({ id: 'bad', name: 'Bad', url: 'https://bad.example/', mode: 'integrated', search: '', color: 'red;background:url(x)' });
    await t.web.open('bad');
    assert.equal((t.web.stateOf('bad') as Any).color, NEUTRAL_COLOR);
  });

  test('chaque changement de la page publie l’état, avec son nom et sa couleur', async () => {
    await t.web.open('tv:sfr');
    t.web.show('tv:sfr', { x: 0, y: 0, width: 10, height: 10 });
    t.sent.length = 0;
    t.created[0].webContents.emit('page-title-updated');
    const st: Any = channels(t.sent, 'web-state').at(-1);
    assert.equal(st.id, 'tv:sfr');
    assert.equal(st.name, 'SFR');
    assert.equal(st.color, TV_COLOR);
  });

  test('une adresse donnée par l’interface qui n’est pas http(s) est ignorée : la vue charge son entrée', async () => {
    await t.web.open('netflix', 'file:///etc/passwd');
    await t.web.open('netflix', 'javascript:alert(1)');
    const loads = t.created[0].webContents.log.filter(([k]: Any[]) => k === 'load').map(([, u]: Any[]) => u);
    assert.deepEqual([...new Set(loads)], ['https://www.netflix.com/browse']);
  });

  test('une position donnée par l’interface est arrondie et jamais négative', () => {
    assert.deepEqual(roundRect({ x: -4.4, y: 10.6, width: 99.5, height: Number.NaN }), { x: 0, y: 11, width: 100, height: 0 });
    assert.deepEqual(roundRect(null), { x: 0, y: 0, width: 0, height: 0 });
  });
});

describe('manette transmise au site (P6-06a)', () => {
  const NETFLIX = { id: 'netflix', name: 'Netflix', url: 'https://www.netflix.com/browse', mode: 'integrated' as const, search: '' };

  test('publiée pour un site enregistré seulement : demande du plugin, puis choix de l’utilisateur', async () => {
    await t.web.open('netflix');
    await t.web.open('rom:snes-1');
    await t.web.open('bm:b1');
    await t.web.open('tv:sfr');
    assert.equal((t.web.stateOf('netflix') as Any).padToSite, false);
    t.web.refreshEntries({ ...t.config(), web: [{ ...NETFLIX, gamepadWanted: true }] });
    assert.equal((t.web.stateOf('netflix') as Any).padToSite, true);
    t.web.refreshEntries({ ...t.config(), web: [{ ...NETFLIX, gamepadWanted: true, gamepadToSite: false }] });
    assert.equal((t.web.stateOf('netflix') as Any).padToSite, false);
    for (const id of ['rom:snes-1', 'bm:b1', 'tv:sfr']) assert.equal((t.web.stateOf(id) as Any).padToSite, false, id);
  });

  test('un réglage changé republie l’état du site ; un autre changement ne le republie pas', async () => {
    await t.web.open('netflix');
    const states = () => channels(t.sent, 'web-state').filter((s: Any) => s.id === 'netflix');
    const before = states().length;
    t.web.refreshEntries({ ...t.config(), web: [{ ...NETFLIX, gamepadToSite: true }] });
    assert.equal(states().length, before + 1);
    assert.equal((states().at(-1) as Any).padToSite, true);
    t.web.refreshEntries({ ...t.config(), web: [{ ...NETFLIX, url: 'https://www.netflix.com/fr', gamepadToSite: true }] });
    assert.equal(states().length, before + 1);
  });

  test('F9 rend la main à Mire depuis un site qui a la manette', async () => {
    await t.web.open('netflix');
    t.web.refreshEntries({ ...t.config(), web: [{ ...NETFLIX, gamepadToSite: true }] });
    t.web.show('netflix', { x: 0, y: 0, width: 800, height: 600 });
    const wc = t.created[0].webContents;
    wc.emit('focus');
    assert.equal(channels(t.sent, 'web-focus').at(-1), true);
    let prevented = false;
    wc.emit('before-input-event', { preventDefault: () => (prevented = true) }, { type: 'keyDown', key: 'F9' });
    assert.equal(prevented, true);
    assert.equal(channels(t.sent, 'web-focus').at(-1), false);
    assert.equal(channels(t.sent, 'web-mire-focus').length, 1);
  });
});
