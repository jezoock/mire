/**
 * Racine de composition, ressources d'un thème avec code (P4-27b) : son stockage (dans le stockage local de la fenêtre
 * de Mire, une entrée par thème, que le cadre ne voit jamais), ses réglages (ceux que son plugin déclare, lus par la
 * méthode existante `pluginsSettings`, sans les secrets, les chemins ni les adresses) et les adresses des images des éléments,
 * délivrées par le processus principal (`themesImages`).
 */
import type { ThemeSettings } from '../../../packages/plugin-sdk/src/theme-api.ts';
import { api } from '../api/index.ts';
import type { CodeThemeRef, ThemeResourcesSource } from '../themes/code/index.ts';

/** Clé du stockage local de la fenêtre qui garde le stockage d'un thème. */
export const themeStorageKey = (id: string): string => `mire.themeStorage.${id}`;

/** Types de réglages jamais montrés à un thème : un secret, un chemin de l'ordinateur, une adresse (souvent avec une clé personnelle). */
const HIDDEN_SETTINGS = new Set(['secret', 'path', 'url']);

export function themeResources(theme: CodeThemeRef): ThemeResourcesSource {
  const key = themeStorageKey(theme.id);
  return {
    storage: {
      read() {
        try {
          return localStorage.getItem(key);
        } catch {
          return null;
        }
      },
      write: (text) => localStorage.setItem(key, text),
    },
    async settings(): Promise<ThemeSettings> {
      const list = await api.pluginsSettings();
      const plugin = Array.isArray(list) ? list.find((p) => p.id === theme.plugin) : undefined;
      const out: ThemeSettings = {};
      for (const s of plugin?.settings ?? []) {
        const v = plugin!.values[s.key];
        if (!HIDDEN_SETTINGS.has(s.type) && v !== undefined) out[s.key] = Array.isArray(v) ? [...v] : v;
      }
      return out;
    },
    async images(refs) {
      const urls = await api.themesImages(theme.id, refs);
      return Array.isArray(urls) ? urls : refs.map(() => null);
    },
  };
}
