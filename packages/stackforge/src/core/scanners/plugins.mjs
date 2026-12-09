/**
 * src/core/scanners/plugins.mjs
 * Enumerates user and built-in Antigravity plugins, components, UI capability, and enabled state.
 */
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { listDirSafe, pathExists, readJsoncSafe, resolveRoots } from '../redactor.mjs';
import { MOCK_PLUGINS } from '../mock-fixtures.mjs';

const execFileAsync = promisify(execFile);

async function probePluginStates(configRoot) {
  const states = new Map();
  // 1. Try read-only Language Server GetAllPlugins when host env vars exist
  const lsAddr = process.env.ANTIGRAVITY_LS_ADDRESS;
  const csrf = process.env.ANTIGRAVITY_CSRF_TOKEN;
  if (lsAddr && csrf) {
    try {
      const resp = await fetch(`http://${lsAddr}/exa.language_server_pb.LanguageServerService/GetAllPlugins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-codeium-csrf-token': csrf },
        body: '{}',
        signal: AbortSignal.timeout(2000)
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data?.plugins)) {
          for (const p of data.plugins) {
            const dir = p.path ? p.path.split(/[\\/]/).pop() : p.name;
            if (dir) states.set(dir, !p.disabled);
            if (p.name) states.set(p.name, !p.disabled);
          }
          return { states, source: 'lsrpc' };
        }
      }
    } catch {
      // Fall back to config.json cleanly
    }
  }
  // 2. Read strictly `plugins` section from config.json (never auth/user tokens)
  const cfg = await readJsoncSafe(path.join(configRoot, 'config.json'));
  if (!cfg._error && cfg.plugins && typeof cfg.plugins === 'object') {
    for (const [k, v] of Object.entries(cfg.plugins)) {
      states.set(k, v?.enabled !== false);
    }
    return { states, source: 'config.json' };
  }
  // Fallback: agy plugin list --json (safe read-only CLI)
  try {
    const { stdout } = await execFileAsync('agy', ['plugin', 'list', '--json'], {
      shell: false,
      timeout: 5000,
      windowsHide: true
    });
    const arr = JSON.parse(stdout);
    if (Array.isArray(arr)) {
      for (const p of arr) states.set(p.name, p.enabled !== false);
      return { states, source: 'agy-cli' };
    }
  } catch {
    // Ignore when agy CLI unavailable in synthetic/isolated tests
  }
  return { states, source: 'manifest-default' };
}

async function scanPluginsRoot(rootPath, isBuiltin, stateMap, restrictedPaths) {
  const { entries, error } = await listDirSafe(rootPath);
  if (error) {
    if (error === 'EPERM' || error === 'EACCES') restrictedPaths.push(rootPath);
    return [];
  }
  const items = [];
  for (const e of entries.filter((x) => x.isDirectory())) {
    const pDir = path.join(rootPath, e.name);
    const pj = await readJsoncSafe(path.join(pDir, 'plugin.json'));
    const skillsRes = await listDirSafe(path.join(pDir, 'skills'));
    const agentsRes = await listDirSafe(path.join(pDir, 'agents'));
    const rulesRes = await listDirSafe(path.join(pDir, 'rules'));
    const mcpCfg = await readJsoncSafe(path.join(pDir, 'mcp_config.json'));

    const skills = skillsRes.entries.filter((s) => s.isDirectory()).map((s) => s.name);
    if (await pathExists(path.join(pDir, 'SKILL.md'))) skills.push(e.name);

    const agents = agentsRes.entries.filter((a) => a.isFile()).map((a) => a.name.replace(/\.md$/, ''));
    const rules = rulesRes.entries.filter((r) => r.isFile()).map((r) => r.name);
    const mcpServers = !mcpCfg._error && mcpCfg?.mcpServers ? Object.keys(mcpCfg.mcpServers) : [];
    const hasHooks = await pathExists(path.join(pDir, 'hooks.json'));
    const hasInstructions = await pathExists(path.join(pDir, 'instructions.md'));
    const hasUiWorkbench = await pathExists(path.join(pDir, 'dist', 'workbench.html'));
    const name = pj?.name || e.name;
    const enabled = stateMap.has(e.name)
      ? stateMap.get(e.name)
      : stateMap.has(name)
        ? stateMap.get(name)
        : !pj?.disabled;

    items.push({
      dir: e.name,
      name,
      displayName: pj?.displayName || name,
      version: pj?.version || (isBuiltin ? 'builtin' : null),
      description: String(pj?.description || '').slice(0, 220),
      enabled: Boolean(enabled),
      isBuiltin,
      hasUiWorkbench,
      hasHooks,
      hasInstructions,
      logo: pj?.logo || null,
      skills,
      agents,
      rules,
      mcpServers,
      suggestedPrompts: Array.isArray(pj?.suggestedPrompts) ? pj.suggestedPrompts.slice(0, 3) : [],
      path: path.join(pDir, 'plugin.json'),
      customizationLink: `customization://${e.name}`
    });
  }
  return items;
}

/**
 * Scan user and built-in plugins with component counts and live enabled state.
 */
export async function scanPlugins(opts = {}) {
  if (opts.mock || process.env.STACKFORGE_MOCK === '1') {
    return structuredClone(MOCK_PLUGINS);
  }
  const roots = resolveRoots(opts);
  const restrictedPaths = [];
  const { states, source: stateSource } = await probePluginStates(roots.configRoot);

  const userItems = await scanPluginsRoot(path.join(roots.configRoot, 'plugins'), false, states, restrictedPaths);
  const builtinItems = await scanPluginsRoot(path.join(roots.builtinRoot, 'plugins'), true, states, restrictedPaths);
  const items = [...userItems, ...builtinItems];

  return {
    items,
    stateSource,
    counts: {
      total: items.length,
      user: userItems.length,
      builtin: builtinItems.length,
      enabled: items.filter((p) => p.enabled).length,
      disabled: items.filter((p) => !p.enabled).length,
      withUi: items.filter((p) => p.hasUiWorkbench).length
    },
    restrictedPaths
  };
}
