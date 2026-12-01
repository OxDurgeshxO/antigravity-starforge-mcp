# MEMORY — antigravity-stackforge-mcp

## Architecture Decision Records
- **ADR-001 (Zero-Vite Single-File SEP-1865)**: Bundle `src/app/workbench.ts` inline into `dist/workbench.html` and `src/mcp/server.mjs` into `dist/server.mjs` using `esbuild` (matching `starforge` & `repoforge`).
- **ADR-002 (11-Tool Cohesive Surface)**: Avoid >15-tool god servers by using a typed `category` enum across `stack_list_category` and `stack_inspect_item`, keeping the total tool count at 11 (`stack_overview`, `stack_list_category`, `stack_inspect_item`, `stack_hierarchy_map`, `stack_health_audit`, `stack_daily_delta`, `stack_dependency_graph`, `stack_run_diagnostic`, `open_stack_workbench`, `app_generate_fix_plan`, `app_save_stack_notes`).
- **ADR-003 (Read-Only + Scratch Triage Boundary)**: Never write to `~/.gemini/config/config.json` or `mcp_config.json`. Export remediation plans to `scratch/` or chat for explicit human approval.
- **ADR-004 (Secret Shield & EPERM Resilience)**: Redact credentials before emitting payloads, report `envKeys`/`headerKeys` only, skip browser profile/cookie stores, and degrade gracefully on sandbox `EPERM`.

## Dialectic User Model & Learned Preferences
- User requested one unified plugin following `starforge` and `repoforge` separating all available **skills**, **MCPs**, **CLIs**, **plugins**, **extensions**, and **hierarchy/frameworks/harnesses** by category, planned in stages and executed swiftly.
