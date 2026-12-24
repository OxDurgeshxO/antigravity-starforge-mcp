/**
 * src/app/workbench.ts
 * Official SEP-1865 UI client using @modelcontextprotocol/ext-apps.
 * Strict CSP safe (zero eval, zero innerHTML on untrusted text).
 */
import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

type TabId =
  | 'overview'
  | 'skills'
  | 'mcps'
  | 'plugins'
  | 'clis'
  | 'extensions'
  | 'hierarchy'
  | 'frameworks'
  | 'governance';

type TriageAction = 'keep' | 'audit' | 'consolidate' | 'archive';

interface Decision {
  category: string;
  id: string;
  action: TriageAction;
  note?: string;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

const TABS: { id: TabId; label: string }[] = [
  { id: 'overview', label: 'Overview & Gaps' },
  { id: 'skills', label: 'Skills' },
  { id: 'mcps', label: 'MCP Servers' },
  { id: 'plugins', label: 'Plugins' },
  { id: 'clis', label: 'CLIs & Scripts' },
  { id: 'extensions', label: 'Extensions' },
  { id: 'hierarchy', label: 'Hierarchy & Routing' },
  { id: 'frameworks', label: 'Frameworks & Harnesses' },
  { id: 'governance', label: 'Governance & Drift' }
];

const SUB_FILTERS: Record<TabId, { value: string; label: string }[]> = {
  overview: [{ value: 'all', label: 'All' }, { value: 'gaps', label: 'Gaps Only' }],
  skills: [
    { value: 'all', label: 'All' },
    { value: 'global', label: 'Global' },
    { value: 'plugin', label: 'Plugin' },
    { value: 'builtin', label: 'Built-in' },
    { value: 'agents', label: '.agents' },
    { value: 'archived', label: 'Archived' },
    { value: 'catalog', label: 'Catalog' }
  ],
  mcps: [
    { value: 'all', label: 'All' },
    { value: 'user', label: 'User' },
    { value: 'plugin', label: 'Plugin' },
    { value: 'missing-docs', label: 'Missing Docs' },
    { value: 'issues', label: 'Stubs / Blocked' }
  ],
  plugins: [
    { value: 'all', label: 'All' },
    { value: 'enabled', label: 'Enabled' },
    { value: 'disabled', label: 'Disabled' },
    { value: 'ui', label: 'With UI' }
  ],
  clis: [
    { value: 'all', label: 'All' },
    { value: 'installed', label: 'Installed' },
    { value: 'missing', label: 'Missing' },
    { value: 'warnings', label: 'Warnings' },
    { value: 'scripts', label: 'Scripts & Hooks' }
  ],
  extensions: [
    { value: 'all', label: 'All' },
    { value: 'browser-mv3', label: 'Browser MV3' },
    { value: 'browser-installed', label: 'Browser Installed' },
    { value: 'ide-extension', label: 'IDE Extensions' },
    { value: 'sidecar', label: 'Sidecars' },
    { value: 'sep-1865-app', label: 'SEP-1865 Apps' },
    { value: 'scheduled-task', label: 'Scheduled Tasks' },
    { value: 'cli-extension', label: 'CLI Extensions' }
  ],
  hierarchy: [
    { value: 'levels', label: '6 Levels' },
    { value: 'routes', label: 'Routing Table' },
    { value: 'graph', label: 'Dependency Graph' }
  ],
  frameworks: [
    { value: 'all', label: 'All' },
    { value: 'frameworks', label: 'Frameworks' },
    { value: 'harnesses', label: 'Harnesses' },
    { value: 'rules', label: 'Rules' },
    { value: 'hooks', label: 'Hooks' },
    { value: 'agents', label: 'Subagents' }
  ],
  governance: [
    { value: 'all', label: 'Constitution & Token Sim' },
    { value: 'memory', label: 'Memory & Graphs' }
  ]
};

const ACTIONS: TriageAction[] = ['keep', 'audit', 'consolidate', 'archive'];
const app = new App({ name: 'StackForge', version: '0.1.0' }, {});

let payload: any = null;
let activeTab: TabId = 'overview';
let activeSub = 'all';
let syncing = false;
let canMessage = false;
let selectedIndex = -1;
let renderedKeys: { category: string; id: string }[] = [];
let activeNoteKey: string | null = null;
let expandedKey: string | null = null;
let simQuery = '';
let selectedGraphFocus = 'plugin:starforge';
let diagRunning = false;
let diagResultText = '';
const simDisabledPlugins = new Set<string>();
const decisions = new Map<string, Decision>();

/** Tool failures arrive as a normal result with isError set; turn them into exceptions so callers cannot report success. */
async function callTool(request: { name: string; arguments: Record<string, unknown> }): Promise<any> {
  const res: any = await app.callServerTool(request);
  if (res?.isError) {
    throw new Error(res.content?.find((c: any) => c.type === 'text')?.text || `${request.name} failed`);
  }
  return res;
}

const els = {
  healthPill: () => document.getElementById('health-pill')!,
  rulesPill: () => document.getElementById('rules-pill')!,
  trendPill: () => document.getElementById('trend-pill')!,
  count: () => document.getElementById('count')!,
  tabs: () => document.getElementById('tabs')!,
  subPills: () => document.getElementById('sub-pills')!,
  search: () => document.getElementById('search') as HTMLInputElement,
  refreshBtn: () => document.getElementById('refresh-btn') as HTMLButtonElement,
  status: () => document.getElementById('status')!,
  tagSummary: () => document.getElementById('tag-summary')!,
  content: () => document.getElementById('content')!,
  sendPlanBtn: () => document.getElementById('send-plan') as HTMLButtonElement,
  saveBtn: () => document.getElementById('save-draft') as HTMLButtonElement
};

function keyFor(category: string, id: string): string {
  return `${category}::${id}`;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts: { className?: string; text?: string; title?: string } = {}
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (opts.className) node.className = opts.className;
  if (opts.text !== undefined) node.textContent = opts.text;
  if (opts.title) node.title = opts.title;
  return node;
}

function applyThemeContext(ctx: any) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
}

