// Utilitaires de texte de @mire/shared (cas repris des tests de caractérisation P0-02 et P0-03).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fold, slug, safeFileName, cleanTitle, GENERIC_DIR, stripTags, cleanRomName, parseEpisode } from '@mire/shared';

describe('fold', () => {
  it('minuscules sans accents, espaces conservés', () => {
    assert.equal(fold('  Ça Égale  '), '  ca egale  ');
    assert.equal(fold('  Ça Égale  ').trim(), 'ca egale');
    assert.equal(fold('Pokémon'), 'pokemon');
  });

  it('valeur absente → texte vide', () => {
    assert.equal(fold(undefined), '');
    assert.equal(fold(null), '');
  });
});

describe('slug', () => {
  it('minuscules, sans accents, tirets', () => {
    assert.equal(slug('  Ma Vidéothèque — Été 2024 ! '), 'ma-videotheque-ete-2024');
    assert.equal(slug('Super Nintendo'), 'super-nintendo');
  });

  it('valeur absente ou sans lettre → texte vide', () => {
    assert.equal(slug(null), '');
    assert.equal(slug('— !'), '');
  });
});

describe('safeFileName', () => {
  it('remplace les caractères interdits par Windows et les caractères de contrôle', () => {
    assert.equal(safeFileName('Film: le retour?.mkv'), 'Film_ le retour_.mkv');
    assert.equal(safeFileName('a<b>c"d/e\\f|g*h'), 'a_b_c_d_e_f_g_h');
    assert.equal(safeFileName('ligne\nsuivante\u0000'), 'ligne_suivante_');
  });

  it('longueur limitée à 200 et nom par défaut', () => {
    assert.equal(safeFileName('x'.repeat(250)).length, 200);
    assert.equal(safeFileName(''), 'fichier');
    assert.equal(safeFileName(null), 'fichier');
  });

  it('options : sans limite de longueur, sans nom par défaut', () => {
    const keep = { max: Infinity, fallback: '' };
    assert.equal(safeFileName('x'.repeat(250), keep).length, 250);
    assert.equal(safeFileName('', keep), '');
    assert.equal(safeFileName('Jeu: édition?', keep), 'Jeu_ édition_');
  });
});

describe('cleanTitle', () => {
  it('retire crochets, séparateurs et étiquettes techniques', () => {
    assert.equal(cleanTitle('[Team] Mon_Film.MULTi.1080p.x265'), 'Mon Film');
    assert.equal(cleanTitle('Un  titre   espacé'), 'Un titre espacé');
    assert.equal(cleanTitle('Le.Fabuleux.Destin.2001.1080p'), 'Le Fabuleux Destin 2001');
  });

  it('cas limites (vide, parenthèses vides, tiret final)', () => {
    assert.equal(cleanTitle(''), '');
    assert.equal(cleanTitle('Titre ( )'), 'Titre');
    assert.equal(cleanTitle('Titre -'), 'Titre');
  });
});

it('GENERIC_DIR : dossiers sans intérêt pour nommer une série', () => {
  for (const d of ['Saison 1', 'Season 02', 'S01', 'Disc 2', 'CD 1', 'Volume 3']) assert.equal(GENERIC_DIR.test(d), true, d);
  for (const d of ['Le Bureau des légendes', 'Discovery', 'Partiel', 'CD1']) assert.equal(GENERIC_DIR.test(d), false, d);
});

it('stripTags : retire les mentions entre parenthèses ou crochets', () => {
  assert.equal(stripTags('Super Mario World (Europe) (En,Fr) [!]'), 'Super Mario World');
  assert.equal(stripTags('Tetris [b1] (USA)'), 'Tetris');
  assert.equal(stripTags('(USA) [!]'), '');
  assert.equal(stripTags('  Zelda  '), 'Zelda');
});

it('cleanRomName', () => {
  assert.equal(cleanRomName('Super Mario World (Europe) (En,Fr) [!]'), 'Super Mario World');
  assert.equal(cleanRomName('Zelda_Link_To_The_Past'), 'Zelda Link To The Past');
  assert.equal(cleanRomName('_Zelda_ (USA)'), 'Zelda');
  assert.equal(cleanRomName('(Europe)'), '(Europe)');
});

describe('parseEpisode', () => {
  it('S01E03, S2 E114, 1x07', () => {
    assert.deepEqual(parseEpisode('Serie.S01E03.mkv'), { season: 1, episode: 3, index: 6 });
    assert.deepEqual(parseEpisode('serie s2 e114'), { season: 2, episode: 114, index: 6 });
    assert.deepEqual(parseEpisode('Serie 1x07'), { season: 1, episode: 7, index: 6 });
    assert.deepEqual(parseEpisode('S01E03'), { season: 1, episode: 3, index: 0 });
  });

  it('S01E03 l’emporte sur 1x03', () => {
    assert.deepEqual(parseEpisode('1x02 S03E04'), { season: 3, episode: 4, index: 5 });
  });

  it('sans mention d’épisode', () => {
    assert.deepEqual(parseEpisode('Film 1080p'), { season: null, episode: null, index: -1 });
    assert.deepEqual(parseEpisode('Film 1920x1080'), { season: null, episode: null, index: -1 });
  });
});
