// Programme de la télévision (P6-24a), contrat du SDK : relecture stricte de la réponse d'un plugin (bornes, texte brut,
// dates), correspondance des chaînes d'un guide (par `tvg-id`, puis par nom), dates XMLTV, nature `tv` du manifeste.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TV_GUIDE_LIMITS,
  channelNameKey,
  guideText,
  matchTvChannels,
  readTvGuide,
  xmltvTime,
  type TvGuideChannel,
} from '../../packages/plugin-sdk/src/tv-guide.ts';
import { validateManifest } from '../../packages/plugin-sdk/src/validate.ts';
import { nowNext } from '../../packages/shared/src/tv-guide.ts';

const NOW = Date.UTC(2026, 11, 15, 20, 10);
const MIN = 60000;
const prog = (title: string, from: number, to: number, extra: Record<string, unknown> = {}) => ({
  title,
  start: NOW + from * MIN,
  end: NOW + to * MIN,
  ...extra,
});

describe('programme TV : relecture de la réponse', () => {
  it('garde les chaînes demandées et leurs émissions valides, dans l’ordre', () => {
    const r = readTvGuide(
      { channels: [{ ref: '0', programmes: [prog('Suite', 20, 50), prog('Journal', -10, 20, { description: 'Les infos' })] }] },
      ['0', '1'],
      NOW,
    );
    assert.equal(r.failure, null);
    assert.deepEqual(r.programmes.get('0'), [prog('Journal', -10, 20, { description: 'Les infos' }), prog('Suite', 20, 50)]);
    assert.equal(r.programmes.has('1'), false);
  });

  it('écarte une chaîne non demandée, un doublon, une réponse qui n’est pas un objet', () => {
    const r = readTvGuide(
      {
        channels: [
          { ref: '9', programmes: [prog('Intrus', 0, 30)] },
          { ref: '0', programmes: [prog('Premier', 0, 30)] },
          { ref: '0', programmes: [prog('Second', 0, 30)] },
          'texte',
        ],
      },
      ['0'],
      NOW,
    );
    assert.deepEqual([...r.programmes.keys()], ['0']);
    assert.equal(r.programmes.get('0')![0]!.title, 'Premier');
    assert.equal(r.dropped, 3);
    for (const raw of [null, 'x', [], { channels: 'x' }]) assert.equal(readTvGuide(raw, ['0'], NOW).programmes.size, 0);
  });

  it('écarte les émissions mal datées, finies, trop longues, trop lointaines ou sans titre', () => {
    const bad = [
      { title: 'Texte', start: '2026-12-15T20:00', end: NOW + MIN },
      { title: 'Fin avant début', start: NOW + 10 * MIN, end: NOW },
      { title: 'Fractions', start: NOW + 0.5, end: NOW + MIN },
      prog('Finie', -60, -1),
      prog('Trop longue', -10, 25 * 60),
      prog('Trop lointaine', 37 * 60, 38 * 60),
      prog('   ', 0, 30),
      { start: NOW, end: NOW + MIN },
    ];
    const r = readTvGuide({ channels: [{ ref: '0', programmes: [...bad, prog('Bonne', 0, 30)] }] }, ['0'], NOW);
    assert.deepEqual(
      r.programmes.get('0')!.map((p) => p.title),
      ['Bonne'],
    );
  });

  it('borne le nombre d’émissions et retire les chevauchements', () => {
    const many = Array.from({ length: 30 }, (_, i) => prog(`É${i}`, i * 10, i * 10 + 10));
    const r = readTvGuide({ channels: [{ ref: '0', programmes: [prog('Chevauche', 5, 15), ...many] }] }, ['0'], NOW);
    const titles = r.programmes.get('0')!.map((p) => p.title);
    assert.equal(titles.length, TV_GUIDE_LIMITS.programmes);
    assert.equal(titles.includes('Chevauche'), false);
  });

  it('garde le texte brut, sans contrôle, borné ; une balise reste du texte', () => {
    const long = 'a'.repeat(500);
    const r = readTvGuide(
      { channels: [{ ref: '0', programmes: [prog('<img src=x onerror=alert(1)>\u0000 Titre\n‮à\tvoir', 0, 30, { description: long })] }] },
      ['0'],
      NOW,
    );
    const p = r.programmes.get('0')![0]!;
    assert.equal(p.title, '<img src=x onerror=alert(1)> Titre à voir');
    assert.equal([...p.description!].length, TV_GUIDE_LIMITS.description);
    assert.ok(p.description!.endsWith('…'));
    assert.equal(guideText(42, 10), '');
    assert.equal([...guideText('é'.repeat(200), TV_GUIDE_LIMITS.title)].length, TV_GUIDE_LIMITS.title);
  });

  it('rend l’échec attendu du plugin, en texte brut borné', () => {
    const r = readTvGuide({ failure: `Guide\u0007 injoignable ${'!'.repeat(900)}`, channels: [{ ref: '0', programmes: [prog('X', 0, 30)] }] }, ['0'], NOW);
    assert.ok(r.failure!.startsWith('Guide injoignable'));
    assert.equal([...r.failure!].length, TV_GUIDE_LIMITS.failure);
    assert.equal(r.programmes.size, 0);
  });
});

