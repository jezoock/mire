/**
 * Liens entre un élément distant et sa copie (P7-08), dans `catalog/copies.json` : la clé de l'élément, l'adresse
 * copiée et le fichier. Un lien n'est écrit qu'une fois la copie complète et à sa place. Il ne donne aucun droit : la
 * copie n'est lue que si elle est dans un dossier de la bibliothèque (`service.ts`).
 *
 * Un lien dont le fichier manque est gardé (disque débranché, fichier à la corbeille) : la lecture se fait en ligne, et la
 * copie sert de nouveau si le fichier revient.
 */
import path from 'node:path';
import type { ElementKey } from '@mire/shared';
import { isSameOrUnder, normalizeUrl } from '../catalog/keys.ts';
import { createJsonStore } from '../storage/json-store.ts';

export interface CopyLink {
  key: ElementKey;
  url: string;
  file: string;
  /** Fin de la copie (millisecondes depuis 1970). */
  at: number;
}

interface LinksFile {
  version: 1;
  copies: CopyLink[];
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isLink = (v: unknown): v is CopyLink => {
  const l = v as Partial<CopyLink> | null;
  return !!l && typeof l === 'object' && isText(l.key) && isText(l.url) && isText(l.file) && path.isAbsolute(l.file) && typeof l.at === 'number';
};

export function createCopyLinks({ file, platform = process.platform, now = Date.now }: { file: string; platform?: NodeJS.Platform; now?: () => number }) {
  const store = createJsonStore<LinksFile>(file, { defaults: () => ({ version: 1, copies: [] }), setAside: true, space: 1 });
  let byKey = new Map<ElementKey, CopyLink>();
  let byUrl = new Map<string, CopyLink>();

  function index(list: readonly CopyLink[]): void {
    byKey = new Map(list.map((l) => [l.key, l]));
    byUrl = new Map([...byKey.values()].map((l) => [normalizeUrl(l.url), l]));
  }
  function write(list: readonly CopyLink[]): void {
    index(list);
    store.set({ version: 1, copies: [...byKey.values()] });
  }

  return {
    load(): void {
      const raw = store.load() as Partial<LinksFile>;
      index(Array.isArray(raw.copies) ? raw.copies.filter(isLink) : []);
    },
    list: (): CopyLink[] => [...byKey.values()],
    ofKey: (key: ElementKey): CopyLink | null => byKey.get(key) ?? null,
    ofUrl: (url: string): CopyLink | null => byUrl.get(normalizeUrl(url)) ?? null,
    /** Relie une copie complète à son élément ; remplace la précédente. */
    add(key: ElementKey, url: string, target: string): void {
      write([...[...byKey.values()].filter((l) => l.key !== key), { key, url, file: target, at: now() }]);
    },
    remove(keys: readonly ElementKey[]): void {
      const gone = new Set(keys);
      if ([...byKey.keys()].some((k) => gone.has(k))) write([...byKey.values()].filter((l) => !gone.has(l.key)));
    },
    /** Fichier ou dossier renommé ou déplacé par Mire (P2-10) : la copie garde son lien. */
    movePath(from: string, to: string): void {
      const p = platform === 'win32' ? path.win32 : path.posix;
      if (![...byKey.values()].some((l) => isSameOrUnder(l.file, from, platform))) return;
      write([...byKey.values()].map((l) => (isSameOrUnder(l.file, from, platform) ? { ...l, file: p.join(to, p.relative(from, l.file)) } : l)));
    },
  };
}

export type CopyLinks = ReturnType<typeof createCopyLinks>;
