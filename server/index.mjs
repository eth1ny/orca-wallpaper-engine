/**
 * orca-wallpaper-engine — Standalone loopback host server.
 *
 * Mounts the wallpaper engine and eight functional subpackages.
 * The HTTP server binds strictly to 127.0.0.1 with CORS enabled for Orca's
 * `file://` Electron renderer.
 */
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '..');
const ENGINE_ROOT = join(PROJECT_ROOT, 'engine');

// Environment must be initialized BEFORE importing engine/lib/index.js
// because hostKernel evaluates data directories at module load time.
const dataDir = (process.env.ORCA_WE_DATA_DIR || process.env.DSH_WE_DATA_DIR || '').trim()
  || join(homedir(), '.orca-wallpaper-engine');
process.env.ORCA_WE_DATA_DIR = dataDir;
process.env.DSH_WE_DATA_DIR = dataDir;
if (process.env.ORCA_WE_CACHE_DIR && !process.env.DSH_WE_CACHE_DIR) {
  process.env.DSH_WE_CACHE_DIR = process.env.ORCA_WE_CACHE_DIR;
}
if (process.env.ORCA_WE_UPLOAD_DIR && !process.env.DSH_WE_UPLOAD_DIR) {
  process.env.DSH_WE_UPLOAD_DIR = process.env.ORCA_WE_UPLOAD_DIR;
}
process.env.ORCA_WE_HOST = '1';
process.env.DSH_WE_SKIP_HOST_CHECK = '1';

const SUBPACKAGE_ORDER = [
  'mascot-avatar',
  'media-bridge',
  'seasonal',
  'composer-mascots',
  'fx',
  'parallax',
  'fonts',
  'glass',
];

const routes = [];
const disposers = [];
const subpackageStatus = { started: [], failed: [] };

const ctx = {
  webServer: {
    register(route) {
      if (!route || typeof route.path !== 'string' || typeof route.handler !== 'function') {
        return () => {};
      }
      routes.push(route);
      return () => {
        const idx = routes.indexOf(route);
        if (idx >= 0) routes.splice(idx, 1);
      };
    },
    tapIndex() {
      return () => {};
    },
  },
  provide(name, service) {
    ctx[name] = service;
  },
  effect(fn) {
    if (typeof fn !== 'function') return;
    const teardown = fn();
    if (typeof teardown === 'function') disposers.push(teardown);
  },
};

const prefix = '/' + randomBytes(32).toString('hex');
function applyCors(res, origin) {
  if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Expose-Headers', '*');
}

function matchRoute(pathname) {
  let bestPrefix = null;
  for (const r of routes) {
    if (r.kind === 'exact') {
      if (r.path === pathname) return r;
    } else if (pathname === r.path || pathname.startsWith(r.path + '/')) {
      if (!bestPrefix || r.path.length > bestPrefix.path.length) {
        bestPrefix = r;
      }
    }
  }
  return bestPrefix;
}

async function mountEngine() {
  const mainUrl = pathToFileURL(join(ENGINE_ROOT, 'lib', 'index.js')).href;
  const mainMod = await import(mainUrl);
  const mainPlugin = mainMod.default || mainMod;
  const mainDispose = (mainPlugin.apply || mainPlugin.inject)(ctx);
  if (typeof mainDispose === 'function') disposers.push(mainDispose);

  for (const pkg of SUBPACKAGE_ORDER) {
    try {
      const subUrl = pathToFileURL(join(ENGINE_ROOT, 'packages', pkg, 'lib', 'index.js')).href;
      const subMod = await import(subUrl);
      const subPlugin = subMod.default || subMod;
      const fn = subPlugin.apply || subPlugin.inject;
      if (typeof fn === 'function') {
        const subDispose = fn(ctx);
        if (typeof subDispose === 'function') disposers.push(subDispose);
      }
      subpackageStatus.started.push(pkg);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      subpackageStatus.failed.push({ id: pkg, error: reason });
      console.error(`[orca-we-server] subpackage ${pkg} failed:`, reason);
    }
  }
}

await mountEngine();

let serverPort = 0;
let apiBase = '';

const httpServer = createServer((req, res) => {
  const origin = req.headers.origin;
  const local = `http://127.0.0.1:${serverPort}`;
  if (req.headers.host !== `127.0.0.1:${serverPort}` ||
      (origin && !['null', 'file://', local].includes(origin)) || !req.url.startsWith(prefix + '/')) {
    res.writeHead(403).end();
    return;
  }
  req.url = req.url.slice(prefix.length);
  applyCors(res, origin);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  let pathname = '/';
  try {
    pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
  } catch {
    pathname = '/';
  }

  if (pathname === '/orca-we/titlebar') {
    const active = new URL(req.url || '/', 'http://127.0.0.1').searchParams.get('active') === '1';
    if (typeof process.send === 'function') process.send({ type: 'orca-we:titlebar', active });
    res.statusCode = 204;
    res.end();
    return;
  }

  if (pathname === '/orca-we/health') {
    const payload = JSON.stringify({
      ok: true,
      version: '1.0.0',
      engineVersion: '1.5.4',
      pid: process.pid,
      port: serverPort,
      apiBase,
      dataDir,
      routesCount: routes.length,
      subpackages: subpackageStatus,
    });
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(payload);
    return;
  }

  const route = matchRoute(pathname);
  if (!route) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: 'not found', path: pathname }));
    return;
  }

  Promise.resolve()
    .then(() => route.handler(req, res))
    .catch((err) => {
      console.error(`[orca-we-server] route error (${pathname}):`, err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
      try {
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'internal error' }));
      } catch { /* ignore */ }
    });
});

httpServer.on('clientError', (_err, socket) => {
  try { socket.destroy(); } catch { /* ignore */ }
});

const requestedPort = Number(process.env.ORCA_WE_PORT) || 0;
await new Promise((resolveListen, rejectListen) => {
  httpServer.once('error', rejectListen);
  httpServer.listen(requestedPort, '127.0.0.1', () => {
    httpServer.off('error', rejectListen);
    resolveListen();
  });
});

const addr = httpServer.address();
serverPort = addr && typeof addr === 'object' ? addr.port : requestedPort;
apiBase = `http://127.0.0.1:${serverPort}${prefix}`;

process.stdout.write(`ORCA_WE_READY:${JSON.stringify({ port: serverPort, apiBase, routesCount: routes.length })}\n`);

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  for (let i = disposers.length - 1; i >= 0; i -= 1) {
    try { disposers[i](); } catch { /* ignore */ }
  }
  try {
    httpServer.close();
    httpServer.closeAllConnections?.();
  } catch { /* ignore */ }
  setTimeout(() => process.exit(0), 120).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('disconnect', shutdown);

// Optional parent PID watchdog so force-killing Orca never leaves an orphan server.
const parentArg = process.argv.find((a) => a.startsWith('--parent-pid='));
const parentPid = parentArg ? Number(parentArg.slice('--parent-pid='.length)) : 0;
if (Number.isInteger(parentPid) && parentPid > 0) {
  const timer = setInterval(() => {
    try {
      process.kill(parentPid, 0);
    } catch {
      clearInterval(timer);
      shutdown();
    }
  }, 4000);
  timer.unref();
}
