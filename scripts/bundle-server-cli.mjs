/**
 * Bundles dist/cli.js into dist/bundle/cli.js (depth 2 under app root) using esbuild.
 *
 * Keeping the bundle at dist/bundle/cli.js preserves every relative `import.meta.url`
 * asset lookup (`../../assets/...`, `../../node_modules/...`, `../cli.js`) while
 * collapsing thousands of ESM module resolutions into a single fast-loading file.
 */
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { bundleUiAssets } from './build-ui-assets.mjs';

const root = process.cwd();
const entry = path.join(root, 'dist', 'cli.js');
const outDir = path.join(root, 'dist', 'bundle');
const outfile = path.join(outDir, 'cli.js');

if (!existsSync(entry)) {
  throw new Error('dist/cli.js not found. Run tsc before scripts/bundle-server-cli.mjs.');
}

// Always inline UI assets into dist/server/ui-assets.js before bundling so
// dist/bundle/cli.js never ships the dev-mode `readdirSync("./ui-assets/")` loader.
const uiAssetsModule = path.join(root, 'dist', 'server', 'ui-assets.js');
if (!existsSync(uiAssetsModule) || readFileSync(uiAssetsModule, 'utf8').includes('readdirSync')) {
  const count = bundleUiAssets();
  console.log(`Inlined ${count} UI assets into dist/server/ui-assets.js before bundling.`);
}

// Guard against corrupted/zero-byte dependency files (e.g. after ENOSPC) that
// esbuild would otherwise silently fold into empty `{}` modules at runtime.
for (const apiFile of [
  'openai-completions.js',
  'openai-responses.js',
  'anthropic-messages.js',
  'google-generative-ai.js',
]) {
  const full = path.join(root, 'node_modules', '@earendil-works', 'pi-ai', 'dist', 'api', apiFile);
  if (!existsSync(full) || statSync(full).size < 1024) {
    throw new Error(
      `Dependency integrity check failed: ${full} is missing or truncated. Run npm ci before bundling.`,
    );
  }
  const src = readFileSync(full, 'utf8');
  if (!src.includes('streamSimple')) {
    throw new Error(`Dependency integrity check failed: ${apiFile} does not export streamSimple.`);
  }
}

mkdirSync(outDir, { recursive: true });

const result = await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  minify: true,
  metafile: true,
  sourcemap: false,
  logLevel: 'warning',
  banner: {
    js: [
      "import { createRequire as __gituBundleCreateRequire } from 'node:module';",
      'const require = __gituBundleCreateRequire(import.meta.url);',
    ].join('\n'),
  },
  external: [
    'node:*',
    '@silvia-odwyer/photon-node',
    'playwright',
    'playwright-core',
    'ssh2',
    'cpu-features',
    'pdfjs-dist',
    'firebase-admin',
    'firebase-admin/*',
    '@novnc/novnc',
    'three',
    'livekit-client',
    'livekit-server-sdk',
    'pino',
    'pino-pretty',
    'thread-stream',
    'typescript',
    'esbuild',
    'tsx',
    'fsevents',
  ],
});

const sizeMb = (statSync(outfile).size / (1024 * 1024)).toFixed(2);
if (result.metafile) {
  const emptyPiApis = Object.entries(result.metafile.inputs)
    .filter(([file, info]) => /pi-ai[\\/]dist[\\/]api[\\/][^\\/]+\.js$/i.test(file) && info.bytes === 0)
    .map(([file]) => file);
  if (emptyPiApis.length > 0) {
    throw new Error(`Bundle integrity check failed: empty pi-ai API module(s): ${emptyPiApis.join(', ')}`);
  }
}
const bundleText = readFileSync(outfile, 'utf8');
if (bundleText.includes('new URL("./ui-assets/",import.meta.url)')) {
  throw new Error('Bundle integrity check failed: dist/bundle/cli.js still contains the unbundled dev UI-assets loader.');
}
if (/join\([^)]*__dirname[^)]*["']photon_rs_bg\.wasm["']\)/.test(bundleText)) {
  throw new Error('Bundle integrity check failed: @silvia-odwyer/photon-node was inlined into dist/bundle/cli.js instead of staying external.');
}
for (const oauthMarker of ['https://auth.openai.com', 'https://claude.ai/oauth/authorize', 'login/device/code']) {
  if (!bundleText.includes(oauthMarker)) {
    throw new Error(`Bundle integrity check failed: built-in Pi OAuth flow (${oauthMarker}) was not bundled into dist/bundle/cli.js.`);
  }
}
console.log(`Bundled CLI server -> dist/bundle/cli.js (${sizeMb} MB).`);
if (process.env.GITU_BUNDLE_ANALYZE === '1' && result.metafile) {
  const byPkg = new Map();
  for (const [file, info] of Object.entries(result.metafile.inputs)) {
    const m = file.match(/node_modules[\\/](@[^\\/]+[\\/][^\\/]+|[^\\/]+)/);
    const key = m ? m[1] : file.startsWith('dist') ? file.split(/[\\/]/).slice(0, 2).join('/') : file;
    byPkg.set(key, (byPkg.get(key) ?? 0) + info.bytes);
  }
  const top = [...byPkg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  console.log('Top bundle inputs:', top.map(([k, b]) => `${k}=${(b / 1024 / 1024).toFixed(2)}MB`).join(', '));
}
