// Souris, clavier et micro accordés site par site (P7-11) : champ `permissions` du SDK (dépôt officiel seulement),
// provenance du plugin dans le cœur, origine exacte, micro demandé à l'utilisateur et retirable, session, barre du site.
import '../i18n/french-default.ts';
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readWebAppPermissions, WEB_APP_PERMISSIONS, type WebAppPermission } from '../../packages/plugin-sdk/src/index.ts';
import { validatePluginDir } from '../../packages/plugin-sdk/src/validate-dir.ts';
import type { ContributionEntry } from '../../src/main/plugins/registry.ts';
import { createJournal } from '../../src/main/plugins/journal.ts';
import { createPluginService } from '../../src/main/plugins/service.ts';
import { createPluginState } from '../../src/main/plugins/state.ts';
import { readWebApp, readWebApps, syncWebApps } from '../../src/main/plugins/web-apps.ts';
import { createRegistry } from '../../src/main/catalog/tags/registry.ts';
import { createMicrophoneChoices, createSitePermissions, httpsOrigin, setupWebSession } from '../../src/main/web/index.ts';
import type { PermissionPage, PermissionSite } from '../../src/main/web/index.ts';
import { microphoneOf, webBarView } from '../../src/renderer/web/model.ts';

type Any = any;

const root = mkdtempSync(path.join(os.tmpdir(), 'mire-site-permissions-'));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;

const ALL: WebAppPermission[] = ['pointerLock', 'keyboardLock', 'media'];
const SITE = { name: 'Jeux', url: 'https://www.jeux.example/play', color: '#107C10', permissions: ALL };

/** Plugin de données qui décrit un site, dans `<dossier>/<id>/1.0.0`. */
function writePlugin(dir: string, id: string, site: unknown) {
  const texts = (code: string) => ({ meta: { code, name: code, app: '1.0.0' }, messages: { plugin: { name: 'Jeux' } } });
  const files: Record<string, unknown> = {
    'mire-plugin.json': {
      id,
      version: '1.0.0',
      engines: { mire: '^1.0.0' },
      level: 'data',
      contributes: { webApps: [{ id: 'jeux', file: 'app/site.json' }] },
      i18n: 'i18n/',
    },
    'app/site.json': site,
    'i18n/en.json': texts('en'),
    'i18n/fr.json': texts('fr'),
  };
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), JSON.stringify(content));
  }
}

describe('SDK : champ permissions d’un site', () => {
  it('accepte les trois permissions d’un plugin officiel ; absent : aucune', () => {
    assert.deepEqual(WEB_APP_PERMISSIONS, ALL);
    assert.deepEqual(readWebAppPermissions(ALL, { official: true }), { permissions: ALL, issue: null });
    assert.deepEqual(readWebAppPermissions(undefined), { permissions: [], issue: null });
  });

  it('refuse tout autre plugin qui le déclare, même vide', () => {
    for (const v of [ALL, ['pointerLock'], [], null]) {
      const r = readWebAppPermissions(v);
      assert.deepEqual(r.permissions, []);
      assert.equal(r.issue?.code, 'reserved-permissions');
    }
  });

  it('refuse toute autre permission, un doublon ou une autre forme, sans rien en garder', () => {
    for (const v of [['pointerLock', 'geolocation'], ['camera'], ['media', 'media'], 'pointerLock', { media: true }, null, [['media']]]) {
      const r = readWebAppPermissions(v, { official: true });
      assert.deepEqual(r.permissions, [], JSON.stringify(v));
      assert.equal(r.issue?.code, 'invalid-web-app');
    }
  });

  it('mire-plugin validate : refusé hors du dépôt officiel', async () => {
    const codes = async (id: string, site: unknown, official: boolean) => {
      const dir = path.join(root, `v${++n}`);
      writePlugin(dir, id, site);
      return (await validatePluginDir(dir, { official })).issues.map((i) => `${i.code} ${i.path}`);
    };
    assert.deepEqual(await codes('mire.web.jeux', SITE, true), []);
    assert.deepEqual(await codes('org.exemple.jeux', SITE, false), ['reserved-permissions app/site.json#permissions']);
    assert.deepEqual(await codes('mire.web.jeux', { ...SITE, permissions: ['camera'] }, true), ['invalid-web-app app/site.json#permissions']);
    assert.deepEqual(await codes('org.exemple.jeux', { ...SITE, permissions: undefined }, false), []);
  });
});

