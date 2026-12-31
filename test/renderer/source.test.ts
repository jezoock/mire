// Ce qu'un lecteur ouvre (P7-08) : fichier local tout de suite ; adresse web, la copie si le processus principal en a une.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { openSource, type PlayPath } from '../../src/renderer/players/source.ts';

const URL_1 = 'https://cdn.exemple.org/ep1.mp3';
const tick = () => new Promise((r) => setImmediate(r));

function player(path: string, ask: PlayPath) {
  const calls: string[] = [];
  const state = { current: true };
  openSource(path, ask, { open: (u) => calls.push(u), empty: () => calls.push('vide'), current: () => state.current });
  return { calls, state };
}

describe('source d’un lecteur', () => {
  it('fichier de cet ordinateur : ouvert aussitôt, sans rien demander', () => {
    const { calls } = player('/bib/a.mp3', () => assert.fail('rien à demander'));
    assert.deepEqual(calls, ['media://local/?p=%2Fbib%2Fa.mp3']);
  });

  it('adresse web : le lecteur est vidé, puis lit la copie par media://', async () => {
    const { calls } = player(URL_1, async (p) => (p === URL_1 ? '/bib/Mire/ep1.mp3' : ''));
    assert.deepEqual(calls, ['vide']);
    await tick();
    assert.deepEqual(calls, ['vide', 'media://local/?p=%2Fbib%2FMire%2Fep1.mp3']);
  });

  it('sans copie, ou processus principal en erreur : l’adresse elle-même', async () => {
    for (const ask of [async () => URL_1, async () => ({ ok: false }), async () => '', () => Promise.reject(new Error('panne'))]) {
      const { calls } = player(URL_1, ask);
      await tick();
      assert.deepEqual(calls, ['vide', URL_1]);
    }
  });

  it('autre fichier ouvert entre-temps : la réponse est ignorée', async () => {
    const { calls, state } = player(URL_1, async () => '/bib/ep1.mp3');
    state.current = false;
    await tick();
    assert.deepEqual(calls, ['vide']);
  });
});
