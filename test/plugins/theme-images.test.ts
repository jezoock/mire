// Images des éléments servies aux thèmes avec code (P4-27b) : jetons délivrés pour un thème et des clés du catalogue,
// fichiers vérifiés (dossiers autorisés, liens, types, tailles), servis par `mire-theme://<thème>/_core/image/<jeton>`.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createThemeImages, THEME_IMAGE_BATCH, THEME_IMAGE_MAX } from '../../src/main/plugins/theme-images.ts';
import { resolveThemeRequest, themeProtocolHandler, type CodeTheme } from '../../src/main/plugins/theme-protocol.ts';

const base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'mire-theme-images-')));
after(() => rmSync(base, { recursive: true, force: true }));
const library = path.join(base, 'Films');
const outside = path.join(base, 'ailleurs');
mkdirSync(library, { recursive: true });
mkdirSync(outside, { recursive: true });
const poster = path.join(library, 'affiche.jpg');
writeFileSync(poster, 'jpeg');
writeFileSync(path.join(library, 'fond.png'), 'png');
writeFileSync(path.join(library, 'dessin.svg'), '<svg/>');
writeFileSync(path.join(outside, 'secret.jpg'), 'jpeg');
symlinkSync(path.join(outside, 'secret.jpg'), path.join(library, 'lien.jpg'));
writeFileSync(path.join(library, 'enorme.jpg'), '');
truncateSync(path.join(library, 'enorme.jpg'), THEME_IMAGE_MAX + 1);

const theme = (id: string): CodeTheme => ({ id, plugin: `org.exemple.${id}`, root: base, entry: 'index.html', hosts: [] });
const active = new Set(['neon', 'autre']);
const ELEMENTS: Record<string, { images?: Record<string, string> }> = {
  'local:voyage': { images: { poster, background: path.join(library, 'fond.png'), logo: path.join(library, 'dessin.svg') } },
  'local:lien': { images: { poster: path.join(library, 'lien.jpg') } },
  'local:dehors': { images: { poster: path.join(outside, 'secret.jpg') } },
  'local:enorme': { images: { poster: path.join(library, 'enorme.jpg') } },
  'local:relatif': { images: { poster: 'Films/affiche.jpg' } },
  'local:web': { images: { poster: 'https://exemple.org/affiche.jpg' } },
  'local:absent': { images: { poster: path.join(library, 'absent.jpg') } },
};
let n = 0;
const images = createThemeImages({
  theme: (id) => (active.has(id) ? theme(id) : null),
  element: (key) => ELEMENTS[key] ?? null,
  allowed: (file) => file.startsWith(library + path.sep),
  randomId: () => (++n).toString(16).padStart(32, '0'),
});
const tokenOf = (url: string | null) => url?.split('/').at(-1) ?? '';

describe('images des éléments pour les thèmes : délivrance', () => {
  it('une adresse du cœur par image servable, même ordre, `null` sinon', () => {
    const urls = images.issue('neon', [
      { key: 'local:voyage', field: 'poster' },
      { key: 'local:voyage', field: 'background' },
      { key: 'local:voyage', field: 'logo' },
      { key: 'local:lien', field: 'poster' },
      { key: 'local:dehors', field: 'poster' },
      { key: 'local:enorme', field: 'poster' },
      { key: 'local:relatif', field: 'poster' },
      { key: 'local:web', field: 'poster' },
      { key: 'local:absent', field: 'poster' },
      { key: 'local:inconnu', field: 'poster' },
      { key: 'local:voyage', field: 'icon' },
      { key: 42, field: 'poster' },
    ]);
    assert.ok(urls);
    assert.match(urls[0]!, /^mire-theme:\/\/neon\/_core\/image\/[0-9a-f]{32}$/);
    assert.match(urls[1]!, /^mire-theme:\/\/neon\/_core\/image\/[0-9a-f]{32}$/);
    assert.deepEqual(urls.slice(2), Array(10).fill(null), 'SVG, lien, hors des dossiers, trop gros, relatif, web, absent, inconnu, champ, clé');
    // Même fichier, même thème : même jeton.
    assert.equal(images.issue('neon', [{ key: 'local:voyage', field: 'poster' }])![0], urls[0]);
  });

  it('refuse un thème inconnu ou une liste mal formée', () => {
    assert.equal(images.issue('eteint', [{ key: 'local:voyage', field: 'poster' }]), null);
    assert.equal(images.issue(42, []), null);
    assert.equal(images.issue('neon', 'local:voyage'), null);
    assert.equal(images.issue('neon', [null]), null);
    assert.equal(images.issue('neon', Array(THEME_IMAGE_BATCH + 1).fill({ key: 'local:voyage', field: 'poster' })), null);
  });
});

describe('images des éléments pour les thèmes : protocole', () => {
  const lookup = (id: string) => (active.has(id) ? theme(id) : null);
  const core = (th: string, kind: string, token: string) => (kind === 'image' ? images.resolve(th, token) : null);
  const status = (url: string) => {
    const r = resolveThemeRequest('GET', url, lookup, core);
    return r.ok ? 200 : r.status;
  };

  it('sert l’image d’un jeton, avec son type et la CSP du cadre', async () => {
    const url = images.issue('neon', [{ key: 'local:voyage', field: 'poster' }])![0]!;
    const r = resolveThemeRequest('GET', url, lookup, core);
    assert.ok(r.ok);
    assert.equal(r.file, poster);
    assert.equal(r.headers['content-type'], 'image/jpeg');
    assert.match(r.headers['content-security-policy'], /default-src 'none'/);
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    const res = await themeProtocolHandler(lookup, core)({ method: 'GET', url });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), 'jpeg');
  });

  it('un jeton ne vaut que pour son thème, tant qu’il est actif ; le reste de /_core/ répond 404', () => {
    const url = images.issue('neon', [{ key: 'local:voyage', field: 'poster' }])![0]!;
    const token = tokenOf(url);
    assert.equal(status(`mire-theme://autre/_core/image/${token}`), 404);
    assert.equal(status(`mire-theme://neon/_core/image/${'f'.repeat(32)}`), 404);
    assert.equal(status(`mire-theme://neon/_core/image/${token}/x`), 404);
    assert.equal(status(`mire-theme://neon/_core/fichier/${token}`), 404);
    assert.equal(status(`mire-theme://neon/_core/image/..%2F..%2Fetc%2Fpasswd`), 403);
    assert.equal(resolveThemeRequest('GET', url, lookup).ok, false, 'sans ressources du cœur : 404');
    active.delete('neon');
    assert.equal(status(url), 404);
    active.add('neon');
    assert.equal(status(url), 200);
  });

  it('le fichier est vérifié de nouveau à chaque requête (remplacé par un lien : refusé)', () => {
    const file = path.join(library, 'change.jpg');
    writeFileSync(file, 'jpeg');
    ELEMENTS['local:change'] = { images: { poster: file } };
    const url = images.issue('neon', [{ key: 'local:change', field: 'poster' }])![0]!;
    assert.equal(status(url), 200);
    rmSync(file);
    symlinkSync(path.join(outside, 'secret.jpg'), file);
    assert.equal(status(url), 404);
  });
});