describe('programme TV : correspondance des chaînes', () => {
  const guide = [
    { id: 'France2.fr', names: ['France 2'] },
    { id: 'arte.fr', names: ['ARTE', 'Arte HD'] },
    { id: 'tf1.fr', names: ['TF1'] },
    { id: 'tf1plus1.fr', names: ['TF1 +1'] },
    { id: 'canalplus.fr', names: ['Canal+'] },
  ];
  const ask = (ref: string, tvgId: string, name: string): TvGuideChannel => ({ ref, tvgId, name });

  it('par tvg-id d’abord (exact, puis sans casse), puis par nom', () => {
    const m = matchTvChannels(
      [ask('a', 'France2.fr', 'Autre nom'), ask('b', 'ARTE.FR', 'x'), ask('c', '', 'Arte'), ask('d', 'inconnu.fr', 'TF1 HD'), ask('e', '', 'Inconnue')],
      guide,
    );
    assert.deepEqual(Object.fromEntries(m), { a: 'France2.fr', b: 'arte.fr', c: 'arte.fr', d: 'tf1.fr' });
  });

  it('le tvg-id l’emporte sur le nom', () => {
    assert.equal(matchTvChannels([ask('a', 'tf1.fr', 'France 2')], guide).get('a'), 'tf1.fr');
  });

  it('noms comparables : accents, casse, mention de qualité ; « +1 » et « + » gardés', () => {
    assert.equal(channelNameKey('France 2 HD'), 'france2');
    assert.equal(channelNameKey('Télé Été FHD'), 'teleete');
    assert.notEqual(channelNameKey('TF1 +1'), channelNameKey('TF1'));
    assert.equal(matchTvChannels([ask('a', '', 'TF1 +1'), ask('b', '', 'canal+ hd')], guide).get('a'), 'tf1plus1.fr');
    assert.equal(matchTvChannels([ask('b', '', 'canal+ hd')], guide).get('b'), 'canalplus.fr');
  });
});

describe('programme TV : dates XMLTV', () => {
  it('lit les dates avec ou sans décalage et secondes', () => {
    assert.equal(xmltvTime('20261215203000 +0100'), Date.UTC(2026, 11, 15, 19, 30));
    assert.equal(xmltvTime('202612152030 -0230'), Date.UTC(2026, 11, 15, 23, 0));
    assert.equal(xmltvTime('20261215203015'), Date.UTC(2026, 11, 15, 20, 30, 15));
  });

  it('refuse une date illisible ou impossible', () => {
    for (const v of ['', 'demain', '20261315203000', '20260231120000', '20261215253000', null, 20261215203000]) assert.equal(xmltvTime(v), null, String(v));
  });
});

describe('programme TV : maintenant et ensuite', () => {
  const list = [prog('Journal', -10, 20), prog('Film', 20, 140), prog('Après', 140, 200)];

  it('émission en cours avec sa progression, et la suivante', () => {
    const r = nowNext(list, NOW);
    assert.equal(r.now?.title, 'Journal');
    assert.equal(r.next?.title, 'Film');
    assert.equal(r.progress, 1 / 3);
  });

  it('rien en cours : la prochaine seulement ; rien du tout sans liste', () => {
    assert.deepEqual(nowNext([prog('Plus tard', 30, 60)], NOW), { now: null, next: prog('Plus tard', 30, 60), progress: null });
    assert.deepEqual(nowNext(undefined, NOW), { now: null, next: null, progress: null });
    assert.equal(nowNext(list, NOW + 30 * MIN).now?.title, 'Film');
  });
});

describe('programme TV : nature « tv » du manifeste', () => {
  const manifest = (kinds: string[]) => ({
    id: 'org.exemple.epg',
    version: '1.0.0',
    engines: { mire: '^1.0.0' },
    level: 'code',
    contributes: { metadata: [{ id: 'epg', main: 'src/epg.mjs', kinds }] },
    permissions: { hosts: ['guide.exemple.org'] },
    i18n: 'i18n/',
  });

  it('accepte « tv » seule, la refuse avec une autre nature', () => {
    assert.deepEqual(validateManifest(manifest(['tv'])).issues, []);
    assert.ok(validateManifest(manifest(['tv', 'video'])).issues.some((i) => i.code === 'invalid-value'));
  });
});
