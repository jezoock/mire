# Habillage du cœur et palettes

L'interface de Mire est habillée par l'**habillage du cœur** (`packages/ui/src/theme/`), écrit sur le moteur SCSS de
dot-stash. Ses couleurs viennent d'une **palette** : un simple fichier de jetons, sans code (D-17, P4-02). Les
**thèmes des pages** (`theme.json`, P4-11) dessinent les pages : ils choisissent une palette, des polices, un fond et
une mise en page parmi les composants de Mire. Ce document décrit les deux, et la façon dont l'habillage lit une
palette.

## Une palette

Une palette est un dossier `palettes/<id>/` qui contient deux fichiers :

- `<id>.css` : une seule règle, `[data-palette='<id>'] { … }`, qui donne une valeur aux jetons listés plus bas ;
- `palette.json` : ses métadonnées.

```json
{
  "name": "palettes.ecran",
  "background": "#1F2321",
  "scheme": "dark"
}
```

| Champ | Rôle |
| --- | --- |
| `name` | Clé de son nom dans les catalogues de textes (`palettes.<id>`, en français et en anglais). |
| `background` | Couleur de fond de la fenêtre avant l'affichage de l'interface (`#rrggbb`) : la même que `--bg`. Le processus principal la lit au lancement et à chaque changement de palette. |
| `scheme` | `dark` ou `light` : la même valeur que `color-scheme` dans le fichier de jetons. |

L'identifiant (`<id>`) ne contient que des minuscules, des chiffres et des tirets. Le réglage de l'apparence
(`ui.theme` dans la configuration) contient l'identifiant de la palette, ou `auto`.

### Palettes du cœur

Les palettes du cœur sont dans `src/renderer/palettes/`, copiées par la construction dans `dist/renderer/palettes/` ;
les autres sont des plugins (section suivante).

| Id | Nom | Mode | Où |
| --- | --- | --- | --- |
| `ecran` | Écran éteint (par défaut) | sombre | cœur |
| `contraste` | Contraste élevé | sombre | cœur |
| `jour` | Plein jour | clair | plugin `mire.palette.jour` (à installer) |
| `minuit` | Minuit | sombre | plugin `mire.palette.minuit` (à installer) |
| `velours` | Velours | sombre | plugin `mire.palette.velours` (à installer) |

« Automatique » retient `jour` quand le système est en mode clair, `ecran` sinon (`AUTO_PALETTES` de
`@mire/shared`), et suit les changements du système sans recharger la page. Sans le plugin Plein jour, il garde
`ecran` en mode clair, sans message.

### Palettes des plugins (P5-02)

Un plugin de données (`level: "data"`) apporte une palette par la contribution `palettes` de son manifeste :

```json
{ "contributes": { "palettes": [{ "id": "jour", "file": "palettes/jour.json" }] } }
```

Le fichier est une **donnée**, jamais du CSS :

```json
{ "scheme": "light", "tokens": { "bg": "#f1efe8", "bg-rail": "#e7e4db", "…": "…", "ring-mix": "58%", "mire-edge": "1px", "mono-mix": "62%" } }
```

- `scheme` : `light` ou `dark` (donne `color-scheme`) ;
- `tokens` : les jetons de la section suivante, sans `--`. Forme de chaque valeur : couleur `#rrggbb` (tous les jetons
  sauf ceux qui suivent, et `ring-from`), pourcentage entier de `0%` à `100%` (`ring-mix`, `mono-mix`), longueur
  entière de `0px` à `8px` (`ring-w`, `mire-edge`). Un jeton obligatoire absent ou mal formé refuse la palette ; un
  jeton facultatif mal formé ou un nom inconnu est ignoré. Le fond de la fenêtre est le jeton `bg` ;
- l'identifiant de la palette est celui de la contribution (minuscules, chiffres, tirets) : c'est lui que retiennent
  le réglage `ui.theme` et un thème. `ecran` et `contraste` ne peuvent pas être remplacés ;
- le nom est le texte `palettes.<id>.name` des catalogues du plugin (`i18n/fr.json`, `i18n/en.json`).

Le processus principal vérifie les données (`src/main/plugins/palettes.ts`) ; l'interface revérifie chaque jeton et
fabrique elle-même la feuille (`[data-palette="<id>"]`, une propriété par jeton, par le CSSOM). Chaque palette d'un
plugin actif a sa feuille : elle s'applique à la page, aux aperçus des Réglages et aux thèmes.

