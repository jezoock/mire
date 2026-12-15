/**
 * Runtime d'un plugin de code : un par plugin, dans son Worker de l'hôte isolé (niveau `code`) ou dans le processus
 * principal (niveau `privileged`, D-07). Il répond par son port aux requêtes du processus principal, charge les
 * contributions du plugin (export par défaut du `main` : une `ContributionFactory` qui reçoit le contexte) et relaie
 * les appels du contexte au processus principal. Repris de `spikes/hote-isole/runtime.mjs` (ADR 0002).
 *
 * Cibles reçues : `runtime` (`ping`, `load`, `computeBatch`) et `<nature>/<idContribution>` pour une méthode d'une
 * contribution. Dans l'autre sens : `ctx` (appels du contexte : `http.*`, `files.*`, `storage.*`). Événements reçus :
 * `event` (événements de Mire), `settings` (réglage changé). Intégré au runtime de l'hôte (navigateur) : rien de
 * Node ni d'Electron.
 */
import { callableMethod, ChannelError, CHANNEL_ERRORS, createChannel, type Channel, type PortLike } from './channel.ts';

/** Ce que le processus principal envoie pour charger un plugin (`runtime.load`). */
export interface RuntimePlugin {
  id: string;
  version: string;
  locale: string;
  /** Adresse du dossier du plugin, terminée par `/` (`mire-plugin://<id>/`, ou `file:///…/` en processus principal). */
  base: string;
  contributions: { kind: string; id: string; main: string }[];
  /** Réglages du plugin : valeurs changées, sinon celles par défaut du manifeste (secrets compris, en clair). */
  settings: Record<string, unknown>;
}

/** Charge un module d'après son adresse : `import()` dans le Worker, `import()` de Node en processus principal. */
export type ModuleLoader = (url: string) => Promise<{ default?: unknown }>;

/**
 * Contexte du plugin. `log` et `events` restent ici ; `settings.get` lit les valeurs reçues au chargement, tenues à
 * jour par l'événement `settings` (`settings.set` est relayé au processus principal, qui renvoie cet événement) ; `http`, `files` et `storage` sont relayés au processus principal (cible `ctx`),
 * où s'appliquent les permissions (P3-04). Le relais ne porte que la méthode et ses arguments : le processus principal
 * sait de quel plugin il s'agit par le port.
 */
function createContext(
  channel: Channel,
  plugin: RuntimePlugin,
  listeners: Map<string, Set<(p: unknown) => void>>,
  settingListeners: Set<(key: string) => void>,
) {
  const relay =
    (method: string) =>
    (...args: unknown[]) =>
      channel.request('ctx', method, args, { timeout: 0 });
  const log =
    (level: 'info' | 'warn' | 'error') =>
    (message: unknown, ...details: unknown[]) => {
      let safe: unknown[] = [];
      try {
        safe = details.map((d) => (d instanceof Error ? d.message : typeof d === 'object' ? JSON.parse(JSON.stringify(d)) : d));
      } catch {
        safe = ['(unreadable details)'];
      }
      channel.event('log', { level, message: String(message), details: safe });
    };
  return Object.freeze({
    id: plugin.id,
    version: plugin.version,
    locale: plugin.locale,
    http: Object.freeze({ request: relay('http.request'), getJson: relay('http.getJson'), getText: relay('http.getText') }),
    files: Object.freeze({
      requestFolder: relay('files.requestFolder'),
      readText: relay('files.readText'),
      readBytes: relay('files.readBytes'),
      exists: relay('files.exists'),
      stat: relay('files.stat'),
      walk: relay('files.walk'),
    }),
    storage: Object.freeze({ get: relay('storage.get'), set: relay('storage.set'), delete: relay('storage.delete'), keys: relay('storage.keys') }),
    settings: Object.freeze({
      get: (key: string) => (Object.hasOwn(plugin.settings, key) ? structuredClone(plugin.settings[key]) : undefined),
      // Vérifié par le processus principal (réglage déclaré, valeur du type déclaré) ; la valeur revient par `settings`.
      set: async (key: string, value: unknown) => {
        await channel.request('ctx', 'settings.set', [key, value === undefined ? null : value], { timeout: 0 });
      },
      onChange(listener: (key: string) => void) {
        if (typeof listener !== 'function') return () => {};
        settingListeners.add(listener);
        return () => settingListeners.delete(listener);
      },
    }),
    log: Object.freeze({ info: log('info'), warn: log('warn'), error: log('error') }),
    events: Object.freeze({
      on(event: string, listener: (payload: unknown) => void) {
        if (typeof listener !== 'function') return () => {};
        const set = listeners.get(event) ?? new Set();
        listeners.set(event, set);
        set.add(listener);
        return () => set.delete(listener);
      },
    }),
  });
}

