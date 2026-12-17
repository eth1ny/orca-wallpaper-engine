import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { candidates, checkNativeTarget, defaultAsarPath, orcaRunning } from './native.mjs';
import { patch, status, unpatch, validateOrca } from './patch-asar.mjs';

function archive(overrides = {}) {
  const pkg = Buffer.from(JSON.stringify({ name: 'orca', main: './out/main/index.js', ...overrides }));
  const js = Buffer.from('/* OTHER_HOOK_V1 */\nvoid 0;');
  const main = { files: { 'index.js': { offset: String(pkg.length), size: js.length } } };
  const json = Buffer.from(JSON.stringify({ files: {
    'package.json': { offset: '0', size: pkg.length }, out: { files: { main } },
  } }));
  const header = Buffer.alloc(16 + Math.ceil(json.length / 4) * 4);
  [4, header.length - 8, header.length - 12, json.length].forEach((n, i) => header.writeUInt32LE(n, i * 4));
  json.copy(header, 16);
  return Buffer.concat([header, pkg, js]);
}

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'orca install '));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  return root;
}

test('native defaults and explicit target', () => {
  assert.equal(candidates('win32', { LOCALAPPDATA: 'local' })[0], join('local', 'Programs', 'orca', 'resources', 'app.asar'));
  assert.ok(candidates('darwin', {}, 'home').includes(join('home', 'Applications', 'Orca.app', 'Contents', 'Resources', 'app.asar')));
  assert.ok(candidates('linux').includes(join('/opt/orca', 'resources', 'app.asar')));
  assert.equal(defaultAsarPath('custom/app.asar'), resolve('custom/app.asar'));
});

test('reject foreign, ESM, unsupported and malformed packages', () => {
  for (const overrides of [{ name: 'other' }, { type: 'module' }, { main: 'other.js' }]) {
    assert.throws(() => validateOrca(archive(overrides)), /Expected Orca/);
  }
  assert.throws(() => validateOrca(archive().subarray(0, -1)), /Invalid ASAR entry/);
});

test('signed macOS bundles and Windows ASAR digests are protected', t => {
  const root = workspace(t);
  const contents = join(root, 'Orca.app', 'Contents');
  mkdirSync(join(contents, '_CodeSignature'), { recursive: true });
  mkdirSync(join(contents, 'Resources'));
  const mac = join(contents, 'Resources', 'app.asar');
  writeFileSync(mac, archive());
  assert.throws(() => checkNativeTarget(mac), /signed/);
  if (process.platform === 'win32') {
    mkdirSync(join(root, 'resources'));
    const win = join(root, 'resources', 'app.asar');
    writeFileSync(win, archive());
    writeFileSync(join(root, 'Orca.exe'), ' '.repeat(1024 * 1024 - 10) + JSON.stringify({ file: 'resources\\app.asar' }));
    assert.throws(() => checkNativeTarget(win), /integrity-protected/);
  }
});

test('fixture can be patched and restored without an installed client', t => {
  const path = join(workspace(t), 'app.asar');
  const original = archive();
  validateOrca(original);
  writeFileSync(path, original);
  patch(path, 'fixture.cjs');
  assert.equal(patch(path, 'fixture.cjs').changed, false);
  assert.deepEqual(status(path).otherHooks, ['/* OTHER_HOOK_V1 */']);
  assert.ok(unpatch(path).restoredBackup);
  assert.ok(original.equals(readFileSync(path)));
});

test('installer checks a running client before npm or installs into a disposable project', t => {
  const root = workspace(t);
  mkdirSync(join(root, 'scripts'));
  mkdirSync(join(root, 'runtime'));
  for (const file of ['install.mjs', 'native.mjs', 'patch-asar.mjs']) {
    copyFileSync(new URL(file, import.meta.url), join(root, 'scripts', file));
  }
  writeFileSync(join(root, 'package.json'), '{"name":"fixture","version":"1.0.0"}');
  writeFileSync(join(root, 'package-lock.json'), '{"lockfileVersion":3,"packages":{"":{}}}');
  writeFileSync(join(root, 'runtime', 'hook.cjs'), '');
  writeFileSync(join(root, 'runtime', 'bundle-renderer.mjs'), `import { writeFileSync } from 'node:fs'; writeFileSync('runtime/renderer.bundle.js', 'void 0;');`);
  const target = join(root, 'app.asar');
  writeFileSync(target, archive());
  const running = orcaRunning();
  const result = spawnSync(process.execPath, ['scripts/install.mjs', '--target', target], {
    cwd: root, encoding: 'utf8', env: { ...process.env, ORCA_WE_DATA_DIR: root, npm_config_offline: 'true' },
  });
  if (running) {
    assert.match(result.stderr, /Quit Orca/);
    assert.equal(existsSync(target + '.bak'), false);
    assert.ok(readFileSync(target).equals(archive()));
  } else {
    assert.equal(result.status, 0, result.stderr);
    assert.equal(status(target).hookPath, join(root, 'runtime', 'hook.cjs'));
    assert.ok(unpatch(target).restoredBackup);
  }
});
