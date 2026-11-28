# RULES — antigravity-starforge-mcp

1. **Zero Vite (ADR-001)**: Never add `vite` or `@vitejs/*`. Bundle UI solely with `esbuild` single-file output into `dist/workbench.html`.
2. **Zero Stdout Pollution**: All server logs and errors go strictly to `process.stderr`; `process.stdout` carries exclusively JSON-RPC 2.0 frames.
3. **No Secret Persistence**: Never persist tokens to `dist/`, `scratch/`, `plugin.json`, or `mcp_config.json`. Read `GITHUB_TOKEN` from environment or invoke `gh` (`shell: false`).
4. **Canonical Scratch Containment**: `app_save_triage_draft` MUST resolve and verify target paths strictly within the verified `scratch/` folder using `path.resolve` + `fs.realpathSync`.
5. **Untrusted Metadata Handling**: Render remote repo titles and descriptions exclusively via `textContent`; never inject HTML strings via `innerHTML`.
6. **CSP Default-Strict**: Keep UI resource CSP at `default-src 'none'` (empty `connectDomains` and `resourceDomains`).
