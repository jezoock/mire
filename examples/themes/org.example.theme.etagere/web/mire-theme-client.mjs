// packages/plugin-sdk/src/theme-api.ts
var THEME_API_VERSION = 2;
var THEME_API_VERSIONS = [1, 2];
var THEME_HANDSHAKE_KEY = "mire-theme";
var THEME_METHODS_V1 = ["app.info", "pages.list", "pages.level", "elements.get", "tags.list", "lists.list", "search"];
var THEME_METHODS_V2 = [
  ...THEME_METHODS_V1,
  "elements.open",
  "elements.edit",
  "screens.open",
  "playback.state",
  "playback.control",
  "storage.get",
  "storage.set",
  "storage.remove",
  "storage.keys",
  "settings.get"
];
var THEME_EVENTS_V1 = ["pages.changed", "lists.changed", "language.changed"];
var THEME_EVENTS_V2 = [...THEME_EVENTS_V1, "playback.changed", "view.changed", "input"];
function themeMethods(version) {
  return version >= 2 ? THEME_METHODS_V2 : THEME_METHODS_V1;
}
function themeEvents(version) {
  return version >= 2 ? THEME_EVENTS_V2 : THEME_EVENTS_V1;
}
var THEME_SCREENS = ["settings", "centre", "search", "explorer"];
var THEME_PLAYBACK_COMMANDS = ["pause", "resume", "toggle", "seek", "volume", "next", "previous", "stop"];
var THEME_PAD_BUTTONS = ["up", "down", "left", "right", "a", "b", "x", "y", "lb", "rb", "lt", "rt", "start"];
var THEME_LIMITS = {
  /** Taille d'un message du thème, en JSON. */
  message: 64 * 1024,
  /** Appels en cours à la fois. */
  pending: 16,
  /** Longueur d'un identifiant (page, élément, regroupement, curseur). */
  id: 256,
  /** Longueur d'une recherche. */
  query: 200,
  /** Résultats d'une recherche, au plus. */
  searchLimit: 200,
  /** Avance ou recul d'une commande `seek`, en secondes, au plus. */
  seek: 24 * 3600,
  /**
   * Délai, en millisecondes, après une entrée de l'utilisateur pendant lequel un thème peut ouvrir un élément, son
   * éditeur ou un écran du cœur (au-delà : `no-input`).
   */
  inputWindow: 2e3,
  /** Stockage propre à un thème : taille totale (en JSON), nombre de clés, longueur d'une clé, profondeur d'une valeur. */
  storage: 512 * 1024,
  storageKeys: 1e3,
  storageKey: 128,
  storageDepth: 32
};
var THEME_IMAGE_FIELDS = ["poster", "background", "logo"];

// packages/plugin-sdk/src/theme-client.ts
var ThemeApiError = class extends Error {
  code;
  constructor(code) {
    super(`mire-theme: ${code}`);
    this.code = code;
  }
};
var isObj = (v) => typeof v === "object" && v !== null;
function receivePort(win, timeout) {
  return new Promise((resolve, reject) => {
    const listener = (e) => {
      if (e.source !== win.parent || !isObj(e.data) || e.data[THEME_HANDSHAKE_KEY] !== "port" || !e.ports?.[0]) return;
      win.removeEventListener("message", listener);
      win.clearTimeout(timer);
      resolve(e.ports[0]);
    };
    const timer = win.setTimeout(() => {
      win.removeEventListener("message", listener);
      reject(new ThemeApiError("timeout"));
    }, timeout);
    win.addEventListener("message", listener);
    win.parent.postMessage({ [THEME_HANDSHAKE_KEY]: "ready" }, "*");
  });
}
async function connect(options = {}) {
  const win = options.window ?? globalThis;
  const timeout = options.timeout ?? 1e4;
  const port = await receivePort(win, timeout);
  const pending = /* @__PURE__ */ new Map();
  const listeners = /* @__PURE__ */ new Map();
  let next = 1;
  let closed = false;
  const welcome = await new Promise((resolve, reject) => {
    const timer = win.setTimeout(() => reject(new ThemeApiError("timeout")), timeout);
    port.onmessage = (e) => {
      const m = e.data;
      if (!isObj(m)) return;
      if (m.type === "welcome") {
        win.clearTimeout(timer);
        resolve(m);
      } else if (m.type === "refused") {
        win.clearTimeout(timer);
        port.close();
        reject(new ThemeApiError(m.code));
      }
    };
    port.postMessage({ type: "hello", versions: [...options.versions ?? THEME_API_VERSIONS] });
  });
  port.onmessage = (e) => {
    const m = e.data;
    if (!isObj(m)) return;
    if (m.type === "result") {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.ok) p.resolve(m.value);
      else p.reject(new ThemeApiError(m.error));
    } else if (m.type === "event") {
      for (const l of listeners.get(m.name) ?? []) l(m.data);
    }
  };
  const call = (method, ...args) => {
    if (closed) return Promise.reject(new ThemeApiError("closed"));
    const id = next++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      port.postMessage({ type: "call", id, method, args });
    });
  };
  return {
    version: welcome.version,
    methods: welcome.methods,
    events: welcome.events,
    call,
    on(event, listener) {
      let set = listeners.get(event);
      if (!set) listeners.set(event, set = /* @__PURE__ */ new Set());
      const l = listener;
      set.add(l);
      return () => void set.delete(l);
    },
    app: { info: () => call("app.info") },
    pages: { list: () => call("pages.list"), level: (page, group = null, cursor = null) => call("pages.level", page, group, cursor) },
    elements: { get: (id) => call("elements.get", id), open: (id) => call("elements.open", id), edit: (id) => call("elements.edit", id) },
    screens: { open: (screen) => call("screens.open", screen) },
    playback: {
      state: () => call("playback.state"),
      control: (command, value) => value === void 0 ? call("playback.control", command) : call("playback.control", command, value),
      pause: () => call("playback.control", "pause"),
      resume: () => call("playback.control", "resume"),
      seek: (seconds) => call("playback.control", "seek", seconds),
      volume: (level) => call("playback.control", "volume", level)
    },
    storage: {
      get: (key) => call("storage.get", key),
      set: (key, value) => call("storage.set", key, value),
      remove: (key) => call("storage.remove", key),
      keys: () => call("storage.keys")
    },
    settings: { get: () => call("settings.get") },
    tags: { list: () => call("tags.list") },
    lists: { list: () => call("lists.list") },
    search: (query, opts = {}) => call("search", query, opts),
    close() {
      closed = true;
      port.close();
      for (const p of pending.values()) p.reject(new ThemeApiError("closed"));
      pending.clear();
    }
  };
}
export {
  THEME_API_VERSION,
  THEME_API_VERSIONS,
  THEME_EVENTS_V1,
  THEME_EVENTS_V2,
  THEME_HANDSHAKE_KEY,
  THEME_IMAGE_FIELDS,
  THEME_LIMITS,
  THEME_METHODS_V1,
  THEME_METHODS_V2,
  THEME_PAD_BUTTONS,
  THEME_PLAYBACK_COMMANDS,
  THEME_SCREENS,
  ThemeApiError,
  connect,
  themeEvents,
  themeMethods
};
