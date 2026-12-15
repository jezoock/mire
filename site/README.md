# Site de présentation de Mire

Site statique, sans construction : du HTML, une feuille de style et un petit script. Il est publié sur GitHub Pages par
le workflow `.github/workflows/pages.yml` à chaque changement de `site/` sur `main`.

| Fichier | Rôle |
| --- | --- |
| `index.html` | Page en français. |
| `en/index.html` | Page en anglais : même structure, mêmes ancres de section traduites. |
| `style.css` | Mise en page. Les couleurs sont celles de la palette « Écran éteint » (`src/renderer/palettes/ecran/`). |
| `script.js` | Aperçus des palettes (galerie) et boutons « Copier ». La page reste complète sans lui. |
| `fonts/` | Archivo, copiée de `src/renderer/fonts/` (licence SIL OFL, `fonts/OFL.txt`). |
| `images/` | Captures de l'application en WebP, tirées de `docs/apercu.png` et des références du test de fumée (`test/e2e/__screenshots__/`). |
| `favicon.svg` | Les sept barres de la mire. |

## Voir le site en local

```
python3 -m http.server 8000 -d site
```

puis ouvrir `http://localhost:8000/`.

## Publier

Une seule fois, dans les réglages du dépôt sur GitHub : **Settings → Pages → Source : GitHub Actions**. Ensuite, chaque
fusion sur `main` qui touche `site/` republie le site (ou lancer le workflow « Site » à la main, onglet Actions). Le site
est alors à l'adresse `https://jezoock.github.io/mire/`.

## Règles

- Tout texte se change dans les deux pages, en français et en anglais (décision D-11).
- Ne décrire que ce que fait Mire aujourd'hui : en cas de doute, le README et `docs/plan/inventaire-plugins.md` font foi.
- Pour remplacer une capture : la convertir en WebP (par exemple avec Pillow, qualité 86) et garder `width` et `height`
  justes dans les balises `<img>`.
- `npm run lint` et `npm run format:check` couvrent aussi ce dossier.
