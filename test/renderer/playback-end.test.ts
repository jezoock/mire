// Fin de lecture (P7-07) côté interface : une annonce par lecture, et la demande d'accord à l'activation d'un plugin.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PluginSummary } from '@mire/shared/ipc';
import { createPlaybackEnd } from '../../src/renderer/players/playback-end.ts';
import { arrived, askPlayback } from '../../src/renderer/controllers/playback-consent.ts';
import type { ControllerContext } from '../../src/renderer/controllers/types.ts';
import type { Playable } from '../../src/renderer/players/types.ts';

const item = (path: string) => ({ path, name: path }) as Playable;

describe('fin de lecture dans un lecteur', () => {
  function setup() {
    const clock = { currentTime: 0, duration: NaN };
    const sent: unknown[][] = [];
    return { clock, sent, end: createPlaybackEnd(clock, (...args) => sent.push(args)) };
  }

  it('lu jusqu’au bout puis remplacé ou fermé : une seule annonce', () => {
    const { clock, sent, end } = setup();
    end.started(item('/a'));
    Object.assign(clock, { currentTime: 100, duration: 100 });
    end.ended();
    end.ended();
    assert.deepEqual(sent, [['/a', 100, 100]]);
    clock.currentTime = 0;
    end.started(item('/b'));
    clock.currentTime = 12;
    end.ended();
    assert.deepEqual(sent[1], ['/b', 12, 100]);
  });

  it('jamais commencé, ou rien d’ouvert : aucune annonce ; durée infinie (direct) : inconnue', () => {
    const { clock, sent, end } = setup();
    end.ended();
    end.resumed();
    clock.currentTime = 5;
    end.ended();
    clock.currentTime = 0;
    end.started(item('/a'));
    end.ended();
    assert.deepEqual(sent, []);
    end.started(item('/radio'));
    Object.assign(clock, { currentTime: 60, duration: Infinity });
    end.ended();
    assert.deepEqual(sent, [['/radio', 60, null]]);
  });

  it('relu après la fin : une nouvelle lecture du même élément ; une pause n’en est pas une', () => {
    const { clock, sent, end } = setup();
    end.started(item('/a'));
    end.resumed();
    Object.assign(clock, { currentTime: 100, duration: 100 });
    end.ended();
    end.resumed();
    clock.currentTime = 30;
    end.resumed();
    end.ended();
    assert.deepEqual(sent, [
      ['/a', 100, 100],
      ['/a', 30, 100],
    ]);
  });
});

describe('demande d’accord à l’activation', () => {
  const plugin = (id: string, more: Partial<PluginSummary> = {}) =>
    ({ id, name: id, status: 'active', playback: 'ask', permissions: { playback: true, hosts: ['api.trakt.tv'] }, ...more }) as PluginSummary;

  async function ask(action: string, plugins: PluginSummary[]) {
    const boxes: any[] = [];
    const set: unknown[][] = [];
    const ctx = {
      api: { pluginsSetPlayback: async (...args: unknown[]) => void set.push(args) },
      t: (key: string, vars?: object) => (vars ? `${key} ${JSON.stringify(vars)}` : key),
      dialogs: { form: async (o: unknown) => (boxes.push(o), { action, values: {} }) },
    } as unknown as ControllerContext;
    await askPlayback(ctx, plugins);
    return { boxes, set };
  }

  it('seulement aux plugins actifs qui la demandent et sans réponse ; « Refuser » mis en avant ; les sites joints sont dits', async () => {
    const { boxes, set } = await ask('allow', [
      plugin('a.oui'),
      plugin('a.deja', { playback: 'allowed' }),
      plugin('a.non', { playback: 'refused' }),
      plugin('a.rien', { playback: undefined }),
      plugin('a.panne', { status: 'fault' }),
    ]);
    assert.deepEqual(set, [['a.oui', true]]);
    assert.equal(boxes.length, 1);
    assert.deepEqual(
      boxes[0].actions.map((a: { id: string; kind: string }) => [a.id, a.kind]),
      [
        ['refuse', 'primary'],
        ['allow', ''],
      ],
    );
    assert.match(boxes[0].help, /playback\.help[\s\S]*api\.trakt\.tv[\s\S]*playback\.later/);
  });

  it('refus noté ; boîte fermée : rien de noté, donc toujours refusé', async () => {
    assert.deepEqual((await ask('refuse', [plugin('a.oui')])).set, [['a.oui', false]]);
    assert.deepEqual((await ask('cancel', [plugin('a.oui')])).set, []);
  });

  it('après une installation : le plugin et ses dépendances nouvelles, pas ceux déjà là', () => {
    const all = [plugin('a.ancien'), plugin('a.dep'), plugin('a.nouveau')];
    assert.deepEqual(
      arrived(all, 'a.nouveau', new Set(['a.ancien', 'a.nouveau'])).map((p) => p.id),
      ['a.dep', 'a.nouveau'],
    );
  });
});