function updateTagSummary() {
  const counts: Record<TriageAction, number> = { keep: 0, audit: 0, consolidate: 0, archive: 0 };
  for (const d of decisions.values()) {
    if (d.action in counts) counts[d.action]++;
  }
  els.tagSummary().textContent = `Tagged: ${decisions.size} (keep ${counts.keep} · audit ${counts.audit} · consolidate ${counts.consolidate} · archive ${counts.archive})`;
}

async function persistNotes() {
  try {
    els.status().textContent = 'Saving notes to scratch/…';
    const res = await callTool({
      name: 'app_save_stack_notes',
      arguments: { decisions: [...decisions.values()], filename: 'stack-triage.md' }
    });
    const text = (res as any)?.content?.[0]?.text ?? '{}';
    const data = JSON.parse(text);
    els.status().textContent = `Saved ${data.saved ?? decisions.size} items -> ${data.file ?? 'scratch/stack-triage.md'}`;
  } catch (err: any) {
    els.status().textContent = `Save error: ${err?.message ?? String(err)}`;
  }
}

async function runDiagnosticTool(target: 'harness' | 'workspace-fast' | 'doctor') {
  if (diagRunning) return;
  diagRunning = true;
  diagResultText = `Running ${target}…`;
  render();
  try {
    const res = await callTool({ name: 'stack_run_diagnostic', arguments: { target } });
    const sc = (res as any)?.structuredContent;
    diagResultText = sc ? `[${sc.ok ? 'PASS' : 'FAIL'} exit ${sc.exitCode} · ${sc.durationMs}ms] ${sc.summary}\n${sc.output || ''}` : 'Completed.';
  } catch (err: any) {
    diagResultText = `Diagnostic error: ${err?.message ?? String(err)}`;
  } finally {
    diagRunning = false;
    render();
  }
}

async function generateFix(gapCode: string) {
  try {
    els.status().textContent = `Generating fix plan for ${gapCode}…`;
    const res = await callTool({ name: 'app_generate_fix_plan', arguments: { gapCode } });
    const sc = (res as any)?.structuredContent;
    if (sc?.previewFile) {
      els.status().textContent = `Generated ${sc.previewFile} (${sc.steps?.length || 0} steps)`;
      if (sc.previewUri) void openWorkspaceFile(sc.previewUri);
    }
  } catch (err: any) {
    els.status().textContent = `Fix plan error: ${err?.message ?? String(err)}`;
  }
}

function toggleDecision(category: string, id: string, action: TriageAction) {
  const k = keyFor(category, id);
  const prev = decisions.get(k);
  if (prev?.action === action) decisions.delete(k);
  else decisions.set(k, { category, id, action, note: prev?.note });
  render();
  void persistNotes();
}

function saveNote(category: string, id: string, text: string) {
  const k = keyFor(category, id);
  const clean = text.trim();
  const prev = decisions.get(k);
  if (prev) decisions.set(k, { ...prev, note: clean });
  else if (clean) decisions.set(k, { category, id, action: 'audit', note: clean });
  activeNoteKey = null;
  render();
  void persistNotes();
}

async function openWorkspaceFile(fileUri?: string) {
  if (!fileUri) return;
  try {
    await app.request(
      { method: 'com.google.antigravity/toggle-aux-pane', params: { tabType: 'fileView', uri: fileUri } },
      { parse: (v: unknown) => v } as any
    );
  } catch {
    els.status().textContent = `File URI: ${fileUri}`;
  }
}

function renderTabs() {
  const nav = els.tabs();
  nav.replaceChildren();
  for (const t of TABS) {
    const btn = el('button', { className: `tab-btn${activeTab === t.id ? ' active' : ''}`, text: t.label });
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(activeTab === t.id));
    btn.onclick = () => {
      activeTab = t.id;
      activeSub = SUB_FILTERS[t.id][0].value;
      selectedIndex = -1;
      render();
    };
    nav.appendChild(btn);
  }

  const subWrap = els.subPills();
  subWrap.replaceChildren();
  for (const s of SUB_FILTERS[activeTab]) {
    const pill = el('button', { className: `sub-pill${activeSub === s.value ? ' active' : ''}`, text: s.label });
    pill.type = 'button';
    pill.onclick = () => {
      activeSub = s.value;
      selectedIndex = -1;
      render();
    };
    subWrap.appendChild(pill);
  }
}

