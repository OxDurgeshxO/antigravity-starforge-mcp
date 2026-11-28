# TASKS — antigravity-starforge-mcp

## Stage 1 (Completed)
- [x] Scaffold package and Zero-Vite build (`esbuild` + Native ESM)
- [x] Complete 6-file `docs/` suite (`PRD`, `ARCHITECTURE`, `RULES`, `DESIGN`, `TASKS`, `MEMORY`) + `CHANGELOG.md`
- [x] Install `@modelcontextprotocol/sdk`, `@modelcontextprotocol/ext-apps`, and `esbuild`
- [x] Implement GraphQL star lists + `portfolio_audit_nonforks` + contained `saveTriageDraft`
- [x] Implement SDK `McpServer` + `ui://starforge/workbench.html` SEP-1865 resource
- [x] Implement `workbench.ts` with `@modelcontextprotocol/ext-apps` + eager persistence
- [x] Bundle single-file `dist/workbench.html` + `dist/server.mjs` and mirror to plugin dir
- [x] Verify unit + live stdio MCP protocol suite (`node --test tests/*.test.mjs`)

## Backlog
- [ ] Optional `node:sqlite` cache persistence across restarts
- [ ] Live Antigravity `aux_pane` / `global` visual screenshot check
