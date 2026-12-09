# ARCHITECTURE — antigravity-repoforge-mcp

## Components

- `src/core/github-repos.mjs`: Pure domain client (`GitHubRepos` class with 5-min LRU cache, `gh` `execFile` with `shell: false`, REST/GraphQL support, `listAll`, `search`, `getDetails`, `auditPortfolio`, `languageSummary`, `saveTriageDraft` canonical path containment).
- `src/mcp/server.mjs`: `@modelcontextprotocol/sdk` `McpServer` + `StdioServerTransport` and `@modelcontextprotocol/ext-apps/server` (`registerAppTool`, `registerAppResource`).
- `src/app/workbench.ts` & `src/app/workbench.html`: SEP-1865 UI using `App`, `applyDocumentTheme`, `applyHostStyleVariables`, `applyHostFonts`.
- `scripts/build.mjs`: Zero-Vite `esbuild` single-file HTML + bundled Node server mirrored into `~/.gemini/config/plugins/repoforge/dist/`.
- `~/.gemini/config/sidecars/daily-repoforge-sync/sidecar.json`: Daily cron (`CRON_TZ=Asia/Kolkata 0 9 * * *`) invoking read-only `repoforge_repoforge` tools with `refresh=true`.

## ADRs
See `docs/MEMORY.md` (`ADR-001` Zero-Vite, `ADR-002` LRU Cache, `ADR-003` Auth & Containment Boundaries, `ADR-004` Stdio Only, `ADR-005` Single-File HTML < 10 MiB).
