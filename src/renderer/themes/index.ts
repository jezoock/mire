/**
 * Thèmes de l'interface et branchement du moteur sur la page.
 *
 * - **Mire** (thème par défaut) vient du plugin inclus `mire.theme.mire` (P5-10), reçu du processus principal avec
 *   les palettes des plugins (`palettesList`), déjà vérifié. Sans lui (plugin désactivé ou thème invalide), l'interface
 *   garde un repli minimal du même identifiant (`FALLBACK_THEME`), pour rester utilisable ;
 * - **Papier**, thème d'essai très différent (P4-11 : palette claire, polices à empattements, rangées de vignettes,
 *   menu en haut, fond dessiné), vérifie que les composants sont assez souples. C'est un dossier `themes/papier/`
 *   (copié tel quel dans `dist/renderer/themes/`) : son `theme.json`, lu et vérifié ici, et ses fichiers, désignés par
 *   des chemins relatifs à ce dossier ;
 * - les thèmes des autres plugins actifs suivent, sans fichiers (le processus principal les retire).
 */
import { CORE_THEMES, DEFAULT_THEME, isCorePalette, validateTheme } from '@mire/shared';
import type { PluginTheme } from '@mire/shared/ipc';
import { documentHost, paletteHref } from '@mire/ui/palettes';
import papier from './papier/theme.json' with { type: 'json' };
import { sharedScope } from './engine.ts';
import type { ThemeEntry, ThemeHost } from './engine.ts';

export { createThemeEngine, activeTheme, sharedScope, DEFAULT_PAGE_LAYOUT } from './engine.ts';
export type { ActiveTheme, ThemeEngine, ThemeEntry, ThemeHost, ThemeLoad, ThemeScope } from './engine.ts';

/** Lit les `theme.json` intégrés ; un thème invalide est écarté (avec un message dans la console). */
export function readThemes(sources: Readonly<Record<string, unknown>>, base = 'themes'): ThemeEntry[] {
  const out: ThemeEntry[] = [];
  for (const [id, data] of Object.entries(sources)) {
    const r = validateTheme(data, id);
    if (r.ok) out.push({ theme: r.theme, base: `${base}/${id}` });
    else console.error(`Thème « ${id} » ignoré : ${r.errors.join(', ') || 'fichier invalide'}`);
  }
  return out;
}

/** Repli du thème Mire quand son plugin n'est pas là : la mise en page par défaut, la palette des réglages. */
export const FALLBACK_THEME = {
  format: 1,
  id: DEFAULT_THEME,
  name: { key: 'themes.mire.name' },
  description: { key: 'themes.mire.description' },
} as const;

export const BUILTIN_THEMES: readonly ThemeEntry[] = readThemes({ [DEFAULT_THEME]: FALLBACK_THEME, papier });

/**
 * Thèmes connus : ceux de l'interface, puis ceux des plugins. Le thème Mire d'un plugin prend la place du repli ; un
 * thème des plugins ne remplace jamais Papier. Chaque thème reçu est vérifié de nouveau (un thème invalide est écarté).
 */
export function mergeThemes(builtin: readonly ThemeEntry[], plugins: readonly PluginTheme[]): ThemeEntry[] {
  const fromPlugins = readThemes(Object.fromEntries(plugins.map((p) => [p.theme.id, p.theme])), 'plugins').filter(
    (e) => !CORE_THEMES.includes(e.theme.id) && !e.theme.images && !e.theme.sounds && !Object.values(e.theme.fonts ?? {}).some((f) => f.file),
  );
  const byId = new Map(fromPlugins.map((e) => [e.theme.id, e]));
  const out = builtin.map((e) => byId.get(e.theme.id) ?? e);
  return [...out, ...fromPlugins.filter((e) => !builtin.some((b) => b.theme.id === e.theme.id))];
}

/**
 * La page réelle : les portées habillées (l'hôte des pages et celui de l'accueil, P4-12), les feuilles de palettes du
 * `<head>` (celles des plugins sont fabriquées par le chargeur de palette), `FontFace` et `Audio`.
 */
export function documentThemeHost(scopes: HTMLElement | readonly HTMLElement[], doc: Document = document): ThemeHost {
  const palettes = documentHost(doc);
  const list = Array.isArray(scopes) ? scopes : [scopes as HTMLElement];
  return {
    scope: list.length === 1 ? (list[0] as HTMLElement) : sharedScope(list),
    hasTokens: (id) => palettes.hasTokens(id),
    // Palette d'un plugin (P5-02) : sa feuille est fabriquée par le chargeur de palette quand le plugin est actif ;
    // absent, la portée garde les jetons de la palette des réglages, sans écran cassé, et la retrouve avec lui.
    addTokens: (id, onReady, onError) => (isCorePalette(id) ? palettes.addTokens(id, paletteHref(id), onReady, onError) : onReady()),
    async loadFont(family, url) {
      try {
        const face = new FontFace(family, `url("${url}")`);
        doc.fonts.add(await face.load());
        return true;
      } catch {
        return false;
      }
    },
    absolute: (url) => new URL(url, doc.baseURI).href,
    playSound(url) {
      const audio = new Audio(url);
      audio.volume = 0.4;
      audio.play().catch(() => {});
    },
  };
}
