# ARCHITECTURE — antigravity-starforge-mcp

## Components

- `src/core/github-stars.mjs`: Pure domain client (`GitHubStars` class with LRU cache, `gh` `execFile` with `shell: false`, REST/GraphQL support, `auditNonForks`, `saveTriageDraft` canonical path containment).
- `src/mcp/server.mjs`: `@modelcontextprotocol/sdk` `McpServer` + `StdioServerTransport` and `@modelcontextprotocol/ext-apps/server` (`registerAppTool`, `registerAppResource`).
- `src/app/workbench.ts` & `src/app/workbench.html`: SEP-1865 UI using `App`, `applyDocumentTheme`, `applyHostStyleVariables`, `applyHostFonts`.
- `scripts/build.mjs`: Zero-Vite `esbuild` single-file HTML + bundled Node server mirrored into `~/.gemini/config/plugins/starforge/dist/`.

## ADRs
See `docs/MEMORY.md` (`ADR-001` Zero-Vite, `ADR-002` LRU Cache, `ADR-003` Auth Boundaries, `ADR-004` Stdio Only, `ADR-005` Single-File HTML < 10 MiB).
