/**
 * Programme de la télévision (P6-24a) : nature `tv` d'une contribution `metadata`. Mire demande au plugin le programme
 * des chaînes affichées par la page Télévision ; le plugin (un guide XMLTV, par exemple) rend, pour chacune, quelques
 * émissions. Contrat :
 *
 *   guide([{ ref: '0', tvgId: 'france2.fr', name: 'France 2' }, …])
 *     → { channels: [{ ref: '0', programmes: [{ title, start, end, description? }, …] }, …] }
 *     → ou { failure: 'Le guide est injoignable.' } (échec attendu, montré tel quel dans le journal du plugin)
 *
 * - `ref` : repère donné par Mire pour cette demande seulement (ce n'est ni la clé ni le numéro de la chaîne) ;
 *   `tvgId` : identifiant de la chaîne dans les guides (`tvg-id` d'une liste M3U), `''` s'il n'est pas connu ;
 *   `name` : nom de la chaîne. Le plugin ne reçoit jamais l'adresse d'un flux ni rien qui désigne l'utilisateur.
 * - `start`, `end` : millisecondes depuis 1970 (`xmltvTime` lit les dates d'un guide XMLTV). Textes bruts : Mire les
 *   affiche comme du texte, jamais comme du HTML ; une balise reste écrite telle quelle.
 *
 * Mire relit la réponse avec `readTvGuide` (validation stricte, bornes de `TV_GUIDE_LIMITS`) : une chaîne qu'il n'a
 * pas demandée, une émission mal formée, déjà finie ou trop lointaine est écartée sans écarter les autres.
 * `matchTvChannels` aide le plugin à retrouver les chaînes demandées dans son guide : par `tvg-id`, puis par nom.
 */

/** Nature des fournisseurs de programme dans une contribution `metadata` (seule nature de la contribution). */
export const TV_GUIDE_KIND = 'tv';

/** Bornes du programme : chaînes par demande, émissions par chaîne, longueur des textes, durée et horizon. */
export const TV_GUIDE_LIMITS = {
  channels: 200,
  programmes: 8,
  title: 120,
  description: 300,
  tvgId: 200,
  name: 200,
  failure: 500,
  /** Durée d'une émission : 24 heures au plus. */
  duration: 24 * 3600 * 1000,
  /** Une émission qui commence plus de 36 heures après la demande est écartée. */
  horizon: 36 * 3600 * 1000,
} as const;

/** Chaîne dont Mire demande le programme. */
export interface TvGuideChannel {
  /** Repère de la chaîne dans cette demande, à rendre tel quel. */
  ref: string;
  /** Identifiant de la chaîne dans les guides (`tvg-id`), `''` s'il n'est pas connu. */
  tvgId: string;
  /** Nom de la chaîne. */
  name: string;
}

/** Émission : titre, début et fin (millisecondes depuis 1970), description courte facultative. */
export interface TvGuideProgramme {
  title: string;
  start: number;
  end: number;
  description?: string;
}

/** Réponse du plugin : les émissions de chaque chaîne trouvée, ou un échec attendu (message pour le journal). */
export type TvGuideAnswer = { channels: { ref: string; programmes: TvGuideProgramme[] }[] } | { failure: string };

/** Fournisseur de programme (contribution `metadata` de nature `tv`). */
export interface TvGuideProvider<Ctx = unknown> {
  id: string;
  kinds: ['tv'];
  /** Programme des chaînes demandées ; une chaîne absente de la réponse n'a pas de programme connu. */
  guide(channels: TvGuideChannel[], ctx?: Ctx): Promise<TvGuideAnswer>;
}

/** Réponse relue par Mire : les émissions retenues de chaque chaîne demandée, ou l'échec rendu par le plugin. */
export interface TvGuideRead {
  programmes: Map<string, TvGuideProgramme[]>;
  failure: string | null;
  /** Chaînes et émissions écartées (journal). */
  dropped: number;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Texte brut d'une émission : caractères de contrôle et de mise en forme invisibles retirés, espaces réunis, coupé à
 * `max` caractères (avec « … »). `''` pour une valeur qui n'est pas un texte.
 */
export function guideText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  const s = v
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = [...s];
  return chars.length <= max
    ? s
    : `${chars
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`;
}

const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

/** Émission relue, ou `null` si elle est mal formée, déjà finie ou trop lointaine. */
function readProgramme(raw: unknown, now: number): TvGuideProgramme | null {
  if (!isRecord(raw) || !isTime(raw.start) || !isTime(raw.end)) return null;
  const { start, end } = raw;
  if (end <= start || end - start > TV_GUIDE_LIMITS.duration || end <= now || start > now + TV_GUIDE_LIMITS.horizon) return null;
  const title = guideText(raw.title, TV_GUIDE_LIMITS.title);
  if (!title) return null;
  const description = guideText(raw.description, TV_GUIDE_LIMITS.description);
  return description ? { title, start, end, description } : { title, start, end };
}

