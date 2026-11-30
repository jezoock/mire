/**
 * Racine de composition, télévision : liste des chaînes (qui les fait entrer au catalogue), chaîne regardée dans le
 * lecteur externe, service détecté sur le réseau.
 */
import { S } from '../state/index.ts';
import { api } from '../api/index.ts';
import { t } from '../i18n/index.ts';
import { toast } from '../ui/toast.ts';
import { focusFirst } from '../nav/focus.ts';
import { SEARCH_VIEW } from '../shell/index.ts';
import type { Data } from '../controllers/types.ts';
import { search, shell } from './screens.ts';
import { render, takePendingFocus } from './navigation.ts';
import { pauseAudio } from './playback.ts';

/** État de la télévision après la lecture de la liste des chaînes : chaînes, portail web, ou erreur. */
export function channelsState(r: Data | null): { channels: Data[] | null; tvWeb: Data[] | null; tvError: string | null } {
  if (r?.ok && r.web) return { channels: null, tvWeb: r.web, tvError: null };
  if (r?.ok) return { channels: r.channels, tvWeb: null, tvError: null };
  return { channels: null, tvWeb: null, tvError: r?.error || t('app.tv.unknownError') };
}

export async function loadChannels(): Promise<void> {
  S.tvLoading = true;
  S.tvError = null;
  if (S.section === 'tv') render();
  const r = (await api.tvChannels()) as Data | null;
  S.tvLoading = false;
  Object.assign(S, channelsState(r));
  if (S.section === 'tv') {
    render();
    if (takePendingFocus()) focusFirst();
  }
  if (S.section === SEARCH_VIEW) search.refresh();
}

/** La page Télévision affiche les chaînes du catalogue : elles y entrent quand leur liste est lue. */
export function loadChannelsForPage(): void {
  if (shell.router.current().target !== 'tv' || S.channels || S.tvWeb || S.tvLoading || S.tvError) return;
  void loadChannels();
}

// Une chaîne est désignée par sa clé : le service de télévision du processus principal choisit sa variante (qualité
// préférée) et ouvre le lecteur externe (P4-16).
export async function playChannel(c: Data | undefined): Promise<void> {
  if (!c?.key) return;
  toast(t('webView.channelOpening', { name: c.name }), { duration: 2500 });
  pauseAudio();
  const r = (await api.tvWatch(c.key)) as Data | null;
  if (!r?.ok) toast(r?.error || t('webView.openFailed'), { duration: 7000 });
}

/** Service de télévision détecté sur le réseau : annoncé, puis la liste des chaînes est relue. */
export function initTv(): void {
  api.onTvDetected(({ name }) => {
    if (name) toast(t('app.tv.detected', { name }), { duration: 5000 });
    void api.getConfig().then((r) => {
      S.config = (r as Data).config;
      if (S.section === 'tv') {
        S.channels = null;
        S.tvWeb = null;
        void loadChannels();
      }
    });
  });
}