describe('cœur : provenance du plugin', () => {
  const entry = (pluginId: string): ContributionEntry => ({
    pluginId,
    kind: 'webApps',
    id: 'jeux',
    declaration: { id: 'jeux', file: 'app/site.json' },
    data: SITE,
  });

  it('un identifiant « mire. » ne suffit pas : seule la provenance compte', () => {
    assert.deepEqual(readWebApp(entry('mire.web.jeux'))?.permissions, []);
    assert.deepEqual(readWebApps([entry('mire.web.jeux')])[0]?.permissions, []);
    assert.deepEqual(readWebApps([entry('mire.web.jeux')], () => true)[0]?.permissions, ALL);
  });

  it('les permissions ne vont jamais dans la configuration', () => {
    const [site] = syncWebApps(
      [],
      readWebApps([entry('mire.web.jeux')], () => true),
    );
    assert.equal('permissions' in site!, false);
  });

  it('service : lues d’un plugin du dépôt officiel, qui les perd désactivé ; tout autre plugin est refusé', async () => {
    const installed = path.join(root, `s${++n}`);
    for (const [id, repository] of [
      ['mire.web.officiel', 'official'],
      ['mire.web.faux', null],
      ['org.exemple.tiers', 'repo-0123456789abcdef'],
      ['org.exemple.main', null],
    ] as const) {
      writePlugin(path.join(installed, id, '1.0.0'), id, SITE);
      if (repository) writeFileSync(path.join(installed, id, 'origin.json'), JSON.stringify({ repository, version: '1.0.0' }));
    }
    const service = createPluginService({
      roots: { bundled: null, installed },
      appVersion: '1.0.0',
      languages: ['fr', 'en'],
      state: createPluginState(path.join(installed, 'state.json')),
      journal: createJournal({ dir: path.join(installed, 'logs') }),
      tagRegistry: createRegistry((k) => k),
      setTexts: () => {},
      translate: (k) => k,
      locale: () => 'fr',
      runners: () => ({
        isolated: () => Promise.reject(new Error('pas de code ici')),
        inProcess: () => Promise.reject(new Error('pas de code ici')),
        base: () => '',
        shutdown: () => {},
      }),
      onTaggersChange: () => {},
      refresh: () => {},
      watchdog: { interval: 0, timeout: 0 },
    });
    await service.start();
    assert.deepEqual(Object.fromEntries(service.list().map((p) => [p.id, p.status])), {
      'mire.web.faux': 'refused',
      'mire.web.officiel': 'active',
      'org.exemple.main': 'refused',
      'org.exemple.tiers': 'refused',
    });
    assert.deepEqual(
      service.webApps().map((a) => [a.plugin, a.permissions]),
      [['mire.web.officiel', ALL]],
    );
    await service.setEnabled('mire.web.officiel', false);
    assert.deepEqual(service.webApps(), []);
    await service.stop();
  });
});

const ORIGIN = 'https://www.jeux.example';

function page(url = `${ORIGIN}/play`) {
  const p = {
    url,
    reloads: 0,
    destroyed: false,
    get mainFrame() {
      return { url: p.url };
    },
    // Adresse d'une navigation en cours : elle ne doit pas compter.
    getURL: () => `${ORIGIN}/en-cours`,
    isDestroyed: () => p.destroyed,
    reload: () => void (p.reloads += 1),
  };
  return p;
}

