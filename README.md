# antigravity-repoforge-mcp

GitHub All-Repositories & Portfolio Intelligence MCP server + Zero-Vite SEP-1865 `ui://` Workbench (`OxDurgeshxO`).

## Quickstart

```bash
npm install
npm run build      # esbuild single-file HTML (dist/workbench.html) + dist/server.mjs
npm test           # unit + live stdio SEP-1865 tests (REPOFORGE_MOCK=1)
```

## MCP Tools & Resources

- `repos_list_all` (read-only GraphQL `viewer.repositories` across public, private, forks, archived, templates)
- `repos_search` (filter owned repos by `type`, `language`, `topic`, `query`, `sort`)
- `repos_get_details` (single repository inspection: README, license, activity sparkline, issues/PRs)
- `repos_audit_portfolio` (readiness score `0..10` & hygiene gaps across owned repositories)
- `repos_language_summary` (visibility, status, and language breakdown)
- `open_repos_workbench` (`_meta.ui.resourceUri = ui://repoforge/workbench.html`, `aux_pane` + `global` entrypoints)
- `app_save_repo_triage` (`visibility: ["app"]`, writes markdown strictly inside `scratch/`)
- Resource: `ui://repoforge/workbench.html` (`text/html;profile=mcp-app`, strict `default-src 'none'` CSP)

## Documentation

See `docs/`: [PRD](docs/PRD.md), [ARCHITECTURE](docs/ARCHITECTURE.md), [RULES](docs/RULES.md), [DESIGN](docs/DESIGN.md), [TASKS](docs/TASKS.md), [MEMORY](docs/MEMORY.md).