function buildItemCard(opts: {
  category: string;
  id: string;
  title: string;
  desc?: string;
  pills?: { text: string; tone?: 'ok' | 'warn' | 'danger' | 'info' }[];
  meta?: string[];
  fileUri?: string | null;
  details?: string[];
  fixGapCode?: string;
  index: number;
}): HTMLElement {
  const k = keyFor(opts.category, opts.id);
  const dec = decisions.get(k);
  const card = el('article', { className: `card${opts.index === selectedIndex ? ' selected' : ''}` });
  const top = el('div', { className: 'card-top' });
  const left = el('div');

  const titleRow = el('div', { className: 'card-title-row' });
  const nameBtn = el('button', { className: 'item-name', text: opts.title });
  nameBtn.type = 'button';
  nameBtn.onclick = () => {
    expandedKey = expandedKey === k ? null : k;
    render();
  };
  titleRow.appendChild(nameBtn);

  for (const p of opts.pills || []) {
    titleRow.appendChild(el('span', { className: `pill${p.tone ? ' ' + p.tone : ''}`, text: p.text }));
  }
  left.appendChild(titleRow);

  if (opts.desc) left.appendChild(el('div', { className: 'item-desc', text: opts.desc }));
  if (dec?.note) left.appendChild(el('div', { className: 'item-note', text: `Note: ${dec.note}` }));

  if (opts.meta && opts.meta.length > 0) {
    const metaRow = el('div', { className: 'item-meta' });
    for (const m of opts.meta) metaRow.appendChild(el('span', { text: m }));
    left.appendChild(metaRow);
  }

  const actions = el('div', { className: 'actions' });
  if (opts.fixGapCode) {
    const fixBtn = el('button', { className: 'btn open-btn', text: 'Generate Fix' });
    fixBtn.type = 'button';
    fixBtn.onclick = () => { void generateFix(opts.fixGapCode!); };
    actions.appendChild(fixBtn);
  }
  if (opts.fileUri) {
    const openBtn = el('button', { className: 'btn open-btn', text: 'Open' });
    openBtn.type = 'button';
    openBtn.onclick = () => { void openWorkspaceFile(opts.fileUri!); };
    actions.appendChild(openBtn);
  }
  for (const act of ACTIONS) {
    const b = el('button', { className: `btn ${act}${dec?.action === act ? ' active' : ''}`, text: act });
    b.type = 'button';
    b.onclick = () => toggleDecision(opts.category, opts.id, act);
    actions.appendChild(b);
  }
  const noteBtn = el('button', { className: 'btn', text: 'Note' });
  noteBtn.type = 'button';
  noteBtn.onclick = () => {
    activeNoteKey = activeNoteKey === k ? null : k;
    render();
  };
  actions.appendChild(noteBtn);

  top.append(left, actions);
  card.appendChild(top);

  if (expandedKey === k && opts.details && opts.details.length > 0) {
    const panel = el('div', { className: 'inline-panel' });
    for (const d of opts.details) panel.appendChild(el('span', { className: 'pill', text: d }));
    card.appendChild(panel);
  }

  if (activeNoteKey === k) {
    const panel = el('div', { className: 'inline-panel' });
    const inp = el('input') as HTMLInputElement;
    inp.type = 'text';
    inp.placeholder = 'Add note…';
    inp.value = dec?.note ?? '';
    const saveB = el('button', { className: 'save-btn', text: 'Save' });
    saveB.type = 'button';
    saveB.onclick = () => saveNote(opts.category, opts.id, inp.value);
    inp.onkeydown = (e) => { if (e.key === 'Enter') saveNote(opts.category, opts.id, inp.value); };
    panel.append(inp, saveB);
    card.appendChild(panel);
  }
  return card;
}

function simulateLocally(query: string) {
  const arch = payload?.architecture;
  const q = query.trim().toLowerCase();
  if (!q || !arch) return null;
  const tokens = q.split(/[^a-z0-9_-]+/).filter((t) => t.length >= 2);
  let bestIntent: any = null;
  let bestScore = 0;
  for (const i of arch.autoIntents || []) {
    const words = String(i.pattern).toLowerCase().split(/[^a-z0-9_-]+/);
    const hits = tokens.filter((t) => words.some((w) => w.includes(t) || t.includes(w))).length;
    if (hits > bestScore) { bestScore = hits; bestIntent = i; }
  }
  let bestRoute: any = null;
  let routeScore = 0;
  for (const r of arch.routes || []) {
    const hay = `${r.domain} ${r.owner} ${r.winsWhen}`.toLowerCase();
    const hits = tokens.filter((t) => hay.includes(t)).length;
    if (hits > routeScore) { routeScore = hits; bestRoute = r; }
  }
  if (bestScore > 0) {
    return { source: 'auto-skill-routing', owners: bestIntent.owners, fallback: bestRoute?.fallback, action: bestIntent.action };
  }
  if (routeScore > 0) {
    return { source: 'framework-routing', owners: [bestRoute.owner], fallback: bestRoute.fallback, action: bestRoute.winsWhen };
  }
  return { source: 'default-triage', owners: ['master-brain-routing'], fallback: 'superpowers', action: 'Classify DIRECT / SPECIALIST / BLOCKED' };
}