function setup(sites: PermissionSite[] = [SITE], saved: Record<string, boolean> = {}) {
  const choices = new Map(Object.entries(saved));
  const asked: { origin: string; name: string }[] = [];
  const front = { page: null as PermissionPage | null };
  const permissions = createSitePermissions({
    sites: () => sites,
    choices: { get: (o) => choices.get(o), set: (o, on) => void choices.set(o, on) },
    front: (p) => p === front.page,
    ask: (q) => asked.push(q),
  });
  /** Demande d'une page ; `null` tant qu'elle attend. */
  const request = (p: PermissionPage, permission: WebAppPermission, details: Any = {}) => {
    const answer = { ok: null as boolean | null, calls: 0 };
    permissions.request(p, permission, { requestingUrl: `${ORIGIN}/play`, ...details }, (ok) => {
      answer.ok = ok;
      answer.calls += 1;
    });
    return answer;
  };
  return { permissions, request, asked, choices, front, sites };
}

describe('souris et clavier : origine exacte du site déclaré', () => {
  it('accordés au site, quelle que soit la page de cette origine', () => {
    const t = setup();
    for (const p of ['pointerLock', 'keyboardLock'] as const) {
      assert.equal(t.request(page(), p).ok, true, p);
      assert.equal(t.request(page(`${ORIGIN}/fr/jeu?id=1`), p, { requestingUrl: `${ORIGIN}/fr/jeu?id=1` }).ok, true, p);
    }
    assert.deepEqual(t.asked, [], 'rien n’est demandé');
  });

  it('refusés à un sous-domaine, un autre port, http:, un cadre d’une autre origine, ou le site dans une autre page', () => {
    const t = setup();
    const refused: [string, string][] = [
      ['https://jeux.example/', 'https://jeux.example/'],
      ['https://a.www.jeux.example/', 'https://a.www.jeux.example/'],
      ['https://www.jeux.example:8443/', 'https://www.jeux.example:8443/'],
      ['http://www.jeux.example/', 'http://www.jeux.example/'],
      ['https://www.jeux.example.pirate.example/', 'https://www.jeux.example.pirate.example/'],
      [`${ORIGIN}/play`, 'https://pub.example/cadre'],
      [`${ORIGIN}/play`, 'https://a.www.jeux.example/cadre'],
      [`${ORIGIN}/play`, 'about:blank'],
      [`${ORIGIN}/play`, ''],
      ['https://pirate.example/', `${ORIGIN}/play`],
    ];
    for (const [top, requestingUrl] of refused)
      for (const p of ALL) {
        assert.equal(t.request(page(top), p, { requestingUrl, mediaTypes: ['audio'] }).ok, false, `${p} ${top} ${requestingUrl}`);
        assert.equal(t.permissions.check(page(top), p, requestingUrl), false, `${p} ${top} ${requestingUrl}`);
      }
    assert.deepEqual(t.asked, []);
  });

  it('seulement ce que le site a déclaré, tant que son plugin est actif', () => {
    const sites: PermissionSite[] = [{ ...SITE, permissions: ['pointerLock'] }];
    const t = setup(sites);
    assert.equal(t.request(page(), 'pointerLock').ok, true);
    assert.equal(t.request(page(), 'keyboardLock').ok, false);
    assert.equal(t.request(page(), 'media', { mediaTypes: ['audio'] }).ok, false);
    sites.length = 0;
    assert.equal(t.request(page(), 'pointerLock').ok, false);
  });
});

