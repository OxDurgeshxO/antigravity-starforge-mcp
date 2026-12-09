/**
 * src/core/scanners/clis.mjs
 * Probes installed host developer/AI/cloud CLIs (shell: false) + global scripts and git hooks.
 */
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { listDirSafe, resolveRoots } from '../redactor.mjs';
import { MOCK_CLIS } from '../mock-fixtures.mjs';

const execFileAsync = promisify(execFile);

const DEFAULT_CLIS = [
  ['agy', ['--version'], 'Antigravity'],
  ['agy-forge', ['--help'], 'Antigravity'],
  ['gh', ['--version'], 'GitHub'],
  ['git', ['--version'], 'VCS'],
  ['node', ['--version'], 'Runtime'],
  ['npm', ['--version'], 'Package'],
  ['npx', ['--version'], 'Package'],
  ['pnpm', ['--version'], 'Package'],
  ['python', ['--version'], 'Runtime'],
  ['uv', ['--version'], 'Python'],
  ['go', ['version'], 'Runtime'],
  ['cf', ['--version'], 'Cloudflare'],
  ['wrangler', ['--version'], 'Cloudflare'],
  ['gcloud', ['--version'], 'GCP'],
  ['bq', ['version'], 'GCP'],
  ['android', ['--version'], 'Mobile'],
  ['orca', ['--version'], 'Orchestration'],
  ['gitleaks', ['version'], 'Security'],
  ['claude', ['--version'], 'AI CLI'],
  ['codex', ['--version'], 'AI CLI'],
  ['docker', ['--version'], 'Containers'],
  ['sqlite3', ['-version'], 'Database'],
  ['firebase', ['--version'], 'Firebase'],
  ['rg', ['--version'], 'Search'],
  ['jq', ['--version'], 'JSON'],
  ['curl', ['--version'], 'HTTP']
];

async function probeOneCli(name, versionArgs, category) {
  const locator = process.platform === 'win32' ? 'where.exe' : 'which';
  try {
    const { stdout } = await execFileAsync(locator, [name], {
      shell: false,
      timeout: 3000,
      windowsHide: true
    });
    const binPath = stdout.split(/\r?\n/).find(Boolean)?.trim() || null;
    const isWinStub = Boolean(binPath && /WindowsApps\\python\.exe$/i.test(binPath));
    let version = null;
    let warning = isWinStub ? 'Windows Store stub — prefer node.exe or uv' : null;
    if (!isWinStub && binPath) {
      try {
        const res = await execFileAsync(binPath, versionArgs, {
          shell: false,
          timeout: 3000,
          windowsHide: true
        });
        version = (res.stdout || res.stderr || '').split(/\r?\n/).find(Boolean)?.trim()?.slice(0, 90) || null;
      } catch {
        version = 'installed (version probe skipped/blocked)';
      }
    } else if (isWinStub) {
      version = 'store-stub';
    }
    return { name, category, installed: true, path: binPath, version, warning };
  } catch {
    return { name, category, installed: false, path: null, version: null, warning: null };
  }
}

/**
 * Probe host CLIs plus config scripts and git hooks.
 */
export async function scanClis(opts = {}) {
  if (opts.mock || process.env.STACKFORGE_MOCK === '1') {
    return structuredClone(MOCK_CLIS);
  }
  const roots = resolveRoots(opts);
  const restrictedPaths = [];
  const items = await Promise.all(DEFAULT_CLIS.map(([n, args, cat]) => probeOneCli(n, args, cat)));

  let scriptsRes = await listDirSafe(path.join(roots.configRoot, 'scripts'));
  if (scriptsRes.error) {
    if (scriptsRes.error === 'EPERM') restrictedPaths.push(path.join(roots.configRoot, 'scripts'));
    scriptsRes = await listDirSafe(path.join(roots.masterMirrorRoot, 'scripts'));
  }
  const scripts = scriptsRes.entries.filter((e) => e.isFile()).map((e) => e.name);

  let hooksRes = await listDirSafe(path.join(roots.configRoot, '.githooks'));
  if (hooksRes.error) {
    if (hooksRes.error === 'EPERM') restrictedPaths.push(path.join(roots.configRoot, '.githooks'));
    hooksRes = await listDirSafe(path.join(roots.masterMirrorRoot, '.githooks'));
  }
  const githooks = hooksRes.entries.filter((e) => e.isFile()).map((e) => e.name);

  return {
    items,
    scripts,
    githooks,
    counts: {
      probed: items.length,
      installed: items.filter((c) => c.installed).length,
      missing: items.filter((c) => !c.installed).length,
      warnings: items.filter((c) => Boolean(c.warning)).length
    },
    restrictedPaths
  };
}