/** Émissions d'une chaîne : relues, dans l'ordre, sans chevauchement (la première l'emporte), bornées en nombre. */
function readProgrammes(raw: unknown, now: number): { list: TvGuideProgramme[]; dropped: number } {
  if (!Array.isArray(raw)) return { list: [], dropped: 1 };
  const read = raw
    .slice(0, TV_GUIDE_LIMITS.programmes * 8)
    .map((p) => readProgramme(p, now))
    .filter((p): p is TvGuideProgramme => p !== null);
  read.sort((a, b) => a.start - b.start);
  const list: TvGuideProgramme[] = [];
  for (const p of read) {
    if (list.length >= TV_GUIDE_LIMITS.programmes) break;
    const last = list[list.length - 1];
    if (!last || p.start >= last.end) list.push(p);
  }
  return { list, dropped: raw.length - list.length };
}

/**
 * Relit la réponse d'un plugin à une demande de programme : seulement les chaînes demandées (`asked` : leurs `ref`),
 * chacune une fois (la première), avec des émissions valides. `now` : heure de la demande (millisecondes).
 */
export function readTvGuide(raw: unknown, asked: readonly string[], now: number): TvGuideRead {
  const programmes = new Map<string, TvGuideProgramme[]>();
  if (!isRecord(raw)) return { programmes, failure: null, dropped: 0 };
  if (raw.failure !== undefined) return { programmes, failure: guideText(raw.failure, TV_GUIDE_LIMITS.failure), dropped: 0 };
  if (!Array.isArray(raw.channels)) return { programmes, failure: null, dropped: 0 };
  const wanted = new Set(asked);
  let dropped = 0;
  for (const c of raw.channels.slice(0, TV_GUIDE_LIMITS.channels)) {
    if (!isRecord(c) || typeof c.ref !== 'string' || !wanted.has(c.ref) || programmes.has(c.ref)) {
      dropped++;
      continue;
    }
    const { list, dropped: off } = readProgrammes(c.programmes, now);
    dropped += off;
    if (list.length) programmes.set(c.ref, list);
  }
  return { programmes, failure: null, dropped: dropped + Math.max(0, raw.channels.length - TV_GUIDE_LIMITS.channels) };
}

// Mentions de qualité ajoutées au nom d'une chaîne (« France 2 HD ») : retirées pour comparer les noms.
const QUALITY = /\s+(?:hd|fhd|uhd|sd|4k|hevc|h265)$/;

/**
 * Nom de chaîne comparable : minuscules sans accents, mention de qualité finale retirée, lettres, chiffres et `+`
 * seulement (« France 2 HD » → « france2 », « Canal+ » → « canal+ » ; « TF1 +1 » reste distinct de « TF1 »).
 */
export function channelNameKey(name: unknown): string {
  let s = String(name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+]+/gu, ' ')
    .trim();
  while (QUALITY.test(s)) s = s.replace(QUALITY, '');
  return s.replace(/[^\p{L}\p{N}+]+/gu, '');
}

/** Chaîne d'un guide : son identifiant et ses noms (`<channel id>` et `<display-name>` d'un guide XMLTV). */
export interface GuideChannel {
  id: string;
  names: readonly string[];
}

/**
 * Chaînes d'un guide qui correspondent aux chaînes demandées (`ref` → identifiant dans le guide) : d'abord par
 * `tvg-id` (exact, puis sans distinction de casse), puis par nom comparable (`channelNameKey`). Une chaîne demandée
 * sans correspondance est absente du résultat.
 */
export function matchTvChannels(asked: readonly TvGuideChannel[], guide: readonly GuideChannel[]): Map<string, string> {
  const byId = new Map<string, string>();
  const byIdFolded = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const g of guide) {
    if (typeof g?.id !== 'string' || !g.id) continue;
    if (!byId.has(g.id)) byId.set(g.id, g.id);
    const folded = g.id.toLowerCase();
    if (!byIdFolded.has(folded)) byIdFolded.set(folded, g.id);
    for (const n of Array.isArray(g.names) ? g.names : []) {
      const k = channelNameKey(n);
      if (k && !byName.has(k)) byName.set(k, g.id);
    }
  }
  const out = new Map<string, string>();
  for (const c of asked) {
    const tvgId = typeof c.tvgId === 'string' ? c.tvgId.trim() : '';
    const found = (tvgId && (byId.get(tvgId) ?? byIdFolded.get(tvgId.toLowerCase()))) || byName.get(channelNameKey(c.name));
    if (found) out.set(c.ref, found);
  }
  return out;
}

/**
 * Date d'un guide XMLTV (`20261215203000 +0100`, secondes et décalage facultatifs ; sans décalage, en temps
 * universel) en millisecondes depuis 1970 ; `null` si elle est illisible.
 */
export function xmltvTime(v: unknown): number | null {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*(?:([+-])(\d{2}):?(\d{2}))?$/.exec(v.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s, sign, oh, om] = m;
  const n = (x: string | undefined) => Number(x ?? 0);
  if (n(mo) < 1 || n(mo) > 12 || n(d) < 1 || n(d) > 31 || n(h) > 23 || n(mi) > 59 || n(s) > 59 || n(oh) > 14 || n(om) > 59) return null;
  const utc = Date.UTC(n(y), n(mo) - 1, n(d), n(h), n(mi), n(s));
  // Un 31 février n'existe pas : `Date.UTC` le reporterait en mars.
  if (new Date(utc).getUTCDate() !== n(d)) return null;
  const offset = sign ? (sign === '-' ? -1 : 1) * (n(oh) * 60 + n(om)) * 60000 : 0;
  const t = utc - offset;
  return Number.isSafeInteger(t) && t > 0 ? t : null;
}
