# antigravity-starforge-mcp

GitHub Stars & Portfolio Intelligence MCP server + Zero-Vite SEP-1865 `ui://` Workbench (`OxDurgeshxO`).

## Quickstart

```bash
npm install
npm run build      # esbuild single-file HTML (dist/workbench.html) + dist/server.mjs
npm test           # 20 unit + live stdio SEP-1865 tests (STARFORGE_MOCK=1)
```

## MCP Tools & Resources (13 Tools)

- `stars_list_collections`, `stars_get_list_items`, `portfolio_audit_nonforks`
- `list_starred_repos`, `search_stars` (BM25 ranking across up to 500 stars + 5-min LRU cache)
- `stars_daily_delta` (snapshot diff + JSONL trend history; matches repos by id so renames and transfers become change alerts, flags license and default-branch changes, lists biggest gains and rising repos after 3+ snapshots, and refuses to save if the star count drops by more than half)
- `stars_digest` (read-only Markdown summary of changes since the stored snapshot, including new releases; does not save a snapshot)
- `stars_audit_risky` (read-only risk flags: young owner, few followers, young repo, archived, no license, stale)
- `stars_release_radar` (starred repos with releases in the last N days)
- `stars_suggest_lists` (auto-categorization suggestions against existing Star Lists)
- `stars_assign_list` (confirmation-gated `confirm: true` GraphQL star-list assignment)
- `open_stars_workbench` (`_meta.ui.resourceUri = ui://starforge/workbench.html`, `aux_pane` + `global`, restores tags/notes, bulk triage, release pills, quick-assign, hotkeys `/` `j/k` `1-4` `n`)
- Workbench extras (ported from star-hub): **saved views** (name the current search, list, language, status and sort; up to 20, kept in `scratch/triage-state.json`), **compare** (up to 4 repos side by side; `Compare` button or `c`), and a **decision queue** (archived or stale repos with a "decided" count and "Compare top 4 by stars")
- `app_save_triage_draft` (`visibility: ["app"]`, writes markdown + JSON state, including saved views, strictly inside `scratch/`)
- Resource: `ui://starforge/workbench.html` (`text/html;profile=mcp-app`, strict `default-src 'none'` CSP)

## Unified server (StarForge + RepoForge + StackForge)

One stdio server with all 35 tools and the three workbenches (`ui://starforge|repoforge|stackforge/workbench.html`).

```bash
npm run build:unified   # writes dist/*.html and dist/unified.mjs (inside dist/ only)
npm run start:unified   # node dist/unified.mjs
```

Offline demo: set `STARFORGE_MOCK=1 REPOFORGE_MOCK=1 STACKFORGE_MOCK=1`. The original per-package servers still work unchanged.

## Documentation

See `docs/`: [PRD](docs/PRD.md), [ARCHITECTURE](docs/ARCHITECTURE.md), [RULES](docs/RULES.md), [DESIGN](docs/DESIGN.md), [TASKS](docs/TASKS.md), [MEMORY](docs/MEMORY.md).
