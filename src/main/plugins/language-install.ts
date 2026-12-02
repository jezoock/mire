/**
 * Pack de langue installé d'office (P5-08b, D-20). Au démarrage, une fois l'hôte de plugins démarré : si la langue
 * choisie dans les réglages, ou à défaut la première langue du système, n'est ni l'anglais, ni une langue du cœur, ni
 * celle d'un pack actif, et que le dépôt officiel publie `mire.lang.<code>` (code exact, puis langue de base :
 * `pt-BR` puis `pt`), ce pack est installé par le client des dépôts (`installOfficial` : index signé et paquet
 * vérifiés, transaction, dépôt officiel seulement). Seul un plugin `mire.lang.*` de niveau `data` qui contribue des
 * langues est installé ainsi.
 * - le démarrage n'attend rien : l'interface s'affiche dans la langue disponible et bascule quand le pack est actif ;
 * - un essai au plus par lancement : sans connexion ou en cas d'échec, une ligne de journal, rien à l'écran, nouvel
 *   essai au lancement suivant ;
 * - un pack que l'utilisateur a désinstallé ou désactivé n'est jamais réinstallé d'office : chaque pack vu présent
 *   est noté, et un pack noté qui disparaît ou qu'on désactive est mis de côté (`declined`).
 * L'état est gardé dans `userData/plugins/language-install.json`. Aucun accès réseau si aucune langue ne manque.
 */
import type { AvailablePlugin, PluginSummary, PluginsOutcome, RepositoryInfo } from '@mire/shared/ipc';
import { canonicalLanguage, LANGUAGE_AUTO, normalizeLanguageSetting } from '@mire/shared/i18n';
import { createJsonStore } from '../storage/json-store.ts';

export const LANGUAGE_INSTALL_STATE_VERSION = 1;
/** Préfixe des packs de langue du dépôt officiel. */
export const LANGUAGE_PACK_PREFIX = 'mire.lang.';

interface StateFile {
  version: number;
  /** Packs vus installés (et actifs). */
  seen: string[];
  /** Packs désinstallés ou désactivés par l'utilisateur : jamais réinstallés d'office. */
  declined: string[];
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.startsWith(LANGUAGE_PACK_PREFIX)))] : [];

/** Ne garde que des entrées bien formées (fichier modifié à la main). */
export function normalizeLanguageInstallState(raw: unknown): StateFile {
  const r = (raw ?? {}) as Partial<Record<keyof StateFile, unknown>>;
  return { version: LANGUAGE_INSTALL_STATE_VERSION, seen: strings(r.seen), declined: strings(r.declined) };
}

const baseOf = (tag: string) => new Intl.Locale(tag).language;

/** La langue `tag` est-elle couverte par l'une des langues disponibles (code exact ou même langue de base) ? */
export function languageCovered(tag: string, available: readonly string[]): boolean {
  const base = baseOf(tag);
  return available.some((code) => {
    const c = canonicalLanguage(code);
    return !!c && (c.toLowerCase() === tag.toLowerCase() || baseOf(c) === base);
  });
}

/** Identifiants des packs à chercher pour une langue, dans l'ordre : code exact, puis langue de base. */
export function packIdsFor(tag: string): string[] {
  const exact = `${LANGUAGE_PACK_PREFIX}${tag.toLowerCase()}`;
  const base = `${LANGUAGE_PACK_PREFIX}${baseOf(tag)}`;
  return exact === base ? [exact] : [exact, base];
}

/** Langues voulues : celle des réglages si elle a été choisie, puis la première langue du système. */
export function wantedLanguages(setting: string, system: readonly string[]): string[] {
  const value = normalizeLanguageSetting(setting);
  const list = [value === LANGUAGE_AUTO ? null : value, canonicalLanguage(system[0])];
  return [...new Set(list.filter((x): x is string => !!x))];
}

/** Ce plugin du dépôt peut-il être installé d'office comme pack de langue ? */
const installable = (p: AvailablePlugin) =>
  p.official && !p.conflict && p.level === 'data' && p.version !== null && p.contributes.includes('languages') && p.id.startsWith(LANGUAGE_PACK_PREFIX);

