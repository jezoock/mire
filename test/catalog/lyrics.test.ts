// Paroles du morceau lu (P6-18a, `catalogLyrics`) : info `lyrics` de l'élément, sinon fournisseur de nature `track`.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Element } from '@mire/shared';
import { createLyrics } from '../../src/main/catalog/lyrics.ts';
import type { ScrapeFacts, ScrapeItem } from '../../src/main/scrape/types.ts';

const LRC = '[00:01.00]Un';
const track = (infos: Element['infos'], tags = ['audio']): Element => ({
  key: 'local:/m/a.mp3',
  source: { plugin: 'p', instance: 'i' },
  name: 'a',
  open: { kind: 'file', path: '/m/a.mp3' },
  tags,
  infos,
  images: {},
  added: 1,
});

function setup(elements: Record<string, Element>, facts: Partial<ScrapeFacts> | null = null) {
  const asked: { kind: string; item: ScrapeItem }[] = [];
  const lyrics = createLyrics({
    element: (key) => elements[key] ?? null,
    ensure: async (job) => {
      asked.push(job);
      return facts as ScrapeFacts | null;
    },
    platform: 'linux',
  });
  return { asked, lyrics };
}

describe('paroles du morceau lu', () => {
  it('l’info `lyrics` de l’élément l’emporte : le fournisseur n’est pas interrogé', async () => {
    const { asked, lyrics } = setup({ 'local:/m/a.mp3': track({ lyrics: LRC }) }, { lyrics: 'Autre' });
    assert.equal(await lyrics('/m/a.mp3', 10), LRC);
    assert.deepEqual(asked, []);
  });

  it('sans info : le fournisseur reçoit titre, artiste, album et durée', async () => {
    const { asked, lyrics } = setup({ 'local:/m/a.mp3': track({ title: 'Aube', artist: 'Untel', album: 'Jour' }) }, { lyrics: LRC });
    assert.equal(await lyrics('/m/a.mp3', 201.5), LRC);
    assert.deepEqual(asked, [
      { kind: 'track', item: { path: '/m/a.mp3', name: 'a.mp3', title: 'Aube', artist: 'Untel', trackArtist: undefined, album: 'Jour', duration: 201.5 } },
    ]);
  });

  it('artiste du morceau (P7-03) : transmis depuis l’info `trackArtist`', async () => {
    const infos = { title: 'Aube', artist: 'Various Artists', trackArtist: 'Untel', album: 'Été' };
    const { asked, lyrics } = setup({ 'local:/m/a.mp3': track(infos) });
    await lyrics('/m/a.mp3');
    assert.equal(asked[0]?.item.trackArtist, 'Untel');
  });

  it('fichier hors du catalogue, adresse web : titre tiré du nom, sans numéro ni extension', async () => {
    const { asked, lyrics } = setup({});
    assert.equal(await lyrics('/x/03 - Été.flac', Number.NaN), null);
    await lyrics('https://nas/m/04%20-%20Nuit.mp3?jeton=1');
    assert.deepEqual(
      asked.map(({ item }) => [item.name, item.title, 'duration' in item]),
      [
        ['03 - Été.flac', 'Été', false],
        ['04 - Nuit.mp3', 'Nuit', false],
      ],
    );
  });

  it('rien pour ce qui n’est pas un morceau, ni pour une demande invalide', async () => {
    const { asked, lyrics } = setup({ 'local:/m/a.mp3': track({ lyrics: LRC }, ['video']) }, { lyrics: LRC });
    for (const target of ['/m/a.mp3', '/films/b.mkv', 'relatif.mp3', '', null, 42, `/${'a'.repeat(5000)}.mp3`]) assert.equal(await lyrics(target), null);
    assert.deepEqual(asked, []);
  });

  it('paroles invalides du fournisseur : rien', async () => {
    const { lyrics } = setup({}, { lyrics: ' \n ' });
    assert.equal(await lyrics('/m/b.mp3'), null);
  });
});
