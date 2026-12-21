// Manette transmise au site (P6-06a) : champ `gamepad` du SDK (validé), demande du plugin reportée sur le site,
// choix de l'utilisateur, et décision de l'interface : manette laissée à la page seulement quand la vue du site qui
// l'a est au premier plan et a la main ; retour au comportement normal en la quittant.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { WebSite } from '@mire/shared';
import { siteGetsGamepad } from '@mire/shared';
import { readWebAppGamepad, WEB_APP_GAMEPAD } from '../../packages/plugin-sdk/src/index.ts';
import { validatePluginDir } from '../../packages/plugin-sdk/src/validate-dir.ts';
import type { ContributionEntry } from '../../src/main/plugins/registry.ts';
import { readWebApp, syncWebApps } from '../../src/main/plugins/web-apps.ts';
import { normalizeWeb } from '../../src/main/config/normalize/web.ts';
import { holdPad, padGoesToSite, padPresses, readPad, rescueCombo, type PadContext, type PadMemory } from '../../src/renderer/nav/gamepad-data.ts';
import { activePadToSite, webBarView, withSiteGamepad } from '../../src/renderer/web/model.ts';

const XCLOUD = { name: 'Xbox Cloud Gaming', url: 'https://www.xbox.com/play', color: '#107C10', category: 'games' };
const entry = (data: unknown): ContributionEntry => ({
  pluginId: 'mire.web.xcloud',
  kind: 'webApps',
  id: 'xcloud',
  declaration: { id: 'xcloud', file: 'app/site.json' },
  data,
});
const site = (o: Partial<WebSite> = {}): WebSite => ({ id: 'xcloud', url: 'https://www.xbox.com/play', mode: 'integrated', search: '', ...o });

describe('SDK : champ gamepad d’un site', () => {
  it('accepte « site » et « mire » ; absent : « mire »', () => {
    assert.deepEqual(WEB_APP_GAMEPAD, ['mire', 'site']);
    assert.deepEqual(readWebAppGamepad('site'), { gamepad: 'site', issue: null });
    assert.deepEqual(readWebAppGamepad('mire'), { gamepad: 'mire', issue: null });
    assert.deepEqual(readWebAppGamepad(undefined), { gamepad: 'mire', issue: null });
  });

  it('refuse toute autre valeur, et la ramène à « mire »', () => {
    for (const v of [true, 'Site', 'page', 1, null, ['site'], {}]) {
      const r = readWebAppGamepad(v);
      assert.equal(r.gamepad, 'mire', String(v));
      assert.equal(r.issue?.code, 'invalid-web-app');
      assert.equal(r.issue?.path, 'gamepad');
    }
  });

  describe('mire-plugin validate', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'mire-webapp-'));
    after(() => rmSync(root, { recursive: true, force: true }));
    let n = 0;
    function plugin(app: unknown): string {
      const dir = path.join(root, String(n++));
      const files: Record<string, unknown> = {
        'mire-plugin.json': {
          id: 'org.exemple.cloud',
          version: '1.0.0',
          engines: { mire: '^1.0.0' },
          level: 'data',
          contributes: { webApps: [{ id: 'cloud', file: 'app/site.json' }] },
          i18n: 'i18n/',
        },
        'app/site.json': app,
        'i18n/en.json': { meta: { code: 'en', name: 'en', app: '1.0.0' }, messages: { plugin: { name: 'Cloud' } } },
      };
      for (const [rel, content] of Object.entries(files)) {
        mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
        writeFileSync(path.join(dir, rel), typeof content === 'string' ? content : JSON.stringify(content));
      }
      return dir;
    }
    const codes = async (dir: string) => (await validatePluginDir(dir)).issues.map((i) => `${i.code} ${i.path}`);

    it('accepte un site qui demande la manette, ou qui n’en dit rien', async () => {
      assert.deepEqual(await codes(plugin({ ...XCLOUD, gamepad: 'site' })), []);
      assert.deepEqual(await codes(plugin(XCLOUD)), []);
    });

    it('signale une valeur invalide, et un fichier illisible', async () => {
      assert.deepEqual(await codes(plugin({ ...XCLOUD, gamepad: true })), ['invalid-web-app app/site.json#gamepad']);
      assert.deepEqual(await codes(plugin('{ "name": ')), ['invalid-json app/site.json']);
    });
  });
});

