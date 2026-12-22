// Ce qui a été lu, gardé d'un lancement à l'autre (`ctx.storage`) : un fichier dont la taille et la date n'ont pas
// changé n'est pas relu. Borné en nombre d'entrées et en taille (le stockage d'un plugin fait 8 Mio au plus) ; les
// plus anciennes partent d'abord.

const KEY = 'tags-v1';
export const CACHE_LIMITS = Object.freeze({ entries: 20000, chars: 5 * 1024 * 1024, delay: 3000 });

/** Entrée valide : `[taille, date, infos, pochette | null]`. */
const valid = (e) =>
  Array.isArray(e) &&
  e.length === 4 &&
  Number.isFinite(e[0]) &&
  Number.isFinite(e[1]) &&
  e[2] &&
  typeof e[2] === 'object' &&
  (e[3] === null || typeof e[3] === 'string');

export function createCache(storage, limits = CACHE_LIMITS) {
  let entries = null;
  let loading = null;
  let timer = null;

  async function load() {
    loading ??= Promise.resolve()
      .then(() => storage.get(KEY))
      .then(
        (v) => new Map(v && typeof v === 'object' && v.entries && typeof v.entries === 'object' ? Object.entries(v.entries).filter(([, e]) => valid(e)) : []),
      )
      .catch(() => new Map());
    entries = await loading;
    return entries;
  }

  async function save() {
    timer = null;
    const list = [...entries];
    // Les plus anciennes partent jusqu'à ce que tout tienne.
    let json = JSON.stringify({ entries: Object.fromEntries(list) });
    while (json.length > limits.chars && list.length) {
      list.splice(0, Math.max(1, Math.ceil(list.length / 10)));
      json = JSON.stringify({ entries: Object.fromEntries(list) });
    }
    if (list.length < entries.size) entries = new Map(list);
    await storage.set(KEY, JSON.parse(json)).catch(() => {});
  }

  const later = () => {
    timer ??= setTimeout(() => void save(), limits.delay);
  };

  return {
    /** Ce qui a été lu de ce fichier, s'il n'a pas changé depuis : `{ infos, cover }`, sinon `null`. */
    async get(path, size, modified) {
      const map = await load();
      const e = map.get(path);
      if (!e || e[0] !== size || e[1] !== modified) return null;
      return { infos: e[2], cover: e[3] };
    },
    async set(path, size, modified, infos, cover) {
      const map = await load();
      map.delete(path);
      map.set(path, [size, modified, infos, cover ?? null]);
      while (map.size > limits.entries) map.delete(map.keys().next().value);
      later();
    },
    /** Écrit tout de suite (tests). */
    async flush() {
      await load();
      if (timer) clearTimeout(timer);
      await save();
    },
  };
}