/**
 * Démarre le runtime d'un plugin sur `port`. `local` (processus principal seulement) reçoit les contributions dont
 * l'interface ne passe pas par des messages (`webExtensions`, `downloaders` : session des vues web, appels synchrones
 * à chaque requête), par `<nature>/<id>`.
 */
export function startRuntime(port: PortLike, load: ModuleLoader, local?: Map<string, object>): Channel {
  const contributions = new Map<string, Record<string, unknown>>();
  const listeners = new Map<string, Set<(p: unknown) => void>>();
  const settingListeners = new Set<(key: string) => void>();
  let plugin: RuntimePlugin | null = null;
  let context: ReturnType<typeof createContext> | null = null;

  async function loadPlugin(p: RuntimePlugin): Promise<string[]> {
    if (plugin) throw new ChannelError(CHANNEL_ERRORS.plugin, 'Plugin already loaded.');
    plugin = { ...p, settings: { ...p.settings } };
    context = createContext(channel, plugin, listeners, settingListeners);
    const loaded: string[] = [];
    for (const c of p.contributions) {
      const module = await load(new URL(c.main, p.base).href);
      if (typeof module.default !== 'function') throw new ChannelError(CHANNEL_ERRORS.plugin, `${c.main}: no default export function.`);
      const instance = (await (module.default as (ctx: unknown) => unknown)(context)) as Record<string, unknown> | null;
      if (!instance || typeof instance !== 'object' || instance.id !== c.id)
        throw new ChannelError(CHANNEL_ERRORS.plugin, `${c.main}: the returned contribution must have the id "${c.id}".`);
      contributions.set(`${c.kind}/${c.id}`, instance);
      if (local && LOCAL_KINDS.includes(c.kind)) local.set(`${c.kind}/${c.id}`, instance);
      loaded.push(`${c.kind}/${c.id}`);
    }
    return loaded;
  }

  /**
   * Lot d'éléments pour un tag automatique : une requête pour tout le lot, annulable entre deux éléments. Un tag
   * automatique qui lit les fichiers (P6-01) rend des promesses : elles sont attendues, `BATCH_CONCURRENCY` à la fois
   * (autant que les requêtes du contexte en cours).
   */
  function computeBatch(target: string, elements: unknown[], signal: AbortSignal): unknown[] | Promise<unknown[]> {
    const instance = contributions.get(target);
    const compute = instance && callableMethod(instance, 'compute');
    if (!compute) throw new ChannelError(CHANNEL_ERRORS.notFound, `${target}.compute`);
    const cancelled = () => new ChannelError(CHANNEL_ERRORS.cancelled, 'Batch cancelled.');
    const out = new Array(elements.length);
    for (let i = 0; i < elements.length; i++) {
      if (signal.aborted) throw cancelled();
      const r = compute.call(instance, elements[i]) as unknown;
      if (isThenable(r)) return settle(i, r);
      out[i] = r ?? null;
    }
    return out;

    /** À partir du premier calcul asynchrone : `BATCH_CONCURRENCY` calculs en cours au plus, chacun prend le suivant. */
    async function settle(first: number, started: unknown): Promise<unknown[]> {
      let next = first + 1;
      const run = async (index: number, pending: unknown): Promise<void> => {
        for (let i = index, r = pending; ;) {
          out[i] = ((await r) as unknown) ?? null;
          if (signal.aborted) throw cancelled();
          if (next >= elements.length) return;
          i = next++;
          r = compute!.call(instance, elements[i]) as unknown;
        }
      };
      const workers = [run(first, started)];
      while (workers.length < BATCH_CONCURRENCY && next < elements.length) {
        const i = next++;
        workers.push(run(i, compute!.call(instance, elements[i])));
      }
      await Promise.all(workers);
      return out;
    }
  }

  function handle(target: string, method: string, args: unknown[], signal: AbortSignal): unknown {
    if (target === 'runtime') {
      if (method === 'ping') return 'pong';
      if (method === 'load') return loadPlugin(args[0] as RuntimePlugin);
      if (method === 'computeBatch') return computeBatch(String(args[0]), Array.isArray(args[1]) ? args[1] : [], signal);
      throw new ChannelError(CHANNEL_ERRORS.notFound, `runtime.${method}`);
    }
    const instance = contributions.get(target);
    const f = instance && callableMethod(instance, method);
    if (!f) throw new ChannelError(CHANNEL_ERRORS.notFound, `${target}.${method}`);
    // Les interfaces qui reçoivent un contexte le reçoivent de l'hôte, jamais du cœur (ADR 0002, précision 2).
    if (!needsContext(target, method)) return f.apply(instance, args);
    const withContext = args.slice(0, contextIndex(target, method));
    withContext.length = contextIndex(target, method);
    return f.apply(instance, [...withContext, context]);
  }

  /** Réglage changé (processus principal) : nouvelle valeur, ou `undefined` pour celle par défaut sans valeur. */
  function onSetting(data: { key?: unknown; value?: unknown }): void {
    if (!plugin || typeof data.key !== 'string') return;
    if (data.value === undefined) delete plugin.settings[data.key];
    else plugin.settings[data.key] = data.value;
    for (const listener of settingListeners) {
      try {
        listener(data.key);
      } catch (err) {
        channel.event('log', { level: 'error', message: `settings.onChange : ${(err as Error)?.message ?? err}`, details: [] });
      }
    }
  }

  function onEvent(name: string, data: unknown): void {
    if (!data || typeof data !== 'object') return;
    if (name === 'settings') return onSetting(data as { key?: unknown; value?: unknown });
    if (name !== 'event') return;
    const { name: event, payload } = data as { name?: unknown; payload?: unknown };
    for (const listener of listeners.get(String(event)) ?? []) {
      try {
        listener(payload);
      } catch (err) {
        channel.event('log', { level: 'error', message: `events.on(${String(event)}) : ${(err as Error)?.message ?? err}`, details: [] });
      }
    }
  }

  const channel = createChannel(port, { handle, onEvent, timeout: 0 });
  channel.event('ready');
  return channel;
}

/** Natures branchées par référence directe, dans le processus principal (code sensible des plugins inclus). */
export const LOCAL_KINDS: readonly string[] = ['webExtensions', 'downloaders'];

// Position du contexte dans les méthodes des interfaces du SDK qui en reçoivent un.
/** Calculs d'un lot attendus en même temps (P6-01) : autant que les requêtes du contexte en cours d'un plugin. */
const BATCH_CONCURRENCY = 8;
const isThenable = (v: unknown): v is PromiseLike<unknown> =>
  !!v && (typeof v === 'object' || typeof v === 'function') && typeof (v as { then?: unknown }).then === 'function';

const CONTEXT_ARG: Readonly<Record<string, number>> = {
  'metadata.requires': 0,
  'metadata.collect': 1,
  'metadata.scrape': 2,
  'metadata.candidates': 1,
  'metadata.byId': 2,
  'search.search': 1,
};
const contextKey = (target: string, method: string) => `${target.split('/')[0]}.${method}`;
const needsContext = (target: string, method: string) => Object.hasOwn(CONTEXT_ARG, contextKey(target, method));
const contextIndex = (target: string, method: string) => CONTEXT_ARG[contextKey(target, method)];
