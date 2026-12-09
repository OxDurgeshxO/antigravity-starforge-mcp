/**
 * scripts/build-unified.mjs
 * Builds dist/{starforge,repoforge,stackforge}.html (single-file SEP-1865 apps) and dist/unified.mjs
 * (bundled unified server). Writes only inside dist/; no plugin mirroring.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
await fs.mkdir(DIST, { recursive: true });

const apps = [['starforge', ROOT], ['repoforge', path.join(ROOT, 'packages', 'repoforge')], ['stackforge', path.join(ROOT, 'packages', 'stackforge')]];
for (const [name, dir] of apps) {
  const res = await esbuild.build({ entryPoints: [path.join(dir, 'src', 'app', 'workbench.ts')], bundle: true, minify: true, format: 'iife', target: ['es2020'], write: false });
  const js = res.outputFiles[0].text.replace(/<\/script/gi, '<\/script');
  const tpl = await fs.readFile(path.join(dir, 'src', 'app', 'workbench.html'), 'utf8');
  const html = tpl.replace('<!-- WORKBENCH_BUNDLE -->', () => `<script>${js}</script>`);
  if (Buffer.byteLength(html, 'utf8') > 10 * 1024 * 1024) throw new Error(`${name}.html exceeds 10 MiB SEP-1865 ceiling`);
  await fs.writeFile(path.join(DIST, `${name}.html`), html, 'utf8');
}

await esbuild.build({
  entryPoints: [path.join(ROOT, 'src', 'mcp', 'unified.mjs')],
  bundle: true, platform: 'node', target: ['node20'], format: 'esm',
  outfile: path.join(DIST, 'unified.mjs'),
  define: { 'process.env.FORGE_UNIFIED': '"1"' },
  banner: { js: `import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);` }
});
process.stdout.write('[build:unified] dist/{starforge,repoforge,stackforge}.html + dist/unified.mjs ready\n');
