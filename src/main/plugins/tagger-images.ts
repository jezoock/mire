/**
 * Pochettes des tags automatiques qui lisent les fichiers (P6-01) : l'image intégrée à un fichier audio, rendue en
 * octets par le plugin, est rangée par le cœur avec les autres images du catalogue (`meta/img/tags/`, sous une racine
 * que la politique d'accès sert déjà par `media://`), jamais à côté des fichiers de l'utilisateur.
 *
 * Le plugin désigne chaque image par un identifiant à lui (empreinte de son contenu) : le fichier est nommé d'après le
 * plugin et cet identifiant, si bien qu'un plugin ne désigne jamais l'image d'un autre. Les octets ne sont lus que la
 * première fois ; ensuite, l'identifiant seul retrouve le fichier. Seules des images reconnues à leurs premiers
 * octets (JPEG, PNG, WebP, GIF) et de taille bornée sont écrites.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { TaggerImage } from '@mire/plugin-sdk';

export const TAGGER_IMAGE_LIMITS = Object.freeze({
  /** Taille d'une pochette : 4 Mio. */
  bytes: 4 * 1024 * 1024,
});

/** Identifiant d'une image pour un plugin : lettres, chiffres, `-` et `_`. */
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const EXTS = ['.jpg', '.png', '.webp', '.gif'] as const;

const startsWith = (data: Uint8Array, bytes: readonly number[], at = 0) => bytes.every((b, i) => data[at + i] === b);

/** Extension d'une image d'après ses premiers octets, `null` si ce n'en est pas une qu'on garde. */
export function imageExtension(data: Uint8Array): (typeof EXTS)[number] | null {
  if (data.length >= 4 && startsWith(data, [0xff, 0xd8, 0xff])) return '.jpg';
  if (startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return '.png';
  if (startsWith(data, [0x52, 0x49, 0x46, 0x46]) && startsWith(data, [0x57, 0x45, 0x42, 0x50], 8)) return '.webp';
  if (startsWith(data, [0x47, 0x49, 0x46, 0x38])) return '.gif';
  return null;
}

export function createTaggerImages({ dir }: { dir: string }) {
  /** Nom (empreinte du plugin et de l'identifiant) → fichier écrit ou retrouvé. */
  const known = new Map<string, string>();
  const nameOf = (pluginId: string, id: string) => crypto.createHash('sha1').update(`${pluginId}|${id}`).digest('hex');

  /** Fichier déjà rangé sous ce nom (une extension ou une autre), `null` sinon. */
  function find(name: string): string | null {
    const seen = known.get(name);
    if (seen) return seen;
    for (const ext of EXTS) {
      const file = path.join(dir, name + ext);
      if (fs.existsSync(file)) {
        known.set(name, file);
        return file;
      }
    }
    return null;
  }

  return {
    /** Fichier de la pochette, écrite au besoin ; `null` pour une image refusée ou désignée sans octets et inconnue. */
    async save(pluginId: string, image: TaggerImage): Promise<string | null> {
      if (!image || typeof image.id !== 'string' || !ID_RE.test(image.id)) return null;
      const name = nameOf(pluginId, image.id);
      const data = image.data;
      if (data === undefined) return find(name);
      if (!(data instanceof Uint8Array) || !data.length || data.length > TAGGER_IMAGE_LIMITS.bytes) return null;
      const ext = imageExtension(data);
      if (!ext) return null;
      const existing = find(name);
      if (existing) return existing;
      const file = path.join(dir, name + ext);
      await fsp.mkdir(dir, { recursive: true });
      // Écrite à côté puis renommée : jamais une image à moitié écrite sous son nom.
      const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      try {
        await fsp.writeFile(tmp, data);
        await fsp.rename(tmp, file);
      } catch (err) {
        await fsp.unlink(tmp).catch(() => {});
        throw err;
      }
      known.set(name, file);
      return file;
    },
  };
}

export type TaggerImages = ReturnType<typeof createTaggerImages>;
