/**
 * Liens torrent (lien magnet, fichier .torrent) : le cœur les reconnaît pour les proposer au fournisseur de
 * téléchargements d'un plugin (P5-18), ou pour les confier au logiciel de torrent installé sur l'ordinateur
 * (qBittorrent, Transmission…), au choix de l'utilisateur. Aucun moteur de torrent ici.
 */
import path from 'node:path';
import { t } from '../i18n/current.ts';

export interface ShellLike {
  openExternal(url: string): Promise<void>;
  openPath(file: string): Promise<string>;
}

export const isMagnet = (source: string): boolean => /^magnet:\?/i.test(source);
/** Chemin absolu de fichier (Windows compris), pas une adresse. */
const isAbsolutePath = (source: string): boolean => path.isAbsolute(source) || path.win32.isAbsolute(source);
/** Fichier .torrent de l'ordinateur : un chemin absolu, jamais une adresse d'un autre schéma (`foo:x.torrent`). */
export const isTorrentFile = (source: string): boolean => isAbsolutePath(source) && /\.torrent$/i.test(source);
/** Lien ou fichier torrent : ce que le logiciel de torrent du système sait ouvrir. */
export const isTorrentLink = (source: string): boolean => isMagnet(source) || isTorrentFile(source);

/** Nom affiché d'un lien torrent : le nom porté par le lien magnet (`dn`), ou celui du fichier. */
export function torrentLabel(source: string): string {
  if (isMagnet(source)) {
    try {
      return new URLSearchParams(source.slice(8)).get('dn') || t('downloads.torrentName');
    } catch {
      return t('downloads.torrentName');
    }
  }
  return path
    .basename(source)
    .replace(/^\d+-/, '')
    .replace(/\.torrent$/i, '');
}

/**
 * Confie le lien ou le fichier au logiciel de torrent du système ; rend le message d'erreur, ou `null`. Seulement un
 * lien magnet (`openExternal`) ou un fichier .torrent désigné par un chemin absolu (`openPath`) : rien d'autre n'est
 * ouvert.
 */
export async function openWithSystem(shell: ShellLike, source: string): Promise<string | null> {
  if (!isMagnet(source) && !isTorrentFile(source)) return t('downloads.errors.invalidUrl');
  try {
    if (isMagnet(source)) await shell.openExternal(source);
    else {
      const err = await shell.openPath(source);
      if (err) throw new Error(err);
    }
    return null;
  } catch (err) {
    return t('downloads.errors.noTorrentApp', { reason: (err as Error).message });
  }
}
