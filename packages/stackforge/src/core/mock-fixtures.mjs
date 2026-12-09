/**
 * src/core/mock-fixtures.mjs
 * Deterministic STACKFORGE_MOCK=1 fixtures across every ecosystem category.
 */

export const MOCK_SKILLS = {
  items: [
    {
      id: 'global:superpowers',
      name: 'superpowers',
      source: 'global',
      ownerPlugin: null,
      version: '1.1.0',
      loadTier: 'M',
      lastVerified: '2026-11-14',
      estTokens: 809,
      description: 'Software development lifecycle framework enforcing TDD, planning, and verification gates.',
      triggers: ['tdd', 'write plan', 'systematic debugging'],
      negativeTriggers: ['fix typo'],
      hasTier1: true,
      isStale: false,
      ledgerStatus: 'ACTIVE',
      routingRole: 'OWNER',
      routingDomain: 'SDLC, Plan-First & TDD Discipline',
      path: 'C:/Users/Durgesh/.gemini/config/skills/superpowers/SKILL.md',
      fileUri: 'file:///C:/Users/Durgesh/.gemini/config/skills/superpowers/SKILL.md',
      subDirs: ['references']
    },
    {
      id: 'global:enterprise-harness',
      name: 'enterprise-harness',
      source: 'global',
      ownerPlugin: null,
      version: '2.0.0',
      loadTier: 'M',
      lastVerified: '2026-11-28',
      estTokens: 1791,
      description: 'Autonomous enterprise developer harness integrating safety gates, pre-commit quality, and rollback.',
      triggers: ['/harness', '/regression', 'verify ecosystem'],
      negativeTriggers: ['fix simple typo'],
      hasTier1: true,
      isStale: false,
      ledgerStatus: 'ACTIVE',
      routingRole: 'OWNER',
      routingDomain: 'Autonomous Quality Harness & Gates',
      path: 'C:/Users/Durgesh/.gemini/config/skills/enterprise-harness/SKILL.md',
      fileUri: 'file:///C:/Users/Durgesh/.gemini/config/skills/enterprise-harness/SKILL.md',
      subDirs: ['gates', 'references', 'scripts', 'templates']
    },
    {
      id: 'plugin:starforge:starforge',
      name: 'starforge',
      source: 'plugin',
      ownerPlugin: 'starforge',
      version: '0.3.0',
      loadTier: 'S',
      lastVerified: '2026-11-28',
      estTokens: 410,
      description: 'GitHub Stars Triage MCP server with SEP-1865 Workbench.',
      triggers: ['starforge', 'starred repos'],
      negativeTriggers: ['general git commit'],
      hasTier1: true,
      isStale: false,
      ledgerStatus: 'PLUGIN_BUNDLED',
      routingRole: 'UNROUTED',
      routingDomain: null,
      path: 'C:/Users/Durgesh/.gemini/config/plugins/starforge/skills/starforge/SKILL.md',
      fileUri: 'file:///C:/Users/Durgesh/.gemini/config/plugins/starforge/skills/starforge/SKILL.md',
      subDirs: []
    },
    {
      id: 'builtin:plugin',
      name: 'plugin',
      source: 'builtin',
      ownerPlugin: null,
      version: 'builtin',
      loadTier: 'M',
      lastVerified: null,
      estTokens: 4302,
      description: 'How to manage and create plugins as namespaced bundles of skills, agents, rules, MCP servers and hooks.',
      triggers: ['/plugin'],
      negativeTriggers: [],
      hasTier1: false,
      isStale: false,
      ledgerStatus: 'BUILTIN',
      routingRole: 'UNROUTED',
      routingDomain: null,
      path: 'C:/Users/Durgesh/.gemini/antigravity/builtin/skills/plugin/SKILL.md',
      fileUri: 'file:///C:/Users/Durgesh/.gemini/antigravity/builtin/skills/plugin/SKILL.md',
      subDirs: []
    },
    {
      id: 'agents:orca-cli',
      name: 'orca-cli',
      source: 'agents',
      ownerPlugin: null,
      version: '1.0.0',
      loadTier: 'S',
      lastVerified: null,
      estTokens: 600,
      description: 'Operate Orca-managed worktrees, folder contexts, terminals, and embedded browser.',
      triggers: ['orca'],
      negativeTriggers: [],
      hasTier1: false,
      isStale: false,
      ledgerStatus: 'AGENTS_GLOBAL',
      routingRole: 'UNROUTED',
      routingDomain: null,
      path: 'C:/Users/Durgesh/.agents/skills/orca-cli/SKILL.md',
      fileUri: 'file:///C:/Users/Durgesh/.agents/skills/orca-cli/SKILL.md',
      subDirs: []
    }
  ],
  archived: ['agents-sdk', 'cloudflare', 'cloudflare-one', 'durable-objects', 'notebooklm', 'omni-orchestrator', 'web-perf'],
  catalogEntriesCount: 88,
  catalogEntries: [
    { id: 'catalog:superpowers', name: 'superpowers', source: 'catalog', description: 'Starred knowledge catalog brief' },
    { id: 'catalog:graphify', name: 'graphify', source: 'catalog', description: 'Starred knowledge catalog brief' }
  ],
  counts: { global: 2, plugin: 1, builtin: 1, agents: 1, archived: 7, totalActive: 5 },
  restrictedPaths: []
};