**Palette absente** (plugin pas encore installé, désactivé ou désinstallé) : la page affiche la palette par défaut
et un message simple ; le réglage est gardé, et la palette revient avec son plugin. Un thème qui désigne une palette
absente garde, sur les pages, les jetons de la palette des réglages (pas d'échec, pas de mode secours).

## Jetons qu'une palette peut définir

Toutes les couleurs sont en `#rrggbb`. La liste fait foi dans `@mire/shared` (`PALETTE_TOKENS`,
`PALETTE_OPTIONAL_TOKENS`) ; `npm test` vérifie que chaque palette du cœur la respecte.

### Obligatoires

| Jeton | Rôle |
| --- | --- |
| `color-scheme` | `dark` ou `light` (propriété CSS : barres de défilement, contrôles natifs). |
| `--bg` | Fond de la page. |
| `--bg-rail` | Fond du menu principal. |
| `--surface` | Fond des blocs (cartes, panneaux, champs). |
| `--surface-2` | Fond des boutons et des blocs dans un bloc. |
| `--line` | Bordures discrètes, séparateurs. |
| `--line-strong` | Bordures des boutons et des champs. |
| `--text` | Texte. |
| `--muted` | Texte secondaire. |
| `--ink` | Texte posé sur une barre de la mire (accueil, pastilles). |
| `--bar-white`, `--bar-yellow`, `--bar-cyan`, `--bar-green`, `--bar-magenta`, `--bar-red`, `--bar-blue` | Les sept barres de la mire : chaque section prend la sienne comme accent. |
| `--ring-mix` | Part de l'accent dans sa version lisible (`--ring`), le reste en noir : `100%` sur un fond sombre, moins sur un fond clair (`58%` pour Plein jour). |

### Facultatifs

Leur valeur par défaut est dans l'habillage (`packages/ui/src/theme/_palettes.scss`).

| Jeton | Par défaut | Rôle |
| --- | --- | --- |
| `--ring-w` | `3px` | Épaisseur de l'anneau de focus. |
| `--ring-from` | aucune | Couleur imposée à l'anneau de focus et aux textes accentués, quelle que soit la section (Contraste élevé : `#FFE600`). |
| `--mire-edge` | `0px` | Liseré autour de la mire de l'accueil (Plein jour : `1px`), dans la couleur `--line`. |
| `--mono-mix` | `100%` | Part de la couleur des monogrammes de vignettes, le reste en noir (Plein jour : `62%`). |

Une palette ne définit rien d'autre : ni règle sur un élément, ni jeton `--ds-…` du moteur.

### Valeurs des palettes fournies

Les palettes du cœur (`src/renderer/palettes/<id>/<id>.css`) et celle du thème d'exemple
(`docs/exemples/theme-exemple/palette.json`). Un tiret : jeton facultatif non défini, la valeur par défaut s'applique.
`npm test` (`test/docs/themes.test.ts`) vérifie que ce tableau et la liste des jetons ci-dessus suivent le code. Les
palettes Plein jour, Minuit et Velours sont des plugins du dépôt `jezoock/mire-addons` (`palettes/<id>.json`).

| Jeton | `ecran` | `contraste` | `exemple` |
| --- | --- | --- | --- |
| `color-scheme` | `dark` | `dark` | `dark` |
| `--bg` | `#1f2321` | `#000000` | `#16202c` |
| `--bg-rail` | `#1a1d1c` | `#000000` | `#111923` |
| `--surface` | `#282d2a` | `#141414` | `#1e2a38` |
| `--surface-2` | `#323834` | `#222222` | `#273545` |
| `--line` | `#3b423d` | `#8a8a8a` | `#33435a` |
| `--line-strong` | `#59625b` | `#d0d0d0` | `#6a7f99` |
| `--text` | `#eeefea` | `#ffffff` | `#eef2f7` |
| `--muted` | `#a4aba4` | `#e0e0e0` | `#a9b6c6` |
| `--ink` | `#171a18` | `#000000` | `#0f151d` |
| `--bar-white` | `#e9e7df` | `#ffffff` | `#e6eaf0` |
| `--bar-yellow` | `#f1d347` | `#ffe600` | `#f2cf5b` |
| `--bar-cyan` | `#46d3d6` | `#00f0ff` | `#5fd0e0` |
| `--bar-green` | `#67cf66` | `#00e676` | `#74d38a` |
| `--bar-magenta` | `#dc62dc` | `#ff40ff` | `#e08ae6` |
| `--bar-red` | `#ee5a55` | `#ff3b30` | `#f47f78` |
| `--bar-blue` | `#6e88f7` | `#5c8dff` | `#8fa8ff` |
| `--ring-mix` | `100%` | `100%` | `100%` |
| `--ring-w` | – | `4px` | – |
| `--ring-from` | – | `#ffe600` | – |
| `--mire-edge` | – | – | – |
| `--mono-mix` | – | – | – |

## Comment l'habillage lit une palette

- `index.html` lie la feuille de l'habillage (`ui/mire-ui.css`), puis les palettes du cœur, dans cet ordre : à
  spécificité égale, la palette l'emporte sur les valeurs par défaut des jetons facultatifs.
- `<html data-palette="…">` désigne la palette affichée. Le **chargeur de palette** (`@mire/ui/palettes`) change cet
  attribut : la bascule est immédiate, sans rechargement. Une palette du cœur qui n'est pas liée par la page voit sa
  feuille ajoutée à la première demande ; elle n'est affichée qu'une fois chargée. Les palettes des plugins ont une
  feuille fabriquée par le chargeur (voir plus haut).
- Un bloc peut porter sa propre palette (`data-palette` : aperçus des réglages, page de démonstration) : les jetons
  de la palette, et ceux du moteur qui en dérivent, s'y appliquent.
- L'habillage règle le moteur de dot-stash une fois pour toutes (`theme/_tokens.scss`) : ses couleurs
  (`$colors`, `--ds-color-…`) sont des références aux jetons des palettes (`var(--bg)`, `var(--text)`…) et à
  l'accent de la section (`var(--ring)`, calculé par la feuille de la coquille, `mire-app/_shell.scss`). Les jetons du moteur qui en dépendent sont
  redéclarés là où ces valeurs changent (`body`, mini-lecteur, lecteurs plein écran, blocs `[data-palette]`).

Correspondance des couleurs du moteur :

| Couleurs de dot-stash | Jetons de Mire |
| --- | --- |
| `primary` | `--text` (action principale, comme `.btn-primary`), `--surface-2` (`light`) |
| `secondary` | `--muted`, `--line` (`light`), `--text` (`darker`) |
| `gray` (`white` → `black`) | `--bg`, `--surface`, `--surface-2`, `--line`, `--line-strong`, `--muted`, `--text` |
| `status` | barres de la mire, assombries par `--ring-mix` (`info` : bleu, `success` : vert, `warning` : jaune, `error` : rouge) |
| `input` (cases, interrupteurs) | `--line-strong`, `--line`, `--muted`, accent `--ring` une fois coché |
| focus | `--ring`, épaisseur `--ring-w` |

## L'habillage du cœur

`packages/ui/src/theme/` :

| Fichier | Contenu |
| --- | --- |
| `_tokens.scss` | Réglages du moteur : couleurs (ci-dessus), anneau de focus, police (`--font`), échelles agrandies pour la lecture à distance (texte de base à 18 px, de 15 à 56 px ; espacements de 6 à 80 px ; arrondis de Mire). Chargé en premier par toute la feuille. |
| `_base.scss` | Animations du moteur (`spin`), texte pour lecteurs d'écran, redéclaration des jetons dérivés. |
| `_palettes.scss` | Valeurs par défaut des jetons facultatifs des palettes. |
| `components/_trigger.scss` | Contrôles (`ds-trigger`) : `.ds-button` (tailles `xs` à `xl`, styles `stl-1` à `stl-3`, `rounded`, `shadow`), `.ds-link`, `.ds-control` ; anneau de focus de Mire au clavier et à la manette. |
| `index.scss` | Assemble l'habillage, avec les habillages du thème `default` de dot-stash pour les autres composants `ds-*` utilisés : ils ne lisent que les jetons du moteur, qui sont ici ceux de Mire. |

Les composants `mire-*` ont leur feuille à côté de leur code ; `packages/ui/src/styles/index.scss` assemble le tout.
La coquille (`mire-app/_shell.scss`), le menu, l'en-tête et l'aide de la manette, repris de l'ancienne feuille
`styles.css` (P4-24a1), lisent directement les jetons des palettes.

## Contrastes

« Contraste élevé » est vérifiée par `npm test` (`test/ui/palettes.test.ts`), avec les rapports mesurés :

- texte et texte secondaire sur le fond et les surfaces : au moins 7:1 (12,05:1 au plus bas) ;
- anneau de focus sur le fond et les surfaces : au moins 3:1 (12,55:1 au plus bas), épaisseur 4 px ;
- bordures sur le fond et les surfaces : au moins 3:1 (4,61:1 au plus bas) ;
- couleurs des sections, en texte sur le fond et les surfaces, et sous l'encre des barres : au moins 4,5:1 (5,19:1
  au plus bas).

