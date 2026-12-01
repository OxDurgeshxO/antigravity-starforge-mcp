/**
 * src/core/graph-and-budget.mjs
 * Cross-layer dependency graph, 10,240 static token budget simulator,
 * manifest-only browser extension scanner, memory/graph probes, and scratch/ fix-plan generator.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { listDirSafe, pathExists, readJsoncSafe, resolveRoots, toFileUri } from './redactor.mjs';

const execFileAsync = promisify(execFile);

const PLUGIN_CLI_LINKS = {
  cloudflare: ['cf', 'wrangler'],
  starforge: ['gh'],
  repoforge: ['gh'],
  stackforge: ['node', 'agy', 'agy-forge'],
  'android-cli-plugin': ['android'],
  firebase: ['firebase']
};

/**
 * Build cross-layer nodes and edges linking plugins, skills, MCPs, frameworks, harnesses, and CLIs.
 */
export function buildDependencyGraph(state) {
  const nodes = new Map();
  const edges = [];

  const addNode = (id, label, layer, meta = {}) => {
    if (!nodes.has(id)) nodes.set(id, { id, label, layer, meta });
  };
  const addEdge = (from, to, kind) => {
    edges.push({ from, to, kind });
  };

  for (const p of state?.plugins?.items || []) {
    const pid = `plugin:${p.dir}`;
    addNode(pid, p.displayName || p.name, 'plugin', { enabled: p.enabled, hasUi: p.hasUiWorkbench });
    for (const s of p.skills || []) {
      const sid = `skill:${s}`;
      addNode(sid, s, 'skill');
      addEdge(pid, sid, 'bundles');
    }
    for (const m of p.mcpServers || []) {
      const mid = `mcp:${p.dir}_${m}`;
      addNode(mid, `${p.dir}_${m}`, 'mcp');
      addEdge(pid, mid, 'exposes');
    }
    for (const a of p.agents || []) {
      const aid = `agent:${a}`;
      addNode(aid, a, 'agent');
      addEdge(pid, aid, 'bundles');
    }
    for (const c of PLUGIN_CLI_LINKS[p.dir] || []) {
      const cid = `cli:${c}`;
      addNode(cid, c, 'cli');
      addEdge(pid, cid, 'uses_cli');
    }
  }

  for (const s of state?.skills?.items || []) {
    addNode(`skill:${s.name}`, s.name, 'skill', { source: s.source, loadTier: s.loadTier });
  }
  for (const m of state?.mcps?.items || []) {
    addNode(`mcp:${m.name}`, m.name, 'mcp', { health: m.health, toolCount: m.toolCount });
  }
  for (const h of state?.architecture?.harnesses || []) {
    const hid = `harness:${h.id}`;
    addNode(hid, h.name, 'harness', { version: h.version });
    addEdge(hid, 'skill:enterprise-harness', 'governs');
  }
  for (const r of (state?.architecture?.routes || []).slice(0, 40)) {
    if (r.owner) {
      addNode(`skill:${r.owner}`, r.owner, 'skill');
      if (r.fallback) {
        addNode(`skill:${r.fallback}`, r.fallback, 'skill');
        addEdge(`skill:${r.owner}`, `skill:${r.fallback}`, 'routes');
      }
    }
  }

  return {
    nodes: [...nodes.values()],
    edges
  };
}

/**
 * Estimate combined static context token footprint against the 10,240 static ceiling.
 */
export function computeTotalTokenBudget(state, { disabledPlugins = [], disabledMcps = [] } = {}) {
  const disabledPluginSet = new Set(disabledPlugins);
  const disabledMcpSet = new Set(disabledMcps);

  const rulesTokens = state?.architecture?.rulesBudget?.alwaysOnTokens ?? 0;
  const constitutionTokens = 1580; // AGENTS.md / GEMINI.md static kernel baseline (~6.3 KB)

  const enabledPlugins = new Set(
    (state?.plugins?.items || [])
      .filter((p) => p.enabled && !disabledPluginSet.has(p.dir))
      .map((p) => p.dir)
  );

  const activeSkills = (state?.skills?.items || []).filter(
    (s) => s.source !== 'plugin' || !s.ownerPlugin || (enabledPlugins.has(s.ownerPlugin) && !disabledPluginSet.has(s.ownerPlugin))
  );
  const skillsMetaTokens = activeSkills.length * 28;

  const activeMcps = (state?.mcps?.items || []).filter((m) => {
    if (m.disabled || disabledMcpSet.has(m.name)) return false;
    if (m.ownerPlugin && disabledPluginSet.has(m.ownerPlugin)) return false;
    return true;
  });
  const mcpSchemaTokens = activeMcps.reduce((sum, m) => sum + Math.max(12, (m.toolCount || 1) * 18), 0);

  const totalTokens = rulesTokens + constitutionTokens + skillsMetaTokens + mcpSchemaTokens;
  const ceiling = 10240;
  return {
    ceiling,
    softLimit: Math.round(ceiling * 0.85),
    totalTokens,
    withinBudget: totalTokens <= ceiling,
    overSoftLimit: totalTokens >= Math.round(ceiling * 0.85),
    breakdown: {
      rulesTokens,
      constitutionTokens,
      skillsMetaTokens,
      mcpSchemaTokens
    },
    activeCounts: {
      skills: activeSkills.length,
      mcps: activeMcps.length,
      plugins: enabledPlugins.size
    },
    disabledPlugins: [...disabledPluginSet]
  };
}

