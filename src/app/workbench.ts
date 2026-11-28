/**
 * src/app/workbench.ts
 * Official SEP-1865 UI client using @modelcontextprotocol/ext-apps.
 * Strict CSP safe (zero eval, zero innerHTML on untrusted repo text).
 */
import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

interface OwnedRepo {
  name: string;
  full_name: string;
  html_url?: string;
  description?: string;
  isPrivate?: boolean;
  isFork?: boolean;
  isArchived?: boolean;
  isTemplate?: boolean;
  language?: string | null;
  languageColor?: string | null;
  license?: string | null;
  licenseName?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  openIssues?: number;
  openPrs?: number;
  diskUsageKb?: number;
  ciStatus?: string | null;
  isStale?: boolean;
  pushed_at?: string;
  readinessScore?: number;
  missing?: string[];
  recentCommits?: string[];
  topics?: string[];
}

type RepoMode = 'audit' | 'triage';
type RepoAction = 'keep' | 'polish' | 'archive' | 'remove';

interface Decision {
  fullName: string;
  mode: RepoMode;
  action: RepoAction;
  note?: string;
}

const app = new App({ name: 'RepoForge', version: '0.2.0' }, {});
const DAILY_MS = 24 * 60 * 60 * 1000;
const SVG_NS = 'http://www.w3.org/2000/svg';
const ACTIONS: RepoAction[] = ['keep', 'polish', 'archive', 'remove'];

let allRepos: OwnedRepo[] = [];
let activeMode: RepoMode = 'audit';
let lastSyncedAt = 0;
let syncing = false;
let canOpenLinks = false;
let canMessage = false;
let selectedIndex = -1;
let renderedRepos: OwnedRepo[] = [];
const decisions = new Map<string, Decision>();

const els = {
  count: () => document.getElementById('count')!,
  splitPill: () => document.getElementById('split-pill')!,
  healthPill: () => document.getElementById('health-pill')!,
  status: () => document.getElementById('status')!,
  tagSummary: () => document.getElementById('tag-summary')!,
  search: () => document.getElementById('search') as HTMLInputElement,
  typeFilter: () => document.getElementById('type-filter') as HTMLSelectElement,
  langFilter: () => document.getElementById('lang-filter') as HTMLSelectElement,
  statusFilter: () => document.getElementById('status-filter') as HTMLSelectElement,
  sortSelect: () => document.getElementById('sort-select') as HTMLSelectElement,
  modeBtn: () => document.getElementById('mode-toggle') as HTMLButtonElement,
  refreshBtn: () => document.getElementById('refresh-btn') as HTMLButtonElement,
  repoList: () => document.getElementById('repo-list')!,
  sendSummaryBtn: () => document.getElementById('send-summary') as HTMLButtonElement,
  saveBtn: () => document.getElementById('save-draft') as HTMLButtonElement,
};

function setStatus(msg: string) {
  els.status().textContent = msg;
}

function updateTagSummary() {
  const counts: Record<RepoAction, number> = { keep: 0, polish: 0, archive: 0, remove: 0 };
  for (const d of decisions.values()) {
    if (d.action in counts) counts[d.action]++;
  }
  els.tagSummary().textContent = `Tagged: ${decisions.size} (keep ${counts.keep} · polish ${counts.polish} · archive ${counts.archive} · remove ${counts.remove})`;
}

function applyThemeContext(ctx: any) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
}

function populateSelect(select: HTMLSelectElement, allLabel: string, options: { value: string; label: string }[]) {
  const prev = select.value;
  select.replaceChildren();
  const base = document.createElement('option');
  base.value = '';
  base.textContent = allLabel;
  select.appendChild(base);
  for (const o of options) {
    const opt = document.createElement('option');
    opt.value = o.value;
    opt.textContent = o.label;
    select.appendChild(opt);
  }
  select.value = prev;
}

