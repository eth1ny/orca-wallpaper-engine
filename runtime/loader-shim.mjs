/**
 * loader-shim.mjs — must be the FIRST import of the renderer bundle.
 *
 * Disposes any previous injection (hot reload) and installs a fresh
 * `window.__ModuleLoader__` registry BEFORE the compiled engine client files
 * (`engine/lib/client.js`, `engine/packages/* /lib/client.*.js`) evaluate their
 * top-level `window.__ModuleLoader__.load({ id, factory })` calls.
 * Factories are only stored here; evaluation happens lazily in orca-bridge.mjs.
 */
const w = window;
try { if (w.__ORCA_WE__ && typeof w.__ORCA_WE__.dispose === 'function') w.__ORCA_WE__.dispose(); } catch { /* ignore */ }

const factories = new Map();
const cache = new Map();
const externals = new Map();

function require(id) {
  if (externals.has(id)) return externals.get(id);
  if (cache.has(id)) return cache.get(id);
  const factory = factories.get(id);
  if (!factory) throw new Error(`[orca-we] module not found: ${id}`);
  const exports = factory(require);
  cache.set(id, exports);
  return exports;
}

const previous = w.__ModuleLoader__;
w.__ModuleLoader__ = {
  restore() {
    if (w.__ModuleLoader__ !== this) return;
    if (previous === undefined) delete w.__ModuleLoader__;
    else w.__ModuleLoader__ = previous;
  },
  load({ id, factory }) {
    if (typeof id === 'string' && typeof factory === 'function') factories.set(id, factory);
  },
  has: (id) => factories.has(id) || externals.has(id),
  ids: () => [...factories.keys()],
  provide: (id, value) => externals.set(id, value),
  require,
};
