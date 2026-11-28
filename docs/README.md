# antigravity-starforge-mcp

> **Status:** WIP · v0.1.0  
> **ADR-001:** Zero Vite. Use esbuild or Native ESM only.

MCP server exposing GitHub Stars triage tools with a SEP-1865 `ui://` workbench app.

## Quick Start

```bash
node src/mcp/server.mjs        # stdio MCP server
npm run build                  # build workbench.html → dist/
npm test                       # run all tests
```

## MCP Tools

| Tool | Type | Description |
|---|---|---|
| `list_starred_repos` | read-only | Paginated GitHub starred repos |
| `get_star_details` | read-only | Full metadata for one starred repo |
| `search_stars` | read-only | Filter stars by topic/language/name |
| `open_stars_workbench` | UI-aware | Opens SEP-1865 workbench app (`_meta.ui`) |
| `save_triage_draft` | write | Persist triage decisions to local JSON |

## Architecture

```
src/core/github-stars.mjs   ← pure data layer (fetch, cache, filter)
src/mcp/server.mjs          ← MCP stdio server (5 tools)
src/app/workbench.ts        ← SEP-1865 UI (ontoolinput/ontoolresult)
scripts/build.mjs           ← esbuild → dist/workbench.html
```

## Requirements

- Node.js ≥ 20
- `GITHUB_TOKEN` env var (fine-grained PAT, `read:user` + `public_repo`)
