'use strict';
/**
 * Chargé dans le processus principal d'Electron par le test des copies, après offline.js (option -r d'Electron) : deux
 * hôtes Internet factices. `mesure.exemple.org` renvoie vers `media.exemple.org`, qui donne un son. Rien ne sort.
 */
const dns = require('node:dns');
const fs = require('node:fs');
const path = require('node:path');

const SOUND = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'media', 'Morceau un.opus'));
const HOSTS = {
  'mesure.exemple.org': () => new Response(null, { status: 302, headers: { location: 'https://media.exemple.org/ep.ogg' } }),
  'media.exemple.org': () => new Response(SOUND, { headers: { 'content-type': 'audio/ogg', 'content-length': String(SOUND.length) } }),
};
const fetch = globalThis.fetch;
const lookup = dns.promises.lookup;
globalThis.fakeHosts = [];

globalThis.fetch = async (input, init) => {
  const { hostname } = new URL(typeof input === 'string' ? input : input.url);
  if (!Object.hasOwn(HOSTS, hostname)) return fetch(input, init);
  globalThis.fakeHosts.push(hostname);
  return HOSTS[hostname]();
};
dns.promises.lookup = async (host, options) => (Object.hasOwn(HOSTS, host) ? [{ address: '93.184.216.34', family: 4 }] : lookup(host, options));
