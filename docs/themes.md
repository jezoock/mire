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
Les thèmes avec leur propre code viendront avec P4-27 (D-23).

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
