import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const data = mkdtempSync(join(tmpdir(), 'orca-we-library-'));
const cache = join(data, 'cache');
const uploads = join(data, 'uploads');
const server = fileURLToPath(new URL('../server/index.mjs', import.meta.url));

async function withHost(discoverSteam, test) {
  const child = spawn(process.execPath, [server, `--parent-pid=${process.pid}`], {
    env: {
      ...process.env, ORCA_WE_PORT: '0', ORCA_WE_DATA_DIR: data,
      ORCA_WE_CACHE_DIR: cache, DSH_WE_CACHE_DIR: cache,
      ORCA_WE_UPLOAD_DIR: uploads, DSH_WE_UPLOAD_DIR: uploads,
      DSH_WE_DISABLE_STEAM: discoverSteam ? '0' : '1',
      DSH_WE_WALLPAPER_MACHINE_LIBRARY: join(data, 'no-machine'),
    },
    stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true,
  });
  const closed = once(child, 'close');
  const timeout = setTimeout(() => child.kill(), 30000);
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      if (!line.startsWith('ORCA_WE_READY:')) continue;
      clearTimeout(timeout);
      const { apiBase } = JSON.parse(line.slice('ORCA_WE_READY:'.length));
      async function request(path, options) {
        const response = await fetch(apiBase + '/wallpaper-engine/' + path, {
          signal: AbortSignal.timeout(60000), ...options,
        });
        assert.equal(response.status, 200, `${path}: HTTP ${response.status}`);
        return response;
      }
      const json = async (path, options) => (await request(path, options)).json();
      return await test(json, request, apiBase);
    }
    throw new Error('Library host exited before startup');
  } finally {
    clearTimeout(timeout);
    child.kill();
    await closed;
  }
}

try {
  const images = ['deepseek', 'gemini'].map(name => ({
    name, bytes: readFileSync(new URL(`../engine/assets/rope/${name}.png`, import.meta.url)),
  }));
  const { testStudio } = await import('./verify-studio.mjs');
  await withHost(true, async (json, request, apiBase) => {
    const { wallpapers, total } = await json('inventory');
    assert.equal(total, wallpapers.length);
    const index = JSON.parse(readFileSync(join(cache, 'inventory-index.json'), 'utf8'));
    const workshop = index.we.filter(item => /[\\/]workshop[\\/]content[\\/]431960[\\/]/i.test(item.dirAbs));
    const ids = new Set(wallpapers.map(item => item.id));
    assert.ok(workshop.every(item => ids.has(item.id)));
    if (wallpapers.some(item => item.playable && item.preview)) await testStudio(apiBase, wallpapers);
    console.log(`PASS  local inventory: ${workshop.length} Steam Workshop projects, ${total} total`);
  });

  const wallpaperIds = [];
  const playlist = { id: 'verify', name: 'Rotation', interval: 5, order: 'sequence', trigger: 'interval', wallpaperIds };
  await withHost(false, async json => {
    const empty = await json('inventory');
    assert.equal(empty.installDir, null);
    assert.equal(empty.total, 0);
    assert.equal(empty.uploadDir, uploads);
    for (const { name, bytes } of images) {
      const options = { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: bytes };
      const item = await json(`upload?title=${name}`, options);
      assert.match(item.id, /^up-/);
      wallpaperIds.push(item.id);
      const duplicate = await json('upload', options);
      assert.equal(duplicate.duplicate, true);
      assert.equal(duplicate.id, item.id);
    }
    assert.equal((await json('inventory')).total, 2, 'Uploads must appear immediately');
    const saved = await json('settings/core', { method: 'PUT', body: JSON.stringify({
      id: wallpaperIds[0], rotationEnabled: true, rotationSeeded: true,
      rotationGroupId: playlist.id, rotationGroups: [playlist],
    }) });
    assert.deepEqual(saved.ignored, []);
  });

  await withHost(false, async (json, request, apiBase) => {
    const { settings } = await json('settings');
    assert.equal(settings.id, wallpaperIds[0]);
    assert.equal(settings.rotationEnabled, true);
    assert.equal(settings.rotationSeeded, true);
    assert.equal(settings.rotationGroupId, playlist.id);
    assert.deepEqual(settings.rotationGroups, [playlist]);
    const { wallpapers } = await json('inventory');
    assert.equal(wallpapers.length, 2);
    await testStudio(apiBase, wallpapers, wallpaperIds);
    for (const [i, id] of wallpaperIds.entries()) {
      const item = wallpapers.find(w => w.id === id);
      assert.ok(item?.own && item.playable && item.type === 'image');
      assert.equal(item.title, images[i].name);
      const response = await request(item.media.replace(/^\/wallpaper-engine\//, ''));
      assert.ok(Buffer.from(await response.arrayBuffer()).equals(images[i].bytes));
      assert.ok((await json('remove', { method: 'POST', body: JSON.stringify({ id }) })).removed);
    }
    assert.equal((await json('inventory')).total, 0, 'Removed images must disappear immediately');
    console.log('PASS  no Steam: upload, deduplication, inventory, media, rotation playlist across restart, removal');
  });
} finally {
  rmSync(data, { recursive: true, force: true, maxRetries: 3 });
}
