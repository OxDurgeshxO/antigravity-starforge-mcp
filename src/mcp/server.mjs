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
import { GitHubStars, saveTriageDraft } from '../core/github-stars.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED_MODE = path.basename(__dirname) === 'dist';
const PROJECT_ROOT = BUNDLED_MODE ? path.resolve(__dirname, '..') : path.resolve(__dirname, '..', '..');
const DEFAULT_HTML = path.join(PROJECT_ROOT, 'dist', 'workbench.html');
const APP_URI = 'ui://starforge/workbench.html';

function parseDataDirArg() {
  const flag = process.argv.find((a) => a.startsWith('--data_dir='));
  return flag ? flag.slice('--data_dir='.length) : null;
}

const DATA_DIR = parseDataDirArg();
const SCRATCH_DIR = DATA_DIR ? path.join(DATA_DIR, 'scratch') : path.join(PROJECT_ROOT, 'scratch');

async function loadWorkbenchHtml() {
  const htmlPath = process.env.STARFORGE_APP_HTML || DEFAULT_HTML;
  const html = await fs.readFile(htmlPath, 'utf8');
  if (Buffer.byteLength(html, 'utf8') > 10 * 1024 * 1024) {
    throw new Error('Workbench HTML exceeds 10 MiB MCP App ceiling');
  }
  return html;
}

export function createStarforgeServer(starsClient = new GitHubStars()) {
  const server = new McpServer(
    {
      name: 'antigravity-starforge-mcp',
      version: '0.2.0'
    },
    {
      instructions: [
        'StarForge GitHub Stars & Portfolio Triage MCP server (`ui://starforge/workbench.html`).',
        '- Read-only discovery tools: `stars_list_collections`, `stars_get_list_items`, `portfolio_audit_nonforks`, `list_starred_repos`, `search_stars`.',
        '- Launch visual SEP-1865 workbench with `open_stars_workbench` (`{}` empty input supported).',
        '- App-only `app_save_triage_draft` is reserved for UI iframe calls and writes strictly inside `scratch/`.',
        '- Auth uses `GITHUB_TOKEN` env var or authenticated `gh`; set `STARFORGE_MOCK=1` for deterministic offline mock mode.'
      ].join('\n')
    }
  );

  // SEP-1865 UI Resource
  registerAppResource(
    server,
    'StarForge Workbench',
    APP_URI,
    {
      description: 'Interactive GitHub Stars & Portfolio Triage Workbench (Zero-Vite SEP-1865)',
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

  // 1. Read-only GraphQL star lists
  server.registerTool(
    'stars_list_collections',
    {
      title: 'List GitHub Star Collections',
      description: 'Return all GitHub starred repo lists and item counts (read-only GraphQL). Set refresh=true to bypass 5-min cache.',
      inputSchema: z.object({
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ refresh } = {}) => {
      const data = await starsClient.listCollections({ refresh: Boolean(refresh) });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 2. Read-only list items
  server.registerTool(
    'stars_get_list_items',
    {
      title: 'Get Star List Items',
      description: 'Return starred repositories inside a named GitHub star list. Set refresh=true to bypass 5-min cache.',
      inputSchema: z.object({
        listName: z.string().min(1),
        first: z.number().int().min(1).max(100).optional(),
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ listName, first, refresh }) => {
      const data = await starsClient.getListItems(listName, { first: first ?? 50, refresh: Boolean(refresh) });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 3. Read-only portfolio audit
  server.registerTool(
    'portfolio_audit_nonforks',
    {
      title: 'Audit Non-Fork Repositories',
      description: 'Audit owned non-fork GitHub repositories for README, license, activity, and readiness score. Set refresh=true to bypass 5-min cache.',
      inputSchema: z.object({
        owner: z.string().min(1).optional(),
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ owner, refresh } = {}) => {
      const data = await starsClient.auditNonForks(owner ?? 'OxDurgeshxO', { refresh: Boolean(refresh) });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 4. Paginated stars
  server.registerTool(
    'list_starred_repos',
    {
      title: 'List Starred Repositories',
      description: 'List GitHub starred repositories with pagination and LRU caching. Set refresh=true to bypass 5-min cache.',
      inputSchema: z.object({
        page: z.number().int().min(1).optional(),
        perPage: z.number().int().min(1).max(100).optional(),
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ page, perPage, refresh } = {}) => {
      const data = await starsClient.listStarred({ page: page ?? 1, perPage: perPage ?? 30, refresh: Boolean(refresh) });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 5. Filter starred repos
  server.registerTool(
    'search_stars',
    {
      title: 'Search Starred Repositories',
      description: 'Filter starred repositories by language, topic, or text query. Set refresh=true to bypass 5-min cache.',
      inputSchema: z.object({
        language: z.string().optional(),
        topic: z.string().optional(),
        query: z.string().optional(),
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ language, topic, query, refresh } = {}) => {
      const data = await starsClient.search({ language, topic, query, refresh: Boolean(refresh) });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 6. SEP-1865 UI Workbench launcher (aux_pane + global entrypoints, accepts {})
  registerAppTool(
    server,
    'open_stars_workbench',
    {
      title: 'StarForge',
      description: 'Open interactive Stars Triage Workbench in Antigravity aux pane or sidebar. Set refresh=true to bypass 5-min cache.',
      inputSchema: z.object({
        listName: z.string().optional(),
        mode: z.enum(['utility', 'skills']).optional(),
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true },
      _meta: {
        ui: {
          resourceUri: APP_URI
        },
        'com.google.antigravity/ui': {
          entrypoints: [
            { type: 'aux_pane', title: 'StarForge' },
            { type: 'global', title: 'StarForge' }
          ]
        }
      }
    },
    async ({ listName, mode, refresh } = {}) => {
      const force = Boolean(refresh);
      const [collections, starred] = await Promise.all([
        starsClient.listCollections({ refresh: force }),
        listName
          ? starsClient.getListItems(listName, { first: 50, refresh: force })
          : starsClient.listStarred({ page: 1, perPage: 50, refresh: force })
      ]);
      const payload = {
        mode: mode ?? 'utility',
        activeList: listName ?? '',
        lists: collections.lists,
        items: starred.items
      };
      return {
        content: [
          {
            type: 'text',
            text: `Opened StarForge Workbench (${collections.totalLists} lists, ${starred.items.length} loaded repos).`
          }
        ],
        structuredContent: payload
      };
    }
  );

  // 7. App-only persistence tool (hidden from model, writes strictly to scratch/)
  registerAppTool(
    server,
    'app_save_triage_draft',
    {
      title: 'Save Triage Draft',
      description: 'Persist triage notes strictly inside verified scratch/ workspace directory.',
      inputSchema: z.object({
        filename: z.string().optional(),
        decisions: z.array(
          z.object({
            fullName: z.string().min(1),
            mode: z.enum(['utility', 'skills']).optional(),
            action: z.enum(['keep', 'archive', 'explore', 'remove']),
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
      const res = await saveTriageDraft({
        decisions,
        filename: filename ?? 'triage-draft.md',
        scratchRoot: SCRATCH_DIR
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(res) }],
        structuredContent: res
      };
    }
  );

  return server;
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  const server = createStarforgeServer();
  const transport = new StdioServerTransport();
  process.on('SIGINT', async () => { await server.close(); process.exit(0); });
  process.on('SIGTERM', async () => { await server.close(); process.exit(0); });
  await server.connect(transport);
  process.stderr.write(`[starforge] MCP SDK server connected on stdio (pid ${process.pid})\n`);
}
