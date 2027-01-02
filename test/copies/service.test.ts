// Copies d'éléments distants (P7-08) : ce qui est proposé, ce que lit un lecteur, et l'effacement d'une copie.
import '../i18n/french-default.ts';
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Element } from '@mire/shared';
import { createCopyLinks } from '../../src/main/copies/links.ts';
import { createCopies, type CopiesDeps } from '../../src/main/copies/service.ts';
import { createAccessPolicy } from '../../src/main/security/access-policy.ts';
import { NO_LINKS } from '../security/links.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mire-copies-service-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));
let n = 0;

const URL_1 = 'https://cdn.exemple.org/ep1.mp3';
const KEY = 'plugin:mire.podcasts|ep1';
const episode = (extra: Partial<Element> = {}): Element =>
  ({
    key: KEY,
    name: 'Épisode 1',
    source: { plugin: 'mire.podcasts', instance: 'x' },
    open: { kind: 'file', path: URL_1 },
    tags: ['podcast'],
    infos: { series: 'Radio' },
    images: {},
    added: 0,
    download: true,
    ...extra,
  }) as Element;

/** `asks` : le plugin déclare `downloadHosts` (P7-08b). */
function setup(over: Partial<CopiesDeps> = {}, elements: Element[] = [episode()], asks = false) {
  const dir = path.join(root, `essai-${++n}`);
  const library = path.join(dir, 'bib');
  fs.mkdirSync(library, { recursive: true });
  const links = createCopyLinks({ file: path.join(dir, 'copies.json') });
  links.load();
  let roots = [library];
  const access = createAccessPolicy({ roots: () => roots });
  const asked: string[] = [];
  const active = new Set<string>();
  const agreed: string[] = [];
  const met: { host: string | null } = { host: null };
  const copies = createCopies({
    links,
    element: (key) => elements.find((e) => e.key === key) ?? null,
    find: (target) => elements.find((e) => e.open.kind === 'file' && e.open.path === target)?.key ?? null,
    access: (plugin, url) =>
      plugin !== 'mire.podcasts' || url.protocol !== 'https:'
        ? 'refused'
        : url.hostname === 'cdn.exemple.org' || agreed.includes(url.hostname)
          ? 'allowed'
          : asks
            ? 'ask'
            : 'refused',
    consent: { allow: (_plugin, host) => (agreed.push(host), true), nameOf: () => 'Podcasts' },
    inLibrary: async (file) => (await access.realInside(file, roots)).ok,
    downloads: () => ({
      addElement: (key) => (asked.push(key), { ok: true, id: 'd1' }),
      elementActive: (key) => (active.has(key) ? ({} as never) : null),
      elementAsk: () => met.host,
    }),
    trash: async (file) => {
      if (!fs.existsSync(file)) return { ok: false, code: 'missing' };
      fs.rmSync(file);
      return { ok: true, path: file };
    },
    ...over,
  });
  const file = path.join(library, 'ep1.mp3');
  const copied = (content = 'son') => {
    fs.writeFileSync(file, content);
    links.add(KEY, URL_1, file);
  };
  return { copies, links, dir, library, file, copied, asked, active, agreed, met, elements, setRoots: (r: string[]) => (roots = r) };
}

