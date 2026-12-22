// Paroles d'un morceau (P6-18a) : vérification de ce que rend un fournisseur, découpage du texte LRC (ou d'un texte
// simple) et ligne à mettre en avant pendant la lecture.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateManifest } from '../../packages/plugin-sdk/src/validate.ts';
import { LYRICS_LIMITS, cleanLyrics, lyricLineAt, parseLyrics } from '../../packages/plugin-sdk/src/lyrics.ts';

const times = (text: string) => parseLyrics(text).lines.map((l) => [l.time, l.text]);

describe('cleanLyrics', () => {
  it('garde le texte, avec des fins de ligne et des espaces ramenés à l’essentiel', () => {
    assert.equal(cleanLyrics('﻿\r\n[00:01.00]Un\r\n[00:02.00]Deux  \r\rTrois\t!\n\n'), '[00:01.00]Un\n[00:02.00]Deux\n\nTrois !');
  });

  it('retire les caractères de contrôle et de sens d’écriture, garde les accents et les crochets', () => {
    assert.equal(cleanLyrics('É\u0000t\u0007é ‮à <b>Paris</b>‏'), 'Été à <b>Paris</b>');
  });

  it('refuse ce qui n’est pas un texte, un texte vide ou trop long', () => {
    for (const raw of [null, undefined, 42, ['[00:01.00]a'], { text: 'a' }, '', ' \n\t \n', '\u0000\u0001']) assert.equal(cleanLyrics(raw), null, String(raw));
    assert.equal(cleanLyrics('a'.repeat(LYRICS_LIMITS.chars)), 'a'.repeat(LYRICS_LIMITS.chars));
    assert.equal(cleanLyrics('a'.repeat(LYRICS_LIMITS.chars + 1)), null);
    assert.equal(cleanLyrics('a\n'.repeat(LYRICS_LIMITS.lines)), 'a\n'.repeat(LYRICS_LIMITS.lines - 1) + 'a');
    assert.equal(cleanLyrics('a\n'.repeat(LYRICS_LIMITS.lines + 1)), null);
  });
});

describe('parseLyrics', () => {
  it('lit les temps `[mm:ss.xx]`, avec ou sans fraction, et trie les lignes', () => {
    const lrc = '[ti:Titre]\n[ar:Artiste]\n[00:05.50]Deux\n[00:01]Un\n[01:02.345]Trois\n[1:03:5]Quatre';
    const out = parseLyrics(lrc);
    assert.equal(out.synced, true);
    assert.deepEqual(times(lrc), [
      [1, 'Un'],
      [5.5, 'Deux'],
      [62.345, 'Trois'],
      [63.5, 'Quatre'],
    ]);
  });

  it('donne une ligne par temps quand une ligne en porte plusieurs (refrain)', () => {
    assert.deepEqual(times('[00:10.00][00:30.00]Refrain\n[00:20.00]Couplet'), [
      [10, 'Refrain'],
      [20, 'Couplet'],
      [30, 'Refrain'],
    ]);
  });

  it('applique le décalage `[offset:]` (positif : plus tôt), sans temps négatif', () => {
    assert.deepEqual(times('[offset:+500]\n[00:00.20]A\n[00:02.00]B'), [
      [0, 'A'],
      [1.5, 'B'],
    ]);
    assert.deepEqual(times('[offset:-1000]\n[00:02.00]B'), [[3, 'B']]);
    assert.deepEqual(times('[offset:abc]\n[00:02.00]B'), [[2, 'B']]);
  });

  it('garde une ligne vide avec un temps (pause), ignore les lignes sans temps et les temps mal formés', () => {
    assert.deepEqual(times('[00:01.00]A\n[00:04.00]\nCrédits sans temps\n[00:7x.00]Mal formé\n[1:75]Hors limite\n[aa:bb]X\n[00:09.00]B'), [
      [1, 'A'],
      [4, ''],
      [9, 'B'],
    ]);
  });

  it('retire les temps des mots (LRC étendu) et coupe une ligne trop longue', () => {
    assert.deepEqual(times('[00:01.00]<00:01.00>Un <00:01.50>mot'), [[1, 'Un mot']]);
    const [line] = parseLyrics(`[00:01.00]${'x'.repeat(LYRICS_LIMITS.lineChars + 10)}`).lines;
    assert.equal(line?.text.length, LYRICS_LIMITS.lineChars);
  });

  it('rend un texte non synchronisé ligne par ligne, lignes vides répétées réduites', () => {
    const out = parseLyrics('\n[Refrain]\nPremière ligne\n\n\n\nSeconde ligne\n[Refrain: Untel]\n\n');
    assert.equal(out.synced, false);
    assert.deepEqual(
      out.lines.map((l) => [l.time, l.text]),
      [
        [null, '[Refrain]'],
        [null, 'Première ligne'],
        [null, ''],
        [null, 'Seconde ligne'],
        [null, '[Refrain: Untel]'],
      ],
    );
  });

  it('ne garde rien d’un texte fait seulement d’étiquettes, ou vide', () => {
    assert.deepEqual(parseLyrics('[ar:Artiste]\n[ti:Titre]'), { synced: false, lines: [] });
    assert.deepEqual(parseLyrics(''), { synced: false, lines: [] });
  });
});

describe('lyricLineAt', () => {
  const { lines } = parseLyrics('[00:01.00]A\n[00:03.00]B\n[00:03.00]B2\n[00:10.00]C');

  it('suit la position : aucune ligne avant la première, puis la dernière dont le temps est passé', () => {
    assert.equal(lyricLineAt(lines, 0), -1);
    assert.equal(lyricLineAt(lines, 0.99), -1);
    assert.equal(lyricLineAt(lines, 1), 0);
    assert.equal(lyricLineAt(lines, 2.5), 0);
    assert.equal(lyricLineAt(lines, 3), 2);
    assert.equal(lyricLineAt(lines, 9.99), 2);
    assert.equal(lyricLineAt(lines, 10), 3);
    assert.equal(lyricLineAt(lines, 600), 3);
  });

  it('revient en arrière quand on recule dans le morceau', () => {
    assert.equal(lyricLineAt(lines, 10), 3);
    assert.equal(lyricLineAt(lines, 1.5), 0);
  });

  it('ne met rien en avant pour des paroles non synchronisées, vides, ou un temps inconnu', () => {
    assert.equal(lyricLineAt(parseLyrics('Une\nDeux').lines, 5), -1);
    assert.equal(lyricLineAt([], 5), -1);
    assert.equal(lyricLineAt(lines, Number.NaN), -1);
  });
});

describe('nature « track » du manifeste', () => {
  const issues = (kinds: string[]) =>
    validateManifest({
      id: 'org.exemple.paroles',
      version: '1.0.0',
      engines: { mire: '^1.0.0' },
      level: 'code',
      contributes: { metadata: [{ id: 'paroles', main: 'paroles.js', kinds }] },
    }).issues.filter((i) => /kinds/.test(i.path));

  it('acceptée seule, refusée avec une autre nature', () => {
    assert.deepEqual(issues(['track']), []);
    assert.equal(issues(['album', 'track'])[0]?.code, 'invalid-value');
  });
});
