/**
 * src/mcp/server.mjs
 * Official @modelcontextprotocol/sdk + @modelcontextprotocol/ext-apps SEP-1865 MCP Server.
 * Never logs to stdout (diagnostics strictly to stderr).
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerAppTool, registerAppResource, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { GitHubRepos, saveRepoTriageDraft, loadRepoTriageDraft, loadRepoTrendHistory, attachLocalReadmeUris } from '../core/github-repos.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED_MODE = path.basename(__dirname) === 'dist';
const PROJECT_ROOT = BUNDLED_MODE ? path.resolve(__dirname, '..') : path.resolve(__dirname, '..', '..');
const DEFAULT_HTML = path.join(PROJECT_ROOT, 'dist', 'workbench.html');
const APP_URI = 'ui://repoforge/workbench.html';

function parseDataDirArg() {
  const flag = process.argv.find((a) => a.startsWith('--data_dir='));
  return flag ? flag.slice('--data_dir='.length) : null;
}

const DATA_DIR = parseDataDirArg();
const SCRATCH_DIR = DATA_DIR ? path.join(DATA_DIR, 'scratch') : path.join(PROJECT_ROOT, 'scratch');

async function loadWorkbenchHtml() {
  const htmlPath = process.env.REPOFORGE_APP_HTML || DEFAULT_HTML;
  const html = await fs.readFile(htmlPath, 'utf8');
  if (Buffer.byteLength(html, 'utf8') > 10 * 1024 * 1024) {
    throw new Error('Workbench HTML exceeds 10 MiB MCP App ceiling');
  }
  return html;
}

export function createRepoforgeServer(reposClient = new GitHubRepos()) {
  const server = new McpServer(
    {
      name: 'antigravity-repoforge-mcp',
      version: '0.2.0'
    },
    {
      instructions: [
        'RepoForge GitHub All-Repositories & Portfolio Intelligence MCP server (`ui://repoforge/workbench.html`).',
        '- Read-only discovery tools: `repos_list_all`, `repos_search`, `repos_get_details`, `repos_audit_portfolio`, `repos_language_summary`, `repos_daily_delta`.',
        '- Guarded write tool (requires confirm=true): `repo_update_metadata`.',
        '- Launch visual SEP-1865 workbench with `open_repos_workbench` (`{}` empty input supported, restores saved triage tags).',
        '- App-only `app_save_repo_triage` is reserved for UI iframe calls and writes strictly inside `scratch/`.',
        '- Auth uses `GITHUB_TOKEN` env var or authenticated `gh`; set `REPOFORGE_MOCK=1` for deterministic offline mock mode.'
      ].join('\n')
    }
  );

  // SEP-1865 UI Resource
  registerAppResource(
    server,
    'RepoForge Workbench',
    APP_URI,
    {
      description: 'Interactive GitHub All-Repositories & Portfolio Workbench (Zero-Vite SEP-1865)',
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

  // 1. List all owned repositories (public, private, forks, archived, templates)
  server.registerTool(
    'repos_list_all',
    {
      title: 'List All Owned Repositories',
      description: 'List all owned GitHub repositories (public, private, sources, forks, archived, templates) with LRU caching. Set refresh=true to bypass 5-min cache.',
      inputSchema: z.object({
        type: z.enum(['all', 'public', 'private', 'sources', 'forks', 'archived', 'templates']).optional(),
        language: z.string().optional(),
        sort: z.enum(['updated', 'name', 'stars', 'readiness']).optional(),
        page: z.number().int().min(1).optional(),
        perPage: z.number().int().min(1).max(200).optional(),
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ type, language, sort, page, perPage, refresh } = {}) => {
      const data = await reposClient.listAll({
        type: type ?? 'all',
        language,
        sort: sort ?? 'updated',
        page: page ?? 1,
        perPage: perPage ?? 100,
        refresh: Boolean(refresh)
      });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 2. Search / filter owned repositories
  server.registerTool(
    'repos_search',
    {
      title: 'Search Owned Repositories',
      description: 'Filter owned GitHub repositories by type, language, topic, query, or sort order. Set refresh=true to bypass 5-min cache.',
      inputSchema: z.object({
        type: z.enum(['all', 'public', 'private', 'sources', 'forks', 'archived', 'templates']).optional(),
        language: z.string().optional(),
        topic: z.string().optional(),
        query: z.string().optional(),
        sort: z.enum(['updated', 'name', 'stars', 'readiness']).optional(),
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ type, language, topic, query, sort, refresh } = {}) => {
      const data = await reposClient.search({
        type: type ?? 'all',
        language,
        topic,
        query,
        sort: sort ?? 'updated',
        refresh: Boolean(refresh)
      });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 3. Get detailed repository metadata
  server.registerTool(
    'repos_get_details',
    {
      title: 'Get Repository Details',
      description: 'Return detailed metadata for an owner/repo slug (README, license, topics, open issues/PRs, commits).',
      inputSchema: z.object({
        fullName: z.string().min(3),
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ fullName, refresh }) => {
      const data = await reposClient.getDetails(fullName, { refresh: Boolean(refresh) });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 4. Portfolio readiness audit across owned repos
  server.registerTool(
    'repos_audit_portfolio',
    {
      title: 'Audit Repository Portfolio',
      description: 'Audit owned repositories (all or non-forks) for README, license, description, language, and readiness score (0..10). Set refresh=true to bypass 5-min cache.',
      inputSchema: z.object({
        owner: z.string().min(1).optional(),
        includeForks: z.boolean().optional(),
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ owner, includeForks, refresh } = {}) => {
      const data = await reposClient.auditPortfolio({
        owner,
        includeForks: includeForks ?? true,
        refresh: Boolean(refresh)
      });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 5. Language and visibility summary
  server.registerTool(
    'repos_language_summary',
    {
      title: 'Repository Language & Visibility Summary',
      description: 'Return counts by visibility (public/private), fork/archived/template status, and language breakdown across all owned repos.',
      inputSchema: z.object({
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ refresh } = {}) => {
      const data = await reposClient.languageSummary({ refresh: Boolean(refresh) });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 6. SEP-1865 UI Workbench launcher (aux_pane + global entrypoints, accepts {})
  registerAppTool(
    server,
    'open_repos_workbench',
    {
      title: 'RepoForge',
      description: 'Open interactive All-Repositories Workbench in Antigravity aux pane or sidebar. Set refresh=true to bypass 5-min cache.',
      inputSchema: z.object({
        type: z.enum(['all', 'public', 'private', 'sources', 'forks', 'archived', 'templates']).optional(),
        language: z.string().optional(),
        sort: z.enum(['updated', 'name', 'stars', 'readiness']).optional(),
        mode: z.enum(['audit', 'triage']).optional(),
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true },
      _meta: {
        ui: {
          resourceUri: APP_URI
        },
        'com.google.antigravity/ui': {
          entrypoints: [
            { type: 'aux_pane', title: 'RepoForge' },
            { type: 'global', title: 'RepoForge' }
          ]
        }
      }
    },
    async ({ type, language, sort, mode, refresh } = {}) => {
      const force = Boolean(refresh);
      const dataRoot = DATA_DIR ?? SCRATCH_DIR;
      const localScratchRoot = path.join(os.homedir(), '.gemini', 'antigravity', 'scratch');
      const [listing, summary, saved, trend] = await Promise.all([
        reposClient.listAll({
          type: type ?? 'all',
          language,
          sort: sort ?? 'updated',
          page: 1,
          perPage: 200,
          refresh: force
        }),
        reposClient.languageSummary({ refresh: force }),
        loadRepoTriageDraft({ scratchRoot: SCRATCH_DIR }).catch(() => ({ decisions: [] })),
        loadRepoTrendHistory({ dataRoot }).catch(() => ({ entries: [], readinessDelta: 0 }))
      ]);
      const itemsWithLocal = await attachLocalReadmeUris(listing.items, [localScratchRoot]);
      const payload = {
        mode: mode ?? 'audit',
        type: type ?? 'all',
        sort: sort ?? 'updated',
        owner: listing.owner,
        summary,
        items: itemsWithLocal,
        savedDecisions: saved.decisions ?? [],
        trend
      };
      return {
        content: [
          {
            type: 'text',
            text: `Opened RepoForge Workbench (${itemsWithLocal.length} of ${summary.totalRepos} repos; ${summary.publicCount} public, ${summary.privateCount} private, ${saved.decisions?.length ?? 0} saved tags).`
          }
        ],
        structuredContent: payload
      };
    }
  );

  // 7. Daily snapshot delta tool
  server.registerTool(
    'repos_daily_delta',
    {
      title: 'RepoForge Daily Delta',
      description: 'Compare live owned GitHub repositories against stored snapshot inside plugin data dir to report new/removed repos, readiness shifts, and stale (>90d) repos.',
      inputSchema: z.object({
        refresh: z.boolean().optional()
      }),
      annotations: { readOnlyHint: true }
    },
    async ({ refresh } = {}) => {
      const dataRoot = DATA_DIR ?? SCRATCH_DIR;
      const data = await reposClient.getDailyDelta({ dataRoot, refresh: Boolean(refresh) });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 8. Confirmation-gated repository metadata update / archive (callable by model & app UI)
  registerAppTool(
    server,
    'repo_update_metadata',
    {
      title: 'Update Repository Metadata',
      description: 'Update repository description, topics, or archived flag. Requires explicit confirm=true.',
      inputSchema: z.object({
        fullName: z.string().min(3),
        description: z.string().optional(),
        topics: z.array(z.string().min(1)).optional(),
        archived: z.boolean().optional(),
        confirm: z.boolean().optional()
      }),
      annotations: { readOnlyHint: false, destructiveHint: false },
      _meta: {
        ui: {
          resourceUri: APP_URI,
          visibility: ['model', 'app']
        }
      }
    },
    async ({ fullName, description, topics, archived, confirm }) => {
      const data = await reposClient.updateRepoMetadata({
        fullName,
        description,
        topics,
        archived,
        confirm: Boolean(confirm)
      });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
    }
  );

  // 7. App-only persistence tool (hidden from model, writes strictly to scratch/)
  registerAppTool(
    server,
    'app_save_repo_triage',
    {
      title: 'Save Repository Triage Draft',
      description: 'Persist repository triage notes strictly inside verified scratch/ workspace directory.',
      inputSchema: z.object({
        filename: z.string().optional(),
        decisions: z.array(
          z.object({
            fullName: z.string().min(1),
            mode: z.enum(['audit', 'triage']).optional(),
            action: z.enum(['keep', 'polish', 'archive', 'remove']),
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
      const res = await saveRepoTriageDraft({
        decisions,
        filename: filename ?? 'repo-triage.md',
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
  const server = createRepoforgeServer();
  const transport = new StdioServerTransport();
  process.on('SIGINT', async () => { await server.close(); process.exit(0); });
  process.on('SIGTERM', async () => { await server.close(); process.exit(0); });
  await server.connect(transport);
  process.stderr.write(`[repoforge] MCP SDK server connected on stdio (pid ${process.pid})\n`);
}
