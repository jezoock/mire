# Étude : passer de Electron à Tauri 2

Étude du 24/12/2026, après le point G8. Question posée : quel serait le coût d'un passage à Tauri 2, et est-il
faisable ? Rien n'a été prototypé : les constats viennent du code de Mire et de `mire-addons` à ce jour, et des
documentations et tickets publics cités en fin de document. Les points marqués « à essayer » ne se tranchent que sur
une vraie machine.

## En bref

- **Faisable en partie seulement, et pas à coût raisonnable.** Tauri 2 n'embarque pas de navigateur : il utilise
  celui du système (WebView2 sous Windows, WKWebView sous macOS, WebKitGTK sous Linux). Trois choses qui font Mire
  aujourd'hui en dépendent directement : les services protégés (Widevine et VMP de castLabs), les vues web multiples
  avec leur bloqueur et leurs scripts, et le processus principal écrit pour Node.
- **Perte certaine** : Netflix, Prime Video, Disney+ et les autres services protégés sous Linux (WebKitGTK n'a pas
  Widevine). **Incertain** sous macOS (WKWebView n'a pas Widevine ; FairPlay dans une application tierce n'est pas
  garanti) et sous Windows (WebView2 a le Widevine d'Edge, mais Netflix exige VMP : à essayer).
- **Ordre de grandeur** : 30 à 40 tâches en gardant le code du processus principal dans Node à côté de Tauri, 60 ou
  plus en le réécrivant en Rust. C'est plus que la phase 5 (extraction en plugins) et le gain principal de Tauri
  (une application légère) disparaît en grande partie si Node reste.
- **Recommandation** : ne pas migrer. Si la question revient, commencer par un seul essai décisif (voir « Si on
  veut aller plus loin »), avant toute autre tâche.

## Ce que Mire utilise d'Electron

Le cœur isole bien Electron : seuls 5 fichiers l'importent (`src/main/index.ts`, `window/main-window.ts`,
`plugins/index.ts`, `plugins/host.ts`, le préchargement de l'hôte), le reste reçoit ses dépendances. Mais ce qu'ils
utilisent n'a pas toujours d'équivalent :

| Besoin de Mire | Electron (aujourd'hui) | Tauri 2 | Écart |
| --- | --- | --- | --- |
| Services protégés (Netflix, Prime Video…) | castLabs ECS : Widevine + signature VMP (`scripts/drm.js`) | Navigateur du système : Widevine d'Edge (Windows), FairPlay incertain (macOS), rien (Linux) | **Bloquant** |
| Plusieurs vues web dans la fenêtre (sites, jeux dans le cloud) | `WebContentsView` | `Window::add_child`, encore derrière la fonction `unstable` (Tauri 2.11) | Fort |
| Session propre à chaque site (cookies gardés) | `session.fromPartition` | dossier de données par vue (Windows, Linux), identifiant de magasin (macOS 14 et plus) | Moyen |
| Bloqueur et contrat `webExtensions` des plugins (`webRequest` : bloquer, réécrire des en-têtes) | `session.webRequest`, un écouteur par session (`web/extensions.ts`) | Aucune interception commune : `WebResourceRequested` (Windows seulement), règles déclaratives sous WebKit | **Fort** : moteur Ghostery à refaire par système, contrat cassé |
| Scripts avant la page (manette transmise au site, scriptlets du bloqueur) | préchargement des vues web, canal `mire:before-page` | scripts d'initialisation par vue | Moyen |
| Permissions des sites (micro, souris, clavier) | `setPermissionRequestHandler` | variable selon le système, souvent absent | Moyen |
| Processus principal (26 000 lignes de TypeScript : fichiers, programmes, réseau local, DLNA, installateurs) | Node intégré | Rust ; Node seulement en programme séparé | **Fort** |
| Hôte isolé des plugins (Worker dans une page cachée, protocole `plugin://`, ports `MessageChannelMain`) | `session.protocol.handle`, `MessageChannelMain` | vue cachée + protocole propre ; ports à refaire | Fort ; sandbox à revérifier (G4) |
| Plugins `privileged` (bloqueur, torrents, DLNA, connexion Google, jeux PC) | code Node dans le processus principal, `electron` permis | plus de Node dans le processus principal | **Contrat cassé** : SDK en version majeure, 5 plugins à réécrire |
| `media://` (lecture des fichiers de la bibliothèque) | `protocol.handle` | protocole propre en Rust (`http://media.localhost` sous Windows), plages d'octets à écrire | Moyen |
| Lecture vidéo locale | Chromium (MKV, H.264, codecs propriétaires de castLabs) | WKWebView ne lit pas le MKV ; WebKitGTK dépend des greffons GStreamer installés | Fort sous macOS et Linux |
| Interface (16 700 lignes, dot-stash) | un seul moteur, Chromium | trois moteurs : CSS, focus, API Gamepad à revérifier partout | Moyen |
| Test de fumée (7 parcours, captures, arbre d'accessibilité) | Playwright `_electron` | WebDriver par `tauri-driver`, Windows et Linux seulement | Fort : tests et références à refaire |

## Ce qu'on gagnerait

- **Taille** : une application Tauri pèse souvent 10 à 20 Mo contre plus de 100 Mo pour Electron. Ce gain disparaît
  en grande partie si Node reste à côté (un exécutable Node seul pèse 40 à 90 Mo).
- **Mémoire** : le navigateur du système est partagé avec les autres applications ; gain réel mais variable.
- **Processus principal en Rust** : plus sûr par construction, mais seulement si on le réécrit.
- **Mises à jour du moteur** : WebView2 se met à jour avec Windows. C'est aussi une perte de contrôle : Mire ne
  choisit plus la version du moteur ; sous Linux, elle dépend de la distribution.

## Deux façons de faire, et leur coût

Estimation en tâches du plan (taille S, M ou L comme dans `BACKLOG.md`), hors vérifications à la main.

**A. Tauri comme coquille, Node gardé à côté** (le processus principal tourne dans un exécutable Node séparé, Tauri
relaie les messages) : 30 à 40 tâches.

- essai décisif des services protégés sur les 3 systèmes (🧑) ;
- coquille Tauri, fenêtre, pont des messages entre l'interface, Rust et Node ;
- vues web multiples (fonction encore instable), sessions par site, scripts avant la page, permissions ;
- bloqueur refait en règles déclaratives par système, nouveau contrat `webExtensions` ;
- hôte des plugins refait, sandbox revérifiée sur chaque système (🧑) ;
- SDK en version majeure ; 5 plugins `privileged` réécrits, les 135 plugins de `mire-addons` revalidés ;
- `media://` en Rust ; lecture locale revue (MKV sous macOS : lecteur externe ?) ;
- interface vérifiée sous WebKit ; test de fumée refait ; construction, signature et mises à jour.

**B. Processus principal réécrit en Rust** : en plus de A, environ 26 000 lignes de TypeScript et leurs tests à
réécrire (catalogue, tags, pages, dépôts et signatures, installateurs, réseau local…). 60 tâches ou plus ; toutes les
règles de continuité des données (P5-01) à reprendre.

Dans les deux cas, Mire perdrait les services protégés sous Linux, et peut-être sous macOS, ce qui retire une part
de ce qu'il est (frontend des services de streaming).

## Si on veut aller plus loin

Une seule tâche d'abord, qui décide du reste : une petite application Tauri 2 (une fenêtre, une vue web) ouverte sur
Netflix, Prime Video, Disney+ et Canal+, et sur la page d'essai de castLabs, sous Windows et sous macOS (🧑).

- Si un de ces services ne lit pas, ou seulement en basse définition, on arrête : la migration retire une fonction
  majeure.
- S'ils lisent tous sous Windows et macOS, la décision porte alors sur Linux (perte des services protégés) et sur
  le coût ci-dessus.

Pour alléger Mire sans changer de moteur, d'autres pistes coûtent bien moins : mesurer ce qui pèse dans le paquet et
au démarrage (`test/perf/startup.perf.js`), charger les plugins à la demande, réduire les dépendances du cœur.

## Sources

- Tauri, vues web multiples encore derrière `unstable` :
  [référence JavaScript `webview`](https://tauri.app/reference/javascript/api/namespacewebview/),
  [source de tauri 2.11.2](https://docs.rs/crate/tauri/2.11.2/source/src/webview/plugin.rs)
- DRM dans Tauri : [tauri-apps/tauri#7400](https://github.com/tauri-apps/tauri/issues/7400) (Widevine sous Windows,
  pas sous macOS) ; VMP exigé par Netflix pour une vue intégrée :
  [Vuplex, activer Widevine](https://support.vuplex.com/articles/how-to-enable-widevine)
- Widevine dans WebView2 : [microsoft/live-share-sdk#14](https://github.com/microsoft/live-share-sdk/issues/14)
- FairPlay et WKWebView : [WebKit, bogue 284841](https://bugs.webkit.org/show_bug.cgi?id=284841),
  [forum Apple](https://developer.apple.com/forums/thread/108377)
- Extensions de WebView2 dans Tauri (Windows seulement) :
  [wry 0.48.0](https://v2.tauri.app/release/wry/v0.48.0/),
  [spécification WebView2](https://github.com/MicrosoftEdge/WebView2Feedback/blob/main/specs/Extensions.md)