## Thèmes des pages (`theme.json`)

Un thème sans code (D-17) dessine les pages et l'accueil : la vue de page (`mire-page-view`) avec ses cartes, ses
rangées et ses grilles, et l'accueil (`mire-home-view`, P4-12) avec son horloge, ses barres et ses rangées. Les écrans
du cœur (Centre, Réglages, explorateur, lecteurs) et le menu gardent l'habillage du cœur et la palette des réglages.
Les thèmes avec leur propre code (D-23) ont leur section plus bas, « Thèmes avec leur propre code ».

**Portée du thème** : le moteur habille deux hôtes, `<mire-page>` et `<mire-home>`, avec les mêmes valeurs (une portée
commune, `sharedScope` de `src/renderer/themes/engine.ts`) : palette (`data-palette`), polices, fond (`data-theme`,
propriétés CSS). Rien n'est posé sur `<mire-app>` ni sur la vue des écrans, qui affiche aussi les écrans du cœur.

Un thème est un dossier `<id>/` : son `theme.json`, et ses fichiers (polices, images, sons), désignés par des chemins
relatifs à ce dossier. Le schéma (`THEME_SCHEMA`) et la lecture (`validateTheme`, `parseTheme`) sont dans
`@mire/shared` (`theme.ts`).

```json
{
  "format": 1,
  "id": "papier",
  "name": { "key": "themes.papier.name" },
  "description": { "key": "themes.papier.description" },
  "palette": "jour",
  "fonts": { "body": { "family": "Georgia, serif" }, "heading": { "file": "fonts/titre.woff2", "family": "serif" } },
  "images": { "background": "images/fond.svg" },
  "sounds": { "move": "sons/deplacement.wav" },
  "menu": { "position": "top" },
  "home": { "layout": "grid" },
  "page": { "layout": "rows", "card": "thumbnail", "size": "l", "background": "image" }
}
```

Seuls `format`, `id` et `name` sont obligatoires. Un champ inconnu refuse le thème. La dernière colonne donne ce qui
s'applique quand le champ est absent (`activeTheme` et `DEFAULT_PAGE_LAYOUT` de `src/renderer/themes/engine.ts`).

