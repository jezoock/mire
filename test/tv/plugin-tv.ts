// Banc de test de la télévision (P5-06) branchée au cœur comme dans Mire : une source de plugin (factice, ou le code des
// plugins `mire.tv.m3u` et `mire.tv.web` copiés dans `test/fixtures/plugins/`), le contexte réel des plugins (adresse accordée tirée de
// la configuration, dossiers accordés), le pont des sources, l'emplacement du service choisi (`tvLocations`) et le
// service de télévision du cœur. Seul l'hôte isolé est remplacé : les appels passent par une copie structurée.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ContributionKind, PluginLevel } from '@mire/plugin-sdk';
import type { Config } from '@mire/shared';
import type { Catalog } from '../../src/main/catalog/index.ts';
import { createContextHandler, type ContextDeps } from '../../src/main/plugins/context.ts';
import { createPluginBridges, type BridgeService } from '../../src/main/plugins/bridges.ts';
import { createPluginStorage } from '../../src/main/plugins/plugin-storage.ts';
import type { ContributionEntry } from '../../src/main/plugins/registry.ts';
import { createTv, tvLocations } from '../../src/main/tv/index.ts';

const PLUGINS = path.join(import.meta.dirname, '..', 'fixtures', 'plugins');

// Source telle qu'un plugin la rend (méthodes et champs).
type Source = Record<string, any>;
type Ctx = Record<string, unknown>;

/** Code d'un plugin de télévision (copie de `test/fixtures/plugins/`) : `mire.tv.m3u` par défaut, ou `mire.tv.web`. */
export async function realTvSource(id = 'mire.tv.m3u'): Promise<(ctx: Ctx) => Source> {
  const dir = path.join(PLUGINS, id);
  const manifest = JSON.parse(readFileSync(path.join(dir, 'mire-plugin.json'), 'utf8'));
  const file = pathToFileURL(path.join(dir, manifest.contributes.sources[0].main)).href;
  return ((await import(file)) as { default: (ctx: Ctx) => Source }).default;
}

export async function wireTv({
  config,
  catalog,
  createSource,
  pluginId = 'mire.tv.m3u',
  level = 'code',
  fetch,
  log = () => {},
}: {
  config: { get(): Config; update?(fn: (c: Config) => Config): unknown; onChange?(listener: () => void): unknown };
  catalog: Catalog;
  createSource?: (ctx: Ctx) => Source;
  pluginId?: string;
  level?: PluginLevel;
  fetch?: ContextDeps['fetch'];
  log?: (m: string) => void;
}) {
  const manifest = {
    id: pluginId,
    version: '1.0.0',
    level,
    permissions: { folders: true },
    contributes: { sources: [{ id: 'tv-m3u', main: 'src/source.mjs' }] },
  };
  let bridges: ReturnType<typeof createPluginBridges> | undefined;
  const forPlugin = createContextHandler({
    pickFolder: async () => null,
    folders: { list: (id) => bridges?.assignedFolders(id) ?? [], add: () => {} },
    origins: { list: (id) => bridges?.assignedUrls(id) ?? [] },
    storage: () => createPluginStorage(path.join(PLUGINS, '.aucun'), 0),
    fetch,
  });
  const port = forPlugin({ id: pluginId, manifest: manifest as never });
  const call = (method: string, args: unknown[]) => port.handle(method, args, new AbortController().signal);
  const ctx = {
    id: pluginId,
    version: '1.0.0',
    locale: 'fr',
    files: { readText: (p: string, o: unknown) => call('files.readText', [p, o]) },
    http: { getText: (url: string, o: unknown) => call('http.getText', [url, o]) },
    log: { info() {}, warn() {}, error() {} },
    events: { on: () => () => {} },
  };
  let enabled = !!createSource;
  const source = createSource?.(ctx);
  const entry: ContributionEntry = { pluginId, kind: 'sources', id: 'tv-m3u', declaration: manifest.contributes.sources[0] };
  const listeners = new Set<(kinds: ContributionKind[]) => void>();
  const service: BridgeService = {
    contributions: (kind) => (enabled && kind === 'sources' ? [entry] : []),
    onContributionsChange: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    call: async (_id, _kind, _c, method, args = []) => structuredClone(await source![method](...structuredClone(args))),
    levelOf: () => (enabled ? level : null),
    folders: () => [],
    hosts: () => [],
    sourceRights: () => ({ trusted: true, folders: true, launch: false }),
  } as BridgeService;
  bridges = createPluginBridges({ service, catalog, log });
  const b = bridges;
  const syncLocations = () => b.setLocations(tvLocations(config.get().tv));
  await syncLocations();
  config.onChange?.(() => void syncLocations());
  const tv = createTv({
    config: config as never,
    catalog,
    readers: { ready: () => b.idle(), claimed: (k) => b.claimed(k), rescan: (k) => b.rescanLocations(k), failure: (k) => b.failure(k) },
  });
  return {
    bridges: b,
    tv,
    syncLocations,
    async setEnabled(value: boolean) {
      enabled = value && !!source;
      for (const l of listeners) l(['sources']);
      await b.idle();
    },
  };
}