/**
 * Generate a safe, review-only Markdown fix plan strictly inside scratch/.
 */
export async function generateGapFixPlan(gapCode, state, { scratchRoot }) {
  const safeCode = String(gapCode || 'GENERAL').replace(/[^A-Za-z0-9_-]/g, '');
  const base = path.resolve(scratchRoot);
  await fs.mkdir(base, { recursive: true });
  const realBase = await fs.realpath(base);
  const fileName = `stackforge-fix-${safeCode}.md`;
  const target = path.resolve(realBase, fileName);
  if (!target.startsWith(realBase + path.sep)) {
    throw new Error('Resolved fix plan escaped scratchRoot');
  }

  let steps = [];
  let previewBody = '';

  if (safeCode === 'MISSING_MCP_INSTRUCTIONS') {
    const missing = (state?.mcps?.items || []).filter((m) => m.schemaDir && !m.instructionsPresent).map((m) => m.name);
    steps = missing.map((m) => `Create instructions.md for MCP server '${m}' documenting read/write tools and prerequisites.`);
    previewBody = missing
      .map((m) => `### ${m}\n\`\`\`markdown\n# ${m} MCP Instructions\n\n- Purpose: Describe domain scope.\n- Safety: Confirm before mutating tools.\n\`\`\``)
      .join('\n\n');
  } else if (safeCode === 'UNROUTED_FORGE_PLUGINS') {
    const missingForge = ['starforge', 'repoforge', 'stackforge'];
    steps = missingForge.map((f) => `Add single-owner precedence row for '${f}' to rules/framework-routing.md & .governance/routing.json.`);
    previewBody = [
      '| **GitHub Stars & Triage Workbench** | `starforge` | `starred-repo-reviewer` | browsing GitHub star lists, daily star delta, or SEP-1865 star triage |',
      '| **GitHub All-Repos Intelligence** | `repoforge` | `github-portfolio-auditor` | inspecting all public/private/fork/archived owned repos via SEP-1865 workbench |',
      '| **Antigravity Ecosystem Intelligence** | `stackforge` | `antigravity-capability-audit` | inspecting all skills, MCPs, CLIs, plugins, extensions, hierarchy, and harnesses |'
    ].join('\n');
  } else if (safeCode === 'MCP_OVERLAP' || safeCode === 'MCP_MOCK_STUB') {
    const stubs = (state?.mcps?.items || []).filter((m) => m.health === 'MOCK_STUB').map((m) => m.name);
    steps = [
      ...stubs.map((s) => `Review mock stub '${s}': upgrade implementation or run 'agy mcp disable ${s}' with explicit approval.`),
      'Resolve duplicate chrome-devtools-mcp vs chrome_devtools and cloudflare-mcp vs cloudflare_cloudflare entries.'
    ];
    previewBody = steps.map((s) => `- ${s}`).join('\n');
  } else {
    steps = [`Inspect gap '${safeCode}' and apply minimal bounded fix with explicit human chat approval.`];
    previewBody = steps.map((s) => `- ${s}`).join('\n');
  }

  const md = `# StackForge Fix Plan — ${safeCode}\nGenerated: ${new Date().toISOString()}\n\n## Recommended Steps (Approval Required Before Applying)\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\n## Proposed Diff / Draft Content\n${previewBody}\n`;
  await fs.writeFile(target, md, 'utf8');

  return {
    code: safeCode,
    steps,
    previewFile: `scratch/${fileName}`,
    previewUri: toFileUri(target)
  };
}

/**
 * Scan OS browser Extension directories strictly for manifest.json name/version/permissions.
 * Never opens Cookies, Login Data, Preferences, or session storage files.
 */
export async function scanBrowserExtensionsManifestOnly(customRoots = null) {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const roots =
    customRoots ||
    [
      { browser: 'Chrome', dir: path.join(localAppData, 'Google', 'Chrome', 'User Data', 'Default', 'Extensions') },
      { browser: 'Edge', dir: path.join(localAppData, 'Microsoft', 'Edge', 'User Data', 'Default', 'Extensions') },
      { browser: 'Brave', dir: path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'User Data', 'Default', 'Extensions') }
    ];

  const items = [];
  const restrictedPaths = [];

  for (const r of roots) {
    const extIds = await listDirSafe(r.dir);
    if (extIds.error) {
      if (extIds.error === 'EPERM' || extIds.error === 'EACCES') restrictedPaths.push(r.dir);
      continue;
    }
    for (const extDir of extIds.entries.filter((e) => e.isDirectory())) {
      const versRes = await listDirSafe(path.join(r.dir, extDir.name));
      const latestVer = versRes.entries.filter((v) => v.isDirectory()).map((v) => v.name).sort().pop();
      if (!latestVer) continue;
      const mPath = path.join(r.dir, extDir.name, latestVer, 'manifest.json');
      const manifest = await readJsoncSafe(mPath);
      if (manifest._error || !manifest.name) continue;
      const rawName = String(manifest.name);
      const displayName = rawName.startsWith('__MSG_') ? `${r.browser} Ext (${extDir.name.slice(0, 8)})` : rawName;
      items.push({
        id: `bext:${r.browser.toLowerCase()}:${extDir.name}`,
        name: displayName,
        kind: 'browser-installed',
        browser: r.browser,
        version: manifest.version || latestVer,
        manifestVersion: manifest.manifest_version || null,
        permissions: Array.isArray(manifest.permissions) ? manifest.permissions.slice(0, 10) : [],
        status: 'INSTALLED',
        path: mPath,
        fileUri: toFileUri(mPath)
      });
    }
  }
  return { items, restrictedPaths };
}

