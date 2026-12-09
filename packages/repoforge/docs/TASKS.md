# TASKS — antigravity-repoforge-mcp

## Stage 1 — Scaffold & Docs
- [x] `package.json`, `.gitignore`, `LICENSE`, `README.md`
- [x] Six-file `docs/` system (`PRD.md`, `ARCHITECTURE.md`, `RULES.md`, `DESIGN.md`, `TASKS.md`, `MEMORY.md`)
- [x] Install npm dependencies (`@modelcontextprotocol/sdk`, `@modelcontextprotocol/ext-apps`, `esbuild`)

## Stage 2 — Core, Server & TDD Tests
- [x] Write failing unit + MCP protocol tests (`tests/repos-core.test.mjs`, `tests/mcp-protocol.test.mjs`)
- [x] Implement `src/core/github-repos.mjs`, `src/mcp/server.mjs`, `scripts/build.mjs`

## Stage 3 — UI, Plugin Bundle & Daily Sidecar
- [x] Implement `src/app/workbench.html` and `src/app/workbench.ts`
- [x] Author `~/.gemini/config/plugins/repoforge/` (`plugin.json`, `mcp_config.json`, `instructions.md`, `skills/repoforge/SKILL.md`, `assets/logo.svg`)
- [x] Author `~/.gemini/config/sidecars/daily-repoforge-sync/sidecar.json`
- [x] Run `npm run build`, mirror `dist/`, and verify `npm run typecheck && npm test` (14/14 passed)
- [x] Add GitHub Actions CI workflow (`.github/workflows/ci.yml`) and push to private repo
- [x] Stage 1–4 upgrades: persistent triage state, daily snapshot delta, 52w commit pulse, CI rollup pills, Fix Gaps action, hotkeys, guarded `repo_update_metadata` (`15/15` tests)
- [x] Major v0.3.0 upgrades: local git drift, security posture score, CI log inspector, BM25 search, hygiene scaffolder, profile showcase, notes, bulk bar (`19/19` tests)
- [x] Reliability & UI fixes: Standard Schema `toggle-aux-pane`, Refresh preserving drift/README via `open_repos_workbench`, `#inflight` GraphQL dedup, `GITHUB_PERSONAL_ACCESS_TOKEN` fallback, `gh` topic replacement via REST PUT (`21/21` tests)