function formatUpdated(iso?: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffMin = Math.max(1, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 60) return `Updated ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Updated ${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `Updated ${diffDay}d ago`;
  return `Updated ${new Date(ts).toLocaleDateString()}`;
}

function buildSparkline(recentCommits: string[] = []): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'sparkline');
  svg.setAttribute('viewBox', '0 0 96 22');
  svg.setAttribute('aria-hidden', 'true');

  // 26 bi-weekly buckets covering 52 weeks
  const buckets = new Array(26).fill(0);
  const now = Date.now();
  for (const iso of recentCommits) {
    const ts = Date.parse(iso);
    if (Number.isNaN(ts)) continue;
    const daysAgo = Math.max(0, Math.floor((now - ts) / DAILY_MS));
    const idx = Math.max(0, Math.min(25, 25 - Math.floor(daysAgo / 14)));
    buckets[idx] += 1;
  }
  const maxVal = Math.max(1, ...buckets);
  const pts = buckets
    .map((v, i) => {
      const x = Math.round((i / 25) * 92 + 2);
      const y = Math.round(20 - (v / maxVal) * 16);
      return `${x},${y}`;
    })
    .join(' ');

  const poly = document.createElementNS(SVG_NS, 'polyline');
  poly.setAttribute('fill', 'none');
  poly.setAttribute('stroke', recentCommits.length ? '#3fb950' : '#30363d');
  poly.setAttribute('stroke-width', '1.6');
  poly.setAttribute('points', pts);
  svg.appendChild(poly);
  return svg;
}

async function persistDraft() {
  const payload = [...decisions.values()];
  try {
    setStatus('Saving repo triage draft to scratch/…');
    const res = await app.callServerTool({
      name: 'app_save_repo_triage',
      arguments: { decisions: payload, filename: 'repo-triage.md' }
    });
    const text = (res as any)?.content?.[0]?.text ?? '{}';
    const data = JSON.parse(text);
    setStatus(`Saved ${data.saved ?? payload.length} tags -> ${data.file ?? 'scratch/repo-triage.md'}`);
  } catch (err: any) {
    setStatus(`Save error: ${err?.message ?? String(err)}`);
  }
}

function toggleTag(fullName: string, act: RepoAction) {
  if (decisions.get(fullName)?.action === act) decisions.delete(fullName);
  else decisions.set(fullName, { fullName, mode: activeMode, action: act });
  render();
  void persistDraft();
}

function getFilteredSortedRepos(): OwnedRepo[] {
  const q = els.search().value.trim().toLowerCase();
  const type = els.typeFilter().value;
  const lang = els.langFilter().value;
  const status = els.statusFilter().value;
  const sort = els.sortSelect().value;

  const filtered = allRepos.filter((r) => {
    if (type === 'public' && r.isPrivate) return false;
    if (type === 'private' && !r.isPrivate) return false;
    if (type === 'sources' && r.isFork) return false;
    if (type === 'forks' && !r.isFork) return false;
    if (type === 'archived' && !r.isArchived) return false;
    if (type === 'templates' && !r.isTemplate) return false;
    if (lang && r.language !== lang) return false;

    const act = decisions.get(r.full_name)?.action;
    if (status === 'gaps' && (r.readinessScore ?? 10) >= 10) return false;
    if (status === 'stale' && !r.isStale) return false;
    if (status === 'untriaged' && act) return false;
    if (['keep', 'polish', 'archive', 'remove'].includes(status) && act !== status) return false;

    if (q) {
      const hay = `${r.name} ${r.full_name} ${r.description ?? ''} ${(r.topics ?? []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return filtered.sort((a, b) => {
    if (sort === 'name') return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    if (sort === 'stars') return (b.stargazers_count ?? 0) - (a.stargazers_count ?? 0);
    if (sort === 'readiness') return (b.readinessScore ?? 0) - (a.readinessScore ?? 0);
    return String(b.pushed_at ?? '').localeCompare(String(a.pushed_at ?? ''));
  });
}

function render() {
  const filtered = getFilteredSortedRepos();
  renderedRepos = filtered;
  if (selectedIndex >= renderedRepos.length) selectedIndex = renderedRepos.length - 1;

  const pubCount = allRepos.filter((r) => !r.isPrivate).length;
  const privCount = allRepos.filter((r) => r.isPrivate).length;
  const gapCount = allRepos.filter((r) => (r.readinessScore ?? 0) < 10).length;
  const avg = allRepos.length
    ? (allRepos.reduce((s, r) => s + (r.readinessScore ?? 0), 0) / allRepos.length).toFixed(1)
    : '0.0';

  els.splitPill().textContent = `${pubCount} Public · ${privCount} Private`;
  els.healthPill().textContent = `Avg ${avg}/10 · ${gapCount} Gaps`;
  els.count().textContent = `${filtered.length} / ${allRepos.length} repos`;
  updateTagSummary();

  const container = els.repoList();
  container.replaceChildren();

  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'loading';
    empty.textContent = 'No repositories match the active filter.';
    container.appendChild(empty);
    return;
  }

  filtered.forEach((repo, idx) => {
    const card = document.createElement('article');
    card.className = `repo-card${idx === selectedIndex ? ' selected' : ''}`;
    card.addEventListener('click', () => { selectedIndex = idx; });

    const info = document.createElement('div');
    info.className = 'repo-info';

    const titleRow = document.createElement('div');
    titleRow.className = 'repo-title-row';

    const titleBtn = document.createElement('button');
    titleBtn.type = 'button';
    titleBtn.className = 'repo-name';
    titleBtn.textContent = repo.name || repo.full_name;
    titleBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (canOpenLinks && repo.html_url?.startsWith('https://')) {
        void app.openLink({ url: repo.html_url });
      }
    });
    titleRow.appendChild(titleBtn);

    const visPill = document.createElement('span');
    visPill.className = `pill${repo.isPrivate ? ' private' : ''}`;
    visPill.textContent = repo.isPrivate ? 'Private' : 'Public';
    titleRow.appendChild(visPill);

    if (repo.isFork) {
      const p = document.createElement('span');
      p.className = 'pill';
      p.textContent = 'Fork';
      titleRow.appendChild(p);
    }
    if (repo.isArchived) {
      const p = document.createElement('span');
      p.className = 'pill archived';
      p.textContent = 'Archived';
      titleRow.appendChild(p);
    }
    if (repo.isTemplate) {
      const p = document.createElement('span');
      p.className = 'pill';
      p.textContent = 'Template';
      titleRow.appendChild(p);
    }
    if (repo.isStale) {
      const p = document.createElement('span');
      p.className = 'pill score-gap';
      p.textContent = 'Stale >90d';
      titleRow.appendChild(p);
    }
    if (repo.ciStatus) {
      const ci = document.createElement('span');
      const ok = repo.ciStatus === 'SUCCESS';
      ci.className = `pill ${ok ? 'ci-pass' : 'ci-fail'}`;
      ci.textContent = `CI: ${repo.ciStatus}`;
      titleRow.appendChild(ci);
    }

    const score = repo.readinessScore ?? 0;
    const scorePill = document.createElement('span');
    scorePill.className = `pill ${score >= 10 ? 'score-ok' : 'score-gap'}`;
    scorePill.textContent = `${score}/10`;
    titleRow.appendChild(scorePill);

    info.appendChild(titleRow);

    const desc = document.createElement('div');
    desc.className = 'repo-desc';
    desc.textContent = repo.description || 'No description';
    info.appendChild(desc);

    if (repo.missing?.length) {
      const gapsEl = document.createElement('div');
      gapsEl.className = 'repo-gaps';
      gapsEl.textContent = `Missing: ${repo.missing.join(', ')}`;
      info.appendChild(gapsEl);
    }

    const meta = document.createElement('div');
    meta.className = 'repo-meta';

    if (repo.language) {
      const langSpan = document.createElement('span');
      langSpan.className = 'lang-item';
      const dot = document.createElement('span');
      dot.className = 'lang-dot';
      if (repo.languageColor) dot.style.background = repo.languageColor;
      const lbl = document.createElement('span');
      lbl.textContent = repo.language;
      langSpan.appendChild(dot);
      langSpan.appendChild(lbl);
      meta.appendChild(langSpan);
    }

    if (repo.licenseName || repo.license) {
      const lic = document.createElement('span');
      lic.textContent = repo.licenseName || repo.license || '';
      meta.appendChild(lic);
    }

    const stars = document.createElement('span');
    stars.textContent = `★ ${(repo.stargazers_count ?? 0).toLocaleString()}`;
    meta.appendChild(stars);

    if ((repo.openPrs ?? 0) > 0 || (repo.openIssues ?? 0) > 0) {
      const pr = document.createElement('span');
      pr.textContent = `Issues ${repo.openIssues ?? 0} · PRs ${repo.openPrs ?? 0}`;
      meta.appendChild(pr);
    }

    const updated = formatUpdated(repo.pushed_at);
    if (updated) {
      const upd = document.createElement('span');
      upd.textContent = updated;
      meta.appendChild(upd);
    }

    info.appendChild(meta);

    const rightCol = document.createElement('div');
    rightCol.className = 'right-col';
    rightCol.appendChild(buildSparkline(repo.recentCommits));

    const actions = document.createElement('div');
    actions.className = 'actions';
    const current = decisions.get(repo.full_name)?.action;
    for (const act of ACTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn ${act}${current === act ? ' active' : ''}`;
      btn.textContent = act;
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        toggleTag(repo.full_name, act);
      });
      actions.appendChild(btn);
    }

    if (score < 10 && canMessage) {
      const fixBtn = document.createElement('button');
      fixBtn.type = 'button';
      fixBtn.className = 'btn fix-btn';
      fixBtn.textContent = 'Fix Gaps';
      fixBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const missingList = repo.missing?.join(', ') || 'readiness gaps';
        await app.sendMessage({
          role: 'user',
          content: [{ type: 'text', text: `Help fix ${repo.full_name} readiness gaps (${missingList}).` }]
        });
      });
      actions.appendChild(fixBtn);
    }

    rightCol.appendChild(actions);

    card.appendChild(info);
    card.appendChild(rightCol);
    container.appendChild(card);
  });
}

function hydrateData(sc: any) {
  if (!sc) return;
  if (sc.mode === 'audit' || sc.mode === 'triage') activeMode = sc.mode;
  els.modeBtn().textContent = activeMode === 'audit' ? 'Mode: Portfolio Audit' : 'Mode: Repo Triage';
  if (sc.type) els.typeFilter().value = sc.type;
  if (sc.sort) els.sortSelect().value = sc.sort;

  if (Array.isArray(sc.savedDecisions)) {
    decisions.clear();
    for (const d of sc.savedDecisions) {
      if (d?.fullName && ACTIONS.includes(d.action)) {
        decisions.set(d.fullName, d);
      }
    }
  }

  if (Array.isArray(sc.items)) {
    allRepos = sc.items;
    const langs = [...new Set(allRepos.map((r) => r.language).filter(Boolean) as string[])].sort();
    populateSelect(els.langFilter(), 'All Languages', langs.map((l) => ({ value: l, label: l })));
  }
  render();
}

function markSynced(label: string) {
  lastSyncedAt = Date.now();
  const hhmm = new Date(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  setStatus(`${label} (auto-daily on · ${hhmm})`);
}

async function syncActiveView({ refresh = false } = {}) {
  if (syncing) return;
  syncing = true;
  const refreshBtn = els.refreshBtn();
  refreshBtn.disabled = true;

  try {
    setStatus(refresh ? 'Refreshing all live GitHub repositories…' : 'Loading repositories…');
    const res = await app.callServerTool({
      name: 'repos_list_all',
      arguments: { type: 'all', sort: els.sortSelect().value || 'updated', perPage: 200, refresh }
    });
    hydrateData((res as any)?.structuredContent);
    markSynced(refresh ? `Refreshed ${allRepos.length} repositories` : `Showing ${allRepos.length} repositories`);
  } catch (err: any) {
    setStatus(`Sync error: ${err?.message ?? String(err)}`);
  } finally {
    syncing = false;
    refreshBtn.disabled = false;
  }
}

// Register SEP-1865 handlers BEFORE app.connect()
app.ontoolinput = ({ arguments: args }: any) => {
  setStatus(`Loading RepoForge (${args?.type || 'all'} repositories)…`);
};

app.ontoolresult = (result: any) => {
  hydrateData(result?.structuredContent);
  markSynced('Synced with RepoForge MCP server');
};

app.ontoolcancelled = () => {
  setStatus('Tool call cancelled by host.');
};

app.onhostcontextchanged = (ctx: any) => {
  applyThemeContext(ctx);
};

async function init() {
  els.search().addEventListener('input', render);
  els.typeFilter().addEventListener('change', render);
  els.langFilter().addEventListener('change', render);
  els.statusFilter().addEventListener('change', render);
  els.sortSelect().addEventListener('change', render);
  els.saveBtn().addEventListener('click', () => void persistDraft());
  els.refreshBtn().addEventListener('click', () => void syncActiveView({ refresh: true }));

  els.modeBtn().addEventListener('click', () => {
    activeMode = activeMode === 'audit' ? 'triage' : 'audit';
    els.modeBtn().textContent = activeMode === 'audit' ? 'Mode: Portfolio Audit' : 'Mode: Repo Triage';
  });

  document.addEventListener('keydown', (ev) => {
    const tag = (ev.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
      if (ev.key === 'Escape') (ev.target as HTMLElement).blur();
      return;
    }
    if (ev.key === '/') {
      ev.preventDefault();
      els.search().focus();
    } else if (ev.key === 'j' && renderedRepos.length) {
      selectedIndex = Math.min(renderedRepos.length - 1, selectedIndex + 1);
      render();
    } else if (ev.key === 'k' && renderedRepos.length) {
      selectedIndex = Math.max(0, selectedIndex - 1);
      render();
    } else if (['1', '2', '3', '4'].includes(ev.key) && selectedIndex >= 0 && renderedRepos[selectedIndex]) {
      toggleTag(renderedRepos[selectedIndex].full_name, ACTIONS[Number(ev.key) - 1]);
    }
  });

  setInterval(() => {
    if (lastSyncedAt > 0 && Date.now() - lastSyncedAt >= DAILY_MS) {
      void syncActiveView({ refresh: true });
    }
  }, 60 * 60 * 1000);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && lastSyncedAt > 0 && Date.now() - lastSyncedAt >= DAILY_MS) {
      void syncActiveView({ refresh: true });
    }
  });

  els.sendSummaryBtn().addEventListener('click', async () => {
    const list = [...decisions.values()];
    if (!list.length) return;
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: `Review RepoForge triage tags (${list.length} items) saved to scratch/repo-triage.md.` }]
    });
  });

  await app.connect();
  applyThemeContext(app.getHostContext());

  const caps: any = app.getHostCapabilities() ?? {};
  canOpenLinks = Boolean(caps.openLinks);
  canMessage = Boolean(caps.message);
  if (!canMessage) {
    els.sendSummaryBtn().hidden = true;
  }
}

void init();