describe('cœur : demande du plugin et choix de l’utilisateur', () => {
  it('lit la demande ; une valeur invalide est ignorée', () => {
    assert.equal(readWebApp(entry({ ...XCLOUD, gamepad: 'site' }))?.gamepad, true);
    assert.equal(readWebApp(entry({ ...XCLOUD, gamepad: 'mire' }))?.gamepad, false);
    assert.equal(readWebApp(entry({ ...XCLOUD, gamepad: true }))?.gamepad, false);
    assert.equal(readWebApp(entry(XCLOUD))?.gamepad, false);
  });

  it('reporte la demande sur le site ; le choix de l’utilisateur reste à lui', () => {
    const wants = readWebApp(entry({ ...XCLOUD, gamepad: 'site' }))!;
    const added = syncWebApps([], [wants])[0] as WebSite;
    assert.equal(added.gamepadWanted, true);
    assert.equal(siteGetsGamepad(added), true);
    const refused = syncWebApps([{ ...added, gamepadToSite: false }], [wants])[0] as WebSite;
    assert.equal(refused.gamepadToSite, false);
    assert.equal(siteGetsGamepad(refused), false);
    // Le plugin ne la demande plus : la demande part, le choix de l'utilisateur reste.
    const plain = readWebApp(entry(XCLOUD))!;
    const later = syncWebApps([{ ...added, gamepadToSite: true }], [plain])[0] as WebSite;
    assert.equal('gamepadWanted' in later, false);
    assert.equal(siteGetsGamepad(later), true);
  });

  it('par défaut, la manette reste à Mire', () => {
    assert.equal(siteGetsGamepad(site()), false);
    assert.equal(siteGetsGamepad(null), false);
    assert.equal(siteGetsGamepad(site({ gamepadWanted: true })), true);
    assert.equal(siteGetsGamepad(site({ gamepadWanted: true, gamepadToSite: false })), false);
    assert.equal(siteGetsGamepad(site({ gamepadToSite: true })), true);
    assert.equal(siteGetsGamepad(site({ gamepadWanted: 'site' as never, gamepadToSite: 'oui' as never })), false);
  });

  it('configuration : des oui ou non seulement', () => {
    const [ok, odd] = normalizeWeb([
      site({ gamepadWanted: true, gamepadToSite: false }),
      site({ id: 'b', gamepadWanted: 1 as never, gamepadToSite: 'oui' as never }),
    ]);
    assert.equal(ok?.gamepadWanted, true);
    assert.equal(ok?.gamepadToSite, false);
    assert.equal('gamepadWanted' in (odd as WebSite), false);
    assert.equal('gamepadToSite' in (odd as WebSite), false);
  });
});

describe('interface : réglage du site', () => {
  const t = (key: string) => key;

  it('bouton de la barre pour un site enregistré seulement', () => {
    assert.deepEqual(webBarView({ id: 'xcloud', kind: 'site', padToSite: true }, { t })?.gamepad, { on: true });
    assert.deepEqual(webBarView({ id: 'xcloud', kind: 'site' }, { t })?.gamepad, { on: false });
    for (const [id, kind] of [
      ['rom:snes', 'rom'],
      ['bm:b1', 'bookmark'],
      ['tv:sfr', 'tv'],
    ])
      assert.equal(webBarView({ id, kind, padToSite: true }, { t })?.gamepad, null, kind);
  });

  it('le choix est enregistré pour ce site seulement', () => {
    const web = [site(), site({ id: 'netflix', gamepadWanted: true })];
    const next = withSiteGamepad(web, 'xcloud', true);
    assert.equal(next[0]?.gamepadToSite, true);
    assert.equal(next[1], web[1]);
    assert.equal(withSiteGamepad(next, 'xcloud', false)[0]?.gamepadToSite, false);
    assert.equal(web[0]?.gamepadToSite, undefined);
  });

  it('seul le site affiché compte', () => {
    const states = { xcloud: { id: 'xcloud', padToSite: true }, netflix: { id: 'netflix', padToSite: false } };
    assert.equal(activePadToSite('xcloud', states), true);
    assert.equal(activePadToSite('netflix', states), false);
    assert.equal(activePadToSite(null, states), false);
    assert.equal(activePadToSite('ailleurs', states), false);
    assert.equal(activePadToSite('constructor', states), false);
  });
});

describe('interface : manette laissée à la page', () => {
  const on = { focused: true, padToSite: true };

  it('seulement pour la vue au premier plan, qui a la main, d’un site au réglage actif', () => {
    assert.equal(padGoesToSite('web', on), true);
    assert.equal(padGoesToSite('web', { ...on, focused: false }), false, 'F9 ou la barre : Mire a la main');
    assert.equal(padGoesToSite('web', { ...on, padToSite: false }), false, 'réglage inactif');
    for (const ctx of ['dialog', 'video', 'image', 'list', 'columns'] as PadContext[]) assert.equal(padGoesToSite(ctx, on), false, ctx);
  });

  const pad = (pressed: number[], axes = [0, 0, 0, 0]) => ({ buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) })), axes });
  const A = 0;
  const SELECT = 8;
  const START = 9;
  const DOWN = 13;

  it('rien n’est traduit pendant ce temps ; revenu dans Mire, un bouton tenu attend d’être relâché', () => {
    const mem: PadMemory = { prev: {}, repeatAt: {} };
    holdPad(readPad(pad([A, DOWN])), mem);
    // Retour dans Mire (F9), boutons encore tenus : ni appui ni répétition.
    assert.deepEqual(padPresses(readPad(pad([A, DOWN])), mem, 0), []);
    assert.deepEqual(padPresses(readPad(pad([A, DOWN])), mem, 10_000), []);
    // Relâchés puis appuyés de nouveau : comportement normal.
    assert.deepEqual(padPresses(readPad(pad([])), mem, 10_100), []);
    assert.deepEqual(padPresses(readPad(pad([A])), mem, 10_200), [{ button: 'a', first: true }]);
    assert.deepEqual(padPresses(readPad(pad([DOWN])), mem, 10_300), [{ button: 'down', first: true }]);
  });

  it('la combinaison du mode secours, tenue dans le site, ne se déclenche pas en revenant dans Mire', () => {
    const mem: PadMemory = { prev: {}, repeatAt: {} };
    const combo = readPad(pad([SELECT, START]));
    holdPad(combo, mem);
    assert.equal(rescueCombo(combo, mem), false);
    assert.equal(rescueCombo(readPad(pad([])), mem), false);
    assert.equal(rescueCombo(combo, mem), true);
  });
});
