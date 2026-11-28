# DESIGN — antigravity-starforge-mcp

## Direction
Compact, scannable workbench matching Antigravity host Dark and Light themes dynamically via SEP-1865 host CSS variables (`applyDocumentTheme`, `applyHostStyleVariables`, `applyHostFonts`).

## Screen States
1. **Waiting (`ontoolinput`)**: Toolbar visible, repo container displays loading state (`Awaiting tool result…`).
2. **Hydrated (`ontoolresult`)**: Displays star-list selector (count badge per list), language selector, dual mode toggle (`Personal Utility` vs `Skill Extraction`), and repo cards with 4 single-click triage actions (`keep`, `archive`, `explore`, `remove`).
3. **Global Mode Capability Adaptation**: Hides `Send Summary to Chat` when `app.getHostCapabilities().message` is absent.
4. **Persistence**: Every button tag triggers eager `app.callServerTool('app_save_triage_draft')` because Antigravity does not emit teardown events before frame removal.

## Accessibility & Anti-Slop
- Fallbacks defined for `--color-background-primary`, `--color-text-primary`, `--color-border-primary`, `--font-sans`.
- Native semantic `<button type="button">` and `<select>` controls with keyboard reachability.