function renderOverview(main: HTMLElement) {
  if (activeSub !== 'gaps') {
    const grid = el('div', { className: 'kpi-grid' });
    const kpis: { label: string; val: string; sub: string; tab: TabId }[] = [
      { label: 'Skills', val: String(payload.skills.counts.totalActive), sub: `${payload.skills.counts.global} global · ${payload.skills.counts.plugin} plugin · ${payload.skills.counts.builtin} built-in`, tab: 'skills' },
      { label: 'MCP Servers', val: String(payload.mcps.summary.schemaServers), sub: `${payload.mcps.summary.schemaTools} tools · ${payload.mcps.summary.missingInstructions} missing docs`, tab: 'mcps' },
      { label: 'Plugins', val: String(payload.plugins.counts.total), sub: `${payload.plugins.counts.enabled} enabled · ${payload.plugins.counts.withUi} with SEP-1865 UI`, tab: 'plugins' },
      { label: 'Host CLIs', val: `${payload.clis.counts.installed}/${payload.clis.counts.probed}`, sub: `${payload.clis.counts.warnings} stub warnings`, tab: 'clis' },
      { label: 'Extensions & Tasks', val: String(payload.extensions.counts.total), sub: `${payload.extensions.counts.browserMv3} MV3 · ${payload.extensions.counts.sidecars} sidecars · ${payload.extensions.counts.scheduledTasks} tasks`, tab: 'extensions' },
      { label: 'Static Budget', val: `${payload.tokenBudget?.totalTokens ?? 0}`, sub: `of ${payload.tokenBudget?.ceiling ?? 10240} ceiling`, tab: 'governance' }
    ];
    for (const k of kpis) {
      const box = el('button', { className: 'kpi-box' });
      box.type = 'button';
      box.onclick = () => {
        activeTab = k.tab;
        activeSub = SUB_FILTERS[k.tab][0].value;
        render();
      };
      box.append(
        el('div', { className: 'kpi-label', text: k.label }),
        el('div', { className: 'kpi-val', text: k.val }),
        el('div', { className: 'kpi-sub', text: k.sub })
      );
      grid.appendChild(box);
    }
    main.appendChild(grid);

    // Forge Trilogy cards + Diagnostic Runner
    if (Array.isArray(payload.forgeTrilogy)) {
      const tri = el('div', { className: 'trilogy-grid' });
      for (const f of payload.forgeTrilogy) {
        const card = el('div', { className: 'card' });
        const row = el('div', { className: 'card-title-row' });
        row.append(
          el('strong', { text: f.name }),
          el('span', { className: `pill ${f.enabled ? 'ok' : 'warn'}`, text: f.installed ? (f.enabled ? `v${f.version || '?'} ON` : 'OFF') : 'MISSING' })
        );
        card.appendChild(row);
        card.appendChild(el('div', { className: 'item-meta', text: f.hasSidecar ? `Sidecar: ${f.sidecarSchedule}` : 'No sidecar cron' }));
        tri.appendChild(card);
      }
      main.appendChild(tri);
    }

    const diagBox = el('div', { className: 'sim-box' });
    const diagRow = el('div', { className: 'sim-row' });
    diagRow.appendChild(el('strong', { text: 'Live Allowlisted Diagnostics:' }));
    for (const [id, label] of [['harness', 'Run Harness'], ['workspace-fast', 'Run Fast Tests'], ['doctor', 'Run Doctor']] as const) {
      const b = el('button', { className: 'mode-btn', text: label });
      b.type = 'button';
      b.disabled = diagRunning;
      b.onclick = () => { void runDiagnosticTool(id); };
      diagRow.appendChild(b);
    }
    diagBox.appendChild(diagRow);
    if (diagResultText) diagBox.appendChild(el('pre', { className: 'diag-out', text: diagResultText }));
    main.appendChild(diagBox);
  }

  const gaps = payload.health?.gaps || [];
  if (gaps.length === 0) {
    main.appendChild(el('div', { className: 'card', text: 'Zero ecosystem drift or gaps detected.' }));
    return;
  }
  gaps.forEach((g: any, idx: number) => {
    renderedKeys.push({ category: 'gaps', id: g.code });
    main.appendChild(
      buildItemCard({
        category: 'gaps',
        id: g.code,
        title: g.title,
        desc: `Bucket: ${g.bucket}`,
        pills: [{ text: g.severity.toUpperCase(), tone: g.severity === 'high' ? 'danger' : g.severity === 'medium' ? 'warn' : 'info' }],
        details: g.targets || [],
        fixGapCode: g.code,
        index: idx
      })
    );
  });
}

function renderDependencyGraph(main: HTMLElement) {
  const graph = payload.dependencyGraph || { nodes: [], edges: [] };
  const roots = graph.nodes.filter((n: any) => n.layer === 'plugin' || n.layer === 'harness');
  if (!roots.some((n: any) => n.id === selectedGraphFocus) && roots.length > 0) {
    selectedGraphFocus = roots[0].id;
  }

  const box = el('div', { className: 'sim-box' });
  const row = el('div', { className: 'sim-row' });
  row.appendChild(el('strong', { text: 'Blast Radius Focus:' }));
  const sel = el('select') as HTMLSelectElement;
  for (const r of roots) {
    const opt = el('option', { text: `${r.layer}: ${r.label}` }) as HTMLOptionElement;
    opt.value = r.id;
    if (r.id === selectedGraphFocus) opt.selected = true;
    sel.appendChild(opt);
  }
  sel.onchange = () => { selectedGraphFocus = sel.value; render(); };
  row.appendChild(sel);
  box.appendChild(row);

  const relEdges = graph.edges.filter((e: any) => e.from === selectedGraphFocus || e.to === selectedGraphFocus);
  const keepIds = new Set([selectedGraphFocus, ...relEdges.flatMap((e: any) => [e.from, e.to])]);
  const targets = graph.nodes.filter((n: any) => n.id !== selectedGraphFocus && keepIds.has(n.id)).slice(0, 14);

  const svgHeight = Math.max(260, 40 + targets.length * 26);
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'dep-svg');
  svg.setAttribute('viewBox', `0 0 640 ${svgHeight}`);

  const centerNode = graph.nodes.find((n: any) => n.id === selectedGraphFocus);
  const cy = Math.round(svgHeight / 2);

  targets.forEach((t: any, i: number) => {
    const ty = 26 + i * 24;
    const edge = relEdges.find((e: any) => e.to === t.id || e.from === t.id);
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', '185');
    line.setAttribute('y1', String(cy));
    line.setAttribute('x2', '390');
    line.setAttribute('y2', String(ty));
    line.setAttribute('stroke', '#38bdf8');
    line.setAttribute('stroke-opacity', '0.5');
    svg.appendChild(line);

    const lbl = document.createElementNS(SVG_NS, 'text');
    lbl.setAttribute('x', '285');
    lbl.setAttribute('y', String(Math.round((cy + ty) / 2) - 3));
    lbl.setAttribute('fill', '#9aa4b2');
    lbl.setAttribute('font-size', '9');
    lbl.textContent = edge?.kind || 'links';
    svg.appendChild(lbl);

    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', '390');
    rect.setAttribute('y', String(ty - 10));
    rect.setAttribute('width', '230');
    rect.setAttribute('height', '20');
    rect.setAttribute('rx', '5');
    rect.setAttribute('fill', '#1a212d');
    rect.setAttribute('stroke', '#2e3848');
    svg.appendChild(rect);

    const txt = document.createElementNS(SVG_NS, 'text');
    txt.setAttribute('x', '398');
    txt.setAttribute('y', String(ty + 4));
    txt.setAttribute('fill', '#e6edf3');
    txt.setAttribute('font-size', '11');
    txt.textContent = `[${t.layer}] ${t.label}`.slice(0, 32);
    svg.appendChild(txt);
  });

  const cRect = document.createElementNS(SVG_NS, 'rect');
  cRect.setAttribute('x', '16');
  cRect.setAttribute('y', String(cy - 18));
  cRect.setAttribute('width', '170');
  cRect.setAttribute('height', '36');
  cRect.setAttribute('rx', '8');
  cRect.setAttribute('fill', '#38bdf8');
  svg.appendChild(cRect);

  const cTxt = document.createElementNS(SVG_NS, 'text');
  cTxt.setAttribute('x', '24');
  cTxt.setAttribute('y', String(cy + 4));
  cTxt.setAttribute('fill', '#0c1219');
  cTxt.setAttribute('font-weight', '700');
  cTxt.setAttribute('font-size', '12');
  cTxt.textContent = (centerNode?.label || selectedGraphFocus).slice(0, 22);
  svg.appendChild(cTxt);

  box.appendChild(svg);
  box.appendChild(el('div', { className: 'item-meta', text: `Total graph: ${graph.nodes.length} nodes · ${graph.edges.length} edges · Showing ${targets.length} connected nodes` }));
  main.appendChild(box);
}

