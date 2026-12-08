/**
 * Fournisseur de téléchargements des torrents (contribution `downloaders` « torrents », P5-18), repris de
 * `src/main/downloads/torrent.ts` de Mire avant P5-18 : client WebTorrent (connexions TCP et DHT, comme les clients
 * de bureau), créé à la première demande.
 *
 * Mire garde les fiches (file, affichage, reprise après un redémarrage, fin d'un téléchargement) ; le plugin ne fait
 * que le transfert. Il reçoit pour chaque demande le dossier où écrire (`job.dir`, choisi par Mire), le lien magnet ou
 * le contenu du fichier .torrent (jamais son chemin), et les données de reprise qu'il a confiées à Mire : le .torrent
 * obtenu d'un lien magnet, pour ne pas en redemander les métadonnées. Il rend l'avancement et, à la fin, les fichiers
 * du torrent en chemins relatifs à `job.dir` ; il n'écrit nulle part ailleurs.
 *
 * Réglage : `seed` (continuer à partager un torrent une fois téléchargé, tant que Mire est ouvert).
 */
import { Buffer } from 'node:buffer';
import WebTorrent from 'webtorrent';
import parseTorrent from 'parse-torrent';

// Le client lui-même, pour les tests du plugin (un second client qui partage un torrent, sur cet ordinateur).
export { WebTorrent };

const isMagnet = (source) => /^magnet:\?/i.test(source ?? '');
/** Avancement envoyé à Mire au plus toutes les 600 ms. */
export const PROGRESS_EVERY = 600;

/** Empreinte (infoHash) d'un lien magnet ou d'un contenu .torrent ; `null` si illisible. */
export async function infoHashOf({ source, file }) {
  try {
    const parsed = await parseTorrent(file ? Buffer.from(file) : source);
    return typeof parsed?.infoHash === 'string' ? parsed.infoHash.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Traqueurs d'un lien magnet (`tr`), gardés quand le torrent repart de ses données de reprise. */
export function magnetTrackers(source) {
  try {
    return new URLSearchParams(source.slice(8)).getAll('tr').filter((u) => /^(?:udp|https?|wss?):\/\//i.test(u));
  } catch {
    return [];
  }
}

/** Ce qu'on donne à WebTorrent : le fichier .torrent, sinon le .torrent gardé d'un lien magnet, sinon le lien. */
export function torrentInput(job) {
  if (job.file) return { input: Buffer.from(job.file), opts: {} };
  if (job.resume && isMagnet(job.source)) {
    const announce = magnetTrackers(job.source);
    return { input: Buffer.from(job.resume), opts: announce.length ? { announce } : {} };
  }
  return { input: job.source, opts: {} };
}

function defaultClient(log) {
  const client = new WebTorrent({ utp: false });
  client.on('error', (err) => log.error(`Client torrent : ${err?.message ?? err}`));
  return client;
}

/** Fournisseur « torrents ». `createClient` : le client WebTorrent (tests). */
export default function createTorrents(ctx, { createClient = defaultClient } = {}) {
  let host = null;
  let client = null;
  const live = new Map(); // id de la fiche → torrent WebTorrent

  const getClient = () => (client ??= createClient(ctx.log));
  const seed = () => ctx.settings.get('seed') === true;
  const destroy = (torrent, destroyStore) =>
    new Promise((resolve) => {
      try {
        torrent.destroy({ destroyStore }, () => resolve());
      } catch {
        resolve();
      }
    });

  function follow(id, torrent) {
    let lastSent = 0;
    torrent.on('error', (err) => {
      live.delete(id);
      host.failed(id, err?.message ?? String(err));
    });
    torrent.on('metadata', () => {
      // Le .torrent est confié à Mire : une reprise n'a plus besoin de retrouver les métadonnées.
      if (torrent.torrentFile) host.saveResume(id, new Uint8Array(torrent.torrentFile));
      host.progress(id, { name: torrent.name, total: torrent.length, files: torrent.files.length });
    });
    torrent.on('download', () => {
      if (Date.now() - lastSent < PROGRESS_EVERY) return;
      lastSent = Date.now();
      host.progress(id, {
        received: torrent.downloaded,
        total: torrent.length,
        speed: torrent.downloadSpeed,
        peers: torrent.numPeers,
        eta: Number.isFinite(torrent.timeRemaining) ? torrent.timeRemaining : undefined,
      });
    });
    torrent.on('done', async () => {
      host.progress(id, { received: torrent.length, total: torrent.length, speed: 0, peers: torrent.numPeers });
      const files = torrent.files.map((f) => f.path);
      if (!seed()) {
        live.delete(id);
        await destroy(torrent, false);
      }
      await host.done(id, files);
    });
  }

  return {
    id: 'torrents',
    attach(h) {
      host = h;
    },
    identify: (request) => infoHashOf(request),
    async start(job) {
      const c = getClient();
      // Même torrent encore dans le client (pause, relance) : retiré sans ses fichiers, puis ajouté de nouveau.
      const old = live.get(job.id);
      if (old) {
        live.delete(job.id);
        await destroy(old, false);
      }
      const hash = await infoHashOf(job);
      const stale = hash ? await c.get(hash) : null;
      if (stale) await destroy(stale, false);
      const { input, opts } = torrentInput(job);
      const torrent = c.add(input, { ...opts, path: job.dir });
      live.set(job.id, torrent);
      follow(job.id, torrent);
    },
    async pause(id) {
      const torrent = live.get(id);
      live.delete(id);
      if (torrent) await destroy(torrent, false);
    },
    async cancel(id, removeFiles) {
      const torrent = live.get(id);
      live.delete(id);
      if (torrent) await destroy(torrent, removeFiles === true);
    },
    isLive: (id) => live.has(id),
    async stop() {
      const all = [...live.values()];
      live.clear();
      await Promise.all(all.map((t) => destroy(t, false)));
      if (!client) return;
      const c = client;
      client = null;
      await new Promise((resolve) => {
        c.destroy(() => resolve());
        setTimeout(resolve, 3000);
      });
    },
  };
}