| Champ | Rôle | Sans le champ |
| --- | --- | --- |
| `format` | Version du format : `1`. | obligatoire |
| `id` | Identifiant (minuscules, chiffres, tirets) : le nom du dossier, et celui de la contribution `themes` d'un plugin. Il ne doit pas reprendre celui d'un thème intégré (`mire`, `papier`). | obligatoire |
| `name`, `description` | Un texte, ou une clé des catalogues de textes (`{ "key": "themes.<id>.name" }`). Dans un plugin, la clé est cherchée dans ses propres catalogues (`i18n/fr.json`, `i18n/en.json`). | `name` obligatoire ; pas de description |
| `palette` | Palette posée sur les pages seulement (`data-palette` de `<mire-page>`) : une palette du cœur, ou celle d'un plugin (le même plugin peut l'apporter, contribution `palettes`). | la palette des réglages |
| `fonts.body`, `fonts.heading` | Police du texte et des titres : un fichier du thème (`woff2`, `woff`, `ttf`, `otf`), chargé par `FontFace`, et des familles de repli (`family`), ou seulement des familles du système. | la police de Mire |
| `images.background`, `images.logo` | Images du thème (`svg`, `png`, `jpg`, `webp`, `avif`, `gif`). | aucune |
| `sounds.move`, `sounds.select`, `sounds.back` | Sons (`ogg`, `opus`, `wav`, `mp3`, `m4a`) : `move` quand le focus passe d'une carte à l'autre, `select` à l'ouverture d'un regroupement, `back` au retour d'un niveau. | aucun son |
| `menu.position` | Place du menu (`left`, `right`, `top`, `bottom`) ; elle l'emporte sur celle des réglages tant que le thème est choisi. | celle des réglages |
| `home.layout` | Mise en page de l'accueil : `rows` (la mire en bandes, les rangées défilantes) ou `grid` (la mire en tuiles, les rangées en grilles). L'accueil suit aussi `page.card` (carte de « Reprendre » et des rangées), `page.size` et le fond `image`. | `rows` |
| `page.layout` | `grid` : grilles de cartes ; `rows` : chaque regroupement du dernier niveau devient une rangée de ses premiers éléments. Une page dont le `display` vaut `rows` est toujours en rangées. | `grid` |
| `page.card` | `auto` (la carte qu'indique le `display` de la page : affiches, vignettes, lignes), ou `poster`, `thumbnail`, `line`. | `auto` |
| `page.size` | Taille des cartes : `s`, `m`, `l`. | `m` |
| `page.background` | `none`, `backdrop` (l'image de fond de l'élément sélectionné, en fondu) ou `image` (`images.background`, répétée ; ce fichier est alors obligatoire). | `none` |

Un chemin qui sortirait du dossier du thème (`..`, chemin absolu, adresse, lecteur Windows, `\`) est refusé, comme
une extension qui ne correspond pas au rôle du fichier. Les familles de polices n'admettent que des lettres, chiffres,
espaces, virgules, tirets et guillemets.

### Thèmes intégrés et thèmes des plugins

Papier est dans `src/renderer/themes/`, copié dans `dist/renderer/themes/` : ses fichiers sont des fichiers de la page
(`'self'` dans la CSP, qui ne change pas). Le thème Mire est un plugin inclus (P5-10) ; les plugins actifs apportent
les autres (contribution `themes`).

| Id | Nom | Rôle |
| --- | --- | --- |
| `mire` | Mire (par défaut) | L'apparence de Mire : grilles, carte indiquée par la page, palette des réglages, fond de l'élément sélectionné. Plugin inclus `mire.theme.mire` (`plugins/mire.theme.mire/theme.json`). Sans lui (désactivé, invalide), l'interface garde un repli « Mire (de base) » : même identifiant, mise en page par défaut, sans mode secours. |
| `papier` | Papier | Thème d'essai, très différent : palette claire, polices à empattements, rangées de vignettes, grandes cartes, menu en haut, fond dessiné, son de déplacement. Aucun plugin ne le remplace. |

Un thème de plugin est lu par le processus principal (fichier désigné par le manifeste, sous le dossier du plugin,
taille bornée), vérifié par le schéma ci-dessus, puis transmis à l'interface avec les palettes des plugins ; un thème
invalide est ignoré, avec une entrée dans la console du processus principal. Son nom et sa description sont des clés
des textes du plugin (`themes.<id>.name`) ou des textes. **Limite actuelle** : les fichiers d'un thème de plugin
(polices, images, sons) ne sont pas encore servis à l'interface ; ces champs sont ignorés (les familles de polices de
repli restent). Seul le plugin `mire.theme.mire` peut apporter le thème `mire`.

Le réglage `ui.pageTheme` (Réglages, Apparence, « Thème des pages ») contient l'identifiant du thème ; un identifiant
inconnu revient au thème Mire. Le changement s'applique sans redémarrage.


## Créer un thème

Un thème se publie comme un **plugin de données** (`level: "data"`) : un dossier sans aucun code, qui apporte son
`theme.json` (contribution `themes`) et, s'il le veut, sa palette (contribution `palettes`). Le dossier
`docs/exemples/theme-exemple/` est un plugin complet, prêt à copier :

| Fichier | Contenu |
| --- | --- |
| `mire-plugin.json` | Manifeste : identifiant `com.exemple.theme`, niveau `data`, contributions `themes` (`exemple`, fichier `theme.json`) et `palettes` (`exemple`, fichier `palette.json`). |
| `theme.json` | Le thème : palette `exemple`, polices du système, menu à gauche, accueil en rangées, grandes affiches en grille, fond de l'élément sélectionné. |
| `palette.json` | Une palette sombre bleu nuit (valeurs plus haut). Ses contrastes passent le niveau AA : texte au moins 4,5:1 sur le fond et les surfaces, bordures des boutons et des champs au moins 3:1. |
| `i18n/fr.json`, `i18n/en.json` | Les textes : `plugin.name`, `plugin.description`, `themes.exemple.name`, `themes.exemple.description`, `palettes.exemple.name`. |

`npm test` (`test/docs/themes.test.ts`) valide ce dossier avec le validateur du SDK et la lecture de `theme.json`, et
recalcule ses contrastes : l'exemple suit toujours le format.

### Pas à pas

1. **Copier l'exemple.** Copier `docs/exemples/theme-exemple/` tel quel, dans un dossier à soi ou dans un clone du
   dépôt de plugins.
2. **Changer les identifiants.** L'identifiant du plugin (`id` de `mire-plugin.json`) : un nom à l'envers d'un domaine
   ou d'un compte à soi (`org.monsite.theme-velours`), jamais `mire.`, réservé au dépôt officiel. L'identifiant du
   thème : `id` de `theme.json`, `id` de la contribution `themes`, et les clés `themes.<id>.…` des deux catalogues.
   Celui de la palette, s'il y en a une : `palette` de `theme.json`, `id` de la contribution `palettes`, et la clé
   `palettes.<id>.name`. Un identifiant de palette ne peut pas être `ecran` ni `contraste`.
3. **Dessiner.** Changer `theme.json` (champs plus haut) et les couleurs de `palette.json` (jetons plus haut, tous les
   obligatoires sont à donner). Ajouter des polices, images ou sons dans le dossier du plugin, désignés par des chemins
   relatifs au dossier de `theme.json`. Écrire les textes en français et en anglais.
4. **Valider.** `npx mire-plugin validate <dossier>` (outil du SDK, `packages/plugin-sdk/README.md`) vérifie le
   manifeste, les fichiers déclarés et les textes ; il rend 0 si le plugin est valide. Vérifier aussi les contrastes
   de la palette : au moins 4,5:1 pour le texte (`--text`, `--muted`, couleurs des sections) sur `--bg`, `--bg-rail`,
   `--surface` et `--surface-2`, et pour `--ink` sur chaque barre ; au moins 3:1 pour `--line-strong`.
5. **Installer en local.** Copier le dossier dans les données de Mire, sous `plugins/<identifiant du plugin>/<version>/`
   (par exemple `plugins/org.monsite.theme-velours/1.0.0/`). Un plugin posé là à la main est activé au lancement
   suivant. Pour essayer sans toucher à ses propres données, lancer Mire avec `MIRE_USER_DATA=<dossier>`. La palette
   apparaît dans Réglages, Apparence, et le thème rejoint la liste « Thème des pages » (P5-10) : il s'applique dès qu'on
   le choisit. Le test de fumée fait de même avec l'exemple (`MIRE_USER_DATA` temporaire, thème choisi dans les
   Réglages, page Films) : voir la capture `test/e2e/__screenshots__/page-exemple-films.png`. Rappel : les fichiers d'un
   thème de plugin (polices, images, sons) ne sont pas encore servis (voir « Thèmes intégrés et thèmes des plugins »).
6. **Publier.** Proposer le plugin dans un dépôt de plugins : le dépôt officiel `jezoock/mire-addons`, ou un dépôt à
   soi. La marche à suivre (dossier, version, publication de l'index) est dans `docs/ecrire-un-plugin.md` de
   `jezoock/mire-addons`.

## Thèmes avec leur propre code

Un thème de données (sections précédentes) choisit parmi des mises en page que Mire sait dessiner. Quand cela ne suffit
pas (une autre façon de ranger la bibliothèque, un autre agencement, des animations, une navigation à soi), un thème peut
**apporter son propre code** (D-23, P4-27) : une petite page web, que Mire affiche à la place de l'accueil et des pages,
dans un cadre isolé. Le thème ne touche à rien de Mire : il pose des questions à une API (lire les pages, ouvrir un
élément, piloter la lecture…) et dessine ce qu'il reçoit.

Deux dossiers d'exemple, dans `examples/themes/` (ni dans l'installateur, ni publiés) :

| Dossier | Rôle |
| --- | --- |
| `examples/themes/modele/` | **Le modèle de départ** : le plus petit thème qui marche (une cinquantaine de lignes, sans bibliothèque). Les exemples de code de ce guide en viennent. |
| `examples/themes/org.example.theme.etagere/` | **Un thème complet**, très différent du thème Mire : un index des pages à gauche, une étagère de couvertures qui défile, le détail dessous ; il parcourt toute la bibliothèque (regroupements, tranches suivantes), ouvre un film, une musique ou un jeu, se joue au clavier, à la souris et à la manette, et parle français et anglais. |

Chacun est un plugin complet (manifeste, textes, code, `package.json`, tests), prêt à devenir un plugin à publier.
`npm test` valide les deux (`test/examples/themes.test.ts`), et le test de fumée installe Étagère dans un dossier de
données temporaire pour le parcourir (`test/e2e/theme-example.e2e.js`).

### Le plugin

Un thème avec code est un plugin de niveau `code` dont la contribution `themes` désigne, en plus de `theme.json`, une
page d'entrée (`entry`). Son `theme.json` n'a besoin que de `format`, `id` et `name` : le thème dessine tout.

```json
{
  "id": "org.example.theme.modele",
  "version": "1.0.0",
  "engines": { "mire": "^1.0.0" },
  "level": "code",
  "contributes": { "themes": [{ "id": "modele", "file": "theme.json", "entry": "web/index.html" }] },
  "i18n": "i18n/"
}
```

| Chemin | Contenu |
| --- | --- |
| `mire-plugin.json`, `theme.json` | Manifeste et thème, comme plus haut. |
| `i18n/fr.json`, `i18n/en.json` | Les textes : ceux du plugin (`plugin.name`, `themes.<id>.name`…) et ceux de l'interface du thème (`ui.…`). |
| `web/index.html`, `web/app.mjs`, `web/style.css` | La page d'entrée et son code. Tout ce que la page charge vient de ce dossier. |
| `web/mire-theme-client.mjs` | Le client de l'API des thèmes (`@mire/plugin-sdk/theme`), un seul module sans dépendance : `npm run client` le reconstruit depuis le dépôt de Mire (`scripts/theme-client.mjs`) ; hors du dépôt, copier `theme-client.js` et `theme-api.js` du dossier `dist/` du paquet `@mire/plugin-sdk` (le premier importe le second), ou les assembler avec un empaqueteur. |
| `web/catalogs.mjs` | Les textes de `ui` en JavaScript, fabriqués par `npm run texts` (voir « Les textes »). |
| `package.json`, `test/` | Scripts (`validate`, `client`, `texts`, `test`) et tests `node --test`. |

Les fichiers servis ont un type connu (`.html`, `.mjs`, `.js`, `.css`, `.json`, images, polices, sons et vidéos courants) :
tout autre fichier est refusé. Un lien symbolique est refusé, un fichier pèse 32 Mio au plus.

### Ce que le thème peut et ne peut pas faire

Le cadre est une page web isolée : `sandbox="allow-scripts"` seul, une origine opaque, **ni `window.api`, ni accès à la
page de Mire**, ni disque, ni réseau par défaut. Sa politique de sécurité (CSP) :

- scripts, styles, polices, images et médias : seulement ceux du dossier du thème (`mire-theme://<id du thème>/…`) ;
  **ni script ni style en ligne** (balise `<script>` ou `<style>` sans fichier, attribut `style="…"`), ni `eval`.
  Régler `element.style.xxx` en JavaScript est permis ;
- **aucune requête**, pas même vers son propre dossier : un `fetch` ou l'import d'un fichier JSON est refusé. Seuls les
  hôtes déclarés dans `permissions.hosts` du manifeste sont permis, en `https`, et le Centre les montre avant
  l'installation ;
- aucune bibliothèque chargée depuis Internet : une bibliothèque se copie dans le dossier du thème.

Le thème ne voit ni chemin ni adresse : un élément est désigné par un **identifiant opaque**, valable le temps de la
page du thème ; ses images viennent d'adresses que Mire délivre (`images`). Un thème qui ne se connecte pas dans les
8 secondes, ou que Mire refuse, déclenche le mode secours de Mire (`docs/architecture.md`) : il ne reste pas affiché à vide.

### Cycle de vie

1. **Affichage.** Mire charge la page d'entrée dans le cadre quand le thème est choisi (Réglages, Apparence, « Thème des
   pages ») et l'affiche à la place de l'accueil et des pages. Les écrans du cœur (Réglages, Centre, recherche,
   explorateur, sites) s'affichent à sa place ; lecteurs, messages et boîtes de dialogue passent par-dessus.
2. **Connexion.** La page appelle `connect()` : le client envoie `ready`, Mire répond par un `MessagePort`, puis la
   version de l'API servie (la 2 aujourd'hui ; un thème qui ne parle que la 1 reste servi, en lecture seule).
