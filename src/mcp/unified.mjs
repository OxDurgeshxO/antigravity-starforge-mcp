/**
 * src/mcp/unified.mjs
 * One MCP server exposing StarForge + RepoForge + StackForge tools and all three SEP-1865 workbenches.
 * Each package registers onto the shared McpServer (existingServer arg); tool names are already prefixed
 * (stars_/repos_/stack_) so they cannot collide (the SDK throws on duplicates, the test asserts it).
 * ponytail: three workbench resources, not one merged UI; a single tabbed UI is the upgrade path.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createStarforgeServer } from './server.mjs';
import { createRepoforgeServer } from '../../packages/repoforge/src/mcp/server.mjs';
import { createStackforgeServer } from '../../packages/stackforge/src/mcp/server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.basename(__dirname) === 'dist' ? __dirname : path.resolve(__dirname, '..', '..', 'dist');
// Per-app workbench HTML written by scripts/build-unified.mjs (each loader already honours these env overrides).
process.env.STARFORGE_APP_HTML ??= path.join(DIST, 'starforge.html');
process.env.REPOFORGE_APP_HTML ??= path.join(DIST, 'repoforge.html');
process.env.STACKFORGE_APP_HTML ??= path.join(DIST, 'stackforge.html');

export function createUnifiedServer() {
  const server = new McpServer(
    { name: 'antigravity-starforge-mcp', version: '0.5.0' },
    {
      instructions: [
        'Unified Forge server: StarForge (stars_*, portfolio_*, list_starred_repos, search_stars), RepoForge (repos_*) and StackForge (stack_*).',
        'Workbenches: `open_stars_workbench`, `open_repos_workbench`, and the StackForge workbench tool; each serves its own ui:// resource.',
        'Read-only by default; write tools need confirm=true. Auth via GITHUB_TOKEN or authenticated `gh`.',
        'Offline mock mode: STARFORGE_MOCK=1, REPOFORGE_MOCK=1, STACKFORGE_MOCK=1.'
      ].join('\n')
    }
  );
  createStarforgeServer(undefined, server);
  createRepoforgeServer(undefined, server);
  createStackforgeServer(undefined, server);
  return server;
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  const server = createUnifiedServer();
  process.on('SIGINT', async () => { await server.close(); process.exit(0); });
  process.on('SIGTERM', async () => { await server.close(); process.exit(0); });
  await server.connect(new StdioServerTransport());
  process.stderr.write(`[forge-unified] MCP server connected on stdio (pid ${process.pid})\n`);
}
