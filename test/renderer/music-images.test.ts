// Lecteurs de musique et d'images (P4-15) : file d'attente, textes du mini-lecteur, liste parcourue par la visionneuse,
// image suivante en boucle et préchargement.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RESTART_AFTER, currentLine, stepInQueue, trackLyrics, trackSubheading } from '../../src/renderer/players/music-model.ts';
import { imageSubheading, preloadPath, viewerList, wrapStep } from '../../src/renderer/players/images-model.ts';
import { ImagesController } from '../../src/renderer/controllers/images.ts';
import { lyricsScroll } from '../../packages/ui/src/utils/music.ts';
import { MusicController } from '../../src/renderer/controllers/music.ts';
import { CONTROLLER_CLASSES } from '../../src/renderer/controllers/index.ts';
import type { ControllerContext } from '../../src/renderer/controllers/types.ts';
import fr from '../../packages/shared/src/i18n/locales/fr.json' with { type: 'json' };
import en from '../../packages/shared/src/i18n/locales/en.json' with { type: 'json' };

type Messages = Record<string, unknown>;
function translator(messages: Messages) {
  return (key: string, vars: Record<string, string | number> = {}) => {
    const v = key.split('.').reduce<unknown>((o, k) => (o as Messages | undefined)?.[k], messages);
    assert.equal(typeof v, 'string', key);
    return (v as string).replace(/\{(\w+)\}/g, (_, n: string) => String(vars[n]));
  };
}
const tFr = translator(fr.messages as Messages);
const tEn = translator(en.messages as Messages);

describe('lecteur de musique : file d’attente', () => {
  it('une file vide ne fait rien', () => {
    assert.equal(stepInQueue(-1, 0, 1, 0), null);
  });

  it('« suivant » lit le morceau suivant, et s’arrête après le dernier', () => {
    assert.deepEqual(stepInQueue(0, 3, 1, 50), { kind: 'play', index: 1 });
    assert.deepEqual(stepInQueue(2, 3, 1, 50), { kind: 'stop' });
  });

  it('« précédent » revient au début du morceau après 3 s de lecture', () => {
    assert.deepEqual(stepInQueue(1, 3, -1, RESTART_AFTER + 0.5), { kind: 'restart' });
    assert.deepEqual(stepInQueue(1, 3, -1, RESTART_AFTER), { kind: 'play', index: 0 });
  });

  it('« précédent » sur le premier morceau revient à son début', () => {
    assert.deepEqual(stepInQueue(0, 3, -1, 1), { kind: 'restart' });
  });

  it('le sous-titre donne la place dans la file quand elle a plusieurs morceaux', () => {
    assert.equal(trackSubheading('Premier album', 0, 1, tFr), 'Premier album');
    assert.equal(trackSubheading('Premier album', 1, 2, tFr), 'Premier album, 2 sur 2');
    assert.equal(trackSubheading('First album', 0, 3, tEn), 'First album, 1 of 3');
  });
});

describe('paroles du morceau (P6-18a)', () => {
  it('la ligne en cours suit la position, y compris en arrière', () => {
    const lyrics = trackLyrics('[00:02.00]Un\n[00:05.00]Deux\n[00:09.00]');
    assert.equal(lyrics?.synced, true);
    assert.deepEqual(
      [0, 2, 4.9, 5, 30, 3].map((s) => currentLine(lyrics, s)),
      [-1, 0, 0, 1, 2, 0],
    );
  });

  it('texte sans temps : montré, sans ligne en cours', () => {
    const lyrics = trackLyrics('Un\nDeux');
    assert.equal(lyrics?.lines.length, 2);
    assert.equal(currentLine(lyrics, 10), -1);
  });

  it('rien à lire : pas de paroles', () => {
    for (const text of [null, undefined, '', '[ar:Untel]', '[00:01.00]\n[00:04.00]']) assert.equal(trackLyrics(text), null, String(text));
    assert.equal(currentLine(null, 5), -1);
  });

  it('les flèches et Page font défiler la zone, puis en sortent au bout', () => {
    const box = (scrollTop: number) => ({ scrollTop, scrollHeight: 1000, clientHeight: 400 });
    assert.ok(lyricsScroll('ArrowDown', box(0)) > 0);
    assert.ok(lyricsScroll('ArrowUp', box(600)) < 0);
    assert.equal(lyricsScroll('PageDown', box(0)), 320);
    assert.equal(lyricsScroll('ArrowUp', box(0)), 0);
    assert.equal(lyricsScroll('ArrowDown', box(600)), 0);
    assert.equal(lyricsScroll('ArrowDown', { scrollTop: 0, scrollHeight: 300, clientHeight: 300 }), 0);
    assert.equal(lyricsScroll('ArrowRight', box(100)), 0);
  });
});

describe('visionneuse d’images', () => {
  const a = { path: '/a.png', native: true };
  const b = { path: '/b.heic', native: false };
  const c = { path: '/c.jpg', native: true };
  const d = { path: '/d.webp', native: true };

  it('ne parcourt que les images qu’elle sait afficher', () => {
    assert.deepEqual(viewerList([a, b, c, d], c), { list: [a, c, d], index: 1 });
    assert.deepEqual(viewerList([a, b], b), { list: [a], index: 0 });
  });

  it('passe d’une image à l’autre en boucle', () => {
    assert.equal(wrapStep(2, 3, 1), 0);
    assert.equal(wrapStep(0, 3, -1), 2);
    assert.equal(wrapStep(1, 3, 1), 2);
    assert.equal(wrapStep(0, 0, 1), 0);
  });

  it('précharge l’image suivante, sauf après la dernière', () => {
    assert.equal(preloadPath([a, c, d], 0), '/c.jpg');
    assert.equal(preloadPath([a, c, d], 2), null);
    assert.equal(preloadPath([a, b], 0), null);
  });

  it('texte : place de l’image et dossier', () => {
    assert.equal(imageSubheading(0, 2, 'Vacances', tFr), '1 sur 2, Vacances');
    assert.equal(imageSubheading(1, 2, 'Holidays', tEn), '2 of 2, Holidays');
  });
});

describe('contrôleurs des lecteurs de musique et d’images', () => {
  function setup() {
    const calls: string[] = [];
    const ctx = {
      ui: {
        music: {
          togglePlay: () => calls.push('music play'),
          step: (d: number) => calls.push(`music ${d}`),
          stop: () => calls.push('music stop'),
          toggleLyrics: () => calls.push('music lyrics'),
        },
        images: {
          close: () => calls.push('images close'),
          step: (d: number) => calls.push(`images ${d}`),
          toggleSlideshow: () => calls.push('images slideshow'),
        },
      },
    } as unknown as ControllerContext;
    return { calls, music: new MusicController(ctx), images: new ImagesController(ctx) };
  }

  it('chaque lecteur a sa balise', () => {
    assert.equal(CONTROLLER_CLASSES['mire-mini-player'], MusicController);
    assert.equal(CONTROLLER_CLASSES['mire-image-viewer'], ImagesController);
  });

  it('chaque action appelle le lecteur', () => {
    const { calls, music, images } = setup();
    music.previous();
    music.togglePlay();
    music.next();
    music.toggleLyrics();
    music.stop();
    images.previous();
    images.next();
    images.toggleSlideshow();
    images.close();
    assert.deepEqual(calls, ['music -1', 'music play', 'music 1', 'music lyrics', 'music stop', 'images -1', 'images 1', 'images slideshow', 'images close']);
  });
});