describe('copies : ce qui est proposé', () => {
  it('un fichier en ligne que sa source propose, sur un hôte permis à son plugin', async () => {
    const { copies } = setup();
    assert.deepEqual(await copies.state(KEY), { state: 'offered' });
    assert.deepEqual(copies.describe(KEY), { key: KEY, name: 'Épisode 1', url: URL_1, plugin: 'mire.podcasts', group: 'Radio' });
  });

  it('rien sans proposition de la source, hôte non permis, autre plugin, fichier local, flux ou clé inconnue', async () => {
    for (const extra of [
      { download: undefined },
      { download: 'oui' as never },
      { open: { kind: 'file', path: 'https://autre.exemple.org/ep1.mp3' } },
      { source: { plugin: 'org.autre', instance: 'x' } },
      { open: { kind: 'file', path: '/bib/a.mp3' } },
      { open: { kind: 'stream', url: URL_1 } },
    ] as Partial<Element>[]) {
      const { copies, asked } = setup({}, [episode(extra)]);
      assert.equal(await copies.state(KEY), null, JSON.stringify(extra));
      assert.equal(copies.describe(KEY), null);
      assert.deepEqual(asked, []);
    }
    const { copies } = setup();
    for (const key of ['inconnue', 3, null, undefined]) assert.equal(await copies.state(key), null);
  });

  it('lancée une fois ; ni copie en cours ni élément déjà copié ne repartent', async () => {
    const s = setup();
    assert.deepEqual(await s.copies.download(KEY), { ok: true, id: 'd1' });
    s.active.add(KEY);
    assert.deepEqual(await s.copies.state(KEY), { state: 'copying' });
    s.active.clear();
    s.copied();
    assert.deepEqual(await s.copies.state(KEY), { state: 'copied', file: s.file });
    assert.deepEqual(await s.copies.download(KEY), { ok: true, duplicate: true });
    assert.deepEqual(s.asked, [KEY]);
    assert.equal((await s.copies.download(4)).ok, false);
  });

  it('nombre de copies borné ; un lien dont le fichier manque laisse sa place', async () => {
    const s = setup({ max: 1 }, [episode(), episode({ key: 'k2', open: { kind: 'file', path: 'https://cdn.exemple.org/2.mp3' } })]);
    s.copied();
    const full = await s.copies.download('k2');
    assert.ok(!full.ok && /beaucoup d’éléments/.test(full.error ?? ''));
    fs.rmSync(s.file);
    assert.ok((await s.copies.download('k2')).ok);
    assert.deepEqual(s.links.list(), []);
  });
});

describe('copies : accord pour un hôte non déclaré (P7-08b)', () => {
  const AWAY = episode({ open: { kind: 'file', path: 'https://ailleurs.test/ep.mp3' } });

  it('sans déclaration du plugin : ni proposition, ni question', async () => {
    const { copies, agreed } = setup({}, [AWAY]);
    assert.equal(await copies.state(KEY), null);
    const r = await copies.download(KEY);
    assert.ok(!r.ok && !('ask' in r));
    assert.equal((await copies.allowHost(KEY, 'ailleurs.test')).ok, false);
    assert.deepEqual(agreed, []);
  });

  it('proposé, mais rien n’est lancé avant l’accord ; seul l’hôte demandé peut être accepté', async () => {
    const { copies, agreed, asked } = setup({}, [AWAY], true);
    assert.deepEqual(await copies.state(KEY), { state: 'offered' });
    const r = await copies.download(KEY);
    assert.ok(!r.ok);
    assert.deepEqual(r.ask, { host: 'ailleurs.test', plugin: 'Podcasts' });
    assert.match(r.error ?? '', /ailleurs\.test/);
    for (const host of ['autre.test', '', '*.test', null, undefined, 3]) assert.equal((await copies.allowHost(KEY, host)).ok, false);
    assert.equal((await copies.allowHost('inconnue', 'ailleurs.test')).ok, false);
    assert.deepEqual([agreed, asked], [[], []]);
    assert.deepEqual(await copies.allowHost(KEY, 'ailleurs.test'), { ok: true, id: 'd1' });
    assert.deepEqual([agreed, asked], [['ailleurs.test'], [KEY]]);
  });

  it('copie arrêtée sur une redirection : c’est cet hôte qui est demandé, tant qu’il n’est pas accepté', async () => {
    const { copies, met, asked } = setup({}, [episode()], true);
    met.host = 'mesure.test';
    const r = await copies.download(KEY);
    assert.ok(!r.ok);
    assert.equal(r.ask?.host, 'mesure.test');
    assert.deepEqual(asked, []);
    assert.ok((await copies.allowHost(KEY, 'mesure.test')).ok);
    assert.ok((await copies.download(KEY)).ok);
    // Rien à accepter : un accord ne se donne pas d'avance.
    assert.equal((await copies.allowHost(KEY, 'mesure.test')).ok, false);
  });
});