export const MOCK_MCPS = {
  items: [
    {
      name: 'serena',
      scope: 'user',
      transport: 'stdio',
      command: 'uvx',
      url: null,
      args: ['--from', 'git+https://github.com/oraios/serena.git', 'serena', 'start-mcp-server'],
      disabled: false,
      envKeys: ['PYTHONUNBUFFERED'],
      headerKeys: [],
      schemaDir: 'serena',
      toolCount: 29,
      tools: ['find_symbol', 'rename_symbol', 'replace_symbol_body'],
      instructionsPresent: true,
      health: 'HEALTHY'
    },
    {
      name: 'starforge_starforge',
      scope: 'plugin',
      ownerPlugin: 'starforge',
      transport: 'stdio',
      command: 'node',
      url: null,
      args: ['${PLUGIN_ROOT}/dist/server.mjs', '--data_dir=${PLUGIN_DATA}'],
      disabled: false,
      envKeys: [],
      headerKeys: [],
      schemaDir: 'starforge_starforge',
      toolCount: 8,
      tools: ['stars_list_collections', 'open_stars_workbench', 'stars_daily_delta'],
      instructionsPresent: true,
      health: 'HEALTHY'
    },
    {
      name: 'cloudflare-mcp',
      scope: 'user',
      transport: 'stdio',
      command: 'node',
      url: null,
      args: ['cloudflare-mcp/index.mjs'],
      disabled: false,
      envKeys: [],
      headerKeys: [],
      schemaDir: 'cloudflare-mcp',
      toolCount: 5,
      tools: ['durable_objects_list', 'kv_get', 'kv_put', 'wrangler_deploy', 'wrangler_tail'],
      instructionsPresent: false,
      health: 'MOCK_STUB'
    },
    {
      name: 'notebooklm-mcp',
      scope: 'user',
      transport: 'stdio',
      command: 'node',
      url: null,
      args: ['notebooklm-mcp/index.mjs'],
      disabled: true,
      envKeys: [],
      headerKeys: [],
      schemaDir: 'notebooklm-mcp',
      toolCount: 3,
      tools: ['create_notebook_note', 'list_notebook_sources', 'notebook_query'],
      instructionsPresent: false,
      health: 'BLOCKED'
    }
  ],
  summary: {
    configuredTotal: 4,
    schemaServers: 4,
    schemaTools: 45,
    healthy: 2,
    mockStubs: 1,
    blocked: 1,
    missingInstructions: 2
  },
  overlaps: [{ pair: ['chrome-devtools-mcp', 'chrome_devtools'], reason: 'Duplicate Chrome DevTools server entries' }],
  sourceMode: 'mock',
  restrictedPaths: []
};

export const MOCK_PLUGINS = {
  items: [
    {
      dir: 'starforge',
      name: 'starforge',
      displayName: 'StarForge',
      version: '0.3.0',
      description: 'GitHub Stars & Portfolio Intelligence MCP server + SEP-1865 ui:// Workbench',
      enabled: true,
      isBuiltin: false,
      hasUiWorkbench: true,
      hasHooks: false,
      hasInstructions: true,
      skills: ['starforge'],
      agents: [],
      rules: [],
      mcpServers: ['starforge'],
      customizationLink: 'customization://starforge'
    },
    {
      dir: 'repoforge',
      name: 'repoforge',
      displayName: 'RepoForge',
      version: '0.2.0',
      description: 'GitHub All-Repositories & Portfolio Intelligence MCP server + SEP-1865 ui:// Workbench',
      enabled: true,
      isBuiltin: false,
      hasUiWorkbench: true,
      hasHooks: false,
      hasInstructions: true,
      skills: ['repoforge'],
      agents: [],
      rules: [],
      mcpServers: ['repoforge'],
      customizationLink: 'customization://repoforge'
    },
    {
      dir: 'data-agent-kit-plugin',
      name: 'data-agent-kit-plugin',
      displayName: 'Data Agent Kit',
      version: '1.3.0',
      description: 'Google Cloud data engineering suite.',
      enabled: false,
      isBuiltin: false,
      hasUiWorkbench: false,
      hasHooks: true,
      hasInstructions: false,
      skills: ['bigquery-ai-ml', 'dak-setup'],
      agents: [],
      rules: [],
      mcpServers: ['dak-bigquery'],
      customizationLink: 'customization://data-agent-kit-plugin'
    },
    {
      dir: 'swarm',
      name: 'swarm',
      displayName: 'Swarm',
      version: 'builtin',
      description: 'Unlock the power of agent swarms.',
      enabled: true,
      isBuiltin: true,
      hasUiWorkbench: false,
      hasHooks: false,
      hasInstructions: false,
      skills: [],
      agents: [],
      rules: [],
      mcpServers: [],
      customizationLink: 'customization://swarm'
    }
  ],
  counts: { total: 4, user: 3, builtin: 1, enabled: 3, disabled: 1, withUi: 2 },
  restrictedPaths: []
};

