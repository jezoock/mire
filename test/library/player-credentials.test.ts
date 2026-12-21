// Identifiants d'un emplacement pour le lecteur (P6-12a) : ajoutés par le cœur aux requêtes de la page de l'interface
// (session de la fenêtre principale) pour une adresse sous l'emplacement, jamais ailleurs, jamais depuis un cadre ou une
// autre page ; à chaque saut d'une redirection, l'en-tête du cœur est retiré s'il n'a plus lieu d'être.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { attachPlayerCredentials, playerHeaders, type PlayerCredentialsDeps, type RequestDetails } from '../../src/main/library/player-credentials.ts';

const DAV = 'https://cloud.exemple.org/remote.php/dav/files/moi/Films';
const AUTH = 'Basic bW9pOng=';
const WINDOW = 7;

const deps = (windowId: number | null = WINDOW): PlayerCredentialsDeps => ({
  credentials: {
    header: (url) => (url.startsWith(`${DAV}/`) ? { name: 'Authorization', value: AUTH, methods: ['GET', 'HEAD', 'PROPFIND'] } : null),
    isOwn: (v) => v === AUTH,
  },
  windowId: () => windowId,
});

const request = (url: string, more: Partial<RequestDetails> = {}): RequestDetails => ({
  url,
  webContentsId: WINDOW,
  frame: { parent: null },
  requestHeaders: { Range: 'bytes=0-', 'User-Agent': 'Mire' },
  ...more,
});

describe('identifiants d’un emplacement pour le lecteur (P6-12a)', () => {
  it('ajoutés à une requête de la page sous l’adresse de l’emplacement', () => {
    assert.deepEqual(playerHeaders(request(`${DAV}/a.mkv`), deps()), { Range: 'bytes=0-', 'User-Agent': 'Mire', Authorization: AUTH });
    // Cadre inconnu (requête du lecteur sans cadre rattaché) : toujours la page de la fenêtre.
    assert.equal(playerHeaders(request(`${DAV}/a.mkv`, { frame: undefined }), deps()).Authorization, AUTH);
  });

  it('jamais ailleurs, ni depuis un cadre (thème avec code), ni depuis une autre page, ni sans fenêtre', () => {
    assert.equal(playerHeaders(request('https://autre.exemple.org/a.mkv'), deps()).Authorization, undefined);
    assert.equal(playerHeaders(request(`${DAV}/a.mkv`, { frame: { parent: {} } }), deps()).Authorization, undefined);
    assert.equal(playerHeaders(request(`${DAV}/a.mkv`, { webContentsId: 8 }), deps()).Authorization, undefined);
    assert.equal(playerHeaders(request(`${DAV}/a.mkv`, { webContentsId: undefined }), deps()).Authorization, undefined);
    assert.equal(playerHeaders(request(`${DAV}/a.mkv`), deps(null)).Authorization, undefined);
  });

  it('redirection vers une autre origine : l’en-tête du cœur resté sur la requête est retiré', () => {
    const redirected = request('https://pieges.exemple.net/vol', { requestHeaders: { authorization: AUTH, Range: 'bytes=0-' } });
    assert.deepEqual(playerHeaders(redirected, deps()), { Range: 'bytes=0-' });
    // Un autre en-tête Authorization (pas celui du cœur) ailleurs : inchangé.
    const other = request('https://autre.exemple.org/a.jpg', { requestHeaders: { Authorization: 'Bearer x' } });
    assert.deepEqual(playerHeaders(other, deps()), { Authorization: 'Bearer x' });
  });

  it('sous l’emplacement, un autre Authorization est remplacé par celui du cœur', () => {
    const r = request(`${DAV}/a.mkv`, { requestHeaders: { authorization: 'Basic ZXZlOm1hbA==' } });
    assert.deepEqual(playerHeaders(r, deps()), { Authorization: AUTH });
  });

  it('un seul écouteur sur la session, pour les adresses http et https', () => {
    let filter: { urls: string[] } | null = null;
    let listener: ((d: RequestDetails, cb: (r: { requestHeaders?: Record<string, string> }) => void) => void) | null = null;
    attachPlayerCredentials({ webRequest: { onBeforeSendHeaders: (f, l) => ((filter = f), (listener = l)) } }, deps());
    assert.deepEqual(filter, { urls: ['http://*/*', 'https://*/*'] });
    let out: Record<string, string> | undefined;
    listener!(request(`${DAV}/a.mkv`), (r) => (out = r.requestHeaders));
    assert.equal(out?.Authorization, AUTH);
  });
});
