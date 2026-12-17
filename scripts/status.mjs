#!/usr/bin/env node
/** status.mjs — one-shot diagnostics for orca-wallpaper-engine. */
import { parseArgs } from 'node:util';
import { orcaRunning } from './native.mjs';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultAsarPath, status } from './patch-asar.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ok = (b) => (b ? '✔' : '✘');
const row = (label, good, detail = '') => console.log(`${ok(good)} ${label.padEnd(26)} ${detail}`);

const { values } = parseArgs({ options: { target: { type: 'string' } } });
const asarPath = defaultAsarPath(values.target);
let s = null;
try { s = status(asarPath); } catch (e) { row('app.asar', false, e.message); }
if (s) {
  row('app.asar hook', s.patched, asarPath);
  if (s.patched) row('hook path', s.hookPath && existsSync(s.hookPath), s.hookPath || '');
  if (s.otherHooks.length) row('coexisting hooks', true, s.otherHooks.join(' '));
}
row('backup (.bak)', existsSync(asarPath + '.bak'), asarPath + '.bak');

const bundle = join(root, 'runtime', 'renderer.bundle.js');
row('renderer bundle', existsSync(bundle), existsSync(bundle) ? `${(statSync(bundle).size / 1048576).toFixed(2)} MB` : 'run: npm run build');
row('node_modules', ['webwallgl', 'react', 'react-dom'].every(pkg => existsSync(join(root, 'node_modules', pkg))), 'webwallgl / react');

let running = false;
try {
  running = orcaRunning();
  row('Orca running', running);
} catch (error) { row('Orca running', false, error.message); }

const hb = join(process.env.ORCA_WE_DATA_DIR || join(homedir(), '.orca-wallpaper-engine'), '.heartbeat.json');
if (existsSync(hb)) {
  const h = JSON.parse(readFileSync(hb, 'utf8'));
  let alive = false;
  if (Number.isSafeInteger(h.pid) && h.pid > 0) {
    try { process.kill(h.pid, 0); alive = true; } catch { /* previous session */ }
  }
  row(alive ? 'last heartbeat' : 'previous session ended', alive, `${h.updatedAt} pid=${h.pid} port=${h.port || '-'}`);
  if (h.lastError || h.lastInjectError) row('last error', false, h.lastError || h.lastInjectError);
  if (running && alive && /^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{64}$/.test(h.apiBase)) {
    try {
      const r = await fetch(h.apiBase + '/orca-we/health', { redirect: 'error', signal: AbortSignal.timeout(3000) });
      const j = await r.json();
      row('host server', j.ok, `${j.routesCount} routes, subpackages ok=${j.subpackages.started.length} failed=${j.subpackages.failed.length}`);
    } catch (e) { row('host server', false, e.message); }
  }
} else {
  row('last heartbeat', false, 'Orca has not loaded the hook yet');
}
row('data dir', true, process.env.ORCA_WE_DATA_DIR || join(homedir(), '.orca-wallpaper-engine'));
