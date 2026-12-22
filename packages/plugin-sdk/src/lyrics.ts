/**
 * Paroles d'un morceau (P6-18a) : l'info `lyrics` d'un élément audio, qu'un fournisseur d'infos de nature `track` rend
 * dans sa fiche (`MetadataFacts.lyrics`), ou que l'utilisateur saisit à la main.
 *
 * Format : du **texte brut**, jamais du HTML (Mire l'affiche comme du texte, ligne par ligne) :
 * - paroles synchronisées : texte LRC, chaque ligne précédée d'un ou plusieurs temps `[mm:ss.xx]`
 *   (`[00:12.30]Première ligne`), avec éventuellement un décalage `[offset:+250]` (millisecondes ; positif : les
 *   paroles arrivent plus tôt) et des étiquettes (`[ar:…]`, `[ti:…]`) qui ne sont pas affichées ;
 * - paroles non synchronisées : le texte tel quel, une ligne par vers.
 *
 * `cleanLyrics` vérifie ce qu'un fournisseur rend (Mire l'applique à toute fiche d'un plugin) ; `parseLyrics` le
 * découpe en lignes pour le lecteur ; `lyricLineAt` donne la ligne à mettre en avant à un moment du morceau. Fonctions
 * pures, sans DOM ni Node : le lecteur de musique et les plugins s'en servent tels quels.
 */

/** Bornes des paroles : au-delà, elles sont refusées (pas tronquées : une moitié de chanson n'a pas de sens). */
export const LYRICS_LIMITS = Object.freeze({
  /** Caractères du texte, une fois nettoyé. */
  chars: 64 * 1024,
  /** Lignes du texte. */
  lines: 2000,
  /** Caractères d'une ligne affichée (le reste est coupé à l'affichage). */
  lineChars: 500,
});

/** Une ligne des paroles : son temps (secondes depuis le début du morceau), ou `null` si elles ne sont pas synchronisées. */
export interface LyricLine {
  time: number | null;
  text: string;
}

/** Paroles découpées : synchronisées (lignes triées par temps) ou non (texte ligne par ligne). */
export interface Lyrics {
  synced: boolean;
  lines: LyricLine[];
}

// Caractères de contrôle (sauf tabulation et retour à la ligne), commandes de sens d'écriture et marque d'ordre des
// octets : rien de tout cela n'a sa place dans des paroles affichées.
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩﻿]/g;

/**
 * Paroles rendues par un fournisseur (ou saisies), nettoyées : texte seulement, fins de ligne `\n`, sans caractères de
 * contrôle ni espaces en fin de ligne. `null` si ce n'est pas un texte, s'il est vide ou s'il dépasse les bornes.
 */
export function cleanLyrics(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > LYRICS_LIMITS.chars * 2) return null;
  const text = raw
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(CONTROL_RE, '')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/^\n+|\n+$/g, '');
  if (!text.trim() || text.length > LYRICS_LIMITS.chars) return null;
  if (text.split('\n').length > LYRICS_LIMITS.lines) return null;
  return text;
}