function renderHierarchy(main: HTMLElement) {
  if (activeSub === 'graph') {
    renderDependencyGraph(main);
    return;
  }
  const sim = el('div', { className: 'sim-box' });
  sim.appendChild(el('strong', { text: 'Intent Router Simulator (rules/auto-skill-routing + framework-routing)' }));
  const row = el('div', { className: 'sim-row' });
  const inp = el('input') as HTMLInputElement;
  inp.type = 'text';
  inp.placeholder = 'Test prompt intent (e.g. "build website hero", "security audit", "deploy worker")…';
  inp.value = simQuery;
  inp.oninput = () => { simQuery = inp.value; render(); };
  row.appendChild(inp);
  sim.appendChild(row);
  if (simQuery.trim()) {
    const out = simulateLocally(simQuery);
    if (out) {
      sim.appendChild(
        el('div', {
          className: 'item-desc',
          text: `Match (${out.source}): Owners [${out.owners.join(', ')}]${out.fallback ? ` -> Fallback [${out.fallback}]` : ''} — ${out.action}`
        })
      );
    }
  }
  main.appendChild(sim);

  const q = els.search().value.trim().toLowerCase();
  if (activeSub === 'routes') {
    (payload.architecture.routes || [])
      .filter((r: any) => !q || `${r.domain} ${r.owner} ${r.winsWhen}`.toLowerCase().includes(q))
      .forEach((r: any, idx: number) => {
        renderedKeys.push({ category: 'route', id: r.domain });
        main.appendChild(
          buildItemCard({
            category: 'route',
            id: r.domain,
            title: r.domain,
            desc: r.winsWhen,
            pills: [{ text: `Owner: ${r.owner}`, tone: 'ok' }, { text: `Fallback: ${r.fallback}`, tone: 'info' }],
            index: idx
          })
        );
      });
    return;
  }

  for (const lvl of payload.architecture.hierarchyLevels || []) {
    const card = el('article', { className: 'card' });
    const rowTop = el('div', { className: 'card-title-row' });
    rowTop.append(
      el('span', { className: 'pill info', text: `Level ${lvl.level}` }),
      el('strong', { text: lvl.title }),
      el('span', { className: 'pill', text: lvl.latency })
    );
    card.appendChild(rowTop);
    card.appendChild(el('div', { className: 'item-desc', text: (lvl.members || []).join(' · ') }));
    main.appendChild(card);
  }
}

