# DESIGN — antigravity-stackforge-mcp

## Direction
Clean, high-density systems-intelligence workbench consistent with `StarForge` and `RepoForge`, adapting dynamically to Antigravity Light and Dark themes via SEP-1865 CSS variables (`applyDocumentTheme`, `applyHostStyleVariables`, `applyHostFonts`) with explicit fallbacks.

## Screen States & Category Separation
1. **Waiting (`ontoolinput`)**: Header KPIs + tab strip visible; workspace panel displays `Awaiting StackForge scan…`.
2. **Hydrated (`ontoolresult`)**:
   - **KPI Header**: Harness Score (`100/100 A+`), Rules Token Meter (`2915/4000`), Total Counts, Daily Delta pill, Refresh button.
   - **9 Dedicated Category Tabs**:
     1. `Overview & Gaps` (health score, 4-bucket defects, action shortcuts)
     2. `Skills` (sub-pills: `All`, `Global`, `Plugin`, `Built-in`, `.agents`, `Archived`, `Catalog`)
     3. `MCP Servers` (sub-pills: `All`, `Active`, `Plugin-Bundled`, `Mock Stubs`, `Blocked`, `Missing Docs`)
     4. `Plugins` (sub-pills: `All`, `Enabled`, `Disabled`, `With UI`, `With Hooks/Agents`)
     5. `CLIs & Scripts` (sub-pills: `Installed`, `Missing`, `Warnings`, `Config Scripts`)
     6. `Extensions` (sub-pills: `Browser MV3`, `Sidecars`, `Scheduled Tasks`, `SEP-1865 Apps`, `CLI Extensions`)
     7. `Hierarchy & Routing` (6-level governance stack `L0`–`L5`, interactive Intent Router Simulator, cross-layer dependency map)
     8. `Frameworks & Harnesses` (sub-pills: `SDLC Frameworks`, `Harnesses & Gates`, `Rules`, `Hooks`, `Subagents`, `Memory & Graph`)
     9. `Governance & Drift` (constitution SHA parity, `mvg.json`, ADRs, schemas, ledger integrity)
   - **Row Actions**: Inspect details drawer, `Open File` (`com.google.antigravity/toggle-aux-pane`), 4 triage buttons (`keep`, `audit`, `consolidate`, `archive`), inline note (`n`), and bulk `Send Plan to Chat`.
3. **Global Mode Capability Adaptation**: Hides chat send buttons when `app.getHostCapabilities().message` is absent.
4. **Eager Persistence**: Every tag or note mutation calls `app.callServerTool('app_save_stack_notes')` immediately.

## Accessibility & Anti-Slop
- Native `<button type="button">`, `role="tablist"`/`role="tab"`/`aria-selected`, `<input>`, `<select>`, keyboard hotkeys (`/` search, `j/k` move, `1-4` tag, `n` note).
- Zero pure `#000000` black, zero purple neon gradients, zero equal 3-card filler rows, zero fabricated stats.
