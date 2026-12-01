// Protocole `mire-theme://` (P4-27) : fichiers du seul thème demandé, `..` et liens refusés, types sur liste fermée,
// taille bornée, CSP du cadre ; navigation des cadres de la fenêtre.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync, truncateSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  frameNavigationAllowed,
  resolveThemeRequest,
  THEME_FILE_MAX,
  themeEntryUrl,
  themeFrameCsp,
  themeProtocolHandler,
  type CodeTheme,
} from '../../src/main/plugins/theme-protocol.ts';

const base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'mire-theme-protocol-')));
after(() => rmSync(base, { recursive: true, force: true }));
const root = path.join(base, 'org.exemple.neon');
const other = path.join(base, 'secret');
mkdirSync(path.join(root, 'web'), { recursive: true });
mkdirSync(other, { recursive: true });
writeFileSync(path.join(root, 'index.html'), '<!doctype html><script src="app.js"></script>');
writeFileSync(path.join(root, 'app.js'), 'console.log(1)');
writeFileSync(path.join(root, 'web', 'fond image.png'), 'png');
writeFileSync(path.join(root, 'notes.md'), '# notes');
writeFileSync(path.join(other, 'secret.json'), '{"secret":true}');
symlinkSync(path.join(other, 'secret.json'), path.join(root, 'lien.json'));
symlinkSync(path.join(root, 'app.js'), path.join(root, 'alias.js'));
symlinkSync(other, path.join(root, 'dossier'));

const theme: CodeTheme = { id: 'neon', plugin: 'org.exemple.neon', root, entry: 'index.html', hosts: ['api.exemple.org', '*.images.exemple.org'] };
const lookup = (id: string) => (id === 'neon' ? theme : null);
const get = (url: string, method = 'GET') => resolveThemeRequest(method, url, lookup);
const status = (url: string, method?: string) => {
  const r = get(url, method);
  return r.ok ? 200 : r.status;
};

describe('protocole mire-theme://', () => {
  it('sert les fichiers du thème, avec leur type et la CSP du cadre', () => {
    const r = get('mire-theme://neon/index.html');
    assert.ok(r.ok);
    assert.equal(r.file, path.join(root, 'index.html'));
    assert.equal(r.headers['content-type'], 'text/html; charset=utf-8');
    assert.equal(r.headers['content-security-policy'], themeFrameCsp('neon', theme.hosts));
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    const img = get('mire-theme://neon/web/fond%20image.png');
    assert.ok(img.ok && img.headers['content-type'] === 'image/png');
    assert.equal(themeEntryUrl({ id: 'neon', entry: 'web/fond image.html' }), 'mire-theme://neon/web/fond%20image.html');
  });

  it('refuse un thème inconnu ou désactivé (404), une autre méthode, une adresse mal formée', () => {
    assert.equal(status('mire-theme://autre/index.html'), 404);
    assert.equal(status('mire-theme://NEON.x/index.html'), 404);
    assert.equal(status('mire-theme://neon/index.html', 'POST'), 405);
    assert.equal(status('mire-theme://neon/%E0%A4%A'), 400);
    assert.equal(status('media://neon/index.html'), 400);
    assert.equal(status('mire-theme://u:p@neon/index.html'), 400);
    assert.equal(status('mire-theme://neon/absent.js'), 404);
    assert.equal(status('mire-theme://neon/web'), 403);
  });

  it('refuse `..`, `\\`, l’octet nul et tout lien symbolique, même vers le dossier du thème', () => {
    // `%2E%2E` est résolu par l'analyse de l'adresse : le chemin reste sous le thème (introuvable).
    assert.equal(status('mire-theme://neon/%2E%2E/secret/secret.json'), 404);
    assert.equal(status('mire-theme://neon/web/%2E%2E%2F%2E%2E%2Fsecret%2Fsecret.json'), 403);
    assert.equal(status('mire-theme://neon/..%5Csecret%5Csecret.json'), 403);
    assert.equal(status('mire-theme://neon/app.js%00.png'), 403);
    assert.equal(status('mire-theme://neon/lien.json'), 403);
    assert.equal(status('mire-theme://neon/alias.js'), 403);
    assert.equal(status('mire-theme://neon/dossier/secret.json'), 403);
  });

  it('ne sert que les types de la liste fermée, et des fichiers de taille bornée', () => {
    assert.equal(status('mire-theme://neon/notes.md'), 403);
    const big = path.join(root, 'gros.mp4');
    writeFileSync(big, '');
    truncateSync(big, THEME_FILE_MAX + 1);
    assert.equal(status('mire-theme://neon/gros.mp4'), 413);
  });

  it('CSP du cadre : rien par défaut, le seul thème, les hôtes déclarés en https, aucun hôte mal formé', () => {
    const csp = themeFrameCsp('neon', ['api.exemple.org', '*.exemple.net', "x.org; script-src 'unsafe-eval'", 'http://y.org', '10.0.0.1']);
    assert.equal(
      csp,
      "default-src 'none'; script-src mire-theme://neon; style-src mire-theme://neon; font-src mire-theme://neon; img-src mire-theme://neon; " +
        "media-src mire-theme://neon; connect-src https://api.exemple.org https://*.exemple.net; object-src 'none'; frame-src 'none'; " +
        "worker-src 'none'; form-action 'none'; base-uri 'none'",
    );
    assert.match(themeFrameCsp('neon', []), /connect-src 'none'/);
  });

  it('le gestionnaire lit le fichier ou répond par le refus', async () => {
    const handler = themeProtocolHandler(lookup);
    const ok = await handler({ method: 'GET', url: 'mire-theme://neon/app.js' });
    assert.equal(ok.status, 200);
    assert.equal(await ok.text(), 'console.log(1)');
    assert.equal((await handler({ method: 'GET', url: 'mire-theme://neon/lien.json' })).status, 403);
  });
});

describe('navigation des cadres de la fenêtre', () => {
  it('un cadre ne va que vers mire-theme://, et reste sur son thème', () => {
    assert.equal(frameNavigationAllowed('', 'mire-theme://neon/index.html'), true);
    assert.equal(frameNavigationAllowed('about:blank', 'mire-theme://neon/index.html'), true);
    assert.equal(frameNavigationAllowed('mire-theme://neon/index.html', 'mire-theme://neon/page2.html'), true);
    assert.equal(frameNavigationAllowed('mire-theme://neon/index.html', 'mire-theme://autre/index.html'), false);
    assert.equal(frameNavigationAllowed('mire-theme://neon/index.html', 'https://exemple.org/'), false);
    assert.equal(frameNavigationAllowed('mire-theme://neon/index.html', 'media://local/?p=/etc/passwd'), false);
    assert.equal(frameNavigationAllowed('mire-theme://neon/index.html', 'file:///etc/passwd'), false);
    assert.equal(frameNavigationAllowed('', 'about:blank'), false);
    assert.equal(frameNavigationAllowed('', 'not a url'), false);
  });
});
