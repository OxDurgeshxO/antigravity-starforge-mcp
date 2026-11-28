# CHANGELOG — antigravity-starforge-mcp

## [0.2.0] - 2026-11-28
- Upgraded `src/mcp/server.mjs` to `@modelcontextprotocol/sdk` (`McpServer` + `StdioServerTransport`) and `@modelcontextprotocol/ext-apps/server` (`registerAppTool`, `registerAppResource`).
- Added GraphQL `stars_list_collections`, `stars_get_list_items`, and `portfolio_audit_nonforks` alongside `open_stars_workbench` (`aux_pane` + `global`) and app-only `app_save_triage_draft`.
- Replaced ad-hoc `postMessage` code in `src/app/workbench.ts` with official `@modelcontextprotocol/ext-apps` (`App`, `applyDocumentTheme`, `applyHostStyleVariables`, `applyHostFonts`).
- Configured Zero-Vite `esbuild` single-file HTML bundling (`scripts/build.mjs`) and plugin bundle sync to `~/.gemini/config/plugins/starforge/dist/`.
- Completed 6-file `docs/` suite and expanded unit + live stdio protocol test coverage (`15` tests).

## [0.1.0] - 2026-11-28
- Initial scaffold, core `GitHubStars` LRU class, and base tests.
