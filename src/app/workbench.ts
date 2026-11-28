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

interface StarRepo {
  full_name: string;
  description?: string;
  language?: string | null;
  stargazers_count?: number;
  html_url?: string;
  topics?: string[];
  listName?: string | null;
}

interface StarListMeta {
  id: string;
  name: string;
  itemCount: number;
}

type TriageMode = 'utility' | 'skills';
type TriageAction = 'keep' | 'archive' | 'explore' | 'remove';

interface Decision {
  fullName: string;
  mode: TriageMode;
  action: TriageAction;
  note?: string;
}

const app = new App({ name: 'StarForge', version: '0.2.0' }, {});
const DAILY_MS = 24 * 60 * 60 * 1000;

let allRepos: StarRepo[] = [];
let allLists: StarListMeta[] = [];
let activeMode: TriageMode = 'utility';
let lastSyncedAt = 0;
let syncing = false;
const decisions = new Map<string, Decision>();

const els = {
  count: () => document.getElementById('count')!,
  status: () => document.getElementById('status')!,
  search: () => document.getElementById('search') as HTMLInputElement,
  listFilter: () => document.getElementById('list-filter') as HTMLSelectElement,
  langFilter: () => document.getElementById('lang-filter') as HTMLSelectElement,
  modeBtn: () => document.getElementById('mode-toggle') as HTMLButtonElement,
  refreshBtn: () => document.getElementById('refresh-btn') as HTMLButtonElement,
  repoList: () => document.getElementById('repo-list')!,
  sendSummaryBtn: () => document.getElementById('send-summary') as HTMLButtonElement,
  saveBtn: () => document.getElementById('save-draft') as HTMLButtonElement,
};

function setStatus(msg: string) {
  els.status().textContent = msg;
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

async function persistDraft() {
  const payload = [...decisions.values()];
  if (!payload.length) {
    setStatus('No triage tags selected yet.');
    return;
  }
  try {
    setStatus('Saving triage draft to scratch/…');
    const res = await app.callServerTool({
      name: 'app_save_triage_draft',
      arguments: { decisions: payload, filename: 'triage-draft.md' }
    });
    const text = (res as any)?.content?.[0]?.text ?? '{}';
    const data = JSON.parse(text);
    setStatus(`Saved ${data.saved ?? payload.length} tags -> ${data.file ?? 'scratch/triage-draft.md'}`);
  } catch (err: any) {
    setStatus(`Save error: ${err?.message ?? String(err)}`);
  }
}

function render() {
  const q = els.search().value.trim().toLowerCase();
  const lang = els.langFilter().value;
  const filtered = allRepos.filter((r) => {
    if (lang && r.language !== lang) return false;
    if (q) {
      const hay = `${r.full_name} ${r.description ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  els.count().textContent = `${filtered.length} / ${allRepos.length} repos`;
  const container = els.repoList();
  container.replaceChildren();

  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'loading';
    empty.textContent = 'No repositories match the active filter.';
    container.appendChild(empty);
    return;
  }

  for (const repo of filtered) {
    const card = document.createElement('article');
    card.className = 'repo-card';

    const info = document.createElement('div');
    info.className = 'repo-info';

    const title = document.createElement('div');
    title.className = 'repo-name';
    title.textContent = repo.full_name;
    info.appendChild(title);

    const desc = document.createElement('div');
    desc.className = 'repo-desc';
    desc.textContent = repo.description ?? 'No description';
    info.appendChild(desc);

    const meta = document.createElement('div');
    meta.className = 'repo-meta';
    if (repo.language) {
      const sp = document.createElement('span');
      sp.textContent = repo.language;
      meta.appendChild(sp);
    }
    const starSp = document.createElement('span');
    starSp.textContent = `★ ${(repo.stargazers_count ?? 0).toLocaleString()}`;
    meta.appendChild(starSp);
    info.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'actions';
    const current = decisions.get(repo.full_name)?.action;
    for (const act of ['keep', 'archive', 'explore', 'remove'] as TriageAction[]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn ${act}${current === act ? ' active' : ''}`;
      btn.textContent = act;
      btn.addEventListener('click', () => {
        if (decisions.get(repo.full_name)?.action === act) decisions.delete(repo.full_name);
        else decisions.set(repo.full_name, { fullName: repo.full_name, mode: activeMode, action: act });
        render();
        void persistDraft(); // Eager save: host can close frame without teardown
      });
      actions.appendChild(btn);
    }

    card.appendChild(info);
    card.appendChild(actions);
    container.appendChild(card);
  }
}

function hydrateData(sc: any) {
  if (!sc) return;
  if (sc.mode === 'skills' || sc.mode === 'utility') activeMode = sc.mode;
  els.modeBtn().textContent = activeMode === 'utility' ? 'Mode: Personal Utility' : 'Mode: Skill Extraction';

  if (Array.isArray(sc.lists)) {
    allLists = sc.lists;
    populateSelect(
      els.listFilter(),
      'All Star Lists',
      allLists.map((l) => ({ value: l.name, label: `${l.name} (${l.itemCount})` }))
    );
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
  const listName = els.listFilter().value;

  try {
    setStatus(refresh ? 'Refreshing live GitHub stars…' : `Fetching list "${listName || 'all'}"…`);
    const requests: Promise<any>[] = [
      listName
        ? app.callServerTool({ name: 'stars_get_list_items', arguments: { listName, first: 50, refresh } })
        : app.callServerTool({ name: 'list_starred_repos', arguments: { page: 1, perPage: 50, refresh } })
    ];
    if (refresh) {
      requests.push(app.callServerTool({ name: 'stars_list_collections', arguments: { refresh: true } }));
    }
    const [itemsRes, collectionsRes] = await Promise.all(requests);
    if (collectionsRes?.structuredContent) {
      hydrateData(collectionsRes.structuredContent);
    }
    hydrateData((itemsRes as any)?.structuredContent);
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
  setStatus(`Loading StarForge (${args?.listName || 'all stars'})…`);
};

app.ontoolresult = (result: any) => {
  hydrateData(result?.structuredContent);
  markSynced('Synced with StarForge MCP server');
};

app.ontoolcancelled = () => {
  setStatus('Tool call cancelled by host.');
};

app.onhostcontextchanged = (ctx: any) => {
  applyThemeContext(ctx);
};

async function init() {
  els.search().addEventListener('input', render);
  els.langFilter().addEventListener('change', render);
  els.saveBtn().addEventListener('click', () => void persistDraft());
  els.refreshBtn().addEventListener('click', () => void syncActiveView({ refresh: true }));

  els.modeBtn().addEventListener('click', () => {
    activeMode = activeMode === 'utility' ? 'skills' : 'utility';
    els.modeBtn().textContent = activeMode === 'utility' ? 'Mode: Personal Utility' : 'Mode: Skill Extraction';
  });

  els.listFilter().addEventListener('change', () => void syncActiveView({ refresh: false }));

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
      content: [{ type: 'text', text: `Review StarForge triage tags (${list.length} items) saved to scratch/triage-draft.md.` }]
    });
  });

  await app.connect();
  applyThemeContext(app.getHostContext());

  const caps: any = app.getHostCapabilities() ?? {};
  if (!caps.message) {
    els.sendSummaryBtn().hidden = true;
  }
}

void init();
