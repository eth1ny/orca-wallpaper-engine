#!/usr/bin/env node
/**
 * patch-asar.mjs — inject / remove the orca-wallpaper-engine main-process hook
 * in Orca's resources/app.asar (`out/main/index.js`).
 *
 *   node scripts/patch-asar.mjs              patch (idempotent)
 *   node scripts/patch-asar.mjs --check      report status only (exit 0 = patched, 3 = not patched)
 *   node scripts/patch-asar.mjs --remove     remove hook (restores .bak when it matches)
 *   --target <app.asar>   custom asar path     --quiet   less output
 *
 * Patch strategy: the new index.js is appended to the end of the archive and its
 * header entry is re-pointed (size/offset/integrity). All other files stay
 * byte-identical; the old bytes become dead space. Other hooks already present
 * in index.js (e.g. ORCA_ZH_CN_HOOK_V1) are preserved.
 */
import { createHash } from 'node:crypto';
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkNativeTarget, defaultAsarPath } from './native.mjs';

export { defaultAsarPath };

export const MARKER = '/* ORCA_WE_HOOK_V1 */';
const ENTRY = ['out', 'main', 'index.js'];
const BLOCK = 4 * 1024 * 1024;
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function readAsar(buf) {
  if (buf.length < 16) throw new Error('Invalid ASAR header');
  const headerPickleSize = buf.readUInt32LE(4);
  const jsonLen = buf.readUInt32LE(12);
  if (buf.readUInt32LE(0) !== 4 || headerPickleSize !== 8 + Math.ceil(jsonLen / 4) * 4 || 8 + headerPickleSize > buf.length) throw new Error('Invalid ASAR header');
  const header = JSON.parse(buf.subarray(16, 16 + jsonLen).toString('utf8'));
  return { header, dataStart: 8 + headerPickleSize };
}

function entryOf(header) {
  let node = header;
  for (const part of ENTRY) {
    node = node && node.files && node.files[part];
    if (!node) throw new Error('out/main/index.js not found in asar header');
  }
  if (node.unpacked) throw new Error('out/main/index.js is unpacked; unsupported layout');
  return node;
}

function readEntry(buf, asar, e = entryOf(asar.header)) {
  if (e.unpacked || e.link || !/^\d+$/.test(e.offset)) throw new Error('Unsupported ASAR entry');
  const start = asar.dataStart + Number(e.offset);
  if (!Number.isSafeInteger(start) || start < asar.dataStart || !Number.isSafeInteger(e.size) || e.size <= 0 || start + e.size > buf.length) throw new Error('Invalid ASAR entry');
  return buf.subarray(start, start + e.size);
}

export function preflight(path) {
  checkNativeTarget(path);
  validateOrca(readFileSync(path));
}

export function validateOrca(buf) {
  const asar = readAsar(buf);
  const entry = asar.header.files?.['package.json'];
  if (!entry) throw new Error('Missing Orca package.json');
  const pkg = JSON.parse(readEntry(buf, asar, entry).toString('utf8'));
  if (pkg.name !== 'orca' || !['out/main/index.js', './out/main/index.js'].includes(pkg.main) || (pkg.type && pkg.type !== 'commonjs')) {
    throw new Error('Expected Orca with CommonJS entry out/main/index.js');
  }
  readEntry(buf, asar);
}

function integrityOf(content) {
  const blocks = [];
  for (let i = 0; i < content.length; i += BLOCK) blocks.push(createHash('sha256').update(content.subarray(i, i + BLOCK)).digest('hex'));
  if (!blocks.length) blocks.push(createHash('sha256').update(Buffer.alloc(0)).digest('hex'));
  return { algorithm: 'SHA256', hash: createHash('sha256').update(content).digest('hex'), blockSize: BLOCK, blocks };
}

/** Returns a new asar Buffer whose out/main/index.js is `content`. */
export function rewriteEntry(buf, content) {
  const asar = readAsar(buf);
  const data = buf.subarray(asar.dataStart);
  const e = entryOf(asar.header);
  e.size = content.length;
  e.offset = String(data.length);
  e.integrity = integrityOf(content);
  const json = Buffer.from(JSON.stringify(asar.header), 'utf8');
  const pad = (4 - (json.length % 4)) % 4;
  const pickle = Buffer.alloc(8 + json.length + pad);
  pickle.writeUInt32LE(4 + json.length + pad, 0);
  pickle.writeUInt32LE(json.length, 4);
  json.copy(pickle, 8);
  const head = Buffer.alloc(8);
  head.writeUInt32LE(4, 0);
  head.writeUInt32LE(pickle.length, 4);
  return Buffer.concat([head, pickle, data, content]);
}

export function hookLine(hookPath) {
  return `${MARKER}try{require(${JSON.stringify(hookPath)})}catch(e){}\n`;
}