describe('micro : demandé à l’utilisateur', () => {
  const audio = { mediaTypes: ['audio'] };

  it('jamais accordé d’office : la page attend la réponse, gardée pour ce site', () => {
    const t = setup();
    const p = page();
    t.front.page = p;
    assert.equal(t.permissions.check(p, 'media', ORIGIN, 'audio'), false);
    const first = t.request(p, 'media', audio);
    assert.equal(first.ok, null);
    assert.deepEqual(t.asked, [{ origin: ORIGIN, name: 'Jeux' }]);
    assert.equal(t.permissions.asking(p), true);
    // La vue est cachée derrière la question : une seconde demande attend la même réponse.
    t.front.page = null;
    const second = t.request(p, 'media', audio);
    assert.equal(second.ok, null);
    assert.deepEqual(t.permissions.setMicrophone(ORIGIN, true), { on: true });
    assert.deepEqual(
      [first, second],
      [
        { ok: true, calls: 1 },
        { ok: true, calls: 1 },
      ],
    );
    assert.equal(t.permissions.asking(p), false);
    assert.equal(t.choices.get(ORIGIN), true);
    assert.equal(t.request(p, 'media', audio).ok, true, 'plus rien à demander');
    assert.equal(t.permissions.check(p, 'media', ORIGIN, 'audio'), true);
  });

  it('refusé : la question n’est pas reposée ; le bouton de la barre peut l’accorder', () => {
    const t = setup();
    const p = page();
    t.front.page = p;
    const r = t.request(p, 'media', audio);
    t.permissions.setMicrophone(ORIGIN, false);
    assert.equal(r.ok, false);
    assert.equal(t.request(p, 'media', audio).ok, false);
    assert.equal(t.asked.length, 1);
    t.permissions.setMicrophone(ORIGIN, true);
    assert.equal(t.request(p, 'media', audio).ok, true);
  });

  it('jamais la caméra ni l’écran, même micro accordé', () => {
    const t = setup([SITE], { [ORIGIN]: true });
    for (const mediaTypes of [['video'], ['audio', 'video'], [], undefined]) assert.equal(t.request(page(), 'media', { mediaTypes }).ok, false);
    assert.equal(t.permissions.check(page(), 'media', ORIGIN, 'video'), false);
  });

  it('un site qui n’est pas sous les yeux de l’utilisateur est refusé, sans rien garder', () => {
    const t = setup();
    assert.equal(t.request(page(), 'media', audio).ok, false);
    assert.deepEqual(t.asked, []);
    assert.equal(t.choices.size, 0);
  });

  it('page changée ou fermée pendant la question : sa demande est refusée une seule fois', () => {
    const t = setup();
    const p = page();
    t.front.page = p;
    const r = t.request(p, 'media', audio);
    p.url = 'https://pirate.example/';
    t.permissions.left(p);
    t.permissions.setMicrophone(ORIGIN, true);
    assert.deepEqual(r, { ok: false, calls: 1 });
    // Même sans l'annonce du changement, la réponse ne vaut que pour l'origine de la question.
    const q = page();
    const u = setup();
    u.front.page = q;
    const s = u.request(q, 'media', audio);
    q.url = 'https://pirate.example/';
    u.permissions.setMicrophone(ORIGIN, true);
    assert.equal(s.ok, false);
  });

  it('retiré : la page qui écoute est rechargée, les autres non', () => {
    const t = setup([SITE], { [ORIGIN]: true });
    const listening = page();
    const quiet = page();
    t.request(listening, 'media', audio);
    t.permissions.setMicrophone(ORIGIN, false);
    assert.deepEqual([listening.reloads, quiet.reloads], [1, 0]);
    t.permissions.setMicrophone(ORIGIN, false);
    assert.equal(listening.reloads, 1);
  });

  it('plugin désactivé : le micro est coupé, le choix reste pour son retour', () => {
    const t = setup([SITE], { [ORIGIN]: true });
    const p = page();
    t.request(p, 'media', audio);
    t.permissions.sitesChanged();
    assert.equal(p.reloads, 0);
    t.sites.length = 0;
    t.permissions.sitesChanged();
    assert.equal(p.reloads, 1);
    assert.equal(t.choices.get(ORIGIN), true);
  });

  it('une réponse pour un site qui ne le demande pas, ou mal formée, n’est pas gardée', () => {
    const t = setup();
    for (const [origin, on] of [
      ['https://pirate.example', true],
      [`${ORIGIN}/play`, true],
      [ORIGIN, 'oui'],
      [null, true],
    ])
      assert.equal(t.permissions.setMicrophone(origin, on), null);
    assert.equal(t.choices.size, 0);
  });
});

