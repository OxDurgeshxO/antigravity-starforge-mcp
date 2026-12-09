/**
 * src/core/scanners/mcps.mjs
 * Enumerates user MCP config, plugin MCP configs, schema cache tools, instructions coverage, and health.
 */
import path from 'node:path';
import {
  listDirSafe,
  pathExists,
  readJsoncSafe,
  resolveRoots,
  sanitizeMcpServerEntry
} from '../redactor.mjs';
import { MOCK_MCPS } from '../mock-fixtures.mjs';

const MOCK_STUB_SERVERS = new Set([
  'cloudflare-mcp',
  'sentry-mcp',
  'polyglot-test-mcp',
  'agent-reach-mcp',
  'omniroute-mcp'
]);

const BLOCKED_SERVERS = new Set(['notebooklm-mcp']);

/**
 * Scan all configured MCPs, plugin MCPs, and cached schema directories without exposing secrets.
 */
export async function scanMcps(opts = {}) {
  if (opts.mock || process.env.STACKFORGE_MOCK === '1') {
    return structuredClone(MOCK_MCPS);
  }
  const roots = resolveRoots(opts);
  const restrictedPaths = [];
  let sourceMode = 'live';

  // 1. User mcp_config.json (fallback to antigravity-master-config mirror if EPERM)
  const liveMcpPath = path.join(roots.configRoot, 'mcp_config.json');
  let userCfg = await readJsoncSafe(liveMcpPath);
  if (userCfg._error) {
    if (userCfg._error === 'EPERM' || userCfg._error === 'EACCES') {
      restrictedPaths.push(liveMcpPath);
    }
    const mirrorCfg = await readJsoncSafe(path.join(roots.masterMirrorRoot, 'mcp_config.json'));
    if (!mirrorCfg._error) {
      userCfg = mirrorCfg;
      sourceMode = 'mirror_fallback';
    }
  }

  const configuredMap = new Map();
  for (const [name, cfg] of Object.entries(userCfg?.mcpServers || {})) {
    configuredMap.set(name, sanitizeMcpServerEntry(name, cfg, { scope: 'user', ownerPlugin: null }));
  }

  // 2. Plugin-bundled mcp_config.json
  const pluginsDir = path.join(roots.configRoot, 'plugins');
  const { entries: pluginDirs } = await listDirSafe(pluginsDir);
  for (const pDir of pluginDirs.filter((e) => e.isDirectory())) {
    const pMcp = await readJsoncSafe(path.join(pluginsDir, pDir.name, 'mcp_config.json'));
    if (pMcp._error) continue;
    for (const [srvName, cfg] of Object.entries(pMcp?.mcpServers || {})) {
      const namespaced = `${pDir.name}_${srvName}`;
      configuredMap.set(
        namespaced,
        sanitizeMcpServerEntry(namespaced, cfg, { scope: 'plugin', ownerPlugin: pDir.name, rawName: srvName })
      );
    }
  }

  // 3. Schema cache directories under ~/.gemini/antigravity/mcp/
  const { entries: schemaDirs, error: schemaErr } = await listDirSafe(roots.mcpSchemaRoot);
  if (schemaErr === 'EPERM') restrictedPaths.push(roots.mcpSchemaRoot);

  const schemaMap = new Map();
  for (const d of schemaDirs.filter((e) => e.isDirectory())) {
    const dirFull = path.join(roots.mcpSchemaRoot, d.name);
    const { entries: files } = await listDirSafe(dirFull);
    const tools = files
      .filter((f) => f.isFile() && f.name.endsWith('.json'))
      .map((f) => f.name.replace(/\.json$/, ''))
      .sort();
    const instructionsPresent =
      (await pathExists(path.join(dirFull, 'instructions.md'))) ||
      (configuredMap.get(d.name)?.ownerPlugin
        ? await pathExists(path.join(pluginsDir, configuredMap.get(d.name).ownerPlugin, 'instructions.md'))
        : false);
    schemaMap.set(d.name, { tools, toolCount: tools.length, instructionsPresent });
  }

  // Merge configured + schema-only servers
  const allNames = new Set([...configuredMap.keys(), ...schemaMap.keys()]);
  const items = [];
  for (const name of [...allNames].sort()) {
    const base = configuredMap.get(name) || {
      name,
      scope: name.includes('_') ? 'plugin_or_cached' : 'schema_cache',
      ownerPlugin: null,
      transport: 'unknown',
      command: null,
      url: null,
      args: [],
      disabled: false,
      envKeys: [],
      headerKeys: []
    };
    const schema = schemaMap.get(name) || { tools: [], toolCount: 0, instructionsPresent: false };
    let health = 'HEALTHY';
    if (BLOCKED_SERVERS.has(name)) health = 'BLOCKED';
    else if (base.disabled) health = 'DISABLED';
    else if (MOCK_STUB_SERVERS.has(name)) health = 'MOCK_STUB';
    else if (!configuredMap.has(name) && schema.toolCount === 0) health = 'UNCONFIGURED';

    items.push({
      ...base,
      schemaDir: schemaMap.has(name) ? name : null,
      toolCount: schema.toolCount,
      tools: schema.tools,
      instructionsPresent: schema.instructionsPresent,
      health
    });
  }

  // Detect structural overlaps strictly between active (non-disabled) servers
  const activeNames = new Set(items.filter((i) => !i.disabled && i.health !== 'BLOCKED').map((i) => i.name));
  const overlaps = [];
  if (activeNames.has('chrome-devtools-mcp') && activeNames.has('chrome_devtools')) {
    overlaps.push({ pair: ['chrome-devtools-mcp', 'chrome_devtools'], reason: 'Duplicate active Chrome DevTools MCP namespaces' });
  }
  if (activeNames.has('cloudflare-mcp') && activeNames.has('cloudflare_cloudflare')) {
    overlaps.push({ pair: ['cloudflare-mcp', 'cloudflare_cloudflare'], reason: 'Local mock stub vs official Cloudflare plugin MCP' });
  }

  const schemaTools = [...schemaMap.values()].reduce((acc, s) => acc + s.toolCount, 0);
  return {
    items,
    summary: {
      configuredTotal: configuredMap.size,
      schemaServers: schemaMap.size,
      schemaTools,
      healthy: items.filter((i) => i.health === 'HEALTHY').length,
      mockStubs: items.filter((i) => i.health === 'MOCK_STUB').length,
      blocked: items.filter((i) => i.health === 'BLOCKED').length,
      missingInstructions: items.filter((i) => i.schemaDir && !i.instructionsPresent).length
    },
    overlaps,
    sourceMode,
    restrictedPaths
  };
}
