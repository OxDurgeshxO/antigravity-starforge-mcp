/**
 * src/mcp/server.mjs
 * Official @modelcontextprotocol/sdk + @modelcontextprotocol/ext-apps SEP-1865 MCP Server.
 * Never logs to stdout (diagnostics strictly to stderr).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerAppTool, registerAppResource, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { StackForgeEngine } from '../core/ecosystem.mjs';
import { saveStackNotes } from '../core/snapshot.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED_MODE = path.basename(__dirname) === 'dist';
const PROJECT_ROOT = BUNDLED_MODE ? path.resolve(__dirname, '..') : path.resolve(__dirname, '..', '..');
const DEFAULT_HTML = path.join(PROJECT_ROOT, 'dist', 'workbench.html');
const APP_URI = 'ui://stackforge/workbench.html';

function parseDataDirArg() {
  const flag = process.argv.find((a) => a.startsWith('--data_dir='));
  return flag ? flag.slice('--data_dir='.length) : null;
}

const DATA_DIR = parseDataDirArg();
const SCRATCH_DIR = DATA_DIR ? path.join(DATA_DIR, 'scratch') : path.join(PROJECT_ROOT, 'scratch');

const CATEGORY_ENUM = z.enum([
  'skills',
  'mcps',
  'clis',
  'plugins',
  'extensions',
  'hierarchy',
  'frameworks',
  'harnesses',
  'rules',
  'hooks',
  'agents',
  'sidecars'
]);

async function loadWorkbenchHtml() {
  const htmlPath = process.env.STACKFORGE_APP_HTML || DEFAULT_HTML;
  const html = await fs.readFile(htmlPath, 'utf8');
  if (Buffer.byteLength(html, 'utf8') > 10 * 1024 * 1024) {
    throw new Error('Workbench HTML exceeds 10 MiB MCP App ceiling');
  }
  return html;
}

export function createStackforgeServer(engine = new StackForgeEngine(), existingServer = null) {
  const server = existingServer ?? new McpServer(
    {
      name: 'antigravity-stackforge-mcp',
      version: '0.1.0'
    },
    {
      instructions: [
        'StackForge Antigravity Ecosystem Intelligence MCP server (`ui://stackforge/workbench.html`).',
        '- Read-only discovery tools: `stack_overview`, `stack_list_category`, `stack_inspect_item`, `stack_hierarchy_map`, `stack_health_audit`, `stack_daily_delta`.',
        '- Launch visual 9-tab SEP-1865 workbench with `open_stack_workbench` (`{}` empty input supported).',
        '- App-only `app_save_stack_notes` is reserved for UI iframe calls and writes strictly inside `scratch/`.',
        '- Secret Shield: argument values are never returned and known credential formats are masked. Set `STACKFORGE_MOCK=1` for offline mock mode.'
      ].join('\n')
    }
  );

  // SEP-1865 UI Resource
  registerAppResource(
    server,
    'StackForge Workbench',
    APP_URI,
    {
      description: 'Interactive Antigravity Skills, MCPs, CLIs, Plugins, Extensions & Hierarchy Workbench (Zero-Vite SEP-1865)',
      _meta: {
        ui: {
          prefersBorder: false,
          csp: {
            connectDomains: [],
            resourceDomains: [],
            frameDomains: [],
            baseUriDomains: []
          }
        }
      }
    },
    async () => ({
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: await loadWorkbenchHtml(),
          _meta: {
            ui: {
              prefersBorder: false,
              csp: {
                connectDomains: [],
                resourceDomains: [],
                frameDomains: [],
                baseUriDomains: []
              }
            }
          }
        }
      ]
    })
  );

  // 1. Unified ecosystem overview
  server.registerTool(
    'stack_overview',
    {
      title: 'Ecosystem Overview & Health',
      description: 'Return counts across Skills, MCPs, Plugins, CLIs, Extensions, Hierarchy, Frameworks, Harnesses, Rules, Hooks, Agents, plus health scorecard and gap radar.',
      inputSchema: z.object({
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ refresh } = {}) => {
      const data = await engine.getOverview({ refresh: Boolean(refresh), dataRoot: DATA_DIR ?? SCRATCH_DIR });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 2. Category-separated list
  server.registerTool(
    'stack_list_category',
    {
      title: 'List Capabilities by Category',
      description: 'Enumerate items separated strictly by category (`skills`, `mcps`, `clis`, `plugins`, `extensions`, `hierarchy`, `frameworks`, `harnesses`, `rules`, `hooks`, `agents`, `sidecars`).',
      inputSchema: z.object({
        category: CATEGORY_ENUM,
        subgroup: z.string().optional(),
        status: z.string().optional(),
        query: z.string().optional(),
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ category, subgroup, status, query, refresh }) => {
      const data = await engine.listCategory(category, { subgroup, status, query, refresh: Boolean(refresh) });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 3. Single-item deep inspector
  server.registerTool(
    'stack_inspect_item',
    {
      title: 'Inspect Ecosystem Capability',
      description: 'Return full redacted metadata, path/URI, triggers, tools, or ownership details for one capability ID inside a category.',
      inputSchema: z.object({
        category: CATEGORY_ENUM,
        id: z.string().min(1),
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ category, id, refresh }) => {
      const data = await engine.inspectItem(category, id, { refresh: Boolean(refresh) });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 4. Hierarchy, frameworks, harnesses, routing & intent simulation
  server.registerTool(
    'stack_hierarchy_map',
    {
      title: 'Hierarchy, Routing & Frameworks Map',
      description: 'Return the 6-level governance hierarchy, framework-routing precedence, hooks, agents, governance parity, and optional intentQuery routing simulation.',
      inputSchema: z.object({
        level: z.number().int().min(0).max(5).optional(),
        intentQuery: z.string().optional(),
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ level, intentQuery, refresh } = {}) => {
      const data = await engine.getHierarchyMap({ level, intentQuery, refresh: Boolean(refresh) });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 5. Non-destructive ecosystem health & drift audit
  server.registerTool(
    'stack_health_audit',
    {
      title: 'Ecosystem Health & Drift Audit',
      description: 'Run read-only diagnostics: enterprise-harness scorecard, rules token meter, constitution SHA parity, MCP instructions coverage, and CLI/stub warnings.',
      inputSchema: z.object({
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ refresh } = {}) => {
      const state = await engine.scanAll({ refresh: Boolean(refresh) });
      const data = {
        generatedAt: state.generatedAt,
        ...state.health,
        governance: state.architecture.governance,
        memoryAndGraphs: state.architecture.memoryAndGraphs
      };
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 6. Daily delta comparison
  server.registerTool(
    'stack_daily_delta',
    {
      title: 'StackForge Daily Delta',
      description: 'Compare live ecosystem snapshot against previous baseline in plugin data dir to report added/removed skills, plugins, MCPs, score delta, and token delta.',
      inputSchema: z.object({
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ refresh } = {}) => {
      const dataRoot = DATA_DIR ?? SCRATCH_DIR;
      const data = await engine.getDailyDelta({ dataRoot, refresh: Boolean(refresh) });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 7. SEP-1865 UI Workbench launcher (aux_pane + global entrypoints, accepts {})
  registerAppTool(
    server,
    'open_stack_workbench',
    {
      title: 'StackForge',
      description: 'Open interactive 9-tab StackForge Ecosystem Workbench in Antigravity aux pane or sidebar. Set refresh=true to bypass 5-min cache.',
      inputSchema: z.object({
        category: z.string().optional(),
        query: z.string().optional(),
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true },
      _meta: {
        ui: {
          resourceUri: APP_URI
        },
        'com.google.antigravity/ui': {
          entrypoints: [
            { type: 'aux_pane', title: 'StackForge' },
            { type: 'global', title: 'StackForge' }
          ]
        }
      }
    },
    async ({ category, query, refresh } = {}) => {
      const dataRoot = DATA_DIR ?? SCRATCH_DIR;
      const payload = await engine.getWorkbenchPayload({
        category: category ?? 'overview',
        query: query ?? '',
        refresh: Boolean(refresh),
        dataRoot,
        scratchRoot: SCRATCH_DIR
      });
      return {
        content: [
          {
            type: 'text',
            text: `Opened StackForge Workbench (${payload.skills.counts.totalActive} skills, ${payload.mcps.summary.schemaServers} MCPs, ${payload.plugins.counts.total} plugins, ${payload.clis.counts.installed}/${payload.clis.counts.probed} CLIs, ${payload.extensions.counts.total} extensions, Health ${payload.health.score == null ? 'not available' : `${payload.health.score}/100 ${payload.health.grade}`}).`
          }
        ],
        structuredContent: payload
      };
    }
  );

  // 8. App-only persistence tool (hidden from model, writes strictly to scratch/)
  registerAppTool(
    server,
    'app_save_stack_notes',
    {
      title: 'Save StackForge Triage Notes',
      description: 'Persist capability triage notes strictly inside verified scratch/ workspace directory.',
      inputSchema: z.object({
        filename: z.string().optional(),
        decisions: z.array(
          z.object({
            category: z.string().min(1),
            id: z.string().min(1),
            action: z.enum(['keep', 'audit', 'consolidate', 'archive']),
            note: z.string().optional()
          })
        )
      }),
      _meta: {
        ui: {
          resourceUri: APP_URI,
          visibility: ['app']
        }
      }
    },
    async ({ decisions, filename }) => {
      const res = await saveStackNotes(decisions, {
        filename: filename ?? 'stack-triage.md',
        scratchRoot: SCRATCH_DIR
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(res) }],
        structuredContent: res
      };
    }
  );

  // 9. Cross-layer dependency & blast-radius graph
  server.registerTool(
    'stack_dependency_graph',
    {
      title: 'Cross-Layer Dependency Graph',
      description: 'Return cross-layer nodes and edges connecting Plugins, Skills, MCPs, Harnesses, and CLIs. Pass focusId (e.g. plugin:cloudflare) to inspect blast radius.',
      inputSchema: z.object({
        focusId: z.string().optional(),
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ focusId, refresh } = {}) => {
      const data = await engine.getDependencyGraph({ focusId, refresh: Boolean(refresh) });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 10. Allowlisted read-only diagnostic runner
  registerAppTool(
    server,
    'stack_run_diagnostic',
    {
      title: 'Run Allowlisted Diagnostic',
      description: 'Execute strictly allowlisted read-only diagnostic (`harness`, `workspace-fast`, or `doctor`) and return redacted summary + exit code.',
      inputSchema: z.object({
        target: z.enum(['harness', 'workspace-fast', 'doctor'])
      }),
      annotations: { readOnlyHint: true },
      _meta: {
        ui: {
          resourceUri: APP_URI,
          visibility: ['model', 'app']
        }
      }
    },
    async ({ target }) => {
      const data = await engine.runDiagnostic(target);
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 11. Safe fix-plan generator writing preview strictly to scratch/
  registerAppTool(
    server,
    'app_generate_fix_plan',
    {
      title: 'Generate Gap Fix Plan',
      description: 'Write an approval-gated Markdown fix preview for a detected gap code strictly inside scratch/.',
      inputSchema: z.object({
        gapCode: z.string().min(1)
      }),
      annotations: { readOnlyHint: false },
      _meta: {
        ui: {
          resourceUri: APP_URI,
          visibility: ['model', 'app']
        }
      }
    },
    async ({ gapCode }) => {
      const data = await engine.generateFix(gapCode, { scratchRoot: SCRATCH_DIR });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  return server;
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint && process.env.FORGE_UNIFIED !== '1') {
  const server = createStackforgeServer();
  const transport = new StdioServerTransport();
  process.on('SIGINT', async () => { await server.close(); process.exit(0); });
  process.on('SIGTERM', async () => { await server.close(); process.exit(0); });
  await server.connect(transport);
  process.stderr.write(`[stackforge] MCP SDK server connected on stdio (pid ${process.pid})\n`);
}