function renderGovernance(main: HTMLElement) {
  if (activeSub === 'memory') {
    const mems = payload.architecture.memoryAndGraphs || [];
    if (mems.length === 0) {
      main.appendChild(el('div', { className: 'card', text: 'No memory databases or graphify stores found.' }));
      return;
    }
    mems.forEach((m: any, idx: number) => {
      renderedKeys.push({ category: 'memory', id: m.name });
      const details = [];
      if (m.tables?.length) details.push(...m.tables.map((t: string) => `table:${t}`));
      if (m.nodes != null) details.push(`nodes:${m.nodes}`, `edges:${m.edges}`);
      main.appendChild(
        buildItemCard({
          category: 'memory',
          id: m.name,
          title: m.name,
          desc: m.path,
          pills: [{ text: m.kind, tone: 'info' }, ...(m.bytes ? [{ text: `${(m.bytes / 1024).toFixed(1)} KiB`, tone: 'ok' as const }] : [])],
          fileUri: m.fileUri,
          details,
          index: idx
        })
      );
    });
    return;
  }

  const gov = payload.architecture.governance;
  const card = el('article', { className: 'card' });
  card.append(
    el('strong', { text: `Profile: ${String(gov.profile).toUpperCase()} · Constitution SHA: ${gov.constitutionSha || 'N/A'}` }),
    el('div', { className: 'item-desc', text: `AGENTS.md / GEMINI.md Parity: ${gov.constitutionShaMatch ? 'MATCHED' : 'DRIFT'} · ADRs: ${gov.adrsCount} · Schemas: ${(gov.schemas || []).join(', ')}` })
  );
  main.appendChild(card);

  // Combined 10,240 Static Context Token Simulator
  const simCard = el('article', { className: 'card' });
  const baseB = payload.tokenBudget || { ceiling: 10240, breakdown: { rulesTokens: 0, constitutionTokens: 0, skillsMetaTokens: 0, mcpSchemaTokens: 0 } };
  const enabledPlugins = (payload.plugins.items || []).filter((p: any) => p.enabled);
  let savedSkills = 0;
  let savedMcps = 0;
  for (const p of enabledPlugins) {
    if (simDisabledPlugins.has(p.dir)) {
      savedSkills += (p.skills?.length || 0) * 28;
      savedMcps += (p.mcpServers?.length || 0) * 60;
    }
  }
  const simTotal = Math.max(0, (baseB.totalTokens || 0) - savedSkills - savedMcps);
  simCard.appendChild(
    el('strong', { text: `Static Context Ceiling Simulator: ${simTotal} / ${baseB.ceiling} tokens (saved ${savedSkills + savedMcps}t)` })
  );
  const simTrack = el('div', { className: 'bar-track' });
  const simFill = el('div', { className: 'bar-fill' });
  simFill.style.width = `${Math.min(100, Math.round((simTotal / baseB.ceiling) * 100))}%`;
  simTrack.appendChild(simFill);
  simCard.appendChild(simTrack);
  simCard.appendChild(
    el('div', {
      className: 'item-meta',
      text: `Rules: ${baseB.breakdown.rulesTokens}t · Constitution: ${baseB.breakdown.constitutionTokens}t · Skills Meta: ${baseB.breakdown.skillsMetaTokens - savedSkills}t · MCP Schemas: ${Math.max(0, baseB.breakdown.mcpSchemaTokens - savedMcps)}t`
    })
  );

  const chkRow = el('div', { className: 'sim-row' });
  for (const p of enabledPlugins.filter((x: any) => x.skills?.length > 0 || x.mcpServers?.length > 0)) {
    const lbl = el('label', { className: 'chk-wrap' });
    const cb = el('input') as HTMLInputElement;
    cb.type = 'checkbox';
    cb.checked = !simDisabledPlugins.has(p.dir);
    cb.onchange = () => {
      if (cb.checked) simDisabledPlugins.delete(p.dir);
      else simDisabledPlugins.add(p.dir);
      render();
    };
    lbl.append(cb, document.createTextNode(p.dir));
    chkRow.appendChild(lbl);
  }
  simCard.appendChild(chkRow);
  main.appendChild(simCard);

  // Rules token meter breakdown
  const meterCard = el('article', { className: 'card' });
  meterCard.appendChild(el('strong', { text: `Always-On Rules Breakdown (${payload.architecture.rulesBudget.alwaysOnTokens} / ${payload.architecture.rulesBudget.ceiling})` }));
  for (const r of (payload.architecture.rules || []).filter((x: any) => x.mode === 'always_on')) {
    const row = el('div');
    row.appendChild(el('div', { className: 'item-meta', text: `${r.file} — ~${r.estTokens} tokens` }));
    const track = el('div', { className: 'bar-track' });
    const fill = el('div', { className: 'bar-fill' });
    fill.style.width = `${Math.min(100, Math.round((r.estTokens / 1500) * 100))}%`;
    track.appendChild(fill);
    row.appendChild(track);
    meterCard.appendChild(row);
  }
  main.appendChild(meterCard);
}

/** Rebuilding the page drops keyboard focus; put it back on the control at the same position. */
function keepFocus(paint: () => void) {
  const controls = () => [...document.querySelectorAll<HTMLElement>('button, input, select, a[href]')];
  const at = controls().indexOf(document.activeElement as HTMLElement);
  paint();
  if (at >= 0) controls()[at]?.focus();
}

function render() {
  keepFocus(paint);
}

