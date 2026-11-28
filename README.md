# antigravity-starforge-mcp

GitHub Stars & Portfolio Intelligence MCP server + Zero-Vite SEP-1865 `ui://` Workbench (`OxDurgeshxO`).

## Quickstart

```bash
npm install
npm run build      # esbuild single-file HTML (dist/workbench.html) + dist/server.mjs
npm test           # 15 unit + live stdio SEP-1865 tests (STARFORGE_MOCK=1)
```

## MCP Tools & Resources

- `stars_list_collections` (read-only GraphQL `viewer.lists`)
- `stars_get_list_items` (read-only list repositories)
- `portfolio_audit_nonforks` (read-only owned repo readiness audit)
- `list_starred_repos`, `search_stars` (paginated/filtered stars with 5-min LRU cache)
- `open_stars_workbench` (`_meta.ui.resourceUri = ui://starforge/workbench.html`, `aux_pane` + `global` entrypoints)
- `app_save_triage_draft` (`visibility: ["app"]`, writes markdown strictly inside `scratch/`)
- Resource: `ui://starforge/workbench.html` (`text/html;profile=mcp-app`, strict `default-src 'none'` CSP)

## Documentation

See `docs/`: [PRD](docs/PRD.md), [ARCHITECTURE](docs/ARCHITECTURE.md), [RULES](docs/RULES.md), [DESIGN](docs/DESIGN.md), [TASKS](docs/TASKS.md), [MEMORY](docs/MEMORY.md).
