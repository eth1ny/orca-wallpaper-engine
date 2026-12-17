// Orca desktop wallpaper integration.
'use strict';

if (
  !process.versions ||
  !process.versions.electron ||
  process.type !== 'browser' ||
  process.env.ELECTRON_RUN_AS_NODE === '1' ||
  process.env.ORCA_WE_DISABLE === '1'
) {
  return;
}

const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

// Guard 1: Verify host executable is Orca (unless explicitly overridden for testing).
const exeBase = path.basename(process.execPath || '').toLowerCase();
if (process.env.ORCA_WE_ALLOW_ANY_HOST !== '1' && !exeBase.includes('orca')) {
  return;
}

// Guard 2: Skip CLI, headless server, help/version, and profile recovery modes.
const rawArgs = process.argv.slice(1);
const CLI_SKIP_FLAGS = new Set([
  'serve',
  '--serve',
  '--help',
  '-h',
  '--version',
  '-v',
  '--profile-state-recovery',
  '--profile-state-desktop-recovery',
]);
for (const arg of rawArgs) {
  const s = String(arg || '').trim();
  const lower = s.toLowerCase();
  if (CLI_SKIP_FLAGS.has(lower)) return;
  if (lower.includes('out/cli/') || lower.includes('out\\cli\\')) return;
}

if (globalThis.__ORCA_WE_MAIN_HOOKED__) return;
globalThis.__ORCA_WE_MAIN_HOOKED__ = true;

let electron;
try {
  electron = require('electron');
} catch {
  return;
}
const { app, session } = electron;
if (!app) return;

const RUNTIME_DIR = __dirname;
const PROJECT_ROOT = path.resolve(RUNTIME_DIR, '..');
const SERVER_SCRIPT = path.join(PROJECT_ROOT, 'server', 'index.mjs');
const BUNDLE_FILE = path.join(RUNTIME_DIR, 'renderer.bundle.js');
const HEARTBEAT_FILE = path.join(process.env.ORCA_WE_DATA_DIR || path.join(require('node:os').homedir(), '.orca-wallpaper-engine'), '.heartbeat.json');
let serverChild = null;
let serverInfo = null;
let serverStartPromise = null;
let shuttingDown = false;
const trackedContents = new Set();
const injectedUrls = new Set();

let wallpaperActive = false;
const origOverlays = new WeakMap();
const origSetTitleBarOverlay = process.platform === 'win32' && electron.BrowserWindow
  ? electron.BrowserWindow.prototype.setTitleBarOverlay
  : null;

function applyTitleBarOverlay(win, active) {
  if (!origSetTitleBarOverlay || !win || win.isDestroyed()) return;
  try {
    const dark = Boolean(electron.nativeTheme && electron.nativeTheme.shouldUseDarkColors);
    const base = origOverlays.get(win) || {
      color: dark ? '#2a2a2a' : '#f5f5f5',
      symbolColor: dark ? '#f0f0f0' : '#0a0a0a',
      height: 35,
    };
    origSetTitleBarOverlay.call(
      win,
      active ? { ...base, color: '#00000000', symbolColor: '#e8f0fa' } : base
    );
  } catch { /* window has no titleBarOverlay */ }
}

if (origSetTitleBarOverlay) {
  electron.BrowserWindow.prototype.setTitleBarOverlay = function patchedOverlay(opts) {
    if (opts && typeof opts === 'object') origOverlays.set(this, { ...opts });
    if (!wallpaperActive) return origSetTitleBarOverlay.call(this, opts);
    return origSetTitleBarOverlay.call(this, { ...(opts || {}), color: '#00000000', symbolColor: '#e8f0fa' });
  };
}

