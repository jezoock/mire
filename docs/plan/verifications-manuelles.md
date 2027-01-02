# Vérifications à faire à la main

Tout ce que les tests automatiques ne peuvent pas vérifier : il faut une vraie machine, un vrai compte, une manette, une
box ou un serveur. Une ligne par tâche marquée 🧑 dans [`BACKLOG.md`](BACKLOG.md), plus les restes des points d'étape
(sandbox de l'hôte isolé, parcours à la manette, Widevine et signature VMP).

- **D'où ça vient** : la PR dont la description donne la liste complète, pas à pas. Ici, l'essentiel seulement, mis à
  jour quand une tâche plus récente a changé les choses (un service du cœur devenu plugin, par exemple).
- **Système** : où l'essai a un sens. « Tous » : un seul système suffit, Windows de préférence.
- **Fait** : la date et le système, par exemple « 05/01, Windows 11 ». Un essai qui échoue devient une ligne des
  « Pistes » de `BACKLOG.md` ou une tâche, avec son lien ici.

## Interface et manette

Une vraie manette (Xbox ou PlayStation) suffit pour presque toute cette partie.

| Tâche | Quoi essayer | Système | D'où ça vient | Fait |
| --- | --- | --- | --- | --- |
| G5 | Reste du point d'étape : le parcours à la manette, qui se fait avec la ligne P4-03. | Windows, macOS | `README.md`, point G5 |  |
| P1-24 | Brancher une manette : message « détectée » et rappel des boutons de la bonne famille (Xbox, PlayStation, Nintendo). Croix et stick, A, B, X, Y, LB/RB, LT/RT, stick droit, Start dans les listes, le lecteur vidéo, la visionneuse, une boîte. Débrancher : message, et le rappel disparaît. | Windows, macOS | [#43](https://github.com/jezoock/mire/pull/43) |  |
| P4-03 | Toute l'interface à la manette : menu, pages, listes déroulantes, onglets, boîtes (la croix reste dedans, B ferme et rend le focus). Fermer une vidéo puis une image avec B : le focus revient sur la vignette. Le rappel des boutons suit l'écran. | Windows, macOS | [#57](https://github.com/jezoock/mire/pull/57) |  |
| P4-08 | Explorateur à la manette, puis à la souris et au clavier : colonnes, aperçu, « Lire » (vidéo, morceau, jeu, chaîne), « Ajouter à une liste ». Sources et Dossiers sur une vraie bibliothèque ; sous Windows, lettres de lecteur ; un lien symbolique vers un autre disque ne s'ouvre pas. En anglais et dans les cinq palettes. | Tous | [#79](https://github.com/jezoock/mire/pull/79), [#82](https://github.com/jezoock/mire/pull/82) |  |
| P4-10 | Mode secours : Ctrl+Maj+E (⌘+Maj+E sous macOS) depuis l'accueil, une page, un site, le lecteur ; Affichage + Menu à la manette ; Maj tenue au lancement ; option `--explorateur`. Chaque fois, l'explorateur s'ouvre. | Windows, macOS | [#88](https://github.com/jezoock/mire/pull/88) |  |
| P4-23 | Assistant du premier lancement, avec un dossier de données vide (`MIRE_USER_DATA`) : jusqu'au bout à la manette, puis au clavier ; il ne revient pas au lancement suivant ; Réglages → « Relancer l'assistant ». Il ne s'ouvre pas sur une installation existante. | Tous | [#106](https://github.com/jezoock/mire/pull/106) |  |
| P4-24a1 | Tour complet au clavier puis à la manette : chaque entrée du menu, LB/RB, menu dans ses quatre positions, regroupements, « Tout lire », Modifier (E, X), Suppr sur un jeu, rouage de chaque page, boîtes, message avec bouton. | Tous | [#119](https://github.com/jezoock/mire/pull/119) |  |
| P4-24a2 | Avec le même tour : focus de départ sur la première barre de l'accueil, écran de démarrage choisi dans les Réglages, glisser-déposer d'un fichier, touches multimédias du clavier. | Tous | [#123](https://github.com/jezoock/mire/pull/123) |  |
| P4-27b | Un thème avec code (thème d'exemple, ou `mire.theme.crt90`) à la manette : le focus se déplace dans le thème ; A sur une vidéo ouvre le lecteur de Mire par-dessus, B ramène au thème ; Affichage ouvre les Réglages ; Affichage + Menu ouvre l'explorateur. | Tous | [#132](https://github.com/jezoock/mire/pull/132), [#134](https://github.com/jezoock/mire/pull/134) |  |

## Lecture

| Tâche | Quoi essayer | Système | D'où ça vient | Fait |
| --- | --- | --- | --- | --- |
| P1-11 | VLC ou mpv installé : une vidéo AVI s'ouvre dans ce lecteur, en plein écran, avec son titre, et reprend à la position enregistrée. Même essai avec un lecteur choisi à la main dans les Réglages. | Windows, macOS | [#30](https://github.com/jezoock/mire/pull/30) |  |
| P4-14 | Fichier local et fichier d'un serveur web : lecture, position, volume, plein écran, vidéo suivante d'une saison ; sous-titres `.srt` et `.vtt` ; reprise après plus de 5 minutes. Son non lu (AC3, DTS) : message après 7 s, puis lecteur externe à la même position. `.mkv` en HEVC : lecteur externe. | Tous | [#83](https://github.com/jezoock/mire/pull/83) |  |
| P7-06 | Serveurs Plex et Jellyfin (`mire.source.plex` et `mire.source.jellyfin` 1.1.0) : lire un épisode du milieu d'une saison, l'épisode suivant s'enchaîne et « précédent » revient au bon ; de même pour les morceaux d'un album (essayer un album de deux disques) ; un film lancé depuis la page Films enchaîne sur le suivant de la page. Aussi depuis « Reprendre » et la recherche. | Tous | [#169](https://github.com/jezoock/mire/pull/169) |  |
| P7-07 | Avec la version de `mire.trakt` qui envoie ce qui est vu, et un vrai compte Trakt : à l'activation, Mire demande l'accord. Refusé : rien n'arrive sur Trakt. Accepté : un film et un épisode regardés jusqu'au bout y apparaissent, une fois chacun ; un film arrêté au début n'y est pas marqué vu. Accord retiré dans les Réglages : plus rien n'arrive. | Tous | [#168](https://github.com/jezoock/mire/pull/168) |  |
| P7-08 | Avec les versions des plugins qui proposent « Télécharger » : un épisode de podcast (plusieurs redirections), un film d'un serveur Jellyfin, d'un serveur Plex et d'un WebDAV protégés, téléchargés depuis l'explorateur ; pause, reprise, Mire fermé puis rouvert pendant un gros fichier. Serveur éteint : la copie se lit, avec l'avance rapide et la reprise de lecture ; aussi dans mpv ou VLC. « Effacer la copie » : le fichier est dans la corbeille, la lecture revient en ligne. Disque débranché : lecture en ligne. | Windows, macOS | [#175](https://github.com/jezoock/mire/pull/175) |  |
| P7-08b | Avec la version de `mire.podcasts` qui déclare `downloadHosts` : télécharger un épisode de plusieurs podcasts ; chaque site est demandé, nommé, et le nombre de questions reste supportable. « Refuser » n'envoie rien. Un deuxième épisode du même podcast ne redemande rien. Accord retiré dans les Réglages : la question revient. À la manette aussi. | Tous | [#176](https://github.com/jezoock/mire/pull/176) |  |

## Web et DRM

La lecture protégée ne se vérifie que sous Windows ou macOS, avec un compte sur le service.

| Tâche | Quoi essayer | Système | D'où ça vient | Fait |
| --- | --- | --- | --- | --- |
| Widevine et VMP | Reste permanent, à refaire à chaque version d'Electron : `npm run drm:signer` se termine sans avertissement ; `npm run dist` signe l'installateur (dans `release/`) ; l'application **installée** lit une vidéo Netflix ou Prime Video. | Windows, macOS | `CLAUDE.md`, `README.md` du projet |  |
| P0-08 | Electron 44.9.3 : `npm ci` puis `npm start` ; le moteur se télécharge, Widevine s'installe ; une vidéo protégée se lit. Se fait avec la ligne précédente. | Windows, macOS | [#14](https://github.com/jezoock/mire/pull/14) |  |
| P1-12 | Deux services ouverts : passer de l'un à l'autre met le premier en pause ; F11, Échap, F9, Ctrl+W ; mémoriser la recherche d'un site ; télécharger un jeu depuis « Ajouter des jeux ». | Windows, macOS | [#32](https://github.com/jezoock/mire/pull/32) |  |
| P1-13 | Bloqueur (aujourd'hui le plugin `mire.adblock`) : compteur du bouclier, désactivation puis réactivation sur un site, redirection vers une publicité annulée. Se fait avec P5-17b. | Tous | [#33](https://github.com/jezoock/mire/pull/33) |  |
| P4-16 | Lecture protégée dans une vue web avec la barre, F11 et F9 ; Affichage passe du site à la barre à la manette ; le menu déplié n'est pas caché par le site ; chaînes d'une vraie box, dans la qualité choisie. | Windows, macOS | [#85](https://github.com/jezoock/mire/pull/85) |  |
| P5-05 | Installer `mire.web.netflix` et `mire.web.spotify` : lecture protégée ; la musique continue quand on quitte Spotify ; session gardée sur une installation existante ; plugin désactivé, le service disparaît de Streaming et de « Où regarder ». | Windows, macOS | [#109](https://github.com/jezoock/mire/pull/109) |  |
| P5-17a | Installer `mire.google-signin` : la connexion sur accounts.google.com est acceptée, sans « navigateur pas sécurisé ». Désinstallé : les autres sites marchent toujours. | Tous | [#139](https://github.com/jezoock/mire/pull/139), [#33](https://github.com/jezoock/mire/pull/33) |  |
| P5-17b | Installer `mire.adblock` : YouTube sans publicité, image et son corrects. Installation existante avec le bloqueur actif : le plugin s'installe au démarrage, sites exemptés et listes retrouvés. | Tous | [#142](https://github.com/jezoock/mire/pull/142) |  |
| P6-03 | Ouvrir ARTE, TF1+, M6+, TV5MONDEplus, Auvio, Play RTS, ICI TOU.TV (adresses de TF1+, M6+ et Play RTS à confirmer). Lecture protégée : TF1+, M6+, Auvio, ICI TOU.TV (celui-ci depuis le Canada). Noms reconnus dans « Où regarder ». | Windows, macOS | [mire-addons#48](https://github.com/jezoock/mire-addons/pull/48) |  |
| P6-04 | Ouvrir ADN, Rakuten TV, MUBI, Pluto TV, Twitch, Dailymotion. Lecture protégée : ADN, Rakuten TV, MUBI. Pluto TV et Twitch se lisent dans la vue web. Relever l'adresse de recherche de chacun. | Windows, macOS | [mire-addons#49](https://github.com/jezoock/mire-addons/pull/49) |  |
| P6-05 | Ouvrir YouTube Music, Apple Music, Tidal, Qobuz, SoundCloud, Radio France : connexion, musique qui continue en fond. Lecture protégée : Apple Music, Tidal. Recherche de YouTube Music depuis Mire. | Windows, macOS | [mire-addons#54](https://github.com/jezoock/mire-addons/pull/54) |  |
| P6-06a | « Manette au site » avec une vraie manette : elle pilote le jeu, aucun bouton ne quitte la page ; F9 rend la main à Mire (aussi en F11), Select la redonne ; réglage désactivé, ou site sans ce réglage : comme avant. | Windows, macOS | [#152](https://github.com/jezoock/mire/pull/152) |  |
| P6-06 | Xbox Cloud Gaming, GeForce NOW, Boosteroid : le service accepte la vue web de Mire, connexion, un jeu se lance, la manette le pilote, plein écran. Noter ce qui manque à la souris et au micro (voir les « Pistes » du BACKLOG). | Windows, macOS | [mire-addons#77](https://github.com/jezoock/mire-addons/pull/77) |  |
| P7-11 | Avec la version des sites de jeux dans le cloud qui déclare `permissions` : dans Xbox Cloud Gaming ou GeForce NOW, viser à la souris et jouer au clavier ; Échap (court, puis tenu en plein écran) et F9 rendent la souris et le clavier ; le micro est demandé, « Non » le refuse, le bouton de la barre l'accorde, on est entendu en partie, puis il est coupé en le retirant. | Windows, macOS | [#171](https://github.com/jezoock/mire/pull/171) |  |

## Plugins et sécurité

| Tâche | Quoi essayer | Système | D'où ça vient | Fait |
| --- | --- | --- | --- | --- |
| G4 | Reste du point d'étape : la sandbox de l'hôte isolé. `npx electron spikes/hote-isole/main.mjs --seulement=verifications`, **sans** `--no-sandbox` : code de sortie 0. Puis, dans Mire, un plugin de code d'un dépôt tiers tourne dans une page à part. | Windows, macOS | `docs/adr/0002-hote-isole.md`, [#67](https://github.com/jezoock/mire/pull/67), [#69](https://github.com/jezoock/mire/pull/69), [#97](https://github.com/jezoock/mire/pull/97) |  |
| P3-06 | La clé privée de signature est dans les secrets de mire-addons ; après une fusion, la CI publie le paquet et un index signé que Mire accepte (se voit avec P4-19). | GitHub | `phase-3.md`, [mire-addons#1](https://github.com/jezoock/mire-addons/pull/1) |  |
| P4-19 | Dépôt officiel réel : rechercher des mises à jour, installer, désactiver, désinstaller un plugin. Dépôt tiers d'essai : adresse `http:` refusée, empreinte à comparer, badge « Tiers », avertissement renforcé pour un plugin sensible, retrait du dépôt avec et sans ses plugins. À la manette aussi. | Windows, macOS | [#99](https://github.com/jezoock/mire/pull/99) |  |
| P7-02 | Films, musique et images d'un dossier de la bibliothèque donné par un lecteur `subst`, un lecteur réseau, une jonction, un dossier lié vers un autre disque : vignettes, lecture et avance rapide marchent. Un lien ou une jonction placés **dans** le dossier et menant ailleurs ne se lisent pas. | Windows | [#163](https://github.com/jezoock/mire/pull/163) |  |

## Jeux et émulateurs

Prendre des jeux libres (plugin `mire.free-games`) ou ses propres jeux. Mire ne fournit ni BIOS, ni firmware, ni clés.

| Tâche | Quoi essayer | Système | D'où ça vient | Fait |
| --- | --- | --- | --- | --- |
| P1-18 | DuckStation : installation, console créée, dossier des BIOS proposé et fichier copié. RetroArch avec deux consoles, puis une troisième : le programme n'est pas téléchargé de nouveau. Désinstaller : la console disparaît, les autres restent. | Windows, Linux | [#26](https://github.com/jezoock/mire/pull/26) |  |
| P1-20 | Jeu PC : Mire se réduit puis revient. Jeu local, jeu en plusieurs disques (une seule carte). Jeu en ligne : copie visible dans Téléchargements, puis lancement ; annuler ne lance rien. Marque-page de jeu téléchargé : la jaquette reste. | Windows, Linux | [#31](https://github.com/jezoock/mire/pull/31) |  |
| P4-17 | Un même jeu lancé avec deux émulateurs (DuckStation et RetroArch), choisis pour la console puis pour le jeu ; une console créée à la main avec ses arguments ; suppression d'un vrai jeu et d'un `.cue` avec ses pistes. À la manette. | Windows, Linux | [#84](https://github.com/jezoock/mire/pull/84) |  |
| P5-13a | Dossier de jeux PC : le jeu apparaît et se lance ; un raccourci `.lnk` aussi. Plugin « Jeux PC » désactivé : le jeu disparaît ; réactivé : il revient avec son temps de jeu et ses favoris. | Windows | [#111](https://github.com/jezoock/mire/pull/111) |  |
| P5-13b | Un jeu PC ajouté à la main se lance avec ses arguments. | Windows | [#111](https://github.com/jezoock/mire/pull/111), [#135](https://github.com/jezoock/mire/pull/135) |  |
| P5-19a | Installer `mire.emulator.retroarch` et `mire.emulator.duckstation`, puis les émulateurs, depuis le Centre ; un jeu libre avec chacun. Plugin désactivé : l'émulateur quitte Apps, la console lance toujours ses jeux. | Windows, Linux | [#118](https://github.com/jezoock/mire/pull/118) |  |
| P5-19b | Même essai avec deux émulateurs parmi PCSX2, PPSSPP, Dolphin, melonDS, Azahar et Cemu. | Windows, Linux | [#122](https://github.com/jezoock/mire/pull/122) |  |
| P6-25 | Installer Mesen, Snes9x, mGBA et Rosalie's Mupen GUI ; un jeu libre avec chacun, en plein écran (surtout Snes9x : souci signalé avec `-fullscreen` en 1.62.3). Mesen : un jeu de chaque console. | Windows | [mire-addons#59](https://github.com/jezoock/mire-addons/pull/59) |  |
| P6-25b | Mesen : un jeu `.ws` et un jeu `.wsc` ; le rappel de BIOS des deux consoles est visible dans le Centre. | Windows | [mire-addons#66](https://github.com/jezoock/mire-addons/pull/66) |  |
| P6-26 | Installer ares, BlastEm, Mednafen, Flycast ; un jeu Mega-CD, 32X, Lynx, Virtual Boy, Mega Drive, Dreamcast, NAOMI, Atomiswave ; plein écran, manette, rappels de BIOS, dossier de BIOS de Flycast. | Windows ; Linux pour Flycast | [mire-addons#67](https://github.com/jezoock/mire-addons/pull/67) |  |
| P6-27 | Installer Stella, DOSBox Staging, ScummVM ; un `.a26`, un `.bin`, un `.exe` DOS, un jeu ScummVM (`.scummvm` à confirmer). Dossiers « Arcade » et « DOS » rangés dans leur console. MAME : voir P7-09. | Windows | [mire-addons#68](https://github.com/jezoock/mire-addons/pull/68) |  |
| P6-28 | RPCS3 : installation, firmware par son menu, un `.iso` en plein écran. shadPS4 : installation, un `eboot.bin`, dossier `sys_modules` indiqué par le Centre. Les `.bin` et `.elf` ne rangent pas de faux jeux. | Windows ; Linux pour shadPS4 | [mire-addons#69](https://github.com/jezoock/mire-addons/pull/69) |  |
| P6-29 | Installer xemu, Xenia, Eden (noms des fichiers publiés à confirmer) ; un jeu avec chacun ; dossiers des BIOS et des clés affichés ; mode portable d'Eden ; manette. | Windows ; Linux pour xemu et Eden | [mire-addons#71](https://github.com/jezoock/mire-addons/pull/71) |  |
| P7-09 | Avec la version de `mire.emulator.mame` qui déclare `selfExtracting` : installer MAME (gros fichier), `mame.exe` trouvé, console « Arcade » créée, un jeu libre lancé ; aucune fenêtre d'extraction ne s'ouvre ; « Mettre à jour » réinstalle. | Windows | [#162](https://github.com/jezoock/mire/pull/162) |  |
| P7-10 | Avec les versions de `mire.games.roms` et de `mire.emulator.rpcs3` (ou `scummvm`) qui gèrent les jeux en dossier : un jeu PS3 en dossier (ou un jeu ScummVM avec son fichier `.scummvm`) apparaît une seule fois, au nom du dossier, avec sa jaquette, et se lance ; les jeux déjà en `.iso` sont toujours là ; « Supprimer » est refusé et le dossier reste. | Windows | [#170](https://github.com/jezoock/mire/pull/170) |  |

## Services

Télévision, infos en ligne et téléchargements.

| Tâche | Quoi essayer | Système | D'où ça vient | Fait |
| --- | --- | --- | --- | --- |
| P0-05 | Portails SFR TV, B.tv et Molotov : ils s'ouvrent depuis la page Télévision, Échap et Ctrl+W y ramènent. Se fait avec P5-06b. | Tous | [#9](https://github.com/jezoock/mire/pull/9) |  |
| P1-15 | La détection de la box a été retirée (P5-06a) : il reste les chaînes d'une Freebox, à voir avec P5-06a. | Tous | [#34](https://github.com/jezoock/mire/pull/34) |  |
| P1-16 | Avec une vraie clé TMDB (courte, puis jeton long) et les plugins d'infos : « Récupérer les infos » (films, séries, albums, jeux), « Rechercher en ligne » depuis Modifier, « Arrêter ». Les fiches déjà là ne sont pas récupérées de nouveau. | Tous | [#35](https://github.com/jezoock/mire/pull/35) |  |
| P1-19 | Téléchargement HTTP : pause, reprise, « interrompu » puis repris après un redémarrage. Jeu `.cue` seul : ses `.bin` arrivent, une seule annonce. Archive décompressée quand l'émulateur ne la lit pas. | Tous | [#28](https://github.com/jezoock/mire/pull/28) |  |
| P5-06a | Freebox : installer « Freebox TV » installe aussi la liste M3U ; les chaînes s'affichent et se lancent. Orange : la liste répond, les chaînes se lancent. Installation existante : pack installé, favoris retrouvés. | Tous, sur le réseau de la box | [#138](https://github.com/jezoock/mire/pull/138) |  |
| P5-06b | SFR TV, B.tv, Molotov : installer le pack installe « Télévision par portail web » ; le portail s'ouvre. Installation existante avec SFR : favoris retrouvés. | Windows, macOS (Widevine) | [#141](https://github.com/jezoock/mire/pull/141) |  |
| P5-18 | Installer `mire.torrents` : un lien magnet légal (Sintel, Big Buck Bunny) va au bout ; pause, reprise, redémarrage ; un `.torrent` ; plugin désinstallé, Mire propose de l'installer ; réglage « logiciel installé ». | Tous | [#143](https://github.com/jezoock/mire/pull/143) |  |

## Serveurs

NAS et serveurs multimédias de la maison.

| Tâche | Quoi essayer | Système | D'où ça vient | Fait |
| --- | --- | --- | --- | --- |
| P5-11d | Partage réseau : `\\NAS\Films` et `smb://nas/films` ; affiches, sous-titres, reprise et listes gardées. NAS éteint : message sur la source, les autres s'affichent sans attendre. Plugin désactivé puis réactivé. | Windows, macOS, Linux (gvfs) | [#115](https://github.com/jezoock/mire/pull/115) |  |
| P6-09a | Clé d'API d'un serveur Jellyfin, Emby et Plex : bonne clé, mauvaise clé, sans clé. La clé n'est ni dans le catalogue ni dans `usage.json`. Source retirée : `library-credentials.json` n'a plus son adresse ; `"encrypted": true`. Jellyfin 10.11 : `X-Emby-Token` toujours accepté. | Windows, macOS | [#149](https://github.com/jezoock/mire/pull/149) |  |
| P6-09 | Jellyfin récent, puis Emby : films, épisodes, musique, images, sous-titres ; un `mkv`, un `mp4`, un `flac`, un `mp3` ; reprise de lecture ; grande bibliothèque ; adresse avec un chemin derrière un proxy. | Tous | [mire-addons#75](https://github.com/jezoock/mire-addons/pull/75) |  |
| P6-10 | Plex en local (`http://…:32400`) puis à distance (`https:`), jeton faux : films, séries, musique, photos avec affiches ; grande bibliothèque ; avance rapide ; confirmer que l'épisode suivant ne s'enchaîne pas (voir les « Pistes »). | Tous | [mire-addons#74](https://github.com/jezoock/mire-addons/pull/74) |  |
| P6-11 | Un vrai serveur DLNA (NAS, box, Plex ou Jellyfin en DLNA) est trouvé seul ; vidéos, musique et images se lisent. Avec Ethernet, Wi-Fi et VPN ; pare-feu de Windows, sinon adresse saisie à la main ; gros serveur : le plugin reste actif. | Tous | [mire-addons#72](https://github.com/jezoock/mire-addons/pull/72) |  |
| P6-12a | Nextcloud avec un mot de passe d'application : bon et mauvais mot de passe ; avec `mire.source.webdav`, une vidéo se lit (avance rapide), ses sous-titres et une image aussi. NAS en `http://192.168.…` accepté, `http:` sur Internet refusé. Mot de passe chiffré, retiré avec la source. | Windows, macOS | [#147](https://github.com/jezoock/mire/pull/147) |  |

## Essais demandés par d'autres PR

Ces tâches ne sont pas marquées 🧑, mais la description de leur PR demande aussi un essai réel. Moins pressé. Les
services en ligne de la phase 6 ont été testés avec des réponses écrites d'après leur documentation : c'est surtout la
forme de leurs vraies réponses qui reste à confirmer. Il faut une clé ou un compte pour la plupart.

| Tâche | Quoi essayer | Système | D'où ça vient | Fait |
| --- | --- | --- | --- | --- |
| P3-07 | Mire installé : rafraîchir le dépôt officiel et installer un plugin (le proxy du système n'est pas suivi). | Windows, macOS | [#95](https://github.com/jezoock/mire/pull/95) |  |
| P3-08 | Dépôt tiers : un plugin sensible accepté démarre. Se fait avec P4-19. | Windows, macOS | [#97](https://github.com/jezoock/mire/pull/97) |  |
| P4-09 | Explorateur : sélection à la manette et au clavier, corbeille du système, déplacer vers un autre disque (message), noms refusés sous Windows. | Tous | [#87](https://github.com/jezoock/mire/pull/87) |  |
| P4-15 | Album avec pochette, volume commun à la musique et à la vidéo, `.wma` au lecteur externe, visionneuse sur de grandes photos. | Tous | [#90](https://github.com/jezoock/mire/pull/90) |  |
| P4-24b | Lecteur d'écran (NVDA, VoiceOver) sur les dix parcours de la PR. | Windows, macOS | [#125](https://github.com/jezoock/mire/pull/125) |  |
| P4-29 | « Jeux en ligne » d'une vraie source, Suppr sur un jeu, « Tout lire » d'un album. | Tous | [#120](https://github.com/jezoock/mire/pull/120) |  |
| P5-12 | Page d'index d'un NAS, serveur éteint, liste M3U en ligne et sur l'ordinateur, installation existante. | Tous | [#117](https://github.com/jezoock/mire/pull/117) |  |
| P5-14a, P5-14b | Dossiers de jeux sur un disque et sur un partage ; source en ligne d'une console ; favoris et temps de jeu d'une installation existante. | Windows | [#116](https://github.com/jezoock/mire/pull/116), [#124](https://github.com/jezoock/mire/pull/124) |  |
| P5-15, P5-16 | Infos en ligne après la mise à jour d'une installation existante : plugins installés, clé reprise et chiffrée, fiches gardées ; « Où regarder ». | Windows, macOS | [#101](https://github.com/jezoock/mire/pull/101), [#112](https://github.com/jezoock/mire/pull/112) |  |
| P6-01 | Vraie bibliothèque MP3, FLAC, M4A : artiste de l'album, pochettes, pas de relecture au second lancement. | Tous | [#155](https://github.com/jezoock/mire/pull/155) |  |
| P6-07 | Radios : les stations apparaissent avec pays et langue, se lisent dans le lecteur de musique ; changer de pays ou de genre ; réseau coupé, la dernière liste reste. | Tous | [mire-addons#51](https://github.com/jezoock/mire-addons/pull/51) |  |
| P6-08 | Vrai flux RSS pris par `mire.podcasts`, podcast suivi par nom, lien et numéro, épisode derrière plusieurs redirections, épisode vidéo. | Tous | [mire-addons#62](https://github.com/jezoock/mire-addons/pull/62) |  |
| P6-12 | `mire.source.webdav` : dossier avec accents et espaces, dossier de milliers de fichiers, autre serveur que Nextcloud ; une page d'index reste lue par « Serveur web ». Se fait avec P6-12a. | Tous | [mire-addons#53](https://github.com/jezoock/mire-addons/pull/53) |  |
| P6-13 | TVmaze sur une vraie bibliothèque de séries ; TheTVDB (clé, puis PIN) : titres et résumés en français ; AniList : une série et un film, images. Fausse clé : message clair. | Tous | [mire-addons#50](https://github.com/jezoock/mire-addons/pull/50) |  |
| P6-14 | OMDb et fanart.tv avec une vraie clé, puis une fausse ; Wikipédia et Wikidata : un film, une série, un film sans article français. | Tous | [mire-addons#55](https://github.com/jezoock/mire-addons/pull/55) |  |
| P6-15 | Application Trakt, code à saisir, compte relié puis délié, titres déjà vus, renouvellement du jeton. | Tous | [mire-addons#64](https://github.com/jezoock/mire-addons/pull/64) |  |
| P6-16 | OpenSubtitles avec un vrai compte : un film et un épisode, sous-titres affichés avec les bons accents ; mauvais mot de passe, limite du jour ; aucun secret dans le journal. | Tous | [mire-addons#56](https://github.com/jezoock/mire-addons/pull/56) |  |
| P6-17 | Pochettes Deezer ; Last.fm et Discogs avec une vraie clé, puis une fausse ; choix d'une fiche à la main. | Tous | [mire-addons#57](https://github.com/jezoock/mire-addons/pull/57) |  |
| P6-18a, P6-18 | Paroles : la ligne suit la voix, aussi après une avance ; morceau sans paroles ou instrumental, sans bouton ni erreur ; à la manette sur un téléviseur ; au lecteur d'écran. | Tous | [#150](https://github.com/jezoock/mire/pull/150), [mire-addons#84](https://github.com/jezoock/mire-addons/pull/84) |  |
| P6-19 | ScreenScraper avec de vrais identifiants : un jeu de chaque console courante, en français et en anglais ; récupération groupée ; limite du jour. | Tous | [mire-addons#61](https://github.com/jezoock/mire-addons/pull/61) |  |
| P6-20 | IGDB, TheGamesDB, SteamGridDB avec de vraies clés : jeux PC et de console, jaquettes, choix de la fiche ; fausse clé ; ordre des fournisseurs. | Tous | [mire-addons#58](https://github.com/jezoock/mire-addons/pull/58) |  |
| P6-22 | RetroAchievements avec un vrai compte : jaquette, fond, résumé, progression conforme au site, aussi après une partie. | Tous | [mire-addons#60](https://github.com/jezoock/mire-addons/pull/60) |  |
| P6-23 | Lieux des photos : les deux réglages activés, ville et pays justes, aussi pour une photo prise à l'étranger ; au relancement, pas de nouvelle demande. | Tous | [mire-addons#83](https://github.com/jezoock/mire-addons/pull/83) |  |
| P6-24b | Avec `mire.epg.xmltv` : un guide `.xml.gz` en `https:`, un guide `http:` de la maison, une adresse refusée ; champ vidé, plugin réinstallé. | Tous | [#156](https://github.com/jezoock/mire/pull/156) |  |
| P6-24 | Vrai guide `.xml`, puis `.xml.gz` : « Maintenant » et « Ensuite » aux bonnes heures, avec les chaînes d'une vraie box ; très gros guide ; fausse adresse, le plugin reste actif. | Tous | [mire-addons#78](https://github.com/jezoock/mire-addons/pull/78) |  |
| P6-25a | Console ajoutée par un plugin : elle apparaît, ses jeux sont bien rangés, son rappel de BIOS est visible ; plugin désactivé, les jeux restent. Se fait avec P6-25b. | Windows | [#148](https://github.com/jezoock/mire/pull/148) |  |
| P6-30 | Thèmes Mur d'affiches, Salon (sur une télé, à trois mètres, à la manette) et Liste compacte ; textes anglais. | Tous | [mire-addons#65](https://github.com/jezoock/mire-addons/pull/65) |  |
