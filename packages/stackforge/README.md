# antigravity-stackforge-mcp

Unified **Antigravity Ecosystem Intelligence** MCP server & 9-tab SEP-1865 `ui://stackforge/workbench.html` plugin (`v0.1.0`), pairing with `starforge` and `repoforge`.

## Categories Covered
- **Skills** (`global`, `plugin`, `builtin`, `.agents`, `archived`, `catalog`)
- **MCP Servers** (`user`, `plugin`, `schema cache`, `instructions.md` coverage, stub/blocked status)
- **Plugins** (`user` + `builtin`, enabled/disabled state, bundled components)
- **CLIs & Scripts** (26+ probed host CLIs, Windows Store `python.exe` stub warnings, config scripts, git hooks)
- **Extensions** (workspace MV3 browser extensions like `pagelens-ext`, sidecars, SEP-1865 UI apps, unified scheduled tasks, `gh` CLI extensions)
- **Hierarchy & Routing** (`Level 0`–`Level 5` precedence, `framework-routing.md`, interactive **Intent Router Simulator**)
- **Frameworks, Harnesses, Rules, Hooks, Agents & Governance** (`superpowers`, `ecc`, `gsd-core`, `enterprise-harness`, `workspace-harness`, `agentic-os-guardrails`, 25 rules token meter, hooks, subagents, constitution SHA parity)

## Commands
```bash
npm run typecheck
npm run build
npm test
```

Set `STACKFORGE_MOCK=1` for deterministic offline mock mode.
