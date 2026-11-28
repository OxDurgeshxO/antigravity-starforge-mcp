# DESIGN — antigravity-repoforge-mcp

## Direction
GitHub Repositories-inspired compact, scannable workbench matching Antigravity host Dark and Light themes dynamically via SEP-1865 host CSS variables (`applyDocumentTheme`, `applyHostStyleVariables`, `applyHostFonts`).

## Screen States
1. **Waiting (`ontoolinput`)**: Toolbar visible, repo list displays loading message (`Awaiting tool result…`).
2. **Hydrated (`ontoolresult`)**:
   - Search bar (`Find a repository…`)
   - **Type** filter (`All`, `Public`, `Private`, `Sources`, `Forks`, `Archived`, `Templates`)
   - **Language** filter (dynamic from owned repos)
   - **Sort** selector (`Last updated`, `Name`, `Stars`, `Readiness`)
   - **Mode** toggle (`Mode: Portfolio Audit` vs `Mode: Repo Triage`) + **Refresh** button (`refresh: true`)
   - Repo cards showing name, visibility/status pills (`Public`/`Private`/`Fork`/`Archived`/`Template`), description, language dot + name, license badge, updated timestamp, star count, readiness score (`X/10`), inline SVG commit-activity sparkline, and 4 triage buttons (`keep`, `polish`, `archive`, `remove`).
3. **Global Mode Capability Adaptation**: Hides `Send Summary to Chat` when `app.getHostCapabilities().message` is absent.
4. **Persistence**: Every button tag triggers eager `app.callServerTool('app_save_repo_triage')` because Antigravity does not emit teardown events before frame removal.

## Accessibility & Anti-Slop
- Fallbacks defined for `--color-background-primary`, `--color-text-primary`, `--color-border-primary`, `--font-sans`.
- Native semantic `<button type="button">`, `<input>`, and `<select>` controls with keyboard reachability.
