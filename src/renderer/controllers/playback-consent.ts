import type { PluginSummary } from '@mire/shared/ipc';
import { playbackHelp } from '../centre/plugins.ts';
import type { ControllerContext } from './types.ts';

/** Plugins qu'une installation de `id` vient d'apporter : lui, et ceux qui n'étaient pas là avant (ses dépendances). */
export const arrived = (after: readonly PluginSummary[], id: string, before: ReadonlySet<string>): PluginSummary[] =>
  after.filter((p) => p.id === id || !before.has(p.id));

/**
 * Demande à l'utilisateur, à l'activation, s'il accepte que ces plugins sachent ce qu'il regarde (P7-07) : un par un,
 * seulement ceux qui le demandent et pour lesquels il n'a pas encore répondu. Refusé par défaut : « Refuser » a le
 * focus, et une boîte fermée sans réponse ne donne rien (la question reviendra à la prochaine activation).
 */
export async function askPlayback({ api, t, dialogs }: Pick<ControllerContext, 'api' | 't' | 'dialogs'>, plugins: readonly PluginSummary[]): Promise<void> {
  for (const p of plugins) {
    if (p.status !== 'active' || p.playback !== 'ask') continue;
    const res = await dialogs.form({
      title: t('centre.plugins.playback.title', { name: p.name }),
      help: playbackHelp(p, t),
      fields: [],
      actions: [
        { id: 'refuse', label: t('centre.plugins.playback.refuse'), kind: 'primary' },
        { id: 'allow', label: t('centre.plugins.playback.allow'), kind: '' },
      ],
    });
    if (res.action === 'allow' || res.action === 'refuse') await api.pluginsSetPlayback(p.id, res.action === 'allow');
  }
}
