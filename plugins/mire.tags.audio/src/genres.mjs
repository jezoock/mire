// Genres : textes libres, ou numéros de la liste ID3v1 (et de ses extensions Winamp, jusqu'à 125), écrits seuls
// (« 17 ») ou entre parenthèses (« (17) », « (17)Rock » en ID3v2.3), ou dans l'atome `gnre` d'un M4A (numéro + 1).
import { LIMITS } from './reader.mjs';
import { clean } from './text.mjs';

// prettier-ignore
export const ID3V1_GENRES = Object.freeze([
  'Blues', 'Classic Rock', 'Country', 'Dance', 'Disco', 'Funk', 'Grunge', 'Hip-Hop', 'Jazz', 'Metal',
  'New Age', 'Oldies', 'Other', 'Pop', 'R&B', 'Rap', 'Reggae', 'Rock', 'Techno', 'Industrial',
  'Alternative', 'Ska', 'Death Metal', 'Pranks', 'Soundtrack', 'Euro-Techno', 'Ambient', 'Trip-Hop', 'Vocal', 'Jazz+Funk',
  'Fusion', 'Trance', 'Classical', 'Instrumental', 'Acid', 'House', 'Game', 'Sound Clip', 'Gospel', 'Noise',
  'AlternRock', 'Bass', 'Soul', 'Punk', 'Space', 'Meditative', 'Instrumental Pop', 'Instrumental Rock', 'Ethnic', 'Gothic',
  'Darkwave', 'Techno-Industrial', 'Electronic', 'Pop-Folk', 'Eurodance', 'Dream', 'Southern Rock', 'Comedy', 'Cult', 'Gangsta',
  'Top 40', 'Christian Rap', 'Pop/Funk', 'Jungle', 'Native American', 'Cabaret', 'New Wave', 'Psychadelic', 'Rave', 'Showtunes',
  'Trailer', 'Lo-Fi', 'Tribal', 'Acid Punk', 'Acid Jazz', 'Polka', 'Retro', 'Musical', 'Rock & Roll', 'Hard Rock',
  'Folk', 'Folk-Rock', 'National Folk', 'Swing', 'Fast Fusion', 'Bebob', 'Latin', 'Revival', 'Celtic', 'Bluegrass',
  'Avantgarde', 'Gothic Rock', 'Progressive Rock', 'Psychedelic Rock', 'Symphonic Rock', 'Slow Rock', 'Big Band', 'Chorus', 'Easy Listening', 'Acoustic',
  'Humour', 'Speech', 'Chanson', 'Opera', 'Chamber Music', 'Sonata', 'Symphony', 'Booty Bass', 'Primus', 'Porn Groove',
  'Satire', 'Slow Jam', 'Club', 'Tango', 'Samba', 'Folklore', 'Ballad', 'Power Ballad', 'Rhythmic Soul', 'Freestyle',
  'Duet', 'Punk Rock', 'Drum Solo', 'A capella', 'Euro-House', 'Dance Hall',
]);

/** Nom d'un genre ID3v1 d'après son numéro, `null` s'il n'est pas dans la liste. */
export const genreName = (n) => (Number.isInteger(n) && n >= 0 && n < ID3V1_GENRES.length ? ID3V1_GENRES[n] : null);

/** Genres d'une valeur : références entre parenthèses, numéro seul, ou textes séparés par « ; ». */
function genresOf(raw) {
  const out = [];
  let s = String(raw ?? '');
  // ID3v2.3 : « (17)(RX)Texte » ; « (( » commence un texte qui commence par une parenthèse.
  for (let i = 0; i < 16 && s.startsWith('(') && !s.startsWith('(('); i++) {
    const m = /^\((\d{1,3}|RX|CR)\)/.exec(s);
    if (!m) break;
    out.push(m[1] === 'RX' ? 'Remix' : m[1] === 'CR' ? 'Cover' : genreName(Number(m[1])));
    s = s.slice(m[0].length);
  }
  if (s.startsWith('((')) s = s.slice(1);
  for (const part of s.split(';')) {
    const t = clean(part);
    if (!t) continue;
    out.push(/^\d{1,3}$/.test(t) ? genreName(Number(t)) : t);
  }
  return out.filter(Boolean);
}

/** Liste de genres sans doublon (sans tenir compte de la casse), bornée ; `null` si vide. */
export function genreList(raws) {
  const seen = new Set();
  const out = [];
  for (const raw of raws) {
    for (const g of genresOf(raw)) {
      const k = g.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(g);
      if (out.length >= LIMITS.genres) return out;
    }
  }
  return out.length ? out : null;
}
