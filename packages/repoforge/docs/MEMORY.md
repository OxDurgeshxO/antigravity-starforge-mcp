# MEMORY — antigravity-repoforge-mcp

## Architecture Decision Records
- **ADR-001 (Zero-Vite)**: Use `esbuild` single-file bundling for `workbench.ts` -> inline `<script>` in `dist/workbench.html` (same as `antigravity-starforge-mcp`).
- **ADR-002 (5-min LRU Cache + Daily Auto-Sync)**: Bounded 200-entry 5-minute LRU cache in `GitHubRepos`, bypassed with `refresh: true`, paired with 24h UI auto-sync and `daily-repoforge-sync` cron sidecar.
- **ADR-003 (Auth & Containment Boundaries)**: `GITHUB_TOKEN` or `gh` CLI (`shell: false`), strict `OWNER_RE`/`REPO_SLUG_RE` validation, and canonical path containment inside `scratch/`.
- **ADR-004 (Stdio Only)**: Strictly `StdioServerTransport` with zero non-JSON output on `stdout`.
- **ADR-005 (Single-File HTML < 10 MiB)**: Self-contained SEP-1865 UI under 10 MiB with `default-src 'none'` CSP.

## Dialectic User Model & Learned Preferences
- User requested exact parity with `starforge` plugin (UI workbench, readiness scoring, scratch draft persistence, daily sync) expanded to **all** owned GitHub repositories (public, private, forks, archived, templates) as seen on the GitHub Repositories tab.