export function stripHook(src) {
  return src.split('\n').filter((l) => !l.startsWith(MARKER)).join('\n');
}

export function status(asarPath) {
  const buf = readFileSync(asarPath);
  const src = readEntry(buf, readAsar(buf)).toString('utf8');
  const line = src.split('\n').find((l) => l.startsWith(MARKER)) || '';
  const m = /require\((".*?")\)/.exec(line);
  return { patched: Boolean(line), hookPath: m ? JSON.parse(m[1]) : null, otherHooks: (src.match(/\/\* [A-Z0-9_]+_HOOK_V\d+ \*\//g) || []).filter((h) => h !== MARKER) };
}

function writeAtomic(path, buf) {
  const tmp = `${path}.orca-we-${process.pid}.tmp`;
  try {
    writeFileSync(tmp, buf, { flag: 'wx', mode: statSync(path).mode });
    renameSync(tmp, path);
  } catch (error) {
    if (error.code !== 'EEXIST') rmSync(tmp, { force: true });
    throw error;
  }
}

export function patch(asarPath, hookPath) {
  const buf = readFileSync(asarPath);
  const src = readEntry(buf, readAsar(buf)).toString('utf8');
  const want = hookLine(hookPath);
  if (src.startsWith(want)) return { changed: false };
  const clean = stripHook(src);
  if (!src.includes(MARKER) && !existsSync(asarPath + '.bak')) copyFileSync(asarPath, asarPath + '.bak', constants.COPYFILE_EXCL);
  writeAtomic(asarPath, rewriteEntry(buf, Buffer.from(want + clean, 'utf8')));
  return { changed: true };
}

export function unpatch(asarPath) {
  const buf = readFileSync(asarPath);
  const src = readEntry(buf, readAsar(buf)).toString('utf8');
  if (!src.includes(MARKER)) return { changed: false };
  const clean = stripHook(src);
  const bak = asarPath + '.bak';
  if (existsSync(bak)) {
    try {
      const b = readFileSync(bak);
      if (readEntry(b, readAsar(b)).toString('utf8') === clean && rewriteEntry(b, Buffer.from(src)).equals(buf)) {
        writeAtomic(asarPath, b);
        return { changed: true, restoredBackup: true };
      }
    } catch { /* fall through to surgical strip */ }
  }
  writeAtomic(asarPath, rewriteEntry(buf, Buffer.from(clean, 'utf8')));
  return { changed: true, restoredBackup: false };
}

function writeRuntimeRoot(asarPath) {
  const dir = process.env.ORCA_WE_DATA_DIR || join(homedir(), '.orca-wallpaper-engine');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'runtime-root.json'), JSON.stringify({ projectRoot, asarPath, updatedAt: new Date().toISOString() }, null, 2));
}

async function main() {
  const { values } = parseArgs({ options: {
    target: { type: 'string' }, quiet: { type: 'boolean' }, check: { type: 'boolean' },
    remove: { type: 'boolean' }, restore: { type: 'boolean' },
  } });
  if (values.target === '') throw new Error('Expected --target <app.asar>');
  const { quiet } = values;
  const asarPath = defaultAsarPath(values.target);
  const hookPath = join(projectRoot, 'runtime', 'hook.cjs');
  const log = (...a) => { if (!quiet) console.log(...a); };
  if (!existsSync(asarPath)) { console.error(`[orca-we] app.asar not found: ${asarPath}`); process.exit(2); }

  if (values.check) {
    const s = status(asarPath);
    console.log(JSON.stringify({ asarPath, ...s, hookExists: s.hookPath ? existsSync(s.hookPath) : false }, null, 2));
    process.exit(s.patched ? 0 : 3);
  }
  try {
    preflight(asarPath);
    if (values.remove || values.restore) {
      const r = unpatch(asarPath);
      log(r.changed ? `[orca-we] hook removed${r.restoredBackup ? ' (backup restored)' : ''}: ${asarPath}` : '[orca-we] not patched, nothing to do');
      return;
    }
    if (!existsSync(hookPath) || !existsSync(join(projectRoot, 'runtime', 'renderer.bundle.js'))) throw new Error('Run npm run build before patching');
    const r = patch(asarPath, hookPath);
    writeRuntimeRoot(asarPath);
    log(r.changed ? `[orca-we] patched: ${asarPath}\n  hook → ${hookPath}` : '[orca-we] already patched');
  } catch (e) {
    if (e && (e.code === 'EBUSY' || e.code === 'EPERM')) {
      console.error('[orca-we] app.asar is locked — please quit Orca first, then retry.');
      process.exit(4);
    }
    throw e;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch(error => { console.error(`[orca-we] ${error.message}`); process.exitCode = 1; });
}
