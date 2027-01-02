/**
 * Hôte de plugins (P3-03) : découvre et vérifie les plugins, les active et les désactive (à chaud quand leurs
 * contributions le permettent), mémorise leur état, branche leurs contributions, charge leurs textes, surveille ceux
 * qui exécutent du code et désactive, avec un message clair, celui qui lève une exception, ne répond plus ou fait
 * planter son hôte. Mire continue sans lui.
 *
 * Exécution (D-07, D-18) : les données sont lues et validées par le cœur (`discovery.ts`) ; le code limité tourne
 * dans l'hôte isolé (`host.ts`), un Worker par plugin ; le code sensible, réservé aux plugins inclus, dans le
 * processus principal (`in-process.ts`), derrière la même API par messages.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { ContributionKind, TaggerImage } from '@mire/plugin-sdk';
import { CODE_CONTRIBUTIONS } from '../../../packages/plugin-sdk/src/manifest.ts';
import type { Element, PageDefinition } from '@mire/shared';
import type { GamepadProfile, PlaybackConsent, PluginMetadataProvider, PluginPalettes, PluginSettingsInfo, PluginSummary, PluginTheme } from '@mire/shared/ipc';
import { readGamepadProfiles } from './gamepads.ts';
import { freeGamesOf, romSitesFor } from './packs.ts';
import { tvServicesOf, type TvPackService } from './tv-services.ts';
import { readPluginPages } from './pages.ts';
import { readExternalPlayers } from './apps.ts';
import { readPluginEmulators } from './emulators.ts';
import type { StoreEmulator } from '../store/catalog/index.ts';
import { readWebApps, type WebApp } from './web-apps.ts';
import type { ExternalPlayerSpec } from '../platform/types.ts';
import { readPluginLanguages, type PluginLanguage } from './languages.ts';
import { readPluginPalettes } from './palettes.ts';
import { readCodeThemes } from './code-themes.ts';
import { themeEntryUrl, type CodeTheme } from './theme-protocol.ts';
import { readPluginThemes } from './themes.ts';
import { readPluginSystems, systemsPrint } from './systems.ts';
import { pluginSystems, setPluginSystems } from '@mire/shared';
import type { Messages } from '@mire/shared/i18n';
import type { Contributor } from '../catalog/tags/engine.ts';
import type { Registry } from '../catalog/tags/registry.ts';
import { CHANNEL_ERRORS, ChannelError, type Channel, type RequestHandler } from './channel.ts';
import {
  checkPlugin,
  declaredKinds,
  discoverPlugins,
  OFFICIAL_REPOSITORY_ID,
  type CheckedPlugin,
  type ConsentCheck,
  type DiscoveryRoots,
  type PluginOrigin,
  type Refusal,
} from './discovery.ts';
import type { createContextHandler } from './context.ts';
import { checkPresent, dependentsOf, type DependencyNode, type DependencyProblem } from './dependencies.ts';
import type { PluginEndpoint } from './host.ts';
import type { Journal } from './journal.ts';
import { grantedPermissions, isConsentHost, type Granted } from './permissions.ts';
import { PLAYBACK_ENDED } from './playback.ts';
import { contributionEntries, createContributionRegistry, declaredTagsAndInfos, RESTART_KINDS, type ContributionEntry } from './registry.ts';
import type { RuntimePlugin } from './runtime.ts';
import type { PluginSettingsStore } from './settings.ts';
import type { FaultCode, PluginState } from './state.ts';
import { createPluginTaggers, readableFiles } from './taggers.ts';

/** Racine des textes d'un plugin dans les catalogues : `pluginTexts.<id, points remplacés par _>.` */
export const pluginTextKey = (id: string): string => id.replaceAll('.', '_');
export const pluginTextPrefix = (id: string): string => `pluginTexts.${pluginTextKey(id)}.`;

/** Options d'un appel à un plugin. */
/** Délai d'un lot d'un tag automatique qui lit des fichiers (P6-02) : un partage réseau peut être lent. */
export const TAGGER_READ_TIMEOUT = 60000;
/** Lot d'un tag automatique qui attend des infos (`needs`, P6-23) : il peut interroger un service en ligne. */
export const TAGGER_NEEDS_TIMEOUT = 120000;

export interface CallOptions {
  /** Délai de la requête (ms). */
  timeout?: number;
  /**
   * Une exception levée par le code du plugin (`CHANNEL_ERRORS.plugin`) est relancée sans le désactiver : analyse d'un
   * emplacement injoignable (P5-12), dont la source lève une erreur au message affichable.
   */
  keepOnPluginError?: boolean;
}

/** Plugin de code démarré : son canal (attaché à son port) et de quoi l'arrêter. */
export interface RunnerHandle {
  channel: Channel;
  stop(): void;
  /** Processus principal : contributions `webExtensions` et `downloaders` par `<nature>/<id>` (voir `in-process.ts`). */
  local?: ReadonlyMap<string, object>;
}

/** Contribution de code sensible d'un plugin inclus, branchée par référence au démarrage. */
export interface LocalContribution {
  pluginId: string;
  id: string;
  instance: object;
  /** Entrée du manifeste (copie) : ce qu'un fournisseur de téléchargements déclare prendre (`schemes`, `fileTypes`). */
  entry: Readonly<Record<string, unknown>>;
}

/** Ce qui fait tourner le code des plugins ; les pannes remontent par `events`. */
export interface Runners {
  /** Niveau `code` : un Worker de l'hôte isolé. */
  isolated(plugin: CheckedPlugin, endpoint: PluginEndpoint, timeout: number): Promise<RunnerHandle>;
  /** Niveau `privileged` : processus principal. */
  inProcess(plugin: CheckedPlugin, endpoint: PluginEndpoint, timeout: number): Promise<RunnerHandle>;
  /** Adresse du dossier du plugin vue par son runtime (terminée par `/`). */
  base(plugin: CheckedPlugin): string;
  /** Arrête tout (fermeture de Mire). */
  shutdown(): void;
}

export interface RunnerEvents {
  /** Hôte planté : les plugins qu'il faisait tourner, et ceux qui avaient une requête en cours. */
  hostGone(plugins: string[], reason: string): void;
  /** Exception non rattrapée dans le Worker d'un plugin. */
  workerError(pluginId: string, message: string): void;
}

/** Ce que l'interface (et le futur Centre) voit d'un plugin (contrat IPC `pluginsList`). */
export type PluginInfo = PluginSummary;
export type { PluginSettingsInfo };

