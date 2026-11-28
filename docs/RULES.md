# RULES — antigravity-repoforge-mcp

1. **Zero stdout pollution**: MCP stdio transport uses `stdout` exclusively for JSON-RPC frames; diagnostics write to `stderr` only.
2. **No shell interpolation**: Invoke `gh` exclusively via `execFile('gh', args, { shell: false, timeout: 10000 })` or GitHub HTTPS API with `GITHUB_TOKEN`.
3. **Untrusted remote metadata**: Sanitize all GitHub text with `sanitizeText()` and render in UI strictly with `textContent` / `createElement` (zero `innerHTML`).
4. **Canonical scratch containment**: `saveTriageDraft()` rejects `..`, null bytes, non-`.md` filenames, and external symlinks.
5. **Single-file CSP**: `ui://repoforge/workbench.html` enforces `default-src 'none'` with zero external scripts/styles and size < 10 MiB.
6. **Offline deterministic tests**: `REPOFORGE_MOCK=1` must allow 100% offline test execution with zero network dependency.