3. **Vie.** Le thème appelle des méthodes (`await mire.pages.list()`) et reçoit des événements (`mire.on('pages.changed',
   …)`). Il lit à la demande, une tranche à la fois, et se redessine quand un événement le dit.
4. **Caché, revenu.** Quand un écran du cœur prend sa place, il reçoit `view.changed` avec `{ visible: false }` ; ses
   actions sont alors refusées (`inactive`). Il reçoit `{ visible: true }` au retour : c'est le moment de relire ses
   réglages et de redonner le focus à un élément.
5. **Rechargé, remplacé.** Changer de thème, ou désactiver le plugin, détruit le cadre ; le thème n'a rien à fermer. Le
   stockage du thème (voir plus bas) survit.

```js
import { connect } from './mire-theme-client.mjs';

const mire = await connect();
const { language } = await mire.app.info();
```

### L'API

Toutes les méthodes rendent une promesse ; une erreur est un `ThemeApiError` dont `code` est stable.

| Méthode | Rôle |
| --- | --- |
| `app.info()` | `{ apiVersion, language }` : la version servie et la langue de l'interface (`fr`, `en`…). |
| `pages.list()` | Les pages (`id`, `name`, `icon`, `pinned`, `order`). |
| `pages.level(page, group?, cursor?)` | Un niveau d'une page : des regroupements (`kind: 'groups'`, chacun avec son `ref`) ou des éléments (`kind: 'elements'`), `total`, et `next` : le curseur de la tranche suivante, ou `null`. Pour descendre, repasser le `ref` d'un regroupement ; pour la suite, le `next`. `null` si la page est inconnue. |
| `elements.get(id)` | Un élément : `name`, `kind` (`file`, `site`, `game`, `program`, `stream`), `tags`, `infos`, `added`, `images` (`poster`, `background`, `logo`), `unavailable`. |
| `elements.open(id)` | Ouvre, lit ou lance l'élément, comme un choix dans Mire. Vrai s'il est connu. |
| `elements.edit(id)` | Ouvre l'éditeur de ses infos, par-dessus le thème. |
| `screens.open(écran)` | Ouvre un écran du cœur : `settings`, `centre`, `search`, `explorer`. |
| `playback.state()` | La lecture en cours : `kind` (`video`, `music`, `null`), `playing`, `position`, `duration`, `volume`, `title`. |
| `playback.control(commande, valeur?)` | `pause`, `resume`, `toggle`, `seek` (secondes, 24 h au plus), `volume` (0 à 1), `next`, `previous`, `stop` ; raccourcis `pause()`, `resume()`, `seek(s)`, `volume(v)`. |
| `tags.list()`, `lists.list()` | Les étiquettes et les listes ; les éléments d'une liste : `pages.level('list:<id>')`. |
| `search(texte, { limit })` | Recherche dans la bibliothèque, par page (200 résultats au plus). |
| `storage.get/set/remove/keys` | Stockage propre au thème (voir plus bas). |
| `settings.get()` | Les réglages déclarés par le plugin, sans les secrets, les chemins ni les adresses. |

