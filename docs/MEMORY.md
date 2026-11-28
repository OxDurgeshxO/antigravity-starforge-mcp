# antigravity-starforge-mcp — Memory

## Session Snapshot (2026-11-28)
- Upgraded server to `@modelcontextprotocol/sdk` v1.32.2 + `@modelcontextprotocol/ext-apps` v2.0.4.
- Implemented GraphQL star lists, portfolio audit, SEP-1865 `ui://starforge/workbench.html`, and bundled plugin distribution (`~/.gemini/config/plugins/starforge/dist/`).
- Verified 15/15 tests (`node --test tests/*.test.mjs`) and 725 KiB single-file HTML build (`esbuild`, zero Vite).

## ADRs
- `ADR-001`: Zero Vite — `esbuild` single-file HTML/ESM bundle only.
- `ADR-002`: Bounded in-memory LRU cache (`max=200`, `TTL=5m`).
- `ADR-003`: Read `GITHUB_TOKEN` from env or invoke `gh` via `execFile(..., { shell: false })`.
- `ADR-004`: Stdio transport only; diagnostics on stderr only.
- `ADR-005`: `dist/workbench.html` self-contained under 10 MiB.
