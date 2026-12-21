/**
 * Programme de la télévision (P6-24a) : « maintenant » et « ensuite » des chaînes affichées par la page Télévision,
 * demandés aux plugins d'infos en ligne de nature `tv` (contrat du SDK, `tv-guide.ts`).
 *
 * - L'interface ne donne que des clés d'élément ; seules comptent les chaînes du service choisi (celles de la liste
 *   ouverte), 200 au plus par demande.
 * - Le plugin reçoit, pour chaque chaîne, un repère propre à la demande, son `tvg-id` (info `tvgId` posée par la source)
 *   et son nom : jamais sa clé, l'adresse de son flux, ni rien qui désigne l'utilisateur.
 * - Sa réponse est relue strictement (`readTvGuide`) ; plusieurs plugins : pour chaque chaîne, le premier qui en connaît
 *   le programme (par identifiant de contribution). Un échec attendu (`{ failure }`) va au journal.
 * - Cache court par chaîne : 15 minutes (2 minutes quand aucun plugin n'a répondu), ou jusqu'à la fin de la dernière
 *   émission connue ; il est vidé quand les plugins de programme changent. Une même chaîne n'est demandée qu'une fois
 *   à la fois.
 * Les dépendances sont injectées : le service ne connaît ni Electron ni le service des plugins.
 */
import { TV_GUIDE_LIMITS, guideText, readTvGuide, type TvGuideChannel, type TvGuideProgramme } from '../../../packages/plugin-sdk/src/tv-guide.ts';
import type { Element, TvGuideResult } from '@mire/shared';

/** Plugin de programme : identifiant (`<plugin>/<contribution>`) et appel de sa méthode `guide`. */
export interface GuideSource {
  id: string;
  guide(channels: TvGuideChannel[]): Promise<unknown>;
}

export interface TvGuideDeps {
  element(key: string): Element | null;
  /** Emplacement du service choisi (`tv:<service>`), ou `null` sans service. */
  location(): string | null;
  /** Plugins de programme actifs. */
  sources(): GuideSource[];
  now?(): number;
  log?(message: string): void;
}

/** Durées du cache (ms) et nombre de chaînes gardées. */
export const GUIDE_CACHE = { ttl: 15 * 60000, failureTtl: 2 * 60000, size: 2000 } as const;

interface Entry {
  until: number;
  programmes: TvGuideProgramme[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function createTvGuide(deps: TvGuideDeps) {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? (() => {});
  const cache = new Map<string, Entry>();
  const pending = new Map<string, Promise<void>>();
  let signature = '';

  const fresh = (e: Entry | undefined, at: number): boolean => {
    if (!e || at >= e.until) return false;
    const last = e.programmes[e.programmes.length - 1];
    return !last || last.end > at;
  };

  /** Chaînes de la demande : clés uniques du service choisi, qui désignent un flux. */
  function channelsOf(keys: unknown): Element[] {
    const where = deps.location();
    if (!where || !Array.isArray(keys)) return [];
    const seen = new Set<string>();
    const out: Element[] = [];
    for (const k of keys) {
      if (out.length >= TV_GUIDE_LIMITS.channels) break;
      if (typeof k !== 'string' || seen.has(k)) continue;
      seen.add(k);
      const e = deps.element(k);
      if (e && e.source.instance === where && e.open.kind === 'stream') out.push(e);
    }
    return out;
  }

  function store(key: string, entry: Entry): void {
    cache.delete(key);
    cache.set(key, entry);
    while (cache.size > GUIDE_CACHE.size) cache.delete(cache.keys().next().value as string);
  }

  /** Demande aux plugins le programme de ces chaînes et le range dans le cache. */
  async function fetch(elements: Element[], sources: GuideSource[]): Promise<void> {
    // Ce que reçoit le plugin : un repère, le `tvg-id` et le nom ; rien d'autre de l'élément.
    const asked: TvGuideChannel[] = elements.map((e, i) => ({
      ref: String(i),
      tvgId: guideText(e.infos.tvgId, TV_GUIDE_LIMITS.tvgId),
      name: guideText(e.name, TV_GUIDE_LIMITS.name),
    }));
    const refs = asked.map((c) => c.ref);
    const at = now();
    const found = new Map<string, TvGuideProgramme[]>();
    let answered = false;
    const runs = await Promise.allSettled(sources.map((s) => s.guide(asked.map((c) => ({ ...c })))));
    runs.forEach((r, i) => {
      const id = sources[i]!.id;
      if (r.status === 'rejected') return log(`Programme TV : ${id} n'a pas répondu (${(r.reason as Error)?.message ?? r.reason}).`);
      const read = readTvGuide(r.value, refs, at);
      if (read.failure !== null || !isRecord(r.value)) return log(`Programme TV : ${id} : ${read.failure || 'réponse illisible'}.`);
      answered = true;
      if (read.dropped) log(`Programme TV : ${id} : ${read.dropped} chaîne(s) ou émission(s) écartée(s).`);
      for (const [ref, list] of read.programmes) if (!found.has(ref)) found.set(ref, list);
    });
    const until = at + (answered ? GUIDE_CACHE.ttl : GUIDE_CACHE.failureTtl);
    elements.forEach((e, i) => store(e.key, { until, programmes: found.get(String(i)) ?? [] }));
  }

  /** Les plugins de programme ont changé : ce qui était gardé ne vaut plus. */
  function sync(sources: GuideSource[]): void {
    const sig = sources.map((s) => s.id).join('\n');
    if (sig === signature) return;
    signature = sig;
    cache.clear();
  }

  /**
   * Programme des chaînes désignées par leurs clés (celles que la page affiche) : émissions pas encore finies, depuis
   * le cache ou demandées aux plugins. Sans plugin de programme : `available` faux, rien n'est demandé.
   */
  async function request(keys: unknown): Promise<TvGuideResult> {
    const sources = [...deps.sources()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    sync(sources);
    if (!sources.length) return { available: false, programmes: {} };
    const elements = channelsOf(keys);
    const at = now();
    const missing = elements.filter((e) => !fresh(cache.get(e.key), at) && !pending.has(e.key));
    if (missing.length) {
      const run = fetch(missing, sources).finally(() => {
        for (const e of missing) if (pending.get(e.key) === run) pending.delete(e.key);
      });
      for (const e of missing) pending.set(e.key, run);
    }
    await Promise.all(elements.flatMap((e) => pending.get(e.key) ?? []));
    const end = now();
    const programmes: Record<string, TvGuideProgramme[]> = {};
    for (const e of elements) {
      const list = (cache.get(e.key)?.programmes ?? []).filter((p) => p.end > end);
      if (list.length) programmes[e.key] = list.map((p) => ({ ...p }));
    }
    return { available: true, programmes };
  }

  return { request };
}

export type TvGuide = ReturnType<typeof createTvGuide>;