function writeHeartbeat(extra) {
  try {
    const payload = {
      pid: process.pid,
      execPath: process.execPath,
      port: serverInfo ? serverInfo.port : null,
      apiBase: serverInfo ? serverInfo.apiBase : null,
      routesCount: serverInfo ? serverInfo.routesCount : null,
      bundleExists: fs.existsSync(BUNDLE_FILE),
      trackedWindows: trackedContents.size,
      injectedUrls: Array.from(injectedUrls).slice(-8),
      updatedAt: new Date().toISOString(),
      ...extra,
    };
    fs.mkdirSync(path.dirname(HEARTBEAT_FILE), { recursive: true });
    fs.writeFileSync(HEARTBEAT_FILE, JSON.stringify(payload, null, 2), { mode: 0o600 });
  } catch { /* ignore */ }
}

function startServer() {
  if (serverInfo) return Promise.resolve(serverInfo);
  if (serverStartPromise) return serverStartPromise;
  if (!fs.existsSync(SERVER_SCRIPT)) return Promise.resolve(null);

  serverStartPromise = new Promise((resolveStart) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      serverStartPromise = null;
      resolveStart(val);
    };

    let child;
    try {
      child = spawn(process.execPath, [SERVER_SCRIPT, `--parent-pid=${process.pid}`], {
        cwd: PROJECT_ROOT,
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: '1',
          ORCA_WE_HOST: '1',
        },
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        windowsHide: true,
      });
      child.on('message', (msg) => {
        if (!msg || msg.type !== 'orca-we:titlebar') return;
        wallpaperActive = Boolean(msg.active);
        if (!electron.BrowserWindow) return;
        for (const win of electron.BrowserWindow.getAllWindows()) applyTitleBarOverlay(win, wallpaperActive);
      });
    } catch (err) {
      writeHeartbeat({ lastError: String(err && err.message || err) });
      queueMicrotask(() => finish(null));
      return;
    }

    serverChild = child;
    child.once('error', (error) => {
      clearTimeout(timeout);
      writeHeartbeat({ lastError: error.message });
      finish(null);
    });
    let stdoutBuf = '';

    const timeout = setTimeout(() => {
      writeHeartbeat({ lastError: 'server startup timeout (15s)' });
      child.kill();
      finish(null);
    }, 15000);
    if (typeof timeout.unref === 'function') timeout.unref();

    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString('utf8');
      let nl;
      while ((nl = stdoutBuf.indexOf('\n')) >= 0) {
        const line = stdoutBuf.slice(0, nl).trim();
        stdoutBuf = stdoutBuf.slice(nl + 1);
        if (line.startsWith('ORCA_WE_READY:')) {
          try {
            const parsed = JSON.parse(line.slice('ORCA_WE_READY:'.length));
            if (!settled && child === serverChild && parsed && parsed.port && parsed.apiBase) {
              clearTimeout(timeout);
              serverInfo = parsed;
              writeHeartbeat({ status: 'ready' });
              finish(parsed);
            }
          } catch { /* ignore malformed line */ }
        }
      }
    });

    child.stderr.on('data', (chunk) => {
      const msg = chunk.toString('utf8').trim();
      if (msg) writeHeartbeat({ lastServerStderr: msg.slice(0, 400) });
    });

    child.on('exit', (code) => {
      const wasReady = serverChild === child && Boolean(serverInfo);
      if (serverChild === child) {
        serverChild = null;
        serverInfo = null;
      }
      clearTimeout(timeout);
      finish(null);
      if (wasReady && !shuttingDown && code !== 0) {
        setTimeout(() => {
          if (!shuttingDown) startServer().then((info) => { if (info) broadcastReinject(); });
        }, 2000).unref();
      }
    });
  });

  return serverStartPromise;
}

function stopServer() {
  const child = serverChild;
  serverChild = null;
  serverInfo = null;
  if (!child) return;
  try {
    child.kill('SIGTERM');
  } catch { /* ignore */ }
}