describe('réponses gardées', () => {
  it('fichier à part, relu au lancement ; ce qui n’est pas un oui ou un non pour une origine https: est ignoré', () => {
    const file = path.join(root, `micro-${++n}.json`);
    createMicrophoneChoices(file).set(ORIGIN, true);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { microphone: { [ORIGIN]: true } });
    assert.equal(createMicrophoneChoices(file).get(ORIGIN), true);
    writeFileSync(file, JSON.stringify({ microphone: { [ORIGIN]: 'oui', 'https://a.example/x': true, 'http://b.example': true, 'https://c.example': false } }));
    const read = createMicrophoneChoices(file);
    for (const o of [ORIGIN, 'https://a.example/x', 'https://a.example', 'http://b.example']) assert.equal(read.get(o), undefined, o);
    assert.equal(read.get('https://c.example'), false);
    writeFileSync(file, JSON.stringify({ microphone: null }));
    assert.equal(createMicrophoneChoices(file).get(ORIGIN), undefined);
  });

  it('origine : https: seulement', () => {
    assert.equal(httpsOrigin('https://www.jeux.example/play?x=1'), ORIGIN);
    for (const u of ['http://www.jeux.example/', 'about:blank', 'data:text/html,x', '', null, undefined, `blob:${ORIGIN}/x`])
      assert.equal(httpsOrigin(u), null, String(u));
  });
});

describe('session des vues web', () => {
  const handlers: Any = {};
  const t = setup([SITE], { [ORIGIN]: false });
  setupWebSession({
    session: {
      on() {},
      setPermissionRequestHandler: (h: Any) => (handlers.request = h),
      setPermissionCheckHandler: (h: Any) => (handlers.check = h),
      registerPreloadScript() {},
    } as Any,
    ipcMain: { on() {} },
    preloadPath: '/p.js',
    onDownload() {},
    takeMagnet: () => false,
    permissions: t.permissions,
    extensions: { attach() {}, beforePageScript: () => '', wantsCosmetics: () => false, cosmetics: async () => '' },
  });
  const ask = (permission: string, details: Any = {}) => {
    let answer: boolean | null = null;
    handlers.request(page(), permission, (ok: boolean) => (answer = ok), { requestingUrl: `${ORIGIN}/play`, ...details });
    return answer;
  };

  it('demandes : celles du site, celles de toutes les pages, et rien d’autre', () => {
    assert.equal(ask('pointerLock'), true);
    assert.equal(ask('keyboardLock'), true);
    assert.equal(ask('fullscreen'), true);
    assert.equal(ask('media', { mediaTypes: ['audio'] }), false);
    for (const p of ['geolocation', 'notifications', 'display-capture', 'clipboard-read', 'hid', 'usb', 'serial', 'midi', 'openExternal', 'unknown'])
      assert.equal(ask(p), false, p);
  });

  it('vérifications : refusées sans accord ; l’adresse du cadre passe avant celle annoncée', () => {
    const check = (permission: string, origin: string, details: Any = {}) => handlers.check(page(), permission, origin, details);
    assert.equal(check('pointerLock', `${ORIGIN}/`), true);
    assert.equal(check('pointerLock', `${ORIGIN}/`, { requestingUrl: 'https://pub.example/' }), false);
    assert.equal(check('media', `${ORIGIN}/`, { mediaType: 'audio' }), false);
    assert.equal(handlers.check(null, 'media', `${ORIGIN}/`, {}), false);
    assert.equal(check('fullscreen', `${ORIGIN}/`), true);
  });
});

describe('interface : bouton du micro', () => {
  const t = (key: string) => key;

  it('montré seulement si la page affichée le demande', () => {
    const state = { id: 'jeux', kind: 'site', microphone: { origin: ORIGIN, on: true } };
    assert.deepEqual(webBarView(state, { t })?.microphone, { origin: ORIGIN, on: true });
    assert.equal(webBarView({ id: 'jeux', kind: 'site', microphone: null }, { t })?.microphone, null);
    assert.equal(webBarView({ id: 'jeux', kind: 'site' }, { t })?.microphone, null);
    assert.equal(microphoneOf(undefined), null);
  });

  it('état publié : micro et capture, d’après l’origine de la page', () => {
    const s = setup();
    assert.deepEqual(s.permissions.stateOf(page()), { microphone: { origin: ORIGIN, on: false }, capture: true });
    assert.deepEqual(s.permissions.stateOf(page('https://ailleurs.example/')), { microphone: null, capture: false });
  });
});
