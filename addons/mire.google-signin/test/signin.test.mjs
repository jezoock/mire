// Connexion Google (repris de test/web/google-signin.test.ts et de l'exception Google de test/web/pure.test.ts de
// Mire, avant P5-17) : identité d'origine dans les requêtes et dans la page de connexion, seulement là ; contrat
// attendu par Mire : manifeste (code sensible, permission webViews), extension qui ne lit que la session donnée.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { URL } from 'node:url';
import createGoogleSignin, { isSigninPage, signinUserAgent, userAgentScript } from '../src/signin.mjs';

const manifest = JSON.parse(fs.readFileSync(new URL('../mire-plugin.json', import.meta.url), 'utf8'));

const pages = { 1: 'https://accounts.google.com/v3/signin', 2: 'https://www.youtube.com/' };
// Session telle que Mire la donne (ExtensionSession) : adresse d'une vue web, identité d'origine.
const session = Object.freeze({ pageUrl: (id) => pages[id] ?? '', nativeUserAgent: 'Mozilla/5.0 Electron/44' });

function attached() {
  const google = createGoogleSignin();
  google.attach(session);
  return google;
}

describe('connexion Google', () => {
  test('manifeste : code sensible pour les vues web, une extension, rien d’autre', () => {
    assert.equal(manifest.id, 'mire.google-signin');
    assert.equal(manifest.version, '1.0.0');
    assert.equal(manifest.level, 'privileged');
    assert.deepEqual(manifest.permissions, { webViews: true });
    assert.deepEqual(manifest.contributes, { webExtensions: [{ id: 'google-signin', main: 'src/signin.mjs' }] });
    assert.equal(createGoogleSignin().id, 'google-signin');
  });

  test('seulement la page de connexion', () => {
    assert.equal(isSigninPage('https://accounts.google.com/v3/signin'), true);
    assert.equal(isSigninPage('https://ACCOUNTS.google.com/'), true);
    assert.equal(isSigninPage('https://www.google.com/'), false);
    assert.equal(isSigninPage('https://accounts.google.com.evil.example/'), false);
    assert.equal(isSigninPage('pas une adresse'), false);
    assert.equal(signinUserAgent('https://accounts.google.com/', 'UA'), 'UA');
    assert.equal(signinUserAgent('https://www.youtube.com/', 'UA'), '');
  });

  test('en-tête User-Agent : page de connexion et ce qu’elle charge, seulement', () => {
    const google = attached();
    const headers = (details) =>
      google.webRequest.onBeforeSendHeaders({ requestHeaders: { 'User-Agent': 'Chrome', Accept: '*/*' }, ...details })?.requestHeaders;
    assert.deepEqual(headers({ resourceType: 'mainFrame', url: 'https://accounts.google.com/' }), { 'User-Agent': 'Mozilla/5.0 Electron/44', Accept: '*/*' });
    assert.equal(headers({ resourceType: 'xhr', url: 'https://www.gstatic.com/x', webContentsId: 1 })['User-Agent'], 'Mozilla/5.0 Electron/44');
    assert.equal(headers({ resourceType: 'xhr', url: 'https://www.gstatic.com/x', webContentsId: 2 }), undefined);
    assert.equal(headers({ resourceType: 'xhr', url: 'https://www.gstatic.com/x', webContentsId: 9 }), undefined);
    assert.equal(headers({ resourceType: 'mainFrame', url: 'https://www.google.com/' }), undefined);
    assert.equal(google.webRequest.onBeforeRequest, undefined);
  });

  test('script de page : sur la page de connexion seulement, cadre et page', () => {
    const google = attached();
    assert.equal(google.beforePageScript(pages[1], pages[1]), userAgentScript('Mozilla/5.0 Electron/44'));
    assert.equal(google.beforePageScript(pages[2], pages[2]), '');
    // Cadre de connexion dans un autre site : ses requêtes gardent l'identité Chrome, la page aussi.
    assert.equal(google.beforePageScript(pages[1], pages[2]), '');
  });

  test('débranchée (plugin désactivé) : plus rien n’est changé', () => {
    const google = attached();
    google.detach();
    assert.equal(google.webRequest.onBeforeSendHeaders({ resourceType: 'mainFrame', url: 'https://accounts.google.com/', requestHeaders: {} }), undefined);
    assert.equal(google.beforePageScript(pages[1], pages[1]), '');
  });

  test('le script aligne navigator.userAgent et appVersion', () => {
    class Navigator {}
    const nav = new Navigator();
    new Function('Navigator', userAgentScript('Mozilla/5.0 "Electron"/44'))(Navigator);
    assert.equal(nav.userAgent, 'Mozilla/5.0 "Electron"/44');
    assert.equal(nav.appVersion, '5.0 "Electron"/44');
  });
});