Événements (`mire.on(nom, fonction)` rend la fonction de désabonnement) : `pages.changed`, `lists.changed`,
`language.changed` (à relire), `playback.changed` (relire `playback.state()`), `view.changed` (`{ visible }`), `input`.

Codes d'erreur : `invalid-args`, `unknown-method`, `too-large`, `busy` (16 appels en cours au plus), `not-found`,
`failed`, `inactive` (le thème n'est pas affiché), `no-input` (ouvrir un élément, son éditeur ou un écran du cœur demande
une entrée de l'utilisateur dans les 2 secondes : un thème ne peut pas le faire de lui-même), `quota` (stockage plein).
Un thème attrape ces erreurs et le dit simplement à l'utilisateur ; la page n'a rien à signaler à Mire.

Le modèle de départ liste les pages, entre dans les regroupements, puis ouvre un élément :

```js
async function open(element) {
  status.textContent = t('opening', { name: element.name });
  const ok = await mire.elements.open(element.id).catch(() => false);
  status.textContent = ok ? '' : t('failed', { name: element.name });
}

// Un niveau d'une page : des regroupements (on y entre) ou des éléments (on les ouvre). Ce modèle ne lit que la
// première tranche (`level.next` donne la suivante : voir l'exemple Étagère) et ne sait pas remonter d'un niveau :
// choisir de nouveau la page y ramène.
async function show(page, from, group = null) {
  const level = await mire.pages.level(page.id, group);
  const cards =
    level?.kind === 'groups'
      ? level.groups.map((g) => button(`${g.name} (${g.count})`, () => show(page, from, g.ref)))
      : (level?.elements ?? []).map((e) => button(e.name, () => open(e)));
  list.replaceChildren(...cards);
  if (!cards.length) list.textContent = t('empty');
  for (const b of pagesNav.querySelectorAll('button')) b.ariaCurrent = String(b === from);
}

for (const page of await mire.pages.list()) {
  const b = button(page.name, () => show(page, b));
  pagesNav.append(b);
}
```

Le thème Étagère va plus loin : il descend dans les regroupements, lit la tranche suivante à l'approche de la fin et retrouve
sa place au retour (`examples/themes/org.example.theme.etagere/web/app.mjs`).

### Les entrées

- **Clavier et souris** : le cadre affiché reçoit le clavier et la souris de son propre document, comme une page web.
  Une touche que Mire reçoit alors que le focus n'est pas dans le cadre lui est transmise (événement `input`,
  `{ device: 'key', key }`) et le clavier lui est rendu : un thème traite donc les deux de la même façon.