export interface PluginServiceOptions {
  roots: DiscoveryRoots;
  appVersion: string;
  /** Langues de Mire dont on charge les textes des plugins. */
  languages: readonly string[];
  state: PluginState;
  journal: Journal;
  /** Registre des tags et des infos du catalogue. */
  tagRegistry: Pick<Registry, 'declarePlugin' | 'removePlugin'>;
  /** Moteur de traduction : textes des plugins. */
  setTexts(key: string, texts: Readonly<Record<string, Messages>> | null): void;
  translate(key: string, vars?: Record<string, string | number>): string;
  /** Langue de l'interface (`ctx.locale`). */
  locale(): string;
  runners(events: RunnerEvents): Runners;
  /** Tags automatiques des plugins changés : le moteur reprend la liste des contributions. */
  onTaggersChange(): void;
  /** Éléments à recalculer après un lot de tags automatiques. */
  refresh(keys: string[]): void;
  /** Pochette d'un tag automatique qui lit les fichiers (P6-01), rangée par le cœur (`plugins/tagger-images.ts`). */
  saveTaggerImage?(pluginId: string, image: TaggerImage): Promise<string | null>;
  /**
   * Un fichier de la bibliothèque peut-il être prêté à un tag automatique qui lit les fichiers (`reads`) ? Son chemin
   * réel doit rester sous un dossier de la bibliothèque (P7-02). Sans cette fonction, aucun fichier n'est prêté.
   */
  lendable?(file: string): Promise<boolean>;
  /** Contexte des plugins (`ctx.http`, `ctx.files`, `ctx.storage`), P3-04 ; sans lui, ces appels sont refusés. */
  context?: ReturnType<typeof createContextHandler>;
  /** Réglages des plugins (`plugins.<id>` de la configuration) ; sans eux, les valeurs par défaut du manifeste. */
  settings?: PluginSettingsStore;
  /** Fermeture de Mire : écrire ce qui attend (stockage des plugins). */
  flush?: () => Promise<void>;
  /** Désinstallation sans garder les données : effacer `userData/plugin-data/<id>/` (stockage fermé d'abord). */
  dropData?: (id: string) => Promise<void>;
  /** Accord de l'utilisateur pour un plugin tiers de code sensible (P3-08) ; sans lui, aucun n'est chargé. */
  consented?: (c: ConsentCheck) => boolean;
  /** Délai d'une requête à un plugin (ms). */
  requestTimeout?: number;
  /** Chien de garde : intervalle des pings et délai de réponse (ms). 0 : pas de chien de garde. */
  watchdog?: { interval: number; timeout: number };
}

/** Résultat d'une désinstallation (`uninstall`) ; un refus porte son message, dans la langue de l'interface. */
export type UninstallResult =
  | { ok: true; keptData: boolean; restored: PluginInfo | null }
  | { ok: false; code: 'needed'; by: string[]; message: string }
  | { ok: false; code: 'bundled'; message: string };

interface Known {
  id: string;
  origin: PluginOrigin;
  repository: string | null;
  version: string | null;
  plugin: CheckedPlugin | null;
  refusal: Refusal | null;
}

interface Active {
  plugin: CheckedPlugin;
  runner: RunnerHandle | null;
  /** Requêtes en cours (pour désigner le fautif si l'hôte plante). */
  busy: number;
}

/** Confiance d'un plugin d'après son origine (P3-08). */
const trustOf = (k: Pick<Known, 'origin' | 'repository'>): PluginInfo['trust'] =>
  k.origin === 'bundled' ? 'bundled' : k.repository === OFFICIAL_REPOSITORY_ID ? 'official' : k.repository ? 'third-party' : 'local';

const DEFAULT_TIMEOUT = 5000;
// ADR 0002 : ping toutes les 250 ms. Délai porté de 500 ms à 1 s : un lot de 500 éléments ou une pause du
// ramasse-miettes sur une machine chargée ne doivent pas faire désactiver un plugin sain.
const DEFAULT_WATCHDOG = { interval: 250, timeout: 1000 };