function isOrcaShellTarget(wc, urlStr) {
  if (!wc || wc.isDestroyed()) return false;
  try {
    if (wc.hostWebContents) return false;
    if (typeof wc.getType === 'function') {
      const t = wc.getType();
      if (t === 'webview' || t === 'backgroundPage' || t === 'remote') return false;
    }
    if (session && session.defaultSession && wc.session && wc.session !== session.defaultSession) {
      return false;
    }
  } catch {
    return false;
  }

  try {
    const file = require('node:url').fileURLToPath(urlStr);
    return ['index.html','space.html'].some(name => file === path.join(app.getAppPath(), 'out', 'renderer', name));
  } catch { return false; }
}

async function injectIntoWebContents(wc, force) {
  if (!wc || wc.isDestroyed()) return;
  let currentUrl = '';
  try { currentUrl = wc.getURL(); } catch { return; }
  if (!isOrcaShellTarget(wc, currentUrl)) return;

  const info = await startServer();
  if (!info || shuttingDown || !fs.existsSync(BUNDLE_FILE) || wc.isDestroyed() || wc.getURL() !== currentUrl) return;

  let bundleCode = '';
  try {
    bundleCode = fs.readFileSync(BUNDLE_FILE, 'utf8');
  } catch {
    return;
  }

  const cfg = {
    apiBase: info.apiBase,
    port: info.port,
    projectRoot: PROJECT_ROOT,
    runtimeDir: RUNTIME_DIR,
    platform: process.platform,
    version: '1.0.0',
  };

  const script = `(function(){if(location.href!==${JSON.stringify(currentUrl)})return;if(window.__ORCA_WE__&&!${force ? 'true' : 'false'})return;`
    + `window.__ORCA_WE_CONFIG__=${JSON.stringify(cfg)};\n${bundleCode}\n})();`;
  try {
    await wc.executeJavaScript(script, true);
    injectedUrls.add(new URL(currentUrl).pathname);
    writeHeartbeat({ lastInjectedAt: new Date().toISOString() });
  } catch (err) {
    writeHeartbeat({ lastInjectError: String(err && err.message || err).slice(0, 300) });
  }
}

function broadcastReinject() {
  for (const wc of Array.from(trackedContents)) {
    if (wc.isDestroyed()) {
      trackedContents.delete(wc);
      continue;
    }
    injectIntoWebContents(wc, true);
  }
}

function setupHotReloadWatchers() {
  let bundleTimer = null;
  try {
    fs.watch(RUNTIME_DIR, (_event, filename) => {
      if (filename === 'renderer.bundle.js') {
        clearTimeout(bundleTimer);
        bundleTimer = setTimeout(() => broadcastReinject(), 280);
      }
    });
  } catch { /* ignore */ }

  const serverDir = path.dirname(SERVER_SCRIPT);
  let serverTimer = null;
  try {
    fs.watch(serverDir, (_event, filename) => {
      if (filename && filename.endsWith('.mjs')) {
        clearTimeout(serverTimer);
        serverTimer = setTimeout(async () => {
          stopServer();
          const info = await startServer();
          if (info) broadcastReinject();
        }, 450);
      }
    });
  } catch { /* ignore */ }
}

app.on('web-contents-created', (_event, wc) => {
  if (!wc || wc.isDestroyed()) return;
  trackedContents.add(wc);
  wc.once('destroyed', () => trackedContents.delete(wc));
  wc.on('dom-ready', () => {
    injectIntoWebContents(wc, false);
  });
});

app.on('before-quit', () => {
  shuttingDown = true;
  stopServer();
});

app.whenReady().then(async () => {
  // If a second Orca instance failed single-instance lock and is quitting, do not start server.
  if (typeof app.hasSingleInstanceLock === 'function' && !app.hasSingleInstanceLock()) {
    return;
  }
  if (process.env.ORCA_WE_DEV === '1') setupHotReloadWatchers();

  // Catch any BrowserWindows created before whenReady resolved.
  try {
    const all = electron.webContents.getAllWebContents();
    for (const wc of all) {
      if (!trackedContents.has(wc)) {
        trackedContents.add(wc);
        wc.once('destroyed', () => trackedContents.delete(wc));
      }
      injectIntoWebContents(wc);
    }
  } catch { /* ignore */ }
});