describe('copies : ce que lit un lecteur', () => {
  it('la copie quand elle existe, l’adresse sinon ; un chemin local ne change pas', async () => {
    const s = setup();
    assert.equal(await s.copies.playPath(URL_1), URL_1);
    s.copied();
    assert.equal(await s.copies.playPath(URL_1), s.file);
    assert.equal(await s.copies.playPath('https://cdn.exemple.org/autre.mp3'), 'https://cdn.exemple.org/autre.mp3');
    assert.equal(await s.copies.playPath('/bib/a.mp3'), '/bib/a.mp3');
    fs.rmSync(s.file);
    assert.equal(await s.copies.playPath(URL_1), URL_1);
    // Fichier revenu (corbeille, disque rebranché) : la copie sert de nouveau.
    fs.writeFileSync(s.file, 'son');
    assert.equal(await s.copies.playPath(URL_1), s.file);
  });

  it('l’adresse de l’élément a changé : la copie se retrouve par sa clé', async () => {
    const s = setup();
    s.copied();
    const next = 'https://cdn.exemple.org/ep1.mp3?jeton=2';
    s.elements[0] = episode({ open: { kind: 'file', path: next } });
    assert.equal(await s.copies.playPath(next), s.file);
  });

  it('fichier vide, dossier, autre extension ou dossier sorti de la bibliothèque : lecture en ligne', async () => {
    const s = setup();
    s.copied('');
    assert.equal(await s.copies.playPath(URL_1), URL_1);
    for (const name of ['programme.exe', 'page.svg']) {
      fs.writeFileSync(path.join(s.library, name), 'x');
      s.links.add(KEY, URL_1, path.join(s.library, name));
      assert.equal(await s.copies.playPath(URL_1), URL_1, name);
    }
    fs.mkdirSync(path.join(s.library, 'dossier.mp3'));
    s.links.add(KEY, URL_1, path.join(s.library, 'dossier.mp3'));
    assert.equal(await s.copies.playPath(URL_1), URL_1);
    s.copied();
    s.setRoots([]);
    assert.equal(await s.copies.playPath(URL_1), URL_1);
  });

  it('un lien n’ouvre rien hors de la bibliothèque, même par un lien symbolique', { skip: NO_LINKS }, async () => {
    const s = setup();
    const secret = path.join(s.dir, 'secret.mp3');
    fs.writeFileSync(secret, 'secret');
    s.links.add(KEY, URL_1, secret);
    assert.equal(await s.copies.playPath(URL_1), URL_1);
    fs.symlinkSync(secret, s.file);
    s.links.add(KEY, URL_1, s.file);
    assert.equal(await s.copies.playPath(URL_1), URL_1);
  });
});

describe('copies : effacer', () => {
  it('la copie part, la lecture revient en ligne et la copie est proposée de nouveau', async () => {
    const s = setup();
    s.copied();
    assert.deepEqual(await s.copies.remove(KEY), { ok: true });
    assert.ok(!fs.existsSync(s.file));
    assert.equal(await s.copies.playPath(URL_1), URL_1);
    assert.deepEqual(await s.copies.state(KEY), { state: 'offered' });
    assert.equal((await s.copies.remove(KEY)).ok, false);
  });

  it('fichier déjà parti : le lien est oublié ; refus de la gestion des fichiers : tout reste', async () => {
    const s = setup();
    s.copied();
    fs.rmSync(s.file);
    assert.deepEqual(await s.copies.remove(KEY), { ok: true });
    const kept = setup({ trash: async () => ({ ok: false, code: 'outside' }) });
    kept.copied();
    const r = await kept.copies.remove(KEY);
    assert.ok(!r.ok && /pas dans vos dossiers/.test(r.error));
    assert.equal(await kept.copies.playPath(URL_1), kept.file);
  });
});
