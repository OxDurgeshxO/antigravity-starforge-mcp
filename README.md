# antigravity-starforge-mcp

GitHub Stars & Portfolio Intelligence MCP server + Zero-Vite SEP-1865 `ui://` Workbench (`OxDurgeshxO`).

## Quickstart

```bash
npm install
npm run build      # esbuild single-file HTML (dist/workbench.html) + dist/server.mjs
npm test           # unit and live stdio SEP-1865 tests (STARFORGE_MOCK=1)
```

## Connect it to a client

Build first, then add the server to your MCP client's config, using the full path to the file:

```json
{
  "mcpServers": {
    "starforge": {
      "command": "node",
      "args": ["/full/path/to/antigravity-starforge-mcp/dist/server.mjs"]
    }
  }
}
```

Sign in once with `gh auth login` and no token is needed. A token in `GITHUB_TOKEN` is used instead when set.

`npm run build` writes only inside this repository. To copy the build into the Antigravity plugin folder, run `npm run install:plugin`.

## Writing to GitHub

Every write tool takes two calls. The first returns the old and new values and a one-time code, and changes nothing. The second needs `confirm: true` and that code. RepoForge writes only to your own repositories unless `REPOFORGE_OWNERS` lists other owners.

## MCP Tools & Resources (13 Tools)

- `stars_list_collections`, `stars_get_list_items`, `portfolio_audit_nonforks`
- `list_starred_repos`, `search_stars` (BM25 ranking across up to 500 stars + 5-min LRU cache)
- `stars_daily_delta` (snapshot diff + JSONL trend history; matches repos by id so renames and transfers become change alerts, flags license and default-branch changes, lists biggest gains and rising repos after 3+ snapshots, and refuses to save if the star count drops by more than half)
- `stars_digest` (read-only Markdown summary of changes since the stored snapshot, including new releases; does not save a snapshot)
- `stars_audit_risky` (read-only risk flags: young owner, few followers, young repo, archived, no license, stale)
- `stars_release_radar` (starred repos with releases in the last N days)
- `stars_suggest_lists` (auto-categorization suggestions against existing Star Lists)
- `stars_assign_list` (preview first, then `confirm: true` with the one-time `previewCode`; adds a repo to star lists and keeps its current ones, `removeFromLists` takes it out, unknown names are refused)
- `open_stars_workbench` (`_meta.ui.resourceUri = ui://starforge/workbench.html`, `aux_pane` + `global`, restores tags/notes, bulk triage, release pills, quick-assign, hotkeys `/` `j/k` `1-4` `n`)
- `app_save_triage_draft` (`visibility: ["app"]`, writes markdown + JSON state strictly inside `scratch/`)
- Resource: `ui://starforge/workbench.html` (`text/html;profile=mcp-app`, declares no external domains; the host enforces the CSP)

## Unified server (StarForge + RepoForge + StackForge)

One stdio server with all 37 tools and the three workbenches (`ui://starforge|repoforge|stackforge/workbench.html`).

```bash
npm run build:unified   # writes dist/*.html and dist/unified.mjs (inside dist/ only)
npm run start:unified   # node dist/unified.mjs
```

Offline demo: set `STARFORGE_MOCK=1 REPOFORGE_MOCK=1 STACKFORGE_MOCK=1`. The original per-package servers still work unchanged.

## Documentation

See `docs/`: [PRD](docs/PRD.md), [ARCHITECTURE](docs/ARCHITECTURE.md), [RULES](docs/RULES.md), [DESIGN](docs/DESIGN.md), [TASKS](docs/TASKS.md), [MEMORY](docs/MEMORY.md).
