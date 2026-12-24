/**
 * Copies a built package into the Antigravity plugin folder. Run on purpose with `npm run install:plugin`.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const name = process.argv[2];
if (!['starforge', 'repoforge', 'stackforge'].includes(name)) throw new Error('Usage: install-plugin.mjs <starforge|repoforge|stackforge>');
const target = path.join(os.homedir(), '.gemini', 'config', 'plugins', name, 'dist');
await fs.mkdir(target, { recursive: true });
for (const file of ['workbench.html', 'server.mjs']) {
  await fs.copyFile(path.resolve('dist', file), path.join(target, file));
}
process.stdout.write(`Installed ${name} into ${target}\n`);
