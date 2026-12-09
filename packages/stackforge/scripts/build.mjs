/**
 * scripts/build.mjs
 * Zero-Vite (ADR-001) single-file MCP App builder + server distributor.
 * Bundles src/app/workbench.ts inline into dist/workbench.html and builds dist/server.mjs,
 * mirroring dist/ into ~/.gemini/config/plugins/stackforge/dist/.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PLUGIN_DIST = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'stackforge', 'dist');

await fs.mkdir(DIST, { recursive: true });

const uiRes = await esbuild.build({
  entryPoints: [path.join(ROOT, 'src', 'app', 'workbench.ts')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020'],
  write: false
});

const bundledJs = uiRes.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const template = await fs.readFile(path.join(ROOT, 'src', 'app', 'workbench.html'), 'utf8');
const html = template.replace('<!-- WORKBENCH_BUNDLE -->', () => `<script>${bundledJs}</script>`);

const outHtml = path.join(DIST, 'workbench.html');
await fs.writeFile(outHtml, html, 'utf8');
const htmlBytes = Buffer.byteLength(html, 'utf8');
if (htmlBytes > 10 * 1024 * 1024) {
  throw new Error(`workbench.html (${htmlBytes} bytes) exceeds 10 MiB SEP-1865 ceiling`);
}

await esbuild.build({
  entryPoints: [path.join(ROOT, 'src', 'mcp', 'server.mjs')],
  bundle: true,
  platform: 'node',
  target: ['node20'],
  format: 'esm',
  outfile: path.join(DIST, 'server.mjs'),
  banner: {
    js: `import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);`
  }
});

try {
  await fs.mkdir(PLUGIN_DIST, { recursive: true });
  await fs.copyFile(outHtml, path.join(PLUGIN_DIST, 'workbench.html'));
  await fs.copyFile(path.join(DIST, 'server.mjs'), path.join(PLUGIN_DIST, 'server.mjs'));
} catch (err) {
  process.stderr.write(`[build] Plugin mirror skipped: ${err.message}\n`);
}

process.stdout.write(`[build] dist/workbench.html (${(htmlBytes / 1024).toFixed(1)} KiB) + dist/server.mjs ready\n`);