/**
 * Inspect mempalace.db size/tables and skills-graph graph.json node/edge stats safely.
 */
export async function probeMemoryAndGraphStats(opts = {}) {
  const roots = resolveRoots(opts);
  const out = [];

  const memDb = path.join(roots.configRoot, 'mempalace.db');
  if (await pathExists(memDb)) {
    const stat = await fs.stat(memDb).catch(() => null);
    let tables = [];
    try {
      const { stdout } = await execFileAsync('sqlite3', [memDb, '.tables'], {
        shell: false,
        timeout: 3000,
        windowsHide: true
      });
      tables = stdout.trim().split(/\s+/).filter(Boolean);
    } catch {
      // ignore if sqlite3 unavailable or locked
    }
    out.push({
      name: 'mempalace.db',
      kind: 'sqlite',
      bytes: stat?.size ?? 0,
      tables,
      path: memDb,
      fileUri: toFileUri(memDb)
    });
  }

  const graphJsonPath = path.join(roots.configRoot, 'skills-graph', 'graphify-out', 'graph.json');
  const altGraphPath = path.join(roots.configRoot, 'skills-graph', 'graph.json');
  const resolvedGraph = (await pathExists(graphJsonPath)) ? graphJsonPath : (await pathExists(altGraphPath)) ? altGraphPath : null;

  if (resolvedGraph) {
    const data = await readJsoncSafe(resolvedGraph);
    const stat = await fs.stat(resolvedGraph).catch(() => null);
    const nodes = Array.isArray(data?.nodes) ? data.nodes.length : 0;
    const edges = Array.isArray(data?.links) ? data.links.length : Array.isArray(data?.edges) ? data.edges.length : 0;
    out.push({
      name: 'skills-graph',
      kind: 'graphify',
      bytes: stat?.size ?? 0,
      nodes,
      edges,
      path: resolvedGraph,
      fileUri: toFileUri(resolvedGraph)
    });
  } else if (await pathExists(path.join(roots.configRoot, 'skills-graph'))) {
    out.push({
      name: 'skills-graph',
      kind: 'graphify',
      bytes: 0,
      nodes: null,
      edges: null,
      path: path.join(roots.configRoot, 'skills-graph'),
      fileUri: toFileUri(path.join(roots.configRoot, 'skills-graph'))
    });
  }

  return out;
}

/**
 * Scan ~/.antigravity-ide/extensions/extensions.json (or directories) for IDE extensions.
 */
export async function scanIdeExtensions(customDir = null) {
  const ideExtRoot = customDir || path.join(os.homedir(), '.antigravity-ide', 'extensions');
  const restrictedPaths = [];
  const items = [];

  const regPath = path.join(ideExtRoot, 'extensions.json');
  const reg = await readJsoncSafe(regPath);
  if (Array.isArray(reg)) {
    for (const entry of reg) {
      const id = entry?.identifier?.id;
      if (!id) continue;
      const rel = entry.relativeLocation || '';
      const extDir = rel ? path.join(ideExtRoot, rel) : ideExtRoot;
      items.push({
        id: `ide-ext:${id}`,
        name: id,
        kind: 'ide-extension',
        version: entry.version || null,
        publisher: entry.metadata?.publisherDisplayName || id.split('.')[0] || null,
        description: `${entry.metadata?.publisherDisplayName || 'Antigravity IDE'} extension (${rel || id})`,
        status: 'INSTALLED',
        path: extDir,
        fileUri: toFileUri(extDir)
      });
    }
    return { items, restrictedPaths };
  }
  if (reg._error === 'EPERM' || reg._error === 'EACCES') {
    restrictedPaths.push(regPath);
  }
  const dirRes = await listDirSafe(ideExtRoot);
  if (dirRes.error === 'EPERM' || dirRes.error === 'EACCES') restrictedPaths.push(ideExtRoot);
  for (const d of dirRes.entries.filter((e) => e.isDirectory() && !e.name.startsWith('.'))) {
    items.push({
      id: `ide-ext:${d.name}`,
      name: d.name,
      kind: 'ide-extension',
      version: null,
      description: 'Antigravity IDE extension directory',
      status: 'INSTALLED',
      path: path.join(ideExtRoot, d.name),
      fileUri: toFileUri(path.join(ideExtRoot, d.name))
    });
  }
  return { items, restrictedPaths };
}
