#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { defaultAsarPath, preflight } from './patch-asar.mjs';

function run(command, args) {
  const result = spawnSync(command, args, { cwd: new URL('../', import.meta.url), stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

try {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) throw new Error('Node.js 22.12 or newer is required.');
  const { values } = parseArgs({ options: { target: { type: 'string' } } });
  if (values.target === '') throw new Error('Expected --target <app.asar>');
  const path = defaultAsarPath(values.target);
  console.log(`[orca-we] Checking ${path}`);
  preflight(path);
  const args = ['ci', '--include=dev', '--include=optional', '--no-audit', '--no-fund'];
  if (process.platform === 'win32') run('cmd.exe', ['/d', '/c', 'npm', ...args]);
  else run('npm', args);
  run(process.execPath, ['runtime/bundle-renderer.mjs']);
  run(process.execPath, ['scripts/patch-asar.mjs', '--target', path]);
  console.log('[orca-we] Start Orca and keep this project directory in place.');
} catch (error) {
  console.error(`[orca-we] ${error.message}`);
  process.exitCode = 1;
}
