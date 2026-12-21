// Programme des chaînes sur les cartes (P6-24a) : textes « maintenant » et « ensuite », progression, demande des seules
// chaînes affichées ; sans plugin de programme, les cartes ne reçoivent rien (la page ne change pas).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { TvGuideResult } from '@mire/shared';
import { cardGuide, cardTexts } from '@mire/ui/utils';
import { GUIDE_MAX_KEYS, createGuideView, guideCard, guideCards } from '../../src/renderer/pages/guide.ts';

const MIN = 60000;
const NOW = Date.UTC(2026, 11, 15, 20, 10);
const t = (key: string, vars?: Record<string, string | number>) => `${key}|${Object.values(vars ?? {}).join('|')}`;
const time = (ms: number) => new Date(ms).toISOString().slice(11, 16);
const prog = (title: string, from: number, to: number, description?: string) => ({
  title,
  start: NOW + from * MIN,
  end: NOW + to * MIN,
  ...(description ? { description } : {}),
});

describe('programme TV : carte de la chaîne', () => {
  it('maintenant (heures, progression, description) et ensuite', () => {
    const card = guideCard([prog('Journal', -10, 20, 'Les infos'), prog('Film', 20, 140)], NOW, t, time);
    assert.deepEqual(card, {
      now: 'tv.guide.now|Journal|20:00|20:30',
      progress: 1 / 3,
      about: 'Les infos',
      next: 'tv.guide.next|Film|20:30',
    });
  });

  it('rien en cours : ensuite seulement ; rien connu : pas de carte', () => {
    assert.deepEqual(guideCard([prog('Plus tard', 30, 60)], NOW, t, time), { next: 'tv.guide.next|Plus tard|20:40' });
    assert.equal(guideCard([], NOW, t, time), null);
    assert.equal(guideCard([prog('Finie', -60, -1)], NOW, t, time), null);
    assert.deepEqual(Object.keys(guideCards({ a: [prog('X', 0, 10)], b: [] }, NOW, t, time)), ['a']);
  });

  it('la carte relit le programme (texte seulement) et le lit aux lecteurs d’écran', () => {
    assert.equal(cardGuide(null), null);
    assert.equal(cardGuide('{}'), null);
    assert.equal(cardGuide({ now: 42 as never, next: '' }), null);
    assert.deepEqual(cardGuide(JSON.stringify({ now: 'Maintenant : Journal', progress: 7, next: 'Ensuite : Film' })), {
      now: 'Maintenant : Journal',
      next: 'Ensuite : Film',
      about: '',
      progress: 1,
    });
    assert.equal(cardGuide({ next: 'Ensuite : Film', progress: 0.5 })!.progress, null);
    const el = { key: 'tv:a|1', name: 'Arte', images: {}, infos: {}, tags: ['tv'] };
    assert.equal(cardTexts(el, {}, { guide: { now: 'Maintenant : Journal', next: 'Ensuite : Film' } }).label, 'Arte, Maintenant : Journal, Ensuite : Film');
    assert.equal(cardTexts(el, {}).label, 'Arte');
  });
});

describe('programme TV : demandes de la page', () => {
  function view(answer: (keys: string[]) => TvGuideResult | null) {
    const asked: string[][] = [];
    const changes: unknown[] = [];
    const v = createGuideView({
      fetch: async (keys) => {
        asked.push(keys);
        return answer(keys);
      },
      t,
      time,
      onChange: (g) => changes.push(g),
      now: () => NOW,
    });
    return { v, asked, changes };
  }
  const tick = () => new Promise((r) => setImmediate(r));

  it('sans plugin de programme : les cartes ne reçoivent rien', async () => {
    const { v, asked, changes } = view(() => ({ available: false, programmes: {} }));
    v.show(['tv:a|1', 'tv:a|2']);
    await tick();
    v.stop();
    assert.equal(asked.length, 1);
    assert.deepEqual(changes, []);
  });

  it('sans chaîne affichée : rien n’est demandé', async () => {
    const { v, asked, changes } = view(() => null);
    v.show([]);
    await tick();
    assert.deepEqual(asked, []);
    assert.deepEqual(changes, []);
  });

  it('demande les chaînes affichées (sans doublon, bornées), une fois par liste', async () => {
    const { v, asked, changes } = view((keys) => ({ available: true, programmes: { [keys[0]!]: [prog('Journal', -10, 20)] } }));
    const many = Array.from({ length: GUIDE_MAX_KEYS + 5 }, (_, i) => `tv:a|${i}`);
    v.show(['tv:a|0', ...many]);
    await tick();
    v.show(['tv:a|0', ...many]);
    await tick();
    assert.equal(asked.length, 1);
    assert.equal(asked[0]!.length, GUIDE_MAX_KEYS);
    assert.deepEqual(changes, [{ 'tv:a|0': { now: 'tv.guide.now|Journal|20:00|20:30', progress: 1 / 3 } }]);
    // La page passe à une liste sans chaîne : les cartes perdent leur programme.
    v.show([]);
    assert.deepEqual(changes.at(-1), null);
    v.stop();
  });
});
