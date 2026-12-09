# PRD — antigravity-repoforge-mcp

## Goal
Provide read-only intelligence across **all** owned GitHub repositories (public, private, sources, forks, archived, templates), readiness auditing, daily refresh, and an interactive SEP-1865 `ui://` repository triage workbench for Antigravity (`aux_pane` + `global`).

## Acceptance Criteria (`FR-001`..`FR-006`)
- `FR-001`: Query GraphQL `viewer.repositories` with pagination across all owned repos (`PUBLIC` + `PRIVATE`, forks, archived, templates) using `shell: false`.
- `FR-002`: Filter and sort by `type` (`all|public|private|sources|forks|archived|templates`), `language`, `topic`, `query`, and `sort` (`updated|name|stars|readiness`).
- `FR-003`: Score owned repositories (`0..10`) for README, license, description, primary language, and active status via `repos_audit_portfolio`.
- `FR-004`: Serve `ui://repoforge/workbench.html` (`text/html;profile=mcp-app`, < 10 MiB, `default-src 'none'`).
- `FR-005`: Support `{}` empty invocation on `open_repos_workbench` for `+` menu / sidebar launch, manual Refresh, and 24h auto-sync.
- `FR-006`: Persist triage decisions strictly within `scratch/` via app-only `app_save_repo_triage`.
