/**
 * Builds runtime/renderer.bundle.js:
 *   1) engine/scripts/build-client.mjs (compiles the upstream client + subpackage bundles)
 *   2) esbuild: loader-shim → react/react-dom → engine client bundles → orca-bridge
 */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

if (!process.argv.includes('--skip-engine')) {
  const r = spawnSync(process.execPath, [join(root, 'engine', 'scripts', 'build-client.mjs')], { stdio: 'inherit', cwd: join(root, 'engine') });
  if (r.status !== 0) process.exit(r.status || 1);
}

const CLIENTS = [
  'engine/lib/client.js',
  'engine/packages/media-bridge/lib/client.media-bridge.js',
  'engine/packages/seasonal/lib/client.seasonal.js',
  'engine/packages/composer-mascots/lib/client.composer-mascots.js',
  'engine/packages/fx/lib/client.fx.js',
  'engine/packages/parallax/lib/client.parallax.js',
  'engine/packages/fonts/lib/client.fonts.js',
  'engine/packages/glass/lib/client.glass.js',
];

const entry = [
  "import './runtime/loader-shim.mjs';",
  "import * as React from 'react';",
  "import * as ReactDOM from 'react-dom';",
  "import * as ReactDOMClient from 'react-dom/client';",
  ...CLIENTS.map((f) => `import './${f}';`),
  "import css from './runtime/orca-glass.css';",
  "import { boot } from './runtime/orca-bridge.mjs';",
  'boot({ React, ReactDOM, ReactDOMClient, css });',
].join('\n');

const out = join(here, 'renderer.bundle.js');
await build({
  stdin: { contents: entry, resolveDir: root, sourcefile: 'orca-we-entry.mjs', loader: 'js' },
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome120',
  charset: 'utf8',
  legalComments: 'none',
  loader: { '.css': 'text', '.svg': 'text' },
  define: { 'process.env.NODE_ENV': '"production"' },
  outfile: out,
  logLevel: 'warning',
});
writeFileSync(join(here, '.bundle-info.json'), JSON.stringify({ builtAt: new Date().toISOString(), clients: CLIENTS }, null, 2));
console.log('built', out);
