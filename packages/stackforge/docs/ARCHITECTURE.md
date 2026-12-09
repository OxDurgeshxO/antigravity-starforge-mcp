# ARCHITECTURE — antigravity-stackforge-mcp

## Overview
StackForge follows the Zero-Vite (`ADR-001`) SEP-1865 MCP App pattern proven by `antigravity-starforge-mcp` and `antigravity-repoforge-mcp`.

```mermaid
flowchart LR
  Host["Antigravity Host (aux_pane / global / model)"] <-->|"Stdio JSON-RPC"| Server["dist/server.mjs (@modelcontextprotocol/sdk)"]
  Server --> Core["src/core/* (Scanners, Redactor, Health, Snapshot)"]
  Core -->|"Read-only + Redacted"| Disk["~/.gemini/config, ~/.gemini/antigravity, ~/.agents, scratch"]
  Server -->|"ui://stackforge/workbench.html"| UI["dist/workbench.html (Single-file ESBuild + ext-apps)"]
  UI -->|"app_save_stack_notes"| Scratch["scratch/stack-triage.md & .json"]
```

## Components
- `src/core/redactor.mjs`: Secret Shield redactor, safe JSONC/frontmatter YAML parser, `EPERM`-resilient file helpers.
- `src/core/scanners/*.mjs`: Modular read-only scanners for `skills`, `mcps`, `plugins`, `clis`, `extensions`, and `architecture` (hierarchy, routing, frameworks, harnesses, rules, hooks, agents, sidecars, governance).
- `src/core/health.mjs`: `enterprise-harness` scorecard parity, rules token breakdown, constitution SHA parity, 4-bucket gap radar.
- `src/core/snapshot.mjs`: Daily delta diffing and `scratch/` triage persistence with canonical path containment.
- `src/mcp/server.mjs`: `@modelcontextprotocol/sdk` + `@modelcontextprotocol/ext-apps/server` (11 tools, 1 `ui://` resource).
- `src/app/workbench.ts` & `src/app/workbench.html`: Interactive 9-tab SEP-1865 Workbench UI.
- `scripts/build.mjs`: `esbuild` single-file HTML (`< 10 MiB`) + standalone server bundle mirrored to `~/.gemini/config/plugins/stackforge/dist/`.
