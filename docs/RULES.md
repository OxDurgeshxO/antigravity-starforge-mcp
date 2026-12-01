# RULES — antigravity-stackforge-mcp

1. **Zero stdout pollution**: MCP stdio transport uses `stdout` exclusively for JSON-RPC frames; diagnostics write to `stderr` only.
2. **Zero secrets & zero profile snooping**: Never emit raw `env`, `headers`, tokens, passwords, cookies, or browser session profiles. Extract `envKeys`/`headerKeys` names only and pass all outputs through `redactSecrets()`. Browser extension inspection reads manifest metadata (`name`, `version`, `manifest_version`, `permissions` summary) only.
3. **Read-only discovery + scratch-only persistence**: Never mutate `~/.gemini/config/config.json`, `mcp_config.json`, or plugin directories during discovery. App-only persistence writes strictly inside canonical `scratch/`.
4. **No shell interpolation**: All CLI probes (`where.exe`, `which`, `agy`, `git`, `gh`, `node`, `uv`, `go`, `cf`, `gitleaks`) use `execFile(..., { shell: false, timeout: 4000 })`.
5. **EPERM graceful fallback**: Sandbox `EPERM` or missing paths degrade into `status: "RESTRICTED_IN_SANDBOX"` or `antigravity-master-config` mirror fallback without throwing unhandled errors.
6. **Zero-Vite & Single-file CSP (`ADR-001`)**: `ui://stackforge/workbench.html` uses `esbuild` inline bundling, `default-src 'none'` CSP, zero `innerHTML` on untrusted text, and size `< 10 MiB`.
7. **Deterministic offline testing**: `STACKFORGE_MOCK=1` must allow 100% offline test execution.