export const MOCK_CLIS = {
  items: [
    { name: 'node', installed: true, path: 'C:/Program Files/nodejs/node.exe', version: 'v26.13.1', warning: null },
    { name: 'agy', installed: true, path: 'C:/Users/Durgesh/.gemini/bin/agy.exe', version: '1.5.20', warning: null },
    { name: 'agy-forge', installed: true, path: 'C:/Users/Durgesh/AppData/Roaming/npm/agy-forge', version: '0.1.0', warning: null },
    { name: 'gh', installed: true, path: 'C:/Program Files/GitHub CLI/gh.exe', version: '2.104.0', warning: null },
    { name: 'python', installed: true, path: 'C:/Users/Durgesh/AppData/Local/Microsoft/WindowsApps/python.exe', version: 'stub', warning: 'Windows Store stub — prefer node.exe or uv' },
    { name: 'gcloud', installed: false, path: null, version: null, warning: null }
  ],
  scripts: ['audit-skills.ps1', 'install.ps1', 'install.sh', 'mempalace_commit_indexer.mjs'],
  githooks: ['pre-commit'],
  counts: { probed: 6, installed: 5, missing: 1, warnings: 1 },
  restrictedPaths: []
};

export const MOCK_EXTENSIONS = {
  items: [
    {
      id: 'ext:pagelens-ext',
      name: 'PageLens',
      kind: 'browser-mv3',
      version: '0.2.0',
      manifestVersion: 3,
      permissions: ['activeTab', 'tabs', 'scripting', 'sidePanel', 'storage'],
      bridge: 'http://127.0.0.1:4319',
      status: 'ACTIVE',
      path: 'C:/Users/Durgesh/.gemini/antigravity/scratch/pagelens-ext/manifest.json'
    },
    {
      id: 'sidecar:daily-starforge-sync',
      name: 'Daily StarForge Sync',
      kind: 'sidecar',
      version: 'cron',
      schedule: 'CRON_TZ=Asia/Kolkata 0 9 * * *',
      status: 'CONFIGURED',
      path: 'C:/Users/Durgesh/.gemini/config/sidecars/daily-starforge-sync/sidecar.json'
    },
    {
      id: 'ui:starforge',
      name: 'StarForge Workbench',
      kind: 'sep-1865-app',
      version: '0.3.0',
      uri: 'ui://starforge/workbench.html',
      status: 'ACTIVE',
      path: 'C:/Users/Durgesh/.gemini/config/plugins/starforge/dist/workbench.html'
    },
    {
      id: 'task:AntigravityHarnessWeeklyUpdate',
      name: 'AntigravityHarnessWeeklyUpdate',
      kind: 'scheduled-task',
      schedule: 'Weekly (Mondays 09:00 AM)',
      status: 'Ready',
      path: 'UNIFIED_MASTER_SCHEDULE_MANIFEST.json'
    }
  ],
  counts: { total: 4, browserMv3: 1, browserInstalled: 0, ideExtensions: 0, sidecars: 1, sep1865Apps: 1, scheduledTasks: 1, cliExtensions: 0 },
  restrictedPaths: []
};

