# CHANGELOG — antigravity-starforge-mcp

## [Unreleased]
Workbench features ported from star-hub:
- Saved views: name the current search, list, language, status and sort (up to 20). Stored in `scratch/triage-state.json` via `app_save_triage_draft` (new optional `views`); a save without `views` keeps the stored ones. `open_stars_workbench` returns them as `savedViews`.
- Compare: up to 4 repos side by side (stars, language, last push, release, license, status, list, topics, your tag, note, description). `Compare` button on each card or the `c` key.
- Decision queue: header pill "Queue: x of y decided" and a status filter for archived or stale repos, with "Compare top 4 by stars".

Ported from the private star-hub dashboard:
- `stars_daily_delta` matches repos by GitHub id: renames and transfers become change alerts instead of unstar + new star. License and default-branch changes are alerts too. Adds `gains`, `newlyArchived`, `rising` (per-repo star series after 3+ snapshots), `previousUpdatedAt`, `saved` and `guard`.
- Snapshots are not saved when the star count drops by more than half (likely a failed fetch).
- History entries now store per-repo star counts (`stars`), keyed by repo id.
- New `stars_digest`: read-only Markdown digest of changes since the stored snapshot, with new releases.
- New `stars_audit_risky`: read-only risk flags for starred repos (young owner, few followers, young repo, archived, no license, stale).

## [0.2.0] - 2026-11-28
- Upgraded `src/mcp/server.mjs` to `@modelcontextprotocol/sdk` (`McpServer` + `StdioServerTransport`) and `@modelcontextprotocol/ext-apps/server` (`registerAppTool`, `registerAppResource`).
- Added GraphQL `stars_list_collections`, `stars_get_list_items`, and `portfolio_audit_nonforks` alongside `open_stars_workbench` (`aux_pane` + `global`) and app-only `app_save_triage_draft`.
- Replaced ad-hoc `postMessage` code in `src/app/workbench.ts` with official `@modelcontextprotocol/ext-apps` (`App`, `applyDocumentTheme`, `applyHostStyleVariables`, `applyHostFonts`).
- Configured Zero-Vite `esbuild` single-file HTML bundling (`scripts/build.mjs`) and plugin bundle sync to `~/.gemini/config/plugins/starforge/dist/`.
- Completed 6-file `docs/` suite and expanded unit + live stdio protocol test coverage (`15` tests).

## [0.1.0] - 2026-11-28
- Initial scaffold, core `GitHubStars` LRU class, and base tests.