export function createPluginService(opts: PluginServiceOptions) {
  const { state, journal, translate } = opts;
  const timeout = opts.requestTimeout ?? DEFAULT_TIMEOUT;
  const watchdog = opts.watchdog ?? DEFAULT_WATCHDOG;
  const known = new Map<string, Known>();
  const active = new Map<string, Active>();
  const registry = createContributionRegistry();
  const restartPending = new Set<string>();
  let watchdogTimer: NodeJS.Timeout | null = null;
  let stopped = false;
  /** Plugins démarrés (fin de `start`) : les palettes des plugins sont alors connues (P5-02). */
  let started = false;
  // Thèmes des plugins (P5-10) : relus seulement quand ils changent, pour ne journaliser un thème refusé qu'une fois.
  let themes: PluginTheme[] | null = null;
  registry.onChange((kinds) => {
    if (kinds.includes('themes')) themes = null;
    if (kinds.includes('systems')) refreshSystems();
  });
  const pluginThemes = (): PluginTheme[] => (themes ??= withEntries(readPluginThemes(registry.list('themes'))));
  // Thèmes avec leur propre code (P4-27) : seuls ceux que la lecture des thèmes a gardés sont servis.
  let code: CodeTheme[] = [];
  function withEntries(list: PluginTheme[]): PluginTheme[] {
    const all = readCodeThemes(registry.list('themes'), (id) => {
      const p = active.get(id)?.plugin;
      return p ? { dir: p.dir, level: p.manifest.level, hosts: [...grantedPermissions(p.manifest).hosts] } : null;
    });
    code = all.filter((c) => list.some((t) => t.plugin === c.plugin && t.theme.id === c.id));
    return list.map((t) => {
      const c = code.find((x) => x.plugin === t.plugin && x.id === t.theme.id);
      return c ? { ...t, entry: themeEntryUrl(c) } : t;
    });
  }

  // Consoles des plugins (P6-25a) : relues quand les contributions `systems` changent, posées dans le référentiel
  // partagé ; les plugins de code en sont prévenus (événement `systems`) et les jeux sont de nouveau tagués.
  let systemsSeen = systemsPrint(pluginSystems());
  const systemsEvent = () => ({ name: 'systems', payload: { systems: pluginSystems().map((s) => ({ id: s.id, extensions: [...s.extensions] })) } });
  function refreshSystems(): void {
    const isTrusted = (id: string) => ['bundled', 'official'].includes(trustOf(known.get(id) ?? { origin: 'installed', repository: null }));
    const list = readPluginSystems(registry.list('systems'), { trusted: isTrusted, log: (id, message) => log(id, 'warn', message) });
    const print = systemsPrint(list);
    if (print === systemsSeen) return;
    systemsSeen = print;
    setPluginSystems(list);
    for (const a of active.values()) a.runner?.channel.event('event', systemsEvent());
    taggers.refreshGames();
  }

  const taggers = createPluginTaggers({
    refresh: (keys) => opts.refresh(keys),
    onError: (pluginId, err) => fault(pluginId, err),
    saveImage: opts.saveTaggerImage,
  });

  /** Fichiers prêtés aux tags automatiques qui lisent des fichiers (`reads`, P6-02), le temps d'un lot : plugin → lots. */
  const lent = new Map<string, string[][]>();
  async function withLentFiles<T>(id: string, wanted: string[], task: () => Promise<T>): Promise<T> {
    // Un fichier refusé n'est pas prêté ; son élément reste dans le lot, comme si le fichier était absent.
    const checked = await Promise.all(wanted.map((f) => opts.lendable?.(f).catch(() => false) ?? false));
    const files = wanted.filter((_, i) => checked[i]);
    if (!files.length) return task();
    lent.set(id, [...(lent.get(id) ?? []), files]);
    try {
      return await task();
    } finally {
      const list = (lent.get(id) ?? []).filter((l) => l !== files);
      if (list.length) lent.set(id, list);
      else lent.delete(id);
    }
  }

  const runners = opts.runners({
    hostGone(plugins, reason) {
      // Les plugins qui avaient une requête en cours sont désignés ; à défaut, tous ceux de l'hôte.
      const busy = plugins.filter((id) => (active.get(id)?.busy ?? 0) > 0);
      const culprits = busy.length ? busy : plugins;
      for (const id of plugins) {
        if (culprits.includes(id)) setFault(id, 'crashed', reason);
        else void restart(id);
      }
    },
    workerError(pluginId, message) {
      setFault(pluginId, 'exception', message);
    },
  });

  /** Nom du plugin dans la langue de l'interface (ses textes, lus même s'il n'est pas actif), sinon en anglais. */
  const nameOf = (id: string): string => {
    const texts = known.get(id)?.plugin?.texts;
    const name = (lang: string) => (texts?.[lang]?.plugin as { name?: unknown } | undefined)?.name;
    const n = name(opts.locale()) ?? name('en');
    return typeof n === 'string' && n ? n : id;
  };
  const log = (id: string, level: 'info' | 'warn' | 'error', message: string) => journal.write(id, level, message);
  const nodeOf = (p: CheckedPlugin): DependencyNode => ({ id: p.id, version: p.version, dependencies: p.manifest.dependencies ?? {} });
  const dependenciesOf = (id: string): string[] => Object.keys(known.get(id)?.plugin?.manifest.dependencies ?? {});
  /** Première dépendance d'un plugin qui n'est pas active (il l'attend), ou `null`. */
  const waitingFor = (id: string): string | null => dependenciesOf(id).find((d) => !active.has(d)) ?? null;
  /** Plugins présents qui déclarent une dépendance à `id`. */
  const dependents = (id: string): string[] =>
    dependentsOf(
      id,
      [...known.values()].flatMap((k) => (k.plugin ? [nodeOf(k.plugin)] : [])),
    );

  /** Du code à faire tourner ? Un thème avec sa page (P4-27) est de niveau `code` sans contribution de code. */
  const hasCode = (p: CheckedPlugin): boolean => p.manifest.level !== 'data' && CODE_CONTRIBUTIONS.some((k) => (p.manifest.contributes[k] ?? []).length > 0);
  /** Le plugin déclare-t-il vouloir la fin des lectures (`permissions.playback`, P7-07) ? */
  const wantsPlayback = (p: CheckedPlugin): boolean => grantedPermissions(p.manifest).playback && hasCode(p);
  /**
   * Événements qui portent une donnée personnelle : reçus seulement par un plugin qui les déclare **et** que
   * l'utilisateur a accepté ; relu à chaque envoi, un accord retiré agit aussitôt.
   */
  const mayReceive = (event: string, p: CheckedPlugin): boolean => event !== PLAYBACK_ENDED || (wantsPlayback(p) && state.playback(p.id) === true);

  // -------------------------------------------------------------------------------------------------------------
  // Erreurs

  /** Code d'une panne d'après l'erreur d'une requête. */
  function faultCode(err: unknown): FaultCode {
    const code = (err as { code?: string })?.code;
    if (code === CHANNEL_ERRORS.timeout) return 'timeout';
    if (code === CHANNEL_ERRORS.hostGone) return 'crashed';
    return 'exception';
  }

  function fault(id: string, err: unknown): void {
    setFault(id, faultCode(err), String((err as Error)?.message ?? err));
  }

  /** Plugin inclus ou du dépôt officiel, d'après son origine (jamais d'après son identifiant). */
  const fromMire = (id: string): boolean => ['bundled', 'official'].includes(trustOf(known.get(id) ?? { origin: 'installed', repository: null }));

  /** Contributions d'une nature des plugins inclus ou du dépôt officiel. */
  const trustedOf = (kind: 'apps' | 'packs') => registry.list(kind).filter((e) => fromMire(e.pluginId));

  /** Contributions `apps` des plugins inclus ou du dépôt officiel : les seules qui peuvent faire lancer un programme. */
  const trustedApps = () => trustedOf('apps');

  function setFault(id: string, code: FaultCode, details: string): void {
    if (!active.has(id) || stopped) return;
    const message = translate(`plugins.faults.${code}`, { name: nameOf(id), details });
    log(id, 'error', `${message} (${details})`);
    console.error(`Plugins : ${id} désactivé (${code}) : ${details}`);
    deactivate(id);
    state.setFault(id, { code, message, at: Date.now() });
  }

  // -------------------------------------------------------------------------------------------------------------
  // Exécution

  /**
   * Requête à un plugin : comptée (pour désigner un fautif), et toute erreur du plugin le désactive, sauf, avec
   * `keepOnPluginError`, une exception levée par son code (`CHANNEL_ERRORS.plugin`) : elle est seulement relancée.
   */
  async function call<T>(id: string, target: string, method: string, args: unknown[] = [], options: CallOptions = {}): Promise<T> {
    const a = active.get(id);
    if (!a?.runner) throw new ChannelError(CHANNEL_ERRORS.notFound, `${id} is not active.`);
    a.busy++;
    try {
      return await a.runner.channel.request<T>(target, method, args, options);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      // Une annulation ou une méthode absente vient de l'appelant, pas du plugin. Une exception attendue (emplacement
      // injoignable, P5-12) est un résultat pour l'appelant qui le demande ; délai, hôte disparu, réponse trop grosse :
      // toujours une panne.
      const expected = options.keepOnPluginError === true && code === CHANNEL_ERRORS.plugin;
      if (code !== CHANNEL_ERRORS.cancelled && code !== CHANNEL_ERRORS.notFound && !expected) fault(id, err);
      throw err;
    } finally {
      a.busy--;
    }
  }

  /**
   * Ce que le plugin demande au processus principal. Le plugin est celui du port : `p` vient d'ici, jamais du message,
   * et ses permissions sont celles de son manifeste vérifié (ADR 0002).
   */
  function endpoint(p: CheckedPlugin): PluginEndpoint {
    const id = p.id;
    const ctx = opts.context?.({ id, manifest: p.manifest }) ?? null;
    const handle: RequestHandler = (target, method, args, signal) => {
      if (target !== 'ctx') throw new ChannelError(CHANNEL_ERRORS.notFound, `${target}.${method}`);
      // Un plugin ne change que ses propres réglages déclarés, avec une valeur du type déclaré (P5-17b).
      if (method === 'settings.set') return setOwnSetting(id, args);
      if (!ctx) throw new ChannelError(CHANNEL_ERRORS.unavailable, `ctx.${method} is not available.`);
      return ctx.handle(method, args, signal);
    };
    return {
      handle,
      onEvent(name, data) {
        if (name !== 'log' || !data || typeof data !== 'object') return;
        const { level, message, details } = data as { level?: string; message?: unknown; details?: unknown[] };
        const lvl = level === 'warn' || level === 'error' ? level : 'info';
        const extra = Array.isArray(details) && details.length ? ` ${JSON.stringify(details).slice(0, 500)}` : '';
        log(id, lvl, `${String(message)}${extra}`);
      },
    };
  }

  /**
   * `ctx.settings.set(key, value)` : réglage déclaré du plugin lui-même (`null` : valeur par défaut), vérifié par
   * `setSetting`. Jamais un réglage `url` (P6-24b) : sa valeur est accordée au plugin, qui s'ouvrirait sinon n'importe
   * quelle adresse.
   */
  async function setOwnSetting(id: string, args: unknown[]): Promise<void> {
    const [key, value] = Array.isArray(args) ? args : [];
    if (typeof key !== 'string' || !key) throw new ChannelError(CHANNEL_ERRORS.plugin, 'settings.set expects a setting key.');
    if (known.get(id)?.plugin?.manifest.settings?.some((s) => s.key === key && s.type === 'url'))
      throw new ChannelError(CHANNEL_ERRORS.refused, `Setting "${key}": only the user can change an address.`);
    setSetting(id, key, value === undefined ? null : value);
  }

  function setSetting(id: string, key: string, value: unknown): void {
    const p = known.get(id)?.plugin;
    if (!p || !opts.settings) throw new ChannelError(CHANNEL_ERRORS.notFound, `${id} has no settings.`);
    opts.settings.set(id, p.manifest.settings ?? [], key, value);
    const v = opts.settings.values(id, p.manifest.settings)[key];
    active.get(id)?.runner?.channel.event('settings', { key, value: v });
    // Ses tags automatiques peuvent dépendre du réglage (position des photos, P6-02) : recalculés.
    taggers.invalidate(id);
  }

  function runtimePlugin(p: CheckedPlugin, locale: string): RuntimePlugin {
    const contributions = declaredKinds(p.manifest).flatMap((kind) =>
      ((p.manifest.contributes[kind] ?? []) as { id: string; main?: string }[]).filter((c) => c.main).map((c) => ({ kind, id: c.id, main: c.main! })),
    );
    const settings =
      opts.settings?.values(p.id, p.manifest.settings) ??
      Object.fromEntries((p.manifest.settings ?? []).filter((s) => s.default !== undefined).map((s) => [s.key, s.default]));
    return { id: p.id, version: p.version, locale, base: runners.base(p), contributions, settings };
  }

  async function startCode(p: CheckedPlugin): Promise<RunnerHandle> {
    const start = p.manifest.level === 'privileged' ? runners.inProcess : runners.isolated;
    const t0 = performance.now();
    const handle = await start(p, endpoint(p), timeout);
    try {
      await handle.channel.request('runtime', 'load', [runtimePlugin(p, opts.locale())]);
    } catch (err) {
      handle.stop();
      throw err;
    }
    log(p.id, 'info', `Démarré (${p.manifest.level}) en ${Math.round(performance.now() - t0)} ms.`);
    return handle;
  }

  // -------------------------------------------------------------------------------------------------------------
  // Activation

  async function activate(id: string): Promise<void> {
    const k = known.get(id);
    const p = k?.plugin;
    if (!p || k.refusal || active.has(id) || stopped || waitingFor(id)) return;
    const a: Active = { plugin: p, runner: null, busy: 0 };
    active.set(id, a);
    opts.setTexts(pluginTextKey(id), p.texts);
    opts.tagRegistry.declarePlugin(id, { ...declaredTagsAndInfos(p.manifest), textPrefix: pluginTextPrefix(id) });
    // Un plugin de code sans contribution de code (thème avec sa page, P4-27) ne démarre pas d'hôte isolé.
    if (hasCode(p)) {
      try {
        a.runner = await startCode(p);
      } catch (err) {
        if (active.get(id) !== a) return;
        a.runner = null;
        setFault(id, faultCode(err) === 'exception' ? 'load' : faultCode(err), String((err as Error)?.message ?? err));
        return;
      }
      if (active.get(id) !== a) {
        a.runner?.stop();
        return;
      }
      // Consoles des plugins déjà connues (P6-25a), avant tout appel à ses contributions.
      if (pluginSystems().length) a.runner?.channel.event('event', systemsEvent());
    }
    const entries = contributionEntries(p.manifest, p.dir, p.data, path.join);
    registry.set(id, entries);
    const tagEntries = entries.filter((e) => e.kind === 'taggers');
    for (const e of tagEntries) {
      const decl = e.declaration as {
        reads?: string[];
        needs?: string[];
        tags?: string[];
        infos?: Record<string, { type: 'text' | 'number' | 'boolean' | 'list' }>;
      };
      // Lire des fichiers (P6-02) : seulement un plugin inclus ou du dépôt officiel qui déclare `folders`.
      const trusted = ['bundled', 'official'].includes(trustOf(known.get(id) ?? { origin: 'installed', repository: null }));
      const reads = decl.reads?.length && grantedPermissions(p.manifest).folders && trusted ? decl.reads : null;
      // Attendre les infos des autres (P6-23, la position d'une photo par exemple) : même confiance que lire des fichiers.
      const needs = decl.needs?.length && trusted ? decl.needs : undefined;
      const timeout = needs ? TAGGER_NEEDS_TIMEOUT : reads ? TAGGER_READ_TIMEOUT : undefined;
      const batch = (elements: Readonly<Element>[]) =>
        call<unknown[]>(id, 'runtime', 'computeBatch', [`taggers/${e.id}`, elements], timeout ? { timeout } : {});
      taggers.add({
        pluginId: id,
        id: e.id,
        tags: decl.tags ?? [],
        infos: decl.infos ?? {},
        reads: !!reads,
        needs,
        computeBatch: reads ? (elements) => withLentFiles(id, readableFiles(elements, reads), () => batch(elements)) : batch,
      });
    }
    if (tagEntries.length) opts.onTaggersChange();
    if (a.runner) ensureWatchdog();
    log(id, 'info', `Activé : ${entries.map((e) => `${e.kind}/${e.id}`).join(', ') || 'aucune contribution'}.`);
    // Ceux qui attendaient ce plugin (voulus actifs) démarrent à leur tour.
    for (const d of dependents(id)) if (state.get(d).enabled && !active.has(d)) await activate(d);
  }

  function deactivate(id: string): void {
    const a = active.get(id);
    if (!a) return;
    active.delete(id);
    // Ceux qui en ont besoin s'arrêtent aussi ; ils restent voulus actifs et reviendront avec lui.
    for (const d of dependents(id)) deactivate(d);
    const hadTaggers = registry.ofPlugin(id).some((e) => e.kind === 'taggers');
    taggers.remove(id);
    registry.remove(id);
    a.runner?.stop();
    opts.tagRegistry.removePlugin(id);
    opts.setTexts(pluginTextKey(id), null);
    if (hadTaggers) opts.onTaggersChange();
    log(id, 'info', 'Désactivé.');
  }

  /** Redémarre un plugin sain dont l'hôte a planté à cause d'un autre. */
  async function restart(id: string): Promise<void> {
    deactivate(id);
    await activate(id);
  }

  // -------------------------------------------------------------------------------------------------------------
  // Chien de garde : un ping par plugin de code ; sans réponse dans le délai, il est désactivé (son Worker arrêté).

  function ensureWatchdog(): void {
    if (watchdogTimer || !watchdog.interval) return;
    const inFlight = new Set<string>();
    watchdogTimer = setInterval(() => {
      const running = [...active.entries()].filter(([, a]) => a.runner && a.plugin.manifest.level !== 'privileged');
      if (!running.length) {
        clearInterval(watchdogTimer!);
        watchdogTimer = null;
        return;
      }
      for (const [id, a] of running) {
        if (inFlight.has(id)) continue;
        inFlight.add(id);
        a.runner!.channel.request('runtime', 'ping', [], { timeout: watchdog.timeout })
          .catch((err) => {
            if (active.get(id) === a) setFault(id, faultCode(err) === 'timeout' ? 'timeout' : 'crashed', String((err as Error)?.message ?? err));
          })
          .finally(() => inFlight.delete(id));
      }
    }, watchdog.interval);
    watchdogTimer.unref?.();
  }

  // -------------------------------------------------------------------------------------------------------------

  function refusalMessage(id: string, r: Refusal): string {
    return translate(`plugins.refused.${r.code}`, { name: id, details: '', ...r.vars });
  }

  /** Plugin voulu actif qui attend une dépendance désactivée ou en panne. */
  function waitingMessage(k: Known): string | null {
    if (!k.plugin || active.has(k.id) || !state.get(k.id).enabled) return null;
    const d = waitingFor(k.id);
    return d ? translate('plugins.waiting', { name: nameOf(k.id), dependency: nameOf(d) }) : null;
  }

  /** Refus pour une dépendance (`plugins.refused.dependency`, `dependency-refused`, `cycle`). */
  function dependencyRefusal(problem: DependencyProblem): Refusal {
    if (problem.code === 'cycle') return { code: 'cycle', vars: { details: problem.cycle.map(nameOf).join(' → ') } };
    if (problem.code === 'refused') return { code: 'dependency-refused', vars: { dependency: nameOf(problem.dependency) } };
    if (problem.code === 'missing') return { code: 'dependency', vars: { dependency: nameOf(problem.dependency), range: problem.range } };
    return { code: 'dependency', vars: { dependency: nameOf(problem.dependency), range: problem.requirements.map((r) => r.range).join(', ') } };
  }

  /** Vérifie un plugin trouvé et le note ; un plugin inclus nouveau (ou d'une nouvelle version) est installé. */
  async function examine(c: ReturnType<typeof discoverPlugins>['candidates'][number]): Promise<Known> {
    const r = await checkPlugin(c, { appVersion: opts.appVersion, languages: opts.languages, consented: opts.consented });
    const k: Known = {
      id: c.id,
      origin: c.origin,
      repository: c.repository,
      version: c.version,
      plugin: r.ok ? r.plugin : null,
      refusal: r.ok ? null : r.refusal,
    };
    known.set(c.id, k);
    if (k.refusal) log(c.id, 'warn', `Refusé : ${refusalMessage(c.id, k.refusal)} ${JSON.stringify(k.refusal.vars)}`);
    else if (c.origin === 'bundled' && state.get(c.id).bundled !== k.plugin!.version) {
      state.installBundled(c.id, k.plugin!.version);
      log(c.id, 'info', `Installé (livré avec Mire) : version ${k.plugin!.version}.`);
    }
    return k;
  }

  function info(k: Known): PluginInfo {
    const s = state.get(k.id);
    const p = k.plugin;
    const status: PluginInfo['status'] = k.refusal ? 'refused' : active.has(k.id) ? 'active' : s.fault ? 'fault' : 'disabled';
    return {
      id: k.id,
      version: p?.version ?? k.version,
      origin: k.origin,
      repository: k.repository,
      trust: trustOf(k),
      level: p?.manifest.level ?? null,
      permissions: structuredClone({ ...(p?.manifest.permissions ?? {}) }),
      dependencies: { ...(p?.manifest.dependencies ?? {}) },
      name: nameOf(k.id),
      enabled: s.enabled,
      status,
      message: k.refusal ? refusalMessage(k.id, k.refusal) : (s.fault?.message ?? waitingMessage(k)),
      contributions: p
        ? declaredKinds(p.manifest).flatMap((kind) => ((p.manifest.contributes[kind] ?? []) as { id: string }[]).map((c) => ({ kind, id: c.id })))
        : [],
      restartRequired: restartPending.has(k.id),
      ...(p && wantsPlayback(p) ? { playback: playbackConsent(k.id) } : {}),
    };
  }

  function playbackConsent(id: string): PlaybackConsent {
    const answer = state.playback(id);
    return answer === null ? 'ask' : answer ? 'allowed' : 'refused';
  }

  return {
    /** Découvre, vérifie et active les plugins voulus actifs. Les plugins refusés sont notés dans leur journal. */
    async start(): Promise<void> {
      state.load();
      const found = discoverPlugins(opts.roots);
      for (const s of found.skipped) console.error(`Plugins : ${s.where} écarté (${s.refusal.code}).`);
      for (const c of found.candidates) await examine(c);
      // Dépendances (D-19) : refus de ce qui manque, ne convient pas ou tourne en rond ; activation dans l'ordre.
      const present = [...known.values()].flatMap((k) => (k.plugin ? [nodeOf(k.plugin)] : []));
      const refused = new Set([...known.values()].filter((k) => k.refusal).map((k) => k.id));
      const { order, problems } = checkPresent(present, refused);
      for (const [id, problem] of problems) {
        const k = known.get(id)!;
        k.refusal = dependencyRefusal(problem);
        log(id, 'warn', `Refusé : ${refusalMessage(id, k.refusal)} ${JSON.stringify(k.refusal.vars)}`);
      }
      for (const id of order) if (state.get(id).enabled) await activate(id);
      started = true;
    },

    /** Tous les plugins trouvés, avec leur état (pour le futur Centre). */
    list: (): PluginInfo[] => [...known.values()].map(info),

    /** Active ou désactive un plugin ; à chaud, sauf les natures branchées au démarrage (redémarrage demandé). */
    async setEnabled(id: unknown, enabled: unknown): Promise<PluginInfo | null> {
      const k = typeof id === 'string' ? known.get(id) : undefined;
      if (!k || typeof enabled !== 'boolean' || k.refusal) return k ? info(k) : null;
      state.setEnabled(k.id, enabled);
      const needsRestart = !!k.plugin && declaredKinds(k.plugin.manifest).some((kind) => RESTART_KINDS.includes(kind));
      if (needsRestart) restartPending.add(k.id);
      if (enabled) await activate(k.id);
      else deactivate(k.id);
      return info(k);
    },

    /**
     * Désinstalle un plugin installé (`userData/plugins/<id>/`), sans écran (le Centre viendra avec P4-18). Refusé si un
     * autre plugin présent en a besoin (en disant lequel), ou si le plugin est livré avec Mire (il se désactive). Ses
     * données (`userData/plugin-data/<id>/`) sont gardées si `keepData`. Un plugin inclus que la version installée
     * remplaçait (mise à jour par le dépôt, P3-07) reprend sa place, actif ou non comme avant.
     */
    async uninstall(id: string, { keepData }: { keepData: boolean }): Promise<UninstallResult | null> {
      const k = known.get(id);
      if (!k) return null;
      const by = dependents(id);
      if (by.length)
        return { ok: false, code: 'needed', by, message: translate('plugins.uninstall.needed', { name: nameOf(id), by: by.map(nameOf).join(', ') }) };
      if (k.origin === 'bundled') return { ok: false, code: 'bundled', message: translate('plugins.uninstall.bundled', { name: nameOf(id) }) };
      deactivate(id);
      known.delete(id);
      restartPending.delete(id);
      await fsp.rm(path.join(opts.roots.installed, id), { recursive: true, force: true });
      if (!keepData) await opts.dropData?.(id);
      log(id, 'info', `Désinstallé${keepData ? ' (données gardées)' : ''}.`);
      // Le dossier installé n'est plus là : ce qui reste sous cet identifiant est la version incluse, s'il y en a une.
      const bundled = discoverPlugins(opts.roots).candidates.find((c) => c.id === id);
      if (!bundled) {
        state.forget(id);
        opts.settings?.forgetUrls(id);
        return { ok: true, keptData: keepData, restored: null };
      }
      // Les accords (lecture, P7-07 ; hôtes des copies, P7-08b) étaient donnés à la version retirée.
      state.setPlayback(id, null);
      state.setDownloadHosts(id, []);
      // La version incluse garde l'état voulu (actif ou non) ; l'erreur éventuelle de la version retirée est oubliée.
      state.setEnabled(id, state.get(id).enabled);
      const back = await examine(bundled);
      const problem = back.plugin && checkPresent([...known.values()].flatMap((x) => (x.plugin && !x.refusal ? [nodeOf(x.plugin)] : []))).problems.get(id);
      if (problem) back.refusal = dependencyRefusal(problem);
      if (!back.refusal && state.get(id).enabled) await activate(id);
      return { ok: true, keptData: keepData, restored: info(back) };
    },

    /**
     * Reprend les plugins `ids` après une installation ou une mise à jour (P3-07) : ils sont arrêtés, retrouvés sur le
     * disque, vérifiés (dépendances comprises) puis activés s'ils sont voulus actifs. Rend leur état ; un plugin refusé
     * l'est avec sa raison (le client des dépôts revient alors à la version précédente).
     */
    async reload(ids: readonly string[]): Promise<PluginInfo[]> {
      const wasActive = new Set(ids.filter((id) => active.has(id)));
      for (const id of ids) deactivate(id);
      for (const id of ids) known.delete(id);
      const found = discoverPlugins(opts.roots).candidates.filter((c) => ids.includes(c.id));
      for (const c of found) await examine(c);
      const present = [...known.values()].flatMap((k) => (k.plugin && !k.refusal ? [nodeOf(k.plugin)] : []));
      const { order, problems } = checkPresent(present);
      for (const id of ids) {
        const k = known.get(id);
        const problem = problems.get(id);
        if (k && problem && !k.refusal) {
          k.refusal = dependencyRefusal(problem);
          log(id, 'warn', `Refusé : ${refusalMessage(id, k.refusal)} ${JSON.stringify(k.refusal.vars)}`);
        }
        const p = k?.plugin;
        if (wasActive.has(id) && p && declaredKinds(p.manifest).some((kind) => RESTART_KINDS.includes(kind))) restartPending.add(id);
      }
      for (const id of order) if (state.get(id).enabled && !known.get(id)?.refusal) await activate(id);
      return ids.flatMap((id) => {
        const k = known.get(id);
        return k ? [info(k)] : [];
      });
    },

    /** Contributions actives d'une nature (registre). */
    contributions: (kind: ContributionKind): ContributionEntry[] => registry.list(kind),
    onContributionsChange: registry.onChange,

    /**
     * Appelle une méthode d'une contribution de code active (« même API par messages ») : sources, infos en ligne,
     * recherche… Une erreur du plugin le désactive (sauf l'exception attendue d'un appel `keepOnPluginError`).
     */
    call(pluginId: string, kind: ContributionKind, contributionId: string, method: string, args: unknown[] = [], options: CallOptions = {}): Promise<unknown> {
      return call(pluginId, `${kind}/${contributionId}`, method, args, options);
    },

    /**
     * `webExtensions` ou `downloaders` des plugins actifs (vues web, téléchargements). Code sensible : seulement un
     * plugin `privileged`, qui tourne dans ce processus, livré avec Mire ou venu du dépôt officiel (P5-17 ; jamais d'un
     * dépôt tiers ni installé à la main) ; une extension des vues web demande en plus la permission `webViews`.
     */
    local(kind: 'webExtensions' | 'downloaders'): LocalContribution[] {
      return [...active.values()].flatMap(({ plugin: p, runner }) => {
        const k = known.get(p.id);
        if (p.manifest.level !== 'privileged' || !k || !['bundled', 'official'].includes(trustOf(k)) || !runner?.local) return [];
        if (kind === 'webExtensions' && !grantedPermissions(p.manifest).webViews) return [];
        return (p.manifest.contributes[kind] ?? []).flatMap((c) => {
          const instance = runner.local!.get(`${kind}/${c.id}`);
          return instance ? [{ pluginId: p.id, id: c.id, instance, entry: structuredClone({ ...c }) }] : [];
        });
      });
    },

    /**
     * Ce qu'un plugin actif peut recevoir des emplacements de la bibliothèque (P5-11a) : seulement s'il est inclus ou
     * du dépôt officiel, et un dossier seulement s'il déclare `folders` ; ce qu'il peut rendre : un programme
     * seulement s'il déclare `launch` (P5-14a). Chaque permission compte si son niveau la permet.
     */
    sourceRights(id: string): { trusted: boolean; folders: boolean; launch: boolean } {
      const a = active.get(id);
      const k = known.get(id);
      if (!a || !k) return { trusted: false, folders: false, launch: false };
      const granted = grantedPermissions(a.plugin.manifest);
      return { trusted: ['bundled', 'official'].includes(trustOf(k)), folders: granted.folders, launch: granted.launch };
    },

    /** Niveau d'un plugin actif (`null` sinon) : les ponts appliquent ses règles aux résultats qu'il rend. */
    levelOf: (id: string) => active.get(id)?.plugin.manifest.level ?? null,

    /** Permissions effectives d'un plugin actif (`null` sinon) : une requête du cœur en son nom s'y limite (P7-08). */
    permissionsOf(id: string): Granted | null {
      const a = active.get(id);
      return a ? grantedPermissions(a.plugin.manifest) : null;
    },

    /**
     * Hôtes acceptés par l'utilisateur pour copier les éléments de ce plugin (P7-08b) ; `null` s'il ne déclare pas
     * `downloadHosts`, ou s'il n'est pas actif : aucun accord ne lui est alors possible, ni ancien ni nouveau.
     */
    downloadHosts(id: string): string[] | null {
      const a = active.get(id);
      return a && grantedPermissions(a.plugin.manifest).downloadHosts ? state.downloadHosts(id) : null;
    },
    /** Note l'accord de l'utilisateur pour cet hôte ; faux si ce plugin ne peut pas en avoir. */
    allowDownloadHost(id: string, host: string): boolean {
      const hosts = this.downloadHosts(id);
      if (!hosts || !isConsentHost(host)) return false;
      state.setDownloadHosts(id, [...hosts.filter((h) => h !== host), host]);
      log(id, 'info', `Téléchargement : ${host} accepté par l’utilisateur.`);
      return true;
    },
    /** Retire l'accord de cet hôte, même si le plugin est désactivé ou ne le demande plus ; faux s'il n'y en avait pas. */
    forgetDownloadHost(id: unknown, host: unknown): boolean {
      if (typeof id !== 'string' || !known.has(id) || !state.downloadHosts(id).includes(host as string)) return false;
      state.setDownloadHosts(
        id,
        state.downloadHosts(id).filter((h) => h !== host),
      );
      log(id, 'info', `Téléchargement : accord retiré pour ${String(host)}.`);
      return true;
    },

    /** Tags automatiques des plugins actifs, pour le moteur de tags. */
    taggerContributors: (): Contributor[] => taggers.contributors(),

    /**
     * Fichiers prêtés à un plugin le temps d'un lot de ses tags automatiques qui lisent des fichiers (P6-02) : la
     * politique d'accès de son contexte les ajoute à ses dossiers accordés.
     */
    lentFiles: (id: string): string[] => [...new Set((lent.get(id) ?? []).flat())],

    /**
     * Adresses que l'utilisateur a saisies dans les réglages `url` d'un plugin présent (P6-24b), accordées à son
     * contexte `http` tant qu'elles y restent.
     */
    settingUrls(id: string): string[] {
      const p = known.get(id)?.plugin;
      return p ? (opts.settings?.urls(id, p.manifest.settings) ?? []) : [];
    },

    /** Événement de Mire transmis aux plugins actifs (`ctx.events.on`) ; une donnée personnelle, à ceux qui y ont droit (`mayReceive`). */
    emit(name: string, payload?: unknown): void {
      for (const a of active.values()) if (mayReceive(name, a.plugin)) a.runner?.channel.event('event', { name, payload });
    },

    /** Au moins un plugin actif reçoit-il cet événement ? */
    listens: (name: string): boolean => [...active.values()].some((a) => !!a.runner && mayReceive(name, a.plugin)),

    /** Réponse de l'utilisateur pour la fin des lectures (P7-07) ; `null` : plugin inconnu, ou qui ne la demande pas. */
    setPlayback(id: unknown, allowed: unknown): PluginInfo | null {
      const k = typeof id === 'string' ? known.get(id) : undefined;
      if (!k?.plugin || typeof allowed !== 'boolean' || !wantsPlayback(k.plugin)) return null;
      state.setPlayback(k.id, allowed);
      log(k.id, 'info', `Fin des lectures : accord ${allowed ? 'donné' : 'refusé'} par l’utilisateur.`);
      return info(k);
    },

    /**
     * Change un réglage déclaré d'un plugin (`null` : valeur par défaut) ; le plugin actif le voit aussitôt
     * (`ctx.settings.get`, `onChange`). Pour les réglages des plugins (P4-20). Une erreur ne cite jamais la valeur.
     */
    setSetting,

    /**
     * Plugins qui déclarent des réglages, qui demandent la fin des lectures (P7-07, `playback`), ou pour lesquels des
     * hôtes ont été acceptés (P7-08b, `downloadHosts`), pour l'écran Réglages (P4-20) : leurs déclarations, et leurs valeurs sans celles des secrets (`view` de `settings.ts`). Les textes sont dans les catalogues (`pluginTexts.<id>.settings.…`).
     */
    settingsList(): PluginSettingsInfo[] {
      return [...known.values()].flatMap((k) => {
        const declared = k.plugin?.manifest.settings ?? [];
        const playback = !!k.plugin && wantsPlayback(k.plugin);
        const downloadHosts = state.downloadHosts(k.id);
        if (!declared.length && !playback && !downloadHosts.length) return [];
        const { values, secrets } = opts.settings?.view(k.id, declared) ?? { values: {}, secrets: [] };
        return [
          {
            id: k.id,
            name: nameOf(k.id),
            settings: structuredClone(declared),
            values,
            secrets,
            ...(playback ? { playback: state.playback(k.id) === true } : {}),
            ...(downloadHosts.length ? { downloadHosts } : {}),
          },
        ];
      });
    },

    /**
     * Fournisseurs d'infos des plugins actifs (contributions `metadata`), pour l'ordre des fournisseurs (P4-20) :
     * identifiant `<plugin>/<contribution>` en minuscules, comme la source de leurs fiches.
     */
    metadataProviders(): PluginMetadataProvider[] {
      // Programme de la télévision (nature `tv`, P6-24a) : pas de fiches, hors de l'ordre des fournisseurs.
      const tvGuide = (e: { declaration: { kinds?: unknown } }) => Array.isArray(e.declaration.kinds) && e.declaration.kinds.includes('tv');
      return registry
        .list('metadata')
        .filter((e) => !tvGuide(e))
        .map((e) => ({
          id: `${e.pluginId}/${e.id}`.toLowerCase(),
          plugin: e.pluginId,
          name: nameOf(e.pluginId),
          kinds: Array.isArray(e.declaration.kinds) ? e.declaration.kinds.filter((k): k is string => typeof k === 'string') : [],
        }));
    },

    /** Hôtes Internet déclarés par un plugin actif (`permissions.hosts`) : les ponts n'en copient des images que d'eux. */
    hosts: (id: string): string[] => {
      const m = active.get(id)?.plugin.manifest;
      return m ? [...grantedPermissions(m).hosts] : [];
    },

    /** Thèmes avec leur propre code des plugins actifs (P4-27), servis par `mire-theme://`. */
    codeThemes: (): CodeTheme[] => {
      pluginThemes();
      return code;
    },

    /** Langues des packs actifs (contributions `languages`, P5-08), vérifiées ; celles du cœur restent les siennes. */
    languagePacks: (): PluginLanguage[] => readPluginLanguages(registry.list('languages')),
    /** Profils de manettes des plugins actifs (contributions `gamepads`, P5-04), vérifiés, dans l'ordre d'essai. */
    gamepadProfiles: (): GamepadProfile[] => readGamepadProfiles(registry.list('gamepads')),
    /** Sites de jeux proposés pour un système par les packs `romSites` des plugins actifs (P5-07), vérifiés. */
    romSitesFor: (system: string) => romSitesFor(registry.list('packs'), system),
    /** Jeux libres des packs `freeGames` des plugins actifs (P5-07), vérifiés. */
    freeGames: () => freeGamesOf(registry.list('packs')),
    /**
     * Services de télévision des packs `tvService` des plugins actifs inclus ou du dépôt officiel (packs de box, P5-06),
     * vérifiés : leur adresse, réseau de la box compris, est accordée au plugin qui la lit.
     */
    tvServices: (): TvPackService[] => tvServicesOf(trustedOf('packs')),
    /**
     * Services de streaming des plugins actifs (contributions `webApps`, P5-05), vérifiés. Leurs permissions (souris,
     * clavier, micro, P7-11) ne sont lues que pour un plugin inclus ou du dépôt officiel.
     */
    webApps: (): WebApp[] => readWebApps(registry.list('webApps'), fromMire),
    /** Pages prêtes à l'emploi des plugins actifs (contributions `pages`, P5-03), vérifiées. */
    pageDefinitions: (): PageDefinition[] => readPluginPages(registry.list('pages')),

    /**
     * Lecteurs externes des plugins actifs (contributions `apps` de genre `player`, P5-20), vérifiés, dans l'ordre de
     * préférence. Ils font lancer un programme : seuls ceux des plugins inclus ou du dépôt officiel signé comptent.
     */
    externalPlayers: (): ExternalPlayerSpec[] => readExternalPlayers(trustedApps()),

    /**
     * Émulateurs des plugins actifs (contributions `apps` de genre `emulator`, P5-19), vérifiés, après ceux déjà
     * connus (`before`, aucun dans Mire). Ils font télécharger et lancer un programme : seuls ceux des plugins inclus ou du dépôt
     * officiel signé comptent.
     */
    emulators: (before: readonly StoreEmulator[] = []): StoreEmulator[] => readPluginEmulators(trustedApps(), before),

    /**
     * Habillage des plugins actifs, vérifié : palettes (contributions `palettes`, P5-02) et thèmes (`themes`, P5-10).
     * `ready` : les plugins ont démarré ; avant, une palette ou un thème absent n'est pas encore « manquant ».
     */
    palettes: (): PluginPalettes => ({ ready: started, palettes: readPluginPalettes(registry.list('palettes')), themes: pluginThemes() }),

    /** Dossiers accordés à un plugin (`ctx.files`). */
    folders: (id: string): string[] => state.folders(id),
    /** Accorde un dossier à un plugin, comme s'il l'avait demandé (`ctx.files.requestFolder`) et que l'utilisateur l'avait choisi. */
    grantFolder: (id: string, dir: string): void => state.addFolder(id, path.resolve(dir)),
    revokeFolder: (id: string, dir: string): void => state.removeFolder(id, dir),

    /** Fermeture de Mire : tout s'arrête, l'état et le stockage des plugins sont écrits. */
    async stop(): Promise<void> {
      stopped = true;
      if (watchdogTimer) clearInterval(watchdogTimer);
      for (const a of active.values()) a.runner?.stop();
      active.clear();
      runners.shutdown();
      await Promise.all([state.flush(), opts.flush?.()]);
    },
  };
}

export type PluginService = ReturnType<typeof createPluginService>;
