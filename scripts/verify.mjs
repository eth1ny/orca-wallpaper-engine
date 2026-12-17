#!/usr/bin/env node
/**
 * verify.mjs — local self-check (no changes to the real Orca install).
 *   1) host server boots (Node) → health / key routes / CORS preflight
 *   2) host server boots under Orca's own Electron (ELECTRON_RUN_AS_NODE), if installed
 *   3) renderer bundle exists, parses, contains every engine module id
 *   4) app.asar patch → check → remove round-trip on a temp COPY (byte-exact restore)
 */
import { spawn } from 'node:child_process';
import { writeFileSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { verifyPlayer } from './verify-player.mjs';
import { readAsar, rewriteEntry, defaultAsarPath, patch, status, unpatch } from './patch-asar.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const check = (name, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  if (!cond) failed += 1;
};

async function bootServer(exe, env, label) {
  const data = mkdtempSync(join(tmpdir(), 'orca-we-verify-'));
  const child = spawn(exe, [join(root, 'server', 'index.mjs')], {
    env: { ...process.env, ...env, ORCA_WE_DATA_DIR: data }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let out = '';
  let err = '';
  child.stderr.on('data', (c) => { err += c; });
  const info = await new Promise((done) => {
    const t = setTimeout(() => done(null), 30000);
    child.stdout.on('data', (c) => {
      out += c;
      const m = /ORCA_WE_READY:(.*)/.exec(out);
      if (m) { clearTimeout(t); done(JSON.parse(m[1])); }
    });
    child.on('exit', () => { clearTimeout(t); done(null); });
  });
  check(`${label}: server ready`, Boolean(info), info ? String(info.port) : err.slice(0, 300));
  return { child, info, data };
}

// 1) Node host
{
  const { child, info, data } = await bootServer(process.execPath, {}, 'node');
  if (info) {
    const base = info.apiBase;
    const health = await (await fetch(base + '/orca-we/health')).json();
    check('health: 54 functional routes', health.routesCount >= 54, String(health.routesCount));
    for (const path of ['star-count', 'about-qr/update-notice.jpg']) {
      check('promotion endpoint removed: ' + path, (await fetch(base + '/wallpaper-engine/' + path)).status === 404);
    }
    check('health: 8 subpackages started', health.subpackages.started.length === 8 && !health.subpackages.failed.length,
      JSON.stringify(health.subpackages.failed));
    for (const p of ['/wallpaper-engine/settings', '/wallpaper-engine/inventory', '/wallpaper-engine/glass-presets',
      '/wallpaper-engine/fontsets', '/wallpaper-engine/rope-art/deepseek.png', '/wallpaper-engine/scene-live/index.html',
      '/wallpaper-engine/composer-mascots/manifest', '/wallpaper-engine/thinking-gif/default']) {
      const r = await fetch(base + p, { headers: { Origin: 'null' } });
      await r.arrayBuffer();
      check(`GET ${p}`, r.status === 200 && r.headers.get('access-control-allow-origin') === 'null', String(r.status));
    }
    const player = await fetch(base + '/wallpaper-engine/scene-live/renderer.js');
    await verifyPlayer(base, await player.text());
    check('cross-origin scene heartbeat, capture and controls', player.ok);
    const settings = '/wallpaper-engine/settings';
    check('missing session rejected', (await fetch(new URL(base).origin + settings)).status === 403);
    check('external write rejected', (await fetch(base + settings, { method: 'POST', headers: { Origin: 'https://example.org' } })).status === 403);
    const pre = await fetch(base + '/wallpaper-engine/settings', { method: 'OPTIONS', headers: { Origin: 'null', 'Access-Control-Request-Method': 'PUT' } });
    check('CORS preflight 204', pre.status === 204);
  }
  child.kill();
  rmSync(data, { recursive: true, force: true });
}

// 2) Orca's Electron as Node
{
  const orcaExe = process.platform === 'win32'
    ? join(process.env.LOCALAPPDATA || '', 'Programs', 'orca', 'Orca.exe') : '';
  if (orcaExe && existsSync(orcaExe)) {
    const { child, info, data } = await bootServer(orcaExe, { ELECTRON_RUN_AS_NODE: '1' }, 'Orca.exe (RunAsNode)');
    if (info) {
      const h = await (await fetch(info.apiBase + '/orca-we/health')).json();
      check('Orca.exe: 8 subpackages started', h.subpackages.started.length === 8, JSON.stringify(h.subpackages.failed));
    }
    child.kill();
    rmSync(data, { recursive: true, force: true });
  } else {
    console.log('SKIP  Orca.exe RunAsNode (Orca not installed at default path)');
  }
}

// Keep Orca's own loader intact after collecting the browser modules.
{
  const previous = {};
  const window = { __ModuleLoader__: previous };
  vm.runInNewContext(readFileSync(join(root, 'runtime', 'loader-shim.mjs'), 'utf8'), { window });
  const loader = window.__ModuleLoader__;
  loader.load({ id: 'sample', factory: () => 42 });
  loader.restore();
  check('renderer: preserves host loader', window.__ModuleLoader__ === previous && loader.require('sample') === 42);
}

// 3) bundle
{
  const bundle = join(root, 'runtime', 'renderer.bundle.js');
  check('renderer bundle exists', existsSync(bundle), 'npm run build');
  if (existsSync(bundle)) {
    const code = readFileSync(bundle, 'utf8');
    let parsed = true;
    try { new vm.Script(code); } catch (e) { parsed = false; console.log(e.message); }
    check('renderer bundle parses', parsed);
    for (const id of ['"dsh-plugin-wallpaper-engine"', 'dsh-plugin-wallpaper-engine-glass', 'dsh-plugin-wallpaper-engine-seasonal',
      'dsh-plugin-wallpaper-engine-composer-mascots', 'dsh-plugin-wallpaper-engine-fx', 'dsh-plugin-wallpaper-engine-parallax',
      'dsh-plugin-wallpaper-engine-fonts', 'dsh-plugin-wallpaper-engine-media-bridge', '__ORCA_WE_OPEN_STUDIO__', 'orca-we-studio']) {
      check(`bundle contains ${id}`, code.includes(id));
    }
  }
}

// 4) asar round-trip on a copy
{
  const real = defaultAsarPath();
  if (existsSync(real)) {
    const dir = mkdtempSync(join(tmpdir(), 'orca-we-asar-'));
    const copy = join(dir, 'app.asar');
    copyFileSync(existsSync(real + '.bak') ? real + '.bak' : real, copy);
    const original = readFileSync(copy);
    const before = status(copy);
    const hook = join(root, 'runtime', 'hook.cjs');
    patch(copy, hook);
    const s1 = status(copy);
    check('asar: patched', s1.patched && s1.hookPath === hook, s1.hookPath || '');
    check('asar: idempotent', patch(copy, hook).changed === false);
    check('asar: other hooks preserved', JSON.stringify(s1.otherHooks) === JSON.stringify(before.otherHooks), s1.otherHooks.join(' '));
    const r = unpatch(copy);
    check('asar: removed', !status(copy).patched);
    check('asar: byte-exact restore', r.restoredBackup && readFileSync(copy).equals(original));
    const fixture = rewriteEntry(original, Buffer.from('/* OTHER_HOOK_V1 */\nvoid 0;'));
    writeFileSync(copy, fixture);
    writeFileSync(copy + '.bak', fixture);
    patch(copy, hook);
    const modified = Buffer.concat([readFileSync(copy), Buffer.from('new data')]);
    writeFileSync(copy, modified);
    check('asar: stale backup ignored', !unpatch(copy).restoredBackup);
    check('asar: other hook remains', status(copy).otherHooks.includes('/* OTHER_HOOK_V1 */'));
    const after = readFileSync(copy);
    check('asar: later changes kept', after.subarray(readAsar(after).dataStart).includes('new data'));
    writeFileSync(copy, Buffer.alloc(16));
    let rejected = false;
    try { patch(copy, hook); } catch { rejected = true; }
    check('asar: malformed input unchanged', rejected && readFileSync(copy).equals(Buffer.alloc(16)));
    rmSync(dir, { recursive: true, force: true });
  } else {
    console.log('SKIP  asar round-trip (Orca app.asar not found)');
  }
}

try {
  await import('./verify-library.mjs');
} catch (error) {
  check('wallpaper library', false, error.stack);
}

console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
