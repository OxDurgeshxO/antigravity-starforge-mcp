# antigravity-repoforge-mcp

GitHub All-Repositories & Portfolio Intelligence MCP server + Zero-Vite SEP-1865 `ui://` Workbench (`OxDurgeshxO`).

## Quickstart

```bash
npm install
npm run build      # esbuild single-file HTML (dist/workbench.html) + dist/server.mjs
npm test           # unit and live stdio SEP-1865 tests (REPOFORGE_MOCK=1)
```

## MCP Tools & Resources (13 Tools)

- `repos_list_all` (read-only GraphQL `viewer.repositories`: public, private, forks, archived, templates, 52w pulse, CI rollup, security score, releases)
- `repos_search` (BM25-ranked filter by `type`, `language`, `topic`, `query`, `sort`)
- `repos_get_details`, `repos_audit_portfolio`, `repos_language_summary`
- `repos_daily_delta` (snapshot diff + JSONL trend history)
- `repos_local_drift` (local clone `dirty`, `ahead`, `behind`, `uncloned` detector)
- `repo_get_ci_logs` (latest failed GitHub Actions log excerpt)
- `repo_generate_profile_showcase` (live Markdown showcase for profile README)
- `repo_update_metadata`, `repo_scaffold_hygiene` (preview first, then `confirm: true` with the one-time `previewCode`; own repositories only unless `REPOFORGE_OWNERS` is set)
- `open_repos_workbench` (`_meta.ui.resourceUri = ui://repoforge/workbench.html`, `aux_pane` + `global`, drift/security/CI pills, `Open README`, `Fix Gaps`, `Scaffold`, `Profile Showcase`, notes, bulk bar, hotkeys `/` `j/k` `1-4` `n`)
- `app_save_repo_triage` (`visibility: ["app"]`, writes markdown + JSON state strictly inside `scratch/`)
- Resource: `ui://repoforge/workbench.html` (`text/html;profile=mcp-app`, declares no external domains; the host enforces the CSP)

## Documentation

See `docs/`: [PRD](docs/PRD.md), [ARCHITECTURE](docs/ARCHITECTURE.md), [RULES](docs/RULES.md), [DESIGN](docs/DESIGN.md), [TASKS](docs/TASKS.md), [MEMORY](docs/MEMORY.md).
