/**
 * Masquage d'après la page (P5-17b) : le préchargement des vues web du cœur (web-preload.js) relève les classes,
 * identifiants et liens des éléments de la page, et les envoie par `COSMETICS_CHANNEL` ; les extensions qui déclarent
 * le crochet `cosmetics` rendent du CSS, que le processus principal insère dans le cadre qui a envoyé le relevé.
 * Aucun script de plugin n'est injecté pour cela, et rien de propre à une extension n'est ici.
 *
 * Contrôles, dans le processus principal : l'émetteur est une vue web de Mire (jamais la fenêtre principale), son
 * cadre principal ; le relevé est vérifié (types, nombre et taille des textes) ; le débit est limité par cadre ; le
 * CSS rendu est borné, et inséré seulement si le cadre montre toujours la même adresse.
 */
import type { CosmeticPage, CosmeticResult } from '@mire/plugin-sdk';
import { isWebView, type Sender } from './session.ts';

/** Canal (sans réponse) par lequel web-preload.js envoie un relevé de la page. */
export const COSMETICS_CHANNEL = 'mire:cosmetics';

export const COSMETIC_LIMITS = Object.freeze({
  /** Textes par liste et par relevé. */
  items: 1000,
  /** Longueur d'une classe ou d'un identifiant. */
  name: 256,
  /** Longueur d'un lien. */
  href: 2048,
  /** CSS rendu par une extension, et en tout pour un relevé (en caractères). */
  css: 256 * 1024,
  /** Relevés acceptés par cadre et par fenêtre de temps. */
  messages: 40,
  windowMs: 10_000,
});

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function texts(v: unknown, max: number): string[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > COSMETIC_LIMITS.items) return null;
  return v.every((x) => typeof x === 'string' && x.length > 0 && x.length <= max) ? [...(v as string[])] : null;
}

/** Relevé envoyé par une page, vérifié : `null` s'il est mal formé (rien n'est fait). `url` vient du cadre, pas de la page. */
export function cosmeticPage(url: string, payload: unknown): CosmeticPage | null {
  if (!/^https?:/i.test(url) || !isObj(payload) || typeof payload.first !== 'boolean') return null;
  const classes = texts(payload.classes, COSMETIC_LIMITS.name);
  const ids = texts(payload.ids, COSMETIC_LIMITS.name);
  const hrefs = texts(payload.hrefs, COSMETIC_LIMITS.href);
  if (!classes || !ids || !hrefs) return null;
  return { url, first: payload.first, classes, ids, hrefs };
}

/** CSS rendu par une extension, gardé s'il est un texte borné ('' sinon). */
export function cosmeticCss(r: unknown): string {
  if (!isObj(r) || typeof r.css !== 'string' || r.css.length > COSMETIC_LIMITS.css) return '';
  return r.css;
}

/** Débit par cadre : au plus `messages` relevés par fenêtre de `windowMs`. */
export function createRateLimit(messages: number = COSMETIC_LIMITS.messages, windowMs: number = COSMETIC_LIMITS.windowMs, now: () => number = Date.now) {
  const seen = new Map<string, { start: number; count: number }>();
  return (key: string): boolean => {
    const t = now();
    if (seen.size > 500) for (const [k, v] of seen) if (t - v.start >= windowMs) seen.delete(k);
    const s = seen.get(key);
    if (!s || t - s.start >= windowMs) {
      seen.set(key, { start: t, count: 1 });
      return true;
    }
    s.count += 1;
    return s.count <= messages;
  };
}

/** Cadre d'Electron qui a envoyé le relevé (sous-ensemble de `WebFrameMain`). */
export interface FrameLike {
  url: string;
  processId: number;
  routingId: number;
  isDestroyed?(): boolean;
}

/** Page d'une vue web, telle que le masquage s'en sert (sous-ensemble de `WebContents`). */
export interface CosmeticSender extends Sender {
  mainFrame?: unknown;
  insertCSS(css: string, options?: { cssOrigin?: 'user' | 'author' }): Promise<unknown>;
}

export interface CosmeticsDeps {
  ipcMain: { on(channel: string, listener: (event: any, payload: unknown) => void): unknown };
  session: { storagePath?: string | null };
  /** CSS des extensions pour ce relevé (déjà borné par extension). */
  cosmetics(page: CosmeticPage): Promise<string>;
  rateLimit?: (key: string) => boolean;
  log?: (message: string) => void;
}

/** Écoute les relevés des pages ; l'insertion se fait dans le cadre principal de la vue web qui les a envoyés. */
export function setupCosmetics(deps: CosmeticsDeps) {
  const allow = deps.rateLimit ?? createRateLimit();
  const log = deps.log ?? ((message: string) => console.error(message));
  deps.ipcMain.on(COSMETICS_CHANNEL, (event, payload) => {
    const sender = event?.sender as CosmeticSender | undefined;
    const frame = event?.senderFrame as FrameLike | null | undefined;
    if (!isWebView(sender, deps.session) || !frame || frame !== sender.mainFrame) return;
    if (!allow(`${frame.processId}:${frame.routingId}`)) return;
    const url = typeof frame.url === 'string' ? frame.url : '';
    const page = cosmeticPage(url, payload);
    if (!page) return;
    deps.cosmetics(page).then(
      (css) => {
        if (!css || css.length > COSMETIC_LIMITS.css) return;
        if (sender.isDestroyed() || frame.isDestroyed?.() || sender.mainFrame !== frame || frame.url !== url) return;
        sender.insertCSS(css, { cssOrigin: 'user' }).catch(() => {});
      },
      (err) => log(`Masquage : ${(err as Error)?.message ?? err}`),
    );
  });
}

export type { CosmeticPage, CosmeticResult };