// Groupe entre crochets en tête de ligne : `[00:12.30]`, `[offset:+250]`, `[ar:Artiste]`.
const TAG_RE = /^\[([^\][]*)\]/;
// Temps : minutes (1 à 3 chiffres), secondes (deux chiffres, moins de 60), fraction facultative après `.` ou `:`.
const TIME_RE = /^(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?$/;
// Étiquettes d'information du format LRC (`[ar:Artiste]`, `[offset:+250]`…) ; « [Refrain: Untel] » reste du texte.
const ID_TAG_RE = /^(ar|al|ti|au|by|offset|length|re|ve|tool|la|lang|id|#)\s*:(.*)$/i;
// Groupe qui commence comme un temps mais ne se lit pas (`[1:75]`, `[00:1x.00]`).
const MALFORMED_TIME_RE = /^\s*\d+\s*[:.]/;
// Temps d'un mot (format LRC étendu, `<00:12.30>`) : retiré du texte affiché.
const WORD_TIME_RE = /<\d{1,3}:[0-5]\d(?:[.:]\d{1,3})?>/g;

/** Temps d'un groupe `mm:ss.xx`, en secondes ; `null` s'il est mal formé. */
function timeOf(tag: string): number | null {
  const m = TIME_RE.exec(tag.trim());
  if (!m) return null;
  const [, min, sec, frac = ''] = m;
  return Number(min) * 60 + Number(sec) + (frac ? Number(frac) / 10 ** frac.length : 0);
}

/** Décalage `[offset:±ms]` en secondes ; 0 s'il est absent ou mal formé. */
function offsetOf(value: string): number {
  const v = value.trim();
  return /^[+-]?\d{1,7}$/.test(v) ? Number(v) / 1000 : 0;
}

const shown = (text: string): string => text.replace(WORD_TIME_RE, '').trim().slice(0, LYRICS_LIMITS.lineChars);

/**
 * Découpe des paroles (déjà nettoyées par `cleanLyrics`, ou n'importe quel texte) :
 * - dès qu'une ligne porte un temps valable, elles sont synchronisées : chaque temps d'une ligne donne une ligne (un
 *   refrain écrit une fois pour plusieurs temps), le décalage est appliqué, les lignes sont triées par temps ; une
 *   ligne vide avec un temps est gardée (pause instrumentale) ; une ligne sans temps, une étiquette ou un temps mal
 *   formé sont ignorés ;
 * - sinon, le texte est rendu ligne par ligne (`time: null`), les lignes vides répétées réduites à une seule.
 */
export function parseLyrics(text: string): Lyrics {
  const rows = String(text ?? '').split(/\r\n?|\n/);
  const timed: LyricLine[] = [];
  const plain: string[] = [];
  let offset = 0;
  for (const row of rows) {
    let rest = row.trimStart();
    const times: number[] = [];
    // Étiquette ou temps mal formé sans temps valable : la ligne n'est pas du texte à afficher.
    let skip = false;
    for (let m = TAG_RE.exec(rest); m; m = TAG_RE.exec(rest)) {
      const inner = m[1] ?? '';
      const time = timeOf(inner);
      const id = ID_TAG_RE.exec(inner);
      if (time !== null) times.push(time);
      else if (id) {
        if (id[1]?.toLowerCase() === 'offset') offset = offsetOf(id[2] ?? '');
        skip = true;
      } else if (MALFORMED_TIME_RE.test(inner)) skip = true;
      // Crochets ordinaires (« [Refrain] ») : ils font partie du texte.
      else break;
      rest = rest.slice(m[0].length);
    }
    if (times.length) for (const time of times) timed.push({ time, text: shown(rest) });
    else if (!skip) plain.push(shown(rest));
  }
  if (timed.length) {
    const lines = timed.map((l) => ({ time: Math.max(0, Math.round((l.time! - offset) * 1000) / 1000), text: l.text }));
    // Tri stable : deux lignes au même temps gardent leur ordre d'écriture.
    return { synced: true, lines: lines.sort((a, b) => a.time - b.time) };
  }
  const lines: LyricLine[] = [];
  for (const line of plain) {
    if (!line && (!lines.length || !lines[lines.length - 1]!.text)) continue;
    lines.push({ time: null, text: line });
  }
  while (lines.length && !lines[lines.length - 1]!.text) lines.pop();
  return { synced: false, lines };
}

/**
 * Ligne à mettre en avant au temps `seconds` du morceau : la dernière dont le temps est passé ; `-1` avant la première,
 * pour des paroles non synchronisées ou un temps qui n'est pas un nombre.
 */
export function lyricLineAt(lines: readonly LyricLine[], seconds: number): number {
  if (!Number.isFinite(seconds) || !lines.length || lines[0]!.time === null) return -1;
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((lines[mid]!.time as number) <= seconds) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}
