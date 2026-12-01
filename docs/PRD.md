# PRD — antigravity-stackforge-mcp

## Status
Active — Staged Implementation (`2026-11-30`)

## Summary
**StackForge** (`antigravity-stackforge-mcp`) is the third companion plugin in the Antigravity Forge trilogy alongside [`starforge`](../../starforge/plugin.json) and [`repoforge`](../../repoforge/plugin.json). It provides read-only ecosystem intelligence, live drift/health diagnostics, an intent-routing simulator, and an interactive SEP-1865 `ui://stackforge/workbench.html` Workbench separating **Skills**, **MCP Servers**, **Plugins**, **CLIs & Scripts**, **Extensions**, **6-Level Hierarchy**, **Frameworks & Harnesses**, **Rules & Hooks**, and **Governance & Drift**.

## Acceptance Criteria (`FR-001`..`FR-007`)
- `FR-001`: Enumerate and separate all ecosystem categories cleanly (`skills`, `mcps`, `plugins`, `clis`, `extensions`, `hierarchy`, `frameworks`, `harnesses`, `rules`, `hooks`, `agents`, `sidecars`) with graceful `EPERM`/sandbox degradation.
- `FR-002`: Enforce Secret Shield zero-leak redaction on all MCP configs, plugin files, CLI outputs, and payloads (`envKeys`/`headerKeys` only, zero raw secrets, zero browser cookie/profile reads).
- `FR-003`: Expose a cohesive 11-tool MCP server (`stack_overview`, `stack_list_category`, `stack_inspect_item`, `stack_hierarchy_map`, `stack_health_audit`, `stack_daily_delta`, `stack_dependency_graph`, `stack_run_diagnostic`, `open_stack_workbench`, `app_generate_fix_plan`, `app_save_stack_notes`).
- `FR-004`: Reconcile live health against `enterprise-harness/gates/scorecard.mjs`, `skills_audit_ledger.json`, constitution SHA parity, always-on rule token ceiling (`<= 4000`), and MCP `instructions.md` coverage.
- `FR-005`: Serve single-file CSP-locked (`default-src 'none'`, `< 10 MiB`) `ui://stackforge/workbench.html` supporting `{}` entrypoint launch (`aux_pane` + `global`), 9 separated category tabs, Intent Router Simulator, and `toggle-aux-pane` file opening.
- `FR-006`: Persist triage tags (`keep`, `audit`, `consolidate`, `archive`) and notes strictly inside `scratch/` via app-only `app_save_stack_notes`.
- `FR-007`: Support deterministic offline testing via `STACKFORGE_MOCK=1`.