- **Manette** : Mire lit la manette et transmet ses boutons au thème sur son écran (événement `input`,
  `{ device: 'pad', button, repeat }`) ; `button` est `up`, `down`, `left`, `right`, `a`, `b`, `x`, `y`, `lb`, `rb`, `lt`,
  `rt` ou `start` ; `repeat` est vrai quand le bouton est maintenu. **Affichage et le bouton central restent au cœur** et
  ouvrent les Réglages (on peut toujours changer de thème) ; la combinaison du mode secours (Affichage + Menu) et
  `Ctrl+Maj+E` aussi : un thème ne peut pas les avaler.
- **Retour** : sur l'écran du thème, B et Échap vont au thème. Les écrans du cœur, boîtes de dialogue et lecteurs affichés
  par-dessus traitent leur retour eux-mêmes ; en fermant un lecteur, le thème reprend la main à la touche suivante.

Le modèle déplace le focus de la même façon pour le clavier et pour la manette (le navigateur ne déplace pas le focus avec
les flèches) :

```js
const MOVES = { up: -1, left: -1, down: 1, right: 1 };
function move(direction) {
  const all = [...document.querySelectorAll('button')];
  const i = all.indexOf(document.activeElement);
  all[Math.min(Math.max(i + MOVES[direction], 0), all.length - 1)]?.focus();
}

mire.on('input', (input) => {
  if (input.device === 'pad' && input.button in MOVES) move(input.button);
  else if (input.device === 'pad' && input.button === 'a') document.activeElement?.click();
});
window.addEventListener('keydown', (e) => {
  const direction = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.key];
  if (!direction) return;
  e.preventDefault();
  move(direction);
});
```

### Images, stockage, réglages

- **Images** : en version 2, un élément porte `images` (`poster`, `background`, `logo`) : des adresses
  `mire-theme://<id du thème>/_core/image/<jeton>`, à mettre telles quelles dans `<img src>` ou en CSS. Elles ne sont
  délivrées que pour des images ordinaires des dossiers autorisés (pas de SVG, 16 Mio au plus). Un élément sans image n'a
  pas le champ : le thème prévoit une image de remplacement (Étagère : la première lettre).
- **Stockage** : `storage.get(clé)`, `set(clé, valeur)`, `remove(clé)`, `keys()`. Un objet JSON propre au thème, gardé par
  Mire (512 Kio et 1 000 clés au plus, clé de 128 caractères, valeurs JSON simples ; `quota` au-delà). C'est l'endroit
  d'une dernière page visitée, d'un tri choisi.
- **Réglages** : les réglages que déclare le manifeste du plugin (`settings`) se modifient dans les Réglages de Mire ;
  `settings.get()` les rend, sans les secrets, les chemins ni les adresses. À relire quand `view.changed` annonce `{ visible: true }`.

### Les textes

Un thème n'écrit aucun texte en dur : ses textes sont dans ses catalogues (`i18n/fr.json` et `i18n/en.json`, section
`messages.ui`), en français et en anglais, avec les mêmes clés et les mêmes variables (`{name}`). Le thème lit la langue
par `app.info()`, la relit à `language.changed`, et prend l'anglais quand il ne connaît pas la langue.

Le cadre ne peut pas lire un fichier JSON (la CSP interdit toute requête, import de module compris) : `npm run texts`
(`scripts/texts.mjs`, sans dépendance) en fabrique une copie en JavaScript, `web/catalogs.mjs`, que la page importe. Les
catalogues restent la source ; les tests des exemples vérifient que la copie est à jour et que chaque texte demandé existe
dans les deux langues. Les noms et les titres des éléments viennent de Mire, dans la langue de l'utilisateur.

