# TASKS — antigravity-stackforge-mcp

| Task ID | Scope | Traceability | Verification Command | Status |
|---|---|---|---|---|
| `T-001` | Scaffold 6-file `docs/`, `package.json`, `redactor.mjs`, and Stage 1 scanners (`skills`, `mcps`, `plugins`, `clis`, `mock-fixtures`) via TDD | `FR-001`, `FR-002`, `FR-007` | `node --test tests/redactor-scanners.test.mjs` | `done` |
| `T-002` | Implement Stage 2 scanners (`extensions`, `architecture`), `health.mjs`, and `snapshot.mjs` via TDD | `FR-001`, `FR-004`, `FR-006` | `node --test tests/health-delta.test.mjs` | `done` |
| `T-003` | Implement Stage 3 MCP server (`server.mjs`), SEP-1865 UI (`workbench.html`, `workbench.ts`), and `scripts/build.mjs` via TDD | `FR-003`, `FR-005`, `FR-006` | `npm run typecheck && npm run build && npm test` | `done` |
| `T-004` | Stage 4 Plugin bundle (`~/.gemini/config/plugins/stackforge/`), SVG logo, `agy plugin validate`, `agy-forge doctor`, `gitleaks`, headless browser UI QA | `FR-003`, `FR-005` | `agy plugin validate ... --strict --json` | `done` |
| `T-005` | Stages A–D Upgrades: cross-layer SVG dependency graph, 10,240 token budget simulator, allowlisted diagnostic runner, `scratch/` fix generator, manifest-only browser ext scan, memory/graph stats, `daily-stackforge-sync` sidecar | `FR-001`..`FR-007` | `npm test && gitleaks && verify_ui.mjs` | `done` |
