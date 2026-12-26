/**
 * src/core/scanners/extensions.mjs
 * Enumerates workspace/scratch MV3 extensions, sidecars, SEP-1865 UI apps, scheduled tasks, and CLI extensions.
 * Never reads browser cookies, history, login data, or session profiles.
 */
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { listDirSafe, pathExists, readJsoncSafe, resolveRoots, toFileUri } from '../redactor.mjs';
import { scanBrowserExtensionsManifestOnly, scanIdeExtensions } from '../graph-and-budget.mjs';
import { MOCK_EXTENSIONS } from '../mock-fixtures.mjs';

const execFileAsync = promisify(execFile);

export async function scanExtensions(opts = {}) {
  if (opts.mock || process.env.STACKFORGE_MOCK === '1') {
    return structuredClone(MOCK_EXTENSIONS);
  }
  const roots = resolveRoots(opts);
  const restrictedPaths = [];
  const items = [];

  // 1. Workspace / scratch Chrome MV3 extensions (e.g. pagelens-ext)
  const scratchRes = await listDirSafe(roots.scratchRoot);
  if (scratchRes.error === 'EPERM') restrictedPaths.push(roots.scratchRoot);
  for (const d of scratchRes.entries.filter((e) => e.isDirectory())) {
    const mPath = path.join(roots.scratchRoot, d.name, 'manifest.json');
    if (!(await pathExists(mPath))) continue;
    const manifest = await readJsoncSafe(mPath);
    if (manifest._error || !manifest.manifest_version) continue;
    items.push({
      id: `ext:${d.name}`,
      name: manifest.name || d.name,
      kind: 'browser-mv3',
      version: manifest.version || null,
      manifestVersion: manifest.manifest_version,
      permissions: Array.isArray(manifest.permissions) ? manifest.permissions : [],
      description: String(manifest.description || '').slice(0, 180),
      status: 'ACTIVE',
      path: mPath,
      fileUri: toFileUri(mPath)
    });
  }

  // 2. Antigravity Sidecar Automations
  const sidecarsRes = await listDirSafe(path.join(roots.configRoot, 'sidecars'));
  for (const d of sidecarsRes.entries.filter((e) => e.isDirectory())) {
    const sPath = path.join(roots.configRoot, 'sidecars', d.name, 'sidecar.json');
    const sc = await readJsoncSafe(sPath);
    if (sc._error) continue;
    items.push({
      id: `sidecar:${d.name}`,
      name: sc.display_name || d.name,
      kind: 'sidecar',
      version: sc.builtin || 'sidecar',
      schedule: Array.isArray(sc.args) ? sc.args[0] : null,
      description: String(sc.description || '').slice(0, 180),
      status: 'CONFIGURED',
      path: sPath,
      fileUri: toFileUri(sPath)
    });
  }

  // 3. Installed SEP-1865 ui:// Workbench Apps across plugins
  const pluginsDir = path.join(roots.configRoot, 'plugins');
  const pluginsRes = await listDirSafe(pluginsDir);
  for (const p of pluginsRes.entries.filter((e) => e.isDirectory())) {
    const htmlPath = path.join(pluginsDir, p.name, 'dist', 'workbench.html');
    if (!(await pathExists(htmlPath))) continue;
    const pj = await readJsoncSafe(path.join(pluginsDir, p.name, 'plugin.json'));
    items.push({
      id: `ui:${p.name}`,
      name: `${pj?.displayName || pj?.name || p.name} Workbench`,
      kind: 'sep-1865-app',
      version: pj?.version || null,
      uri: `ui://${p.name}/workbench.html`,
      description: String(pj?.description || '').slice(0, 180),
      status: 'ACTIVE',
      path: htmlPath,
      fileUri: toFileUri(htmlPath)
    });
  }

  // 4. GitHub CLI extensions (safe read-only probe, graceful on sandbox ACL)
  try {
    const { stdout } = await execFileAsync('gh', ['extension', 'list'], {
      shell: false,
      timeout: 3000,
      windowsHide: true
    });
    for (const line of stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
      const [name, repo, ver] = line.split(/\t+/);
      if (!name) continue;
      items.push({
        id: `gh-ext:${name}`,
        name,
        kind: 'cli-extension',
        version: ver || null,
        description: repo || 'GitHub CLI extension',
        status: 'ACTIVE',
        path: null,
        fileUri: null
      });
    }
  } catch {
    restrictedPaths.push('gh extension list (AppData ACL / unavailable)');
  }

  // 6. OS Browser extensions (manifest.json metadata ONLY — zero cookies/profiles)
  const bExt = await scanBrowserExtensionsManifestOnly(opts.browserExtRoots || null);
  items.push(...bExt.items);
  restrictedPaths.push(...bExt.restrictedPaths);

  // 7. Antigravity IDE extensions (~/.antigravity-ide/extensions)
  const ideExt = await scanIdeExtensions(opts.ideExtRoot || null);
  items.push(...ideExt.items);
  restrictedPaths.push(...ideExt.restrictedPaths);

  return {
    items,
    counts: {
      total: items.length,
      browserMv3: items.filter((i) => i.kind === 'browser-mv3').length,
      browserInstalled: items.filter((i) => i.kind === 'browser-installed').length,
      ideExtensions: items.filter((i) => i.kind === 'ide-extension').length,
      sidecars: items.filter((i) => i.kind === 'sidecar').length,
      sep1865Apps: items.filter((i) => i.kind === 'sep-1865-app').length,
      scheduledTasks: items.filter((i) => i.kind === 'scheduled-task').length,
      cliExtensions: items.filter((i) => i.kind === 'cli-extension').length
    },
    restrictedPaths
  };
}