function paint() {
  if (!payload) return;
  renderTabs();
  const main = els.content();
  main.replaceChildren();
  renderedKeys = [];

  const q = els.search().value.trim().toLowerCase();
  const h = payload.health;
  els.healthPill().textContent = h.score == null ? 'Health: not available' : `Health: ${h.score}/100 (${h.grade})`;
  els.rulesPill().textContent = `Rules: ${payload.architecture.rulesBudget.alwaysOnTokens}/${payload.architecture.rulesBudget.ceiling}t`;
  els.rulesPill().className = `summary-pill ${payload.architecture.rulesBudget.alwaysOnTokens <= 4000 ? 'ok' : 'warn'}`;
  const d = payload.delta;
  els.trendPill().textContent = d?.hasBaseline
    ? `Delta: score ${d.scoreDelta == null ? 'n/a' : `${d.scoreDelta >= 0 ? '+' : ''}${d.scoreDelta}`} · rules ${d.tokenDelta >= 0 ? '+' : ''}${d.tokenDelta}t`
    : 'Delta: baseline saved';

  if (activeTab === 'overview') {
    renderOverview(main);
  } else if (activeTab === 'skills') {
    if (activeSub === 'archived') {
      (payload.skills.archived || []).forEach((name: string, idx: number) => {
        renderedKeys.push({ category: 'archived-skill', id: name });
        main.appendChild(buildItemCard({ category: 'archived-skill', id: name, title: name, desc: 'Archived in skills/_archive/', pills: [{ text: 'ARCHIVED', tone: 'warn' }], index: idx }));
      });
    } else if (activeSub === 'catalog') {
      let entries = payload.skills.catalogEntries || [];
      if (q) entries = entries.filter((c: any) => c.name.toLowerCase().includes(q));
      entries.forEach((c: any, idx: number) => {
        renderedKeys.push({ category: 'catalog', id: c.id });
        main.appendChild(buildItemCard({ category: 'catalog', id: c.id, title: c.name, desc: c.description, pills: [{ text: 'catalog', tone: 'info' }], fileUri: c.fileUri, index: idx }));
      });
    } else {
      let items = payload.skills.items || [];
      if (activeSub !== 'all') items = items.filter((s: any) => s.source === activeSub);
      if (q) items = items.filter((s: any) => `${s.name} ${s.description} ${s.ownerPlugin || ''}`.toLowerCase().includes(q));
      items.slice(0, 150).forEach((s: any, idx: number) => {
        renderedKeys.push({ category: 'skills', id: s.id });
        main.appendChild(
          buildItemCard({
            category: 'skills',
            id: s.id,
            title: s.name,
            desc: s.description,
            pills: [
              { text: s.source, tone: 'info' },
              ...(s.ownerPlugin ? [{ text: `plugin:${s.ownerPlugin}` }] : []),
              ...(s.loadTier ? [{ text: `Tier ${s.loadTier}` }] : []),
              { text: s.routingRole, tone: s.routingRole === 'OWNER' ? 'ok' : undefined },
              ...(s.isStale ? [{ text: 'Stale >90d', tone: 'warn' as const }] : [])
            ],
            meta: [`v${s.version || '?'}`, `~${s.estTokens}t`, s.lastVerified ? `verified ${s.lastVerified}` : 'unverified'],
            fileUri: s.fileUri,
            details: s.triggers?.length ? s.triggers.map((t: string) => `trigger: ${t}`) : [],
            index: idx
          })
        );
      });
    }
  } else if (activeTab === 'mcps') {
    let items = payload.mcps.items || [];
    if (activeSub === 'missing-docs') items = items.filter((m: any) => m.schemaDir && !m.instructionsPresent);
    else if (activeSub === 'issues') items = items.filter((m: any) => m.health !== 'HEALTHY');
    else if (activeSub !== 'all') items = items.filter((m: any) => m.scope === activeSub);
    if (q) items = items.filter((m: any) => `${m.name} ${(m.tools || []).join(' ')}`.toLowerCase().includes(q));
    items.forEach((m: any, idx: number) => {
      renderedKeys.push({ category: 'mcps', id: m.name });
      main.appendChild(
        buildItemCard({
          category: 'mcps',
          id: m.name,
          title: m.name,
          desc: `${m.transport} · ${m.command || m.url || 'cached schema'} ${(m.args || []).join(' ')}`.slice(0, 140),
          pills: [
            { text: m.health, tone: m.health === 'HEALTHY' ? 'ok' : m.health === 'BLOCKED' ? 'danger' : 'warn' },
            { text: `${m.toolCount} tools`, tone: 'info' },
            { text: m.instructionsPresent ? 'instructions.md' : 'no instructions.md', tone: m.instructionsPresent ? 'ok' : 'warn' }
          ],
          meta: m.envKeys?.length ? [`envKeys: [${m.envKeys.join(', ')}]`] : [],
          details: m.tools || [],
          index: idx
        })
      );
    });
  } else if (activeTab === 'plugins') {
    let items = payload.plugins.items || [];
    if (activeSub === 'enabled') items = items.filter((p: any) => p.enabled);
    else if (activeSub === 'disabled') items = items.filter((p: any) => !p.enabled);
    else if (activeSub === 'ui') items = items.filter((p: any) => p.hasUiWorkbench);
    if (q) items = items.filter((p: any) => `${p.name} ${p.description}`.toLowerCase().includes(q));
    items.forEach((p: any, idx: number) => {
      renderedKeys.push({ category: 'plugins', id: p.dir });
      main.appendChild(
        buildItemCard({
          category: 'plugins',
          id: p.dir,
          title: `${p.displayName || p.name} (${p.dir})`,
          desc: p.description,
          pills: [
            { text: p.enabled ? 'ENABLED' : 'DISABLED', tone: p.enabled ? 'ok' : 'warn' },
            ...(p.hasUiWorkbench ? [{ text: 'SEP-1865 UI', tone: 'info' as const }] : []),
            ...(p.hasHooks ? [{ text: 'Hooks' }] : [])
          ],
          meta: [`v${p.version || '?'}`, `${p.skills.length} skills`, `${p.mcpServers.length} MCPs`, `${p.agents.length} agents`, p.customizationLink],
          details: [...p.skills.map((s: string) => `skill:${s}`), ...p.mcpServers.map((m: string) => `mcp:${m}`)],
          index: idx
        })
      );
    });
  } else if (activeTab === 'clis') {
    if (activeSub === 'scripts') {
      const scripts = payload.clis.scripts || [];
      const githooks = payload.clis.githooks || [];
      [...scripts.map((s: string) => ({ name: s, kind: 'config script' })), ...githooks.map((h: string) => ({ name: h, kind: 'git hook' }))]
        .forEach((s, idx) => {
          renderedKeys.push({ category: 'scripts', id: s.name });
          main.appendChild(buildItemCard({ category: 'scripts', id: s.name, title: s.name, pills: [{ text: s.kind, tone: 'info' }], index: idx }));
        });
    } else {
      let items = payload.clis.items || [];
      if (activeSub === 'installed') items = items.filter((c: any) => c.installed);
      else if (activeSub === 'missing') items = items.filter((c: any) => !c.installed);
      else if (activeSub === 'warnings') items = items.filter((c: any) => Boolean(c.warning));
      if (q) items = items.filter((c: any) => `${c.name} ${c.path || ''} ${c.category || ''}`.toLowerCase().includes(q));
      items.forEach((c: any, idx: number) => {
        renderedKeys.push({ category: 'clis', id: c.name });
        main.appendChild(
          buildItemCard({
            category: 'clis',
            id: c.name,
            title: c.name,
            desc: c.warning || c.path || 'Not found on PATH',
            pills: [
              { text: c.installed ? 'INSTALLED' : 'MISSING', tone: c.warning ? 'warn' : c.installed ? 'ok' : 'danger' },
              ...(c.category ? [{ text: c.category }] : [])
            ],
            meta: c.version ? [c.version] : [],
            index: idx
          })
        );
      });
    }
  } else if (activeTab === 'extensions') {
    let items = payload.extensions.items || [];
    if (activeSub !== 'all') items = items.filter((e: any) => e.kind === activeSub);
    if (q) items = items.filter((e: any) => JSON.stringify(e).toLowerCase().includes(q));
    items.forEach((e: any, idx: number) => {
      renderedKeys.push({ category: 'extensions', id: e.id });
      main.appendChild(
        buildItemCard({
          category: 'extensions',
          id: e.id,
          title: e.name,
          desc: e.description || e.schedule || e.uri || '',
          pills: [{ text: e.kind, tone: 'info' }, { text: e.status || 'ACTIVE', tone: 'ok' }, ...(e.browser ? [{ text: e.browser }] : [])],
          meta: [e.version ? `v${e.version}` : '', e.schedule || ''].filter(Boolean),
          fileUri: e.fileUri,
          details: e.permissions || [],
          index: idx
        })
      );
    });
  } else if (activeTab === 'hierarchy') {
    renderHierarchy(main);
  } else if (activeTab === 'frameworks') {
    const arch = payload.architecture;
    const groups: { key: string; items: any[]; cat: string }[] = [
      { key: 'frameworks', items: arch.frameworks || [], cat: 'frameworks' },
      { key: 'harnesses', items: arch.harnesses || [], cat: 'harnesses' },
      { key: 'rules', items: arch.rules || [], cat: 'rules' },
      { key: 'hooks', items: arch.hooks || [], cat: 'hooks' },
      { key: 'agents', items: arch.agents || [], cat: 'agents' }
    ];
    let idx = 0;
    for (const g of groups) {
      if (activeSub !== 'all' && activeSub !== g.key) continue;
      for (const item of g.items) {
        const title = item.name || item.file || `${item.group} (${item.event})`;
        if (q && !JSON.stringify(item).toLowerCase().includes(q)) continue;
        renderedKeys.push({ category: g.cat, id: item.id || title });
        const pills: any[] = [{ text: g.key, tone: 'info' }];
        if (item.mode) pills.push({ text: item.mode, tone: item.mode === 'always_on' ? 'warn' : 'ok' });
        if (item.estTokens) pills.push({ text: `~${item.estTokens}t` });
        main.appendChild(
          buildItemCard({
            category: g.cat,
            id: item.id || title,
            title,
            desc: item.role || item.target || item.entrypoint || '',
            pills,
            fileUri: item.fileUri,
            index: idx++
          })
        );
      }
    }
  } else if (activeTab === 'governance') {
    renderGovernance(main);
  }

  els.count().textContent = `${renderedKeys.length || payload.skills.counts.totalActive} items`;
  updateTagSummary();
}

