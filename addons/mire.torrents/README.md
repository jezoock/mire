# mire.torrents

Plugin officiel **à installer** de Mire (tâche P5-18) : télécharge les liens magnet et les fichiers `.torrent`. C'est un
fournisseur de téléchargements (contribution `downloaders`, niveau `privileged`) : Mire garde la file des
téléchargements, leur affichage, la reprise après un redémarrage et la fin d'un téléchargement ; le plugin ne fait que
le transfert, dans le dossier que Mire lui désigne.

## Pourquoi le niveau `privileged`

Un client BitTorrent ouvre lui-même des connexions TCP et UDP vers des pairs inconnus d'avance et tient une table DHT :
ni `ctx.http` (hôtes déclarés) ni l'hôte isolé (pas de sockets) ne le permettent. Aucune permission n'est demandée en
plus : le plugin n'utilise ni `ctx.http`, ni dossier accordé, ni vue web. Le contrat du cœur
(`src/main/downloads/providers.ts` de Mire) borne le reste : le plugin ne reçoit pas de chemin choisi ailleurs que par
Mire, ses fichiers rendus doivent être dans le dossier désigné (chemin réel vérifié, liens symboliques refusés), et il
ne voit que ses propres téléchargements.

## Dépendances

- `webtorrent` 3.0.21 (MIT) : le client BitTorrent, éprouvé, que Mire utilisait avant P5-18 (réécrire un client
  BitTorrent n'est pas envisageable).
- `parse-torrent` 11.0.24 (MIT) : empreinte d'un lien magnet ou d'un `.torrent` (Mire n'ouvre pas deux fois le même
  torrent). Déjà une dépendance de WebTorrent, en même version.
- Outils : `esbuild` 0.28.2 (construction), `@mire/plugin-sdk`.

La sortie (`dist/torrents.mjs`, environ 1,6 Mo, non minifiée) intègre WebTorrent et ses dépendances ; leurs licences
sont dans `dist/THIRD-PARTY-LICENSES.txt`.

## Paquets remplacés à la construction

Ce que faisaient le dossier `vendor/` et les `overrides` de Mire avant P5-18, ici par des alias de `build.mjs` vers
`src/shims/` (la chaîne de mire-addons n'accepte que des paquets du registre npm) :

| Paquet | Remplacé par |
| --- | --- |
| `webrtc-polyfill` (et `node-datachannel`) | WebRTC indisponible : le client passe par TCP et la DHT |
| `utp-native` | module vide : uTP indisponible, TCP seulement |
| `bufferutil`, `utf-8-validate` | modules natifs facultatifs absents : `ws` prend sa version JavaScript |
| `ip` | la seule fonction utilisée (`toString`) |
| `node-domexception` | le `DOMException` intégré à Node |

`ip-set` est intégré tel quel ; son script d'installation n'est jamais lancé (`install-scripts.json`, `run: false`,
comme `bufferutil`, `node-datachannel`, `utf-8-validate` et `utp-native`). `build.mjs` échoue si le code d'un paquet
remplacé entre dans la sortie, et un test le vérifie sur `dist/`.

## Signalement attendu de `npm audit`

`npm audit` à la racine de mire-addons signale `ip` 2.0.1 (GHSA-2p57-rm9w-gvfp, `isPublic` mal classée ; aucune version
corrigée), tiré par `bittorrent-tracker` (via `torrent-discovery`, via `webtorrent`). L'audit lit le verrou, pas la
sortie : le code livré ne contient pas `ip` (alias vers `src/shims/ip.cjs`, sans `isPublic` ni aucune fonction de
classification). Ce signalement est donc attendu et sans effet sur le plugin. À revoir quand `bittorrent-tracker` ne
dépendra plus de `ip` (l'alias pourra alors partir).

## Réglage

`seed` : continuer à partager un torrent une fois téléchargé (tant que Mire est ouvert). Pour une installation
existante, il reprend le réglage « partage » de Mire (règle de continuité `P5-18-torrents`).

## Essai

Les tests (`test/torrents.test.mjs`) portent sur la sortie construite et font un vrai transfert entre deux clients
WebTorrent sur le même ordinateur (sans traqueur, DHT ni Internet).