export const MOCK_ARCHITECTURE = {
  hierarchyLevels: [
    { level: 0, title: 'Invariants & Safety Guardrails', latency: 'Always-On', members: ['caveman.md', 'explicit-user-approval.md', 'ponytail.md'] },
    { level: 1, title: 'Architectural Governance & SDLC Gates', latency: 'Step 0', members: ['enterprise-harness', 'workspace-harness', 'superpowers', 'ecc', 'gsd-core', 'project-docs'] },
    { level: 2, title: 'Codebase Intelligence & AST Swarms', latency: 'On-Demand', members: ['graphify', 'serena', 'mempalace', 'skills'] },
    { level: 3, title: 'Application Runtime & Domain Engines', latency: 'On-Demand', members: ['cloudflare', 'postgres-orm', 'api-architecture', 'gemini-api'] },
    { level: 4, title: 'Quality, Security, Evals & Performance', latency: 'Verify', members: ['app-security', 'codebase-security-audit', 'ai-evals', 'taste-skill'] },
    { level: 5, title: 'Platform Adapters, SaaS & Utilities', latency: 'Leaf', members: ['find-docs', 'composio-skills', 'agent-reach', 'omniroute'] }
  ],
  routes: [
    { domain: 'SDLC, Plan-First & TDD Discipline', owner: 'superpowers', fallback: 'ecc', winsWhen: 'any code modification, new feature, bugfix requiring red-green-refactor' },
    { domain: 'Autonomous Quality Harness & Gates', owner: 'enterprise-harness', fallback: 'superpowers', winsWhen: 'pre-commit verification gates, regression prevention, ecosystem health sweeps' },
    { domain: 'UI/UX Aesthetic Taste & Anti-Slop', owner: 'taste-skill', fallback: 'awesome-design-md', winsWhen: 'design heuristics, layout rhythm, anti-slop visual craft' }
  ],
  autoIntents: [
    { pattern: 'plan | architecture | redesign', owners: ['master-brain-routing', 'advisory-personas'], action: 'Critique first; propose 1-2 stronger options' },
    { pattern: 'website | landing | hero | ui | css', owners: ['motionsites-web-builder', 'taste-skill', 'awesome-design-md'], action: 'Design Read -> MotionSites -> DESIGN.md -> browser QA' }
  ],
  frameworks: [
    { id: 'superpowers', name: 'superpowers', kind: 'sdlc', version: '1.1.0', role: 'Plan-First + TDD Red-Green-Refactor' },
    { id: 'ecc', name: 'ecc', kind: 'personas', version: '2.0.0', role: 'Planner, Architect, Reviewer, Security-Reviewer, Build-Resolver' },
    { id: 'gsd-core', name: 'gsd-core', kind: 'execution', version: '1.0.0', role: 'Phased milestone worktree isolation' },
    { id: 'high-velocity-delivery', name: 'high-velocity-delivery', kind: 'concurrency', version: '1.0.0', role: 'Parallel subagent fan-out' }
  ],
  harnesses: [
    { id: 'enterprise-harness', name: 'enterprise-harness', version: '2.0.0', entrypoint: 'skills/enterprise-harness/harness.mjs', role: 'Integrity, secrets, quality, scorecard' },
    { id: 'workspace-harness', name: 'workspace-harness', version: '2.0.0', entrypoint: 'tests/run_all.mjs', role: 'Token audit + 39 tests + 7-stage pre-commit' },
    { id: 'agentic-os-guardrails', name: 'agentic-os-guardrails', version: '1.0.0', entrypoint: 'skills/agentic-os-guardrails/SKILL.md', role: '5-step proof gates' }
  ],
  rules: [
    { file: 'enterprise-architect.md', mode: 'always_on', estTokens: 1163, version: '1.0', lastVerified: '2026-11-25' },
    { file: 'explicit-user-approval.md', mode: 'always_on', estTokens: 540, version: '2.2.0', lastVerified: '2026-11-06' },
    { file: 'framework-routing.md', mode: 'model_decision', estTokens: 3806, version: '4.0.0', lastVerified: '2026-11-16' }
  ],
  rulesBudget: { alwaysOnTokens: 1703, ceiling: 4000, alwaysOnCount: 2, modelDecisionCount: 1, totalRules: 3 },
  hooks: [
    { group: 'session-dna-injector', event: 'SessionStart', target: 'session-dna.mjs', timeoutSec: 5, source: 'global' },
    { group: 'orca-status', event: 'PreToolUse', target: 'antigravity-pre-tool-use.cmd', timeoutSec: 10, source: 'global' }
  ],
  agents: [
    { name: 'browser', kind: 'builtin', role: 'Chrome DevTools UI automation' },
    { name: 'research', kind: 'builtin', role: 'Read-only codebase and web discovery' },
    { name: 'code-simplifier', kind: 'plugin', ownerPlugin: 'code-simplifier', role: 'Code clarity and maintainability refinement' },
    { name: 'firestore-rules-author', kind: 'plugin', ownerPlugin: 'firebase', role: 'Mandatory Firestore security rules specialist' }
  ],
  governance: {
    profile: 'mvg',
    constitutionShaMatch: true,
    constitutionSha: 'aa040d34a8b6efae',
    adrsCount: 4,
    schemas: ['extraction-policy.json', 'provenance.json', 'quarantine-manifest.json', 'tenant-isolation.json']
  },
  memoryAndGraphs: [
    { name: 'mempalace.db', kind: 'sqlite', path: 'C:/Users/Durgesh/.gemini/config/mempalace.db' },
    { name: 'skills-graph', kind: 'graphify', path: 'C:/Users/Durgesh/.gemini/config/skills-graph' }
  ],
  restrictedPaths: []
};