async function triggerRefresh() {
  if (syncing) return;
  syncing = true;
  els.refreshBtn().disabled = true;
  els.refreshBtn().textContent = 'Scanning…';
  try {
    const res = await callTool({ name: 'open_stack_workbench', arguments: { refresh: true, category: activeTab } });
    if ((res as any)?.structuredContent) {
      payload = (res as any).structuredContent;
      render();
      els.status().textContent = `Live scan refreshed (${new Date(payload.generatedAt).toLocaleTimeString()})`;
    }
  } catch (err: any) {
    els.status().textContent = `Refresh failed: ${err?.message ?? String(err)}`;
  } finally {
    syncing = false;
    els.refreshBtn().disabled = false;
    els.refreshBtn().textContent = 'Refresh';
  }
}

app.ontoolinput = () => { els.status().textContent = 'Scanning Antigravity ecosystem…'; };
app.ontoolresult = (result: any) => {
  const data = result?.structuredContent;
  if (!data) return;
  payload = data;
  if (data.activeCategory && TABS.some((t) => t.id === data.activeCategory)) activeTab = data.activeCategory;
  if (data.initialQuery) els.search().value = data.initialQuery;
  decisions.clear();
  for (const d of data.savedDecisions || []) decisions.set(keyFor(d.category, d.id), d);
  els.status().textContent = `Loaded ${data.skills.counts.totalActive} skills · ${data.mcps.summary.schemaServers} MCPs · ${data.plugins.counts.total} plugins · ${data.clis.counts.installed}/${data.clis.counts.probed} CLIs`;
  render();
};
app.onhostcontextchanged = applyThemeContext;

els.search().oninput = () => { selectedIndex = -1; render(); };
els.refreshBtn().onclick = () => { void triggerRefresh(); };
els.saveBtn().onclick = () => { void persistNotes(); };
els.sendPlanBtn().onclick = async () => {
  if (!canMessage || !payload) return;
  const tagged = [...decisions.values()];
  const summary = tagged.length
    ? tagged.map((d) => `- [${d.action}] (${d.category}) ${d.id}${d.note ? `: ${d.note}` : ''}`).join('\n')
    : (payload.health?.gaps || []).map((g: any) => `- [${g.severity}] ${g.title} -> ${(g.targets || []).slice(0, 6).join(', ')}`).join('\n');
  await app.sendMessage({
    role: 'user',
    content: [{ type: 'text', text: `StackForge ecosystem review & action plan:\n${summary || 'All checks green.'}` }]
  });
};

document.addEventListener('keydown', (e) => {
  const tag = (document.activeElement as HTMLElement)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    if (e.key === 'Escape') (document.activeElement as HTMLElement).blur();
    return;
  }
  if (e.key === '/') { e.preventDefault(); els.search().focus(); return; }
  if (e.key === 'j' && renderedKeys.length) {
    selectedIndex = Math.min(renderedKeys.length - 1, selectedIndex + 1);
    render();
    return;
  }
  if (e.key === 'k' && renderedKeys.length) {
    selectedIndex = Math.max(0, selectedIndex - 1);
    render();
    return;
  }
  const item = renderedKeys[selectedIndex];
  if (!item) return;
  if (e.key === '1') toggleDecision(item.category, item.id, 'keep');
  else if (e.key === '2') toggleDecision(item.category, item.id, 'audit');
  else if (e.key === '3') toggleDecision(item.category, item.id, 'consolidate');
  else if (e.key === '4') toggleDecision(item.category, item.id, 'archive');
  else if (e.key === 'n') { e.preventDefault(); activeNoteKey = keyFor(item.category, item.id); render(); }
});

(async () => {
  await app.connect();
  const ctx = app.getHostContext();
  applyThemeContext(ctx);
  const caps: any = app.getHostCapabilities() || {};
  canMessage = Boolean(caps.message);
  if (!canMessage) els.sendPlanBtn().style.display = 'none';
})();
