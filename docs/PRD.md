# PRD — antigravity-starforge-mcp

## Goal
Provide read-only GitHub star-list intelligence, non-fork portfolio readiness auditing, and an interactive SEP-1865 `ui://` triage workbench for Antigravity (`aux_pane` + `global`).

## Acceptance Criteria (`FR-001`..`FR-005`)
- `FR-001`: Query GraphQL `viewer.lists` collections and items cleanly (`shell: false`).
- `FR-002`: Score owned non-fork repos via `portfolio_audit_nonforks`.
- `FR-003`: Serve `ui://starforge/workbench.html` (`text/html;profile=mcp-app`, < 10 MiB, `default-src 'none'`).
- `FR-004`: Support `{}` empty invocation on `open_stars_workbench` for `+` menu / sidebar launch.
- `FR-005`: Persist triage notes strictly within `scratch/` via app-only `app_save_triage_draft`.
