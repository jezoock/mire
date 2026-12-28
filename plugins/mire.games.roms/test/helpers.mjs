// Contexte de plugin simulé (forme de `PluginContext` du SDK) : `files.walk` parcourt un vrai dossier comme Mire
// (fichiers seulement, liens non suivis, extensions, profondeur, fichiers et dossiers cachés écartés) et
// `files.readBytes` lit un fichier ; seuls les dossiers accordés sont lisibles, et les dossiers demandés sont notés.
import fs from 'node:fs/promises';
import path from 'node:path';

const inside = (p, roots) => roots.some((r) => p === r || p.startsWith(r.endsWith(path.sep) ? r : r + path.sep));

/** Le dossier contient-il un repère : nom de fichier, extension (`.scummvm`) ou chemin (`PS3_GAME/USRDIR/EBOOT.BIN`) ? */
async function hasMarker(dir, entries, markers) {
  for (const marker of markers) {
    const parts = marker.split('/');
    const last = parts.pop().toLowerCase();
    let list = entries;
    let here = dir;
    for (const part of parts) {
      const sub = list.find((e) => e.isDirectory() && e.name.toLowerCase() === part.toLowerCase());
      if (!sub) {
        list = [];
        break;
      }
      here = path.join(here, sub.name);
      list = await fs.readdir(here, { withFileTypes: true }).catch(() => []);
    }
    const ext = /^\.[a-z0-9]{1,8}$/i.test(last);
    if (list.some((e) => e.isFile() && (ext ? e.name.toLowerCase().endsWith(last) : e.name.toLowerCase() === last))) return true;
  }
  return false;
}

export function fakeContext(granted = []) {
  const walked = [];
  const check = (p) => {
    if (granted.length && !inside(path.resolve(p), granted)) throw new Error('Folder not granted.');
  };
  const files = {
    async walk(root, options = {}) {
      check(root);
      walked.push({ root, options });
      await fs.access(root).catch(() => {
        throw new Error('Folder not found.');
      });
      const exts = options.extensions ? new Set(options.extensions.map((e) => `.${e.toLowerCase().replace(/^\./, '')}`)) : null;
      const depth = options.depth ?? Infinity;
      const hidden = options.skipHidden === true;
      const markers = options.folderMarkers ?? [];
      const out = [];
      const stack = [{ dir: root, level: 0 }];
      while (stack.length) {
        const { dir, level } = stack.pop();
        let entries;
        try {
          entries = await fs.readdir(dir, { withFileTypes: true });
        } catch {
          continue;
        }
        // Repères d'un jeu rangé en dossier, comme Mire (P7-10) : le dossier est rendu à la place de son contenu.
        if (level > 0 && (await hasMarker(dir, entries, markers))) {
          out.push({ path: dir, size: 0, modified: (await fs.stat(dir)).mtimeMs, folder: true });
          continue;
        }
        for (const d of entries) {
          const full = path.join(dir, d.name);
          if (d.isDirectory()) {
            if (level < depth && !(hidden && (d.name.startsWith('.') || d.name.startsWith('$')))) stack.push({ dir: full, level: level + 1 });
          } else if (d.isFile() && !(hidden && d.name.startsWith('.')) && (!exts || exts.has(path.extname(d.name).toLowerCase()))) {
            const st = await fs.stat(full);
            out.push({ path: full, size: st.size, modified: st.mtimeMs });
          }
        }
      }
      return out;
    },
    async readBytes(p) {
      check(p);
      return new Uint8Array(await fs.readFile(p));
    },
  };
  return { ctx: { id: 'mire.games.roms', version: '1.2.0', locale: 'fr', files }, walked };
}

// `ctx.http` simulé : rend les pages prévues, et refuse comme Mire (`src/main/plugins/context.ts`, P5-12) toute adresse
// hors de celle accordée (origine exacte, sous son chemin) ; les adresses demandées sont notées.
const refused = (message) => Object.assign(new Error(message), { code: 'refused' });

function under(url, granted) {
  const u = new URL(url);
  const g = new URL(granted);
  const p = g.pathname;
  return u.origin === g.origin && (u.pathname === p || u.pathname.startsWith(p.endsWith('/') ? p : `${p}/`));
}

export function fakeHttp({ granted = [], pages = {}, down = false } = {}) {
  const asked = [];
  const http = {
    async request(url, options = {}) {
      if (!granted.some((g) => under(url, g))) throw refused(`${new URL(url).hostname} is not declared in permissions.hosts.`);
      asked.push({ url, options });
      if (down) throw Object.assign(new Error('HTTP request failed.'), { code: 'http-error' });
      const page = pages[new URL(url).pathname];
      if (page === undefined) return { status: 404, headers: {}, text: 'absent' };
      if (typeof page === 'object') {
        if (page.refused) throw refused('ailleurs.example is not declared in permissions.hosts.');
        return { status: page.status, headers: {}, text: '' };
      }
      return { status: 200, headers: { 'content-type': 'text/html' }, text: page };
    },
  };
  return { http, asked };
}

/** Page d'index d'un serveur (Apache). */
export const indexPage = (links) =>
  `<html><head><title>Index of /</title></head><body><pre><a href="../">../</a>\n<a href="?C=N;O=D">Name</a>\n${links
    .map((l) => `<a href="${l}">${l}</a>\n`)
    .join('')}</pre></body></html>`;
