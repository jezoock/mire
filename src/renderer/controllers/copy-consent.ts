import type { CopyOutcome } from '@mire/shared/ipc';
import type { ControllerContext } from './types.ts';

/**
 * Lance la copie d'un élément distant (P7-08) ; un hôte que le plugin n'a pas déclaré est d'abord demandé à
 * l'utilisateur, nommé (P7-08b). Refusé par défaut : « Refuser » a le focus, et une boîte fermée ne donne rien. `null` :
 * l'utilisateur n'a pas accepté.
 */
export async function downloadCopy(
  { api, t, dialogs }: Pick<ControllerContext, 'api' | 't' | 'dialogs'>,
  item: { key: string; name: string },
): Promise<CopyOutcome | null> {
  let r = await api.copiesDownload(item.key);
  // Au plus deux hôtes de suite : celui de l'adresse, puis celui d'une redirection déjà rencontrée.
  for (let n = 0; n < 2 && !r.ok && 'ask' in r && r.ask; n++) {
    const { host, plugin } = r.ask;
    const res = await dialogs.form({
      title: t('explorer.copy.host.title', { host }),
      help: `${t('explorer.copy.host.help', { name: item.name, host, plugin })}\n\n${t('explorer.copy.host.later')}`,
      fields: [],
      actions: [
        { id: 'refuse', label: t('explorer.copy.host.refuse'), kind: 'primary' },
        { id: 'allow', label: t('explorer.copy.host.allow'), kind: '' },
      ],
    });
    if (res.action !== 'allow') return null;
    r = await api.copiesAllowHost(item.key, host);
  }
  return r;
}
