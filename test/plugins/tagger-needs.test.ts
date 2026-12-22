// Tags automatiques qui attendent des infos (P6-23) : le service des plugins ne les donne qu'à un plugin inclus ou du
// dépôt officiel. Le plugin factice rend le lieu d'après la position, comme le ferait un plugin de lieux des photos.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MessageChannel } from 'node:worker_threads';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Element } from '@mire/shared';
import { fileBase, startInProcess } from '../../src/main/plugins/in-process.ts';
import { createJournal } from '../../src/main/plugins/journal.ts';
import { createPluginService } from '../../src/main/plugins/service.ts';
import { createPluginState } from '../../src/main/plugins/state.ts';
import { createRegistry } from '../../src/main/catalog/tags/registry.ts';

const root = mkdtempSync(path.join(os.tmpdir(), 'mire-tagger-needs-'));
after(() => rmSync(root, { recursive: true, force: true }));

function write(dir: string, id: string): void {
  mkdirSync(path.join(dir, 'i18n'), { recursive: true });
  const manifest = {
    id,
    version: '1.0.0',
    engines: { mire: '^1.0.0' },
    level: 'code',
    contributes: { taggers: [{ id: 'lieux', main: 'tagger.mjs', needs: ['latitude', 'longitude'], infos: { city: { type: 'text' } } }] },
    i18n: 'i18n/',
  };
  writeFileSync(path.join(dir, 'mire-plugin.json'), JSON.stringify(manifest));
  for (const lang of ['fr', 'en'])
    writeFileSync(
      path.join(dir, 'i18n', `${lang}.json`),
      JSON.stringify({ meta: { code: lang, name: lang }, messages: { plugin: { name: 'Lieux' }, infos: { city: 'Ville' } } }),
    );
  writeFileSync(
    path.join(dir, 'tagger.mjs'),
    "export default () => ({ id: 'lieux', compute: async (e) => ({ infos: { city: `Ville ${e.infos.latitude}` } }) });\n",
  );
}

async function setup(origin: 'bundled' | 'installed') {
  const base = path.join(root, origin);
  const installed = path.join(base, 'plugins');
  const bundled = path.join(base, 'bundled');
  const id = origin === 'bundled' ? 'mire.essai.lieux' : 'org.exemple.lieux';
  mkdirSync(bundled, { recursive: true });
  write(origin === 'bundled' ? path.join(bundled, id) : path.join(installed, id, '1.0.0'), id);
  const runner = (_p: unknown, endpoint: Parameters<typeof startInProcess>[0], timeout: number) =>
    Promise.resolve(startInProcess(endpoint, timeout, () => new MessageChannel()));
  const state = createPluginState(path.join(installed, 'state.json'));
  if (origin === 'installed') state.setEnabled(id, true);
  const service = createPluginService({
    roots: { bundled, installed },
    appVersion: '1.0.0',
    languages: ['fr', 'en'],
    state,
    journal: createJournal({ dir: path.join(installed, 'logs') }),
    tagRegistry: createRegistry((k) => k),
    setTexts: () => {},
    translate: (k) => k,
    locale: () => 'fr',
    runners: () => ({ isolated: runner, inProcess: runner, base: (p) => fileBase(p.dir), shutdown: () => {} }),
    onTaggersChange: () => {},
    refresh: () => {},
  });
  await service.start();
  const found = service.list().find((p) => p.id === id);
  assert.equal(found?.status, 'active', JSON.stringify(found));
  return { service, id };
}

const el = (infos: Element['infos']) =>
  ({
    key: 'local:/p/1.jpg',
    source: { plugin: 'mire.source.local', instance: '/p' },
    name: '1',
    open: { kind: 'file', path: '/p/1.jpg' },
    tags: ['image'],
    infos,
    images: {},
    added: 0,
  }) as unknown as Element;

describe('tags automatiques qui attendent des infos (P6-23)', () => {
  const opened: { stop(): Promise<void> }[] = [];
  after(() => Promise.all(opened.map((s) => s.stop())));

  it('plugin inclus : les infos attendues sont déclarées au moteur, le lieu est rendu', async () => {
    const { service } = await setup('bundled');
    opened.push(service);
    const [c] = service.taggerContributors();
    assert.deepEqual(c.needs, ['latitude', 'longitude']);
    const e = el({ latitude: 5, longitude: -30 });
    c.compute(e);
    for (let i = 0; i < 100 && !c.compute(e); i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(c.compute(e)?.infos, { city: 'Ville 5' });
  });

  it('installé hors du dépôt officiel : `needs` est ignoré, les infos des autres ne lui sont pas données', async () => {
    const { service } = await setup('installed');
    opened.push(service);
    const [c] = service.taggerContributors();
    assert.equal(c.needs, undefined);
  });
});