export interface LanguageInstallOptions {
  file: string;
  config: { get(): { ui: { language: string } } };
  /** Langues préférées du système, la première d'abord. */
  systemLanguages(): readonly string[];
  /** Langues disponibles maintenant (cœur et packs actifs). */
  available(): readonly string[];
  plugins: { list(): PluginSummary[] };
  repos: {
    refresh(): Promise<RepositoryInfo[]>;
    available(): AvailablePlugin[];
    installOfficial(id: string): Promise<PluginsOutcome>;
  };
  log?(message: string): void;
}

export function createLanguageInstall(opts: LanguageInstallOptions) {
  const log = opts.log ?? ((m: string) => console.error(m));
  const store = createJsonStore<StateFile>(opts.file, {
    defaults: { version: LANGUAGE_INSTALL_STATE_VERSION, seen: [], declined: [] },
    setAside: true,
    space: 2,
    onCorrupt: (err, f, kept) => log(`Packs de langue : ${f} illisible (${err.message})${kept ? `, mis de côté dans ${kept}` : ''}.`),
  });
  let state: StateFile | null = null;
  let tried = false;
  // Pendant notre installation, un pack peut apparaître puis repartir (refusé, retour arrière) : pas un choix.
  let installing = false;

  const packs = () => opts.plugins.list().filter((p) => p.id.startsWith(LANGUAGE_PACK_PREFIX));

  /** Note les packs présents ; un pack noté qui a disparu ou qu'on a désactivé est mis de côté pour de bon. */
  function observe(): void {
    if (!state || installing) return;
    const here = new Map(packs().map((p) => [p.id, p]));
    const seen = new Set(state.seen);
    const declined = new Set(state.declined);
    for (const [id, p] of here) if (p.status === 'active') seen.add(id);
    for (const id of seen) {
      const p = here.get(id);
      if (p && p.enabled) continue;
      seen.delete(id);
      if (!declined.has(id)) log(`Packs de langue : ${id} ${p ? 'désactivé' : 'désinstallé'}, il ne sera plus installé d'office.`);
      declined.add(id);
    }
    const next = { version: LANGUAGE_INSTALL_STATE_VERSION, seen: [...seen].sort(), declined: [...declined].sort() };
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    state = next;
    store.set(state);
  }

  /** Packs à chercher dans le dépôt, langue par langue ; une langue dont un pack est présent ou écarté est passée. */
  function candidates(): string[][] {
    const present = new Set(packs().map((p) => p.id));
    const declined = new Set(state!.declined);
    const available = opts.available();
    return wantedLanguages(opts.config.get().ui.language, opts.systemLanguages())
      .filter((tag) => !languageCovered(tag, available))
      .map(packIdsFor)
      .filter((ids) => !ids.some((id) => present.has(id) || declined.has(id)));
  }

  async function attempt(): Promise<void> {
    const wanted = candidates();
    if (!wanted.length) return;
    const statuses = await opts.repos.refresh().catch(() => [] as RepositoryInfo[]);
    const official = statuses.find((s) => s.official);
    if (!official || official.checkedAt === null || official.error) {
      log(`Packs de langue : dépôt officiel injoignable (${official?.error ?? 'absent'}), nouvel essai au prochain lancement.`);
      return;
    }
    const offered = new Map(
      opts.repos
        .available()
        .filter(installable)
        .map((p) => [p.id, p]),
    );
    const id = wanted.flat().find((x) => offered.has(x));
    if (!id) return;
    installing = true;
    let out: PluginsOutcome;
    try {
      out = await opts.repos.installOfficial(id);
    } finally {
      installing = false;
    }
    if (out.ok) log(`Packs de langue : ${id} installé d'office.`);
    else log(`Packs de langue : installation de ${id} impossible (${out.code}), nouvel essai au prochain lancement.`);
    observe();
  }

  return {
    /**
     * À appeler une fois l'hôte de plugins démarré, sans attendre (le réseau peut être lent). Un seul essai par
     * lancement : un second appel ne fait rien.
     */
    async start(): Promise<void> {
      if (tried) return;
      tried = true;
      state = normalizeLanguageInstallState(store.load());
      observe();
      try {
        await attempt();
      } catch (err) {
        log(`Packs de langue : ${(err as Error)?.message ?? err}`);
      }
    },
    /** Les packs actifs ont changé (installation, désinstallation, activation) : à noter. */
    observe,
    flush: () => store.flush(),
  };
}

export type LanguageInstall = ReturnType<typeof createLanguageInstall>;