```js
// Les catalogues de `i18n/`, copiés en JavaScript par `npm run texts` : le cadre ne peut pas lire de fichier JSON.
import catalogs from './catalogs.mjs';

const { language } = await mire.app.info();
const texts = catalogs[language] ?? catalogs.en;
const t = (key, vars = {}) => texts[key].replace(/\{(\w+)\}/g, (_, name) => vars[name] ?? '');
```

### Bonnes pratiques

**Performances** (la bibliothèque peut compter des dizaines de milliers d'éléments)

- Lire un niveau à la fois et **par tranches** : `pages.level` rend une tranche et un `next` ; lire la suivante quand le
  focus s'approche de la fin de ce qui est chargé (Étagère : à 8 cartes de la fin), jamais toute la bibliothèque d'un coup.
- **Ajouter, ne pas redessiner** : les nouvelles tranches s'ajoutent au DOM ; remplacer toute la liste à chaque
  événement fait perdre le focus et coûte cher. Garder au plus quelques centaines de nœuds si le niveau est très long.
- Images : `loading="lazy"` et `decoding="async"` sur chaque `<img>`, une taille fixée en CSS pour ne pas décaler la page
  quand elles arrivent. Éviter les ombres floues et les filtres sur de longues listes.
- Jeter les réponses périmées : numéroter chaque demande de niveau et ignorer la réponse d'une demande plus ancienne
  (l'utilisateur est déjà ailleurs). Ne pas redonner le focus après une attente si l'utilisateur a bougé entre-temps.
- Mouvements courts et désactivés avec `prefers-reduced-motion`.

**Manette et clavier**

- **Une seule logique d'entrées** pour le clavier et la manette : une table de boutons vers des actions, une fonction qui
  les traduit en commandes (Étagère : `web/navigation.mjs`, testée sans navigateur).
- Un **focus visible de loin** (contour épais, mouvement), tailles de texte lisibles à distance (rem, 20 px de base et
  plus). Le focus est un vrai focus du navigateur sur de vrais boutons : les lecteurs d'écran et la souris suivent.
- Valider et revenir **ne se répètent pas** quand le bouton est maintenu (`repeat`) ; les directions, si.
- **B remonte** d'un niveau, puis rend la main au menu du thème ; le thème ne bloque jamais l'utilisateur sans sortie.
- Un clic fabriqué par le clavier a `detail === 0` : l'ignorer évite d'ouvrir deux fois.

**Textes**

- Aucun texte en dur ; catalogues français et anglais ; phrases simples, sans jargon (le ton des messages de Mire).
- Des textes accessibles : `aria-live` pour le détail ou l'état qui change, `role="status"` pour les messages, un titre
  par région.

**Sécurité**

- Ne jamais compter sur un identifiant d'élément d'une session à l'autre : il ne vaut que le temps de la page.
- Ne rien mettre de secret dans le stockage du thème, et n'écrire aucun nom ou titre d'élément avec `innerHTML` :
  `textContent` (les noms viennent de fichiers de l'utilisateur).

### Avec ou sans bibliothèque d'interface

Le modèle n'utilise que le navigateur : c'est le plus simple, et il suffit pour beaucoup de thèmes. Pour s'appuyer sur
une bibliothèque d'interface (composants web, par exemple dot-stash ou une autre) :

1. L'installer dans le dossier du thème (`npm install <bibliothèque>`) et **copier ses fichiers construits** (script,
   feuille de style, polices) dans `web/vendor/` : la page ne peut rien charger d'ailleurs.
2. La lier dans `web/index.html`, sans script ni style en ligne :

   ```html
   <link rel="stylesheet" href="vendor/bibliotheque.css" />
   <script type="module" src="vendor/bibliotheque.js"></script>
   <script type="module" src="app.mjs"></script>
   ```

3. Vérifier qu'elle respecte la CSP : pas de `eval`, pas de requête réseau, pas de style en ligne posé par
   `setAttribute('style', …)` ni de balise `<style>` (régler `element.style.xxx` ou `adoptedStyleSheets` passe). Ses
   composants sont des éléments du DOM comme les autres : le thème les remplit avec ce que rend l'API, et traite le
   clavier et la manette comme dans le modèle.
4. Garder la navigation du thème maîtresse : les composants reçoivent le focus par les mêmes commandes que les boutons du
   modèle.

Le test de fumée du thème et `npm test` ne dépendent pas de la bibliothèque : ils ne vérifient que le dossier.

### Pas à pas

1. **Copier le modèle** : `examples/themes/modele/` dans un dossier à soi (ou, pour partir d'un thème complet,
   `examples/themes/org.example.theme.etagere/`).
2. **Changer les identifiants** : `id` du plugin (à l'envers d'un domaine à soi, jamais `mire.`), `id` du thème (dans
   `mire-plugin.json`, `theme.json`, les clés `themes.<id>.…` des deux catalogues).
3. **Dessiner et écrire** : `web/index.html`, `web/style.css`, `web/app.mjs` ; les textes dans `i18n/`, puis `npm run texts`.
4. **Le client** : `npm run client` (dans le dépôt de Mire), ou, hors du dépôt, les fichiers `theme-client.js` et
   `theme-api.js` du paquet du SDK (voir le tableau du plugin plus haut).
5. **Valider et tester** : `npx mire-plugin validate .` et `npm test`.
6. **Essayer** : copier le dossier dans les données de Mire sous `plugins/<id du plugin>/<version>/` (ou lancer Mire avec
   `MIRE_USER_DATA=<dossier>`), puis choisir le thème dans Réglages, Apparence, « Thème des pages ». Le même chemin est
   celui du test de fumée.
7. **Publier** : comme tout plugin (`docs/ecrire-un-plugin.md` de `jezoock/mire-addons`).
