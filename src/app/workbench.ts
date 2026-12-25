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
  pushed_at?: string;
  topics?: string[];
  listName?: string | null;
  isArchived?: boolean;
  isStale?: boolean;
  latestRelease?: { tagName: string; publishedAt: string } | null;
  suggestedLists?: string[];
  license?: string | null;
}

/** A named filter combination (ported from star-hub's saved views). */
interface SavedView {
  name: string;
  q: string;
  list: string;
  lang: string;
  triage: string;
  sort: string;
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

const app = new App({ name: 'StarForge', version: '0.4.0' }, {});
const DAILY_MS = 24 * 60 * 60 * 1000;
const ACTIONS: TriageAction[] = ['keep', 'explore', 'archive', 'remove'];

let allRepos: StarRepo[] = [];
let allLists: StarListMeta[] = [];
let activeMode: TriageMode = 'utility';
let lastSyncedAt = 0;
let syncing = false;
let canOpenLinks = false;
let canMessage = false;
let selectedIndex = -1;
let renderedRepos: StarRepo[] = [];
let activeNoteRepo: string | null = null;
let activeAssignRepo: string | null = null;
const checkedRepos = new Set<string>();
const decisions = new Map<string, Decision>();
const MAX_COMPARE = 4;
const MAX_VIEWS = 20;
const compareSet: string[] = [];
let savedViews: SavedView[] = [];
// Until the server has sent the saved views, saves omit them so the server keeps what it has.
let viewsLoaded = false;

const els = {
  count: () => document.getElementById('count')!,
  trendPill: () => document.getElementById('trend-pill')!,
  status: () => document.getElementById('status')!,
  tagSummary: () => document.getElementById('tag-summary')!,
  search: () => document.getElementById('search') as HTMLInputElement,
  listFilter: () => document.getElementById('list-filter') as HTMLSelectElement,
  langFilter: () => document.getElementById('lang-filter') as HTMLSelectElement,
  triageFilter: () => document.getElementById('triage-filter') as HTMLSelectElement,
  sortSelect: () => document.getElementById('sort-select') as HTMLSelectElement,
  modeBtn: () => document.getElementById('mode-toggle') as HTMLButtonElement,
  refreshBtn: () => document.getElementById('refresh-btn') as HTMLButtonElement,
  bulkSelectVis: () => document.getElementById('bulk-select-vis') as HTMLButtonElement,
  bulkClear: () => document.getElementById('bulk-clear') as HTMLButtonElement,
  bulkAction: () => document.getElementById('bulk-action') as HTMLSelectElement,
  bulkApply: () => document.getElementById('bulk-apply') as HTMLButtonElement,
  repoList: () => document.getElementById('repo-list')!,
  sendSummaryBtn: () => document.getElementById('send-summary') as HTMLButtonElement,
  saveBtn: () => document.getElementById('save-draft') as HTMLButtonElement,
  queuePill: () => document.getElementById('queue-pill') as HTMLButtonElement,
  viewSelect: () => document.getElementById('view-select') as HTMLSelectElement,
  viewName: () => document.getElementById('view-name') as HTMLInputElement,
  viewSave: () => document.getElementById('view-save') as HTMLButtonElement,
  viewDelete: () => document.getElementById('view-delete') as HTMLButtonElement,
  compareBox: () => document.getElementById('compare-box')!,
};

function setStatus(msg: string) {
  els.status().textContent = msg;
}

function updateTagSummary() {
  const counts: Record<TriageAction, number> = { keep: 0, explore: 0, archive: 0, remove: 0 };
  for (const d of decisions.values()) {
    if (d.action in counts) counts[d.action]++;
  }
  els.tagSummary().textContent = `Tagged: ${decisions.size} (keep ${counts.keep} · explore ${counts.explore} · archive ${counts.archive} · remove ${counts.remove})`;
  els.bulkClear().textContent = `Clear (${checkedRepos.size})`;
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

async function persistDraft(doneMessage?: string) {
  const payload = [...decisions.values()];
  try {
    setStatus('Saving triage draft to scratch/…');
    const res = await app.callServerTool({
      name: 'app_save_triage_draft',
      arguments: { decisions: payload, filename: 'triage-draft.md', ...(viewsLoaded ? { views: savedViews } : {}) }
    });
    const text = (res as any)?.content?.[0]?.text ?? '{}';
    const data = JSON.parse(text);
    setStatus(doneMessage ?? `Saved ${data.saved ?? payload.length} tags -> ${data.file ?? 'scratch/triage-draft.md'}`);
  } catch (err: any) {
    setStatus(`Save error: ${err?.message ?? String(err)}`);
  }
}

/* ---------- decision queue: archived or stale repos waiting for keep / remove ---------- */
function isQueueRepo(r: StarRepo): boolean {
  return Boolean(r.isArchived || r.isStale);
}

function updateQueuePill() {
  const items = allRepos.filter(isQueueRepo);
  const pill = els.queuePill();
  pill.hidden = items.length === 0;
  const decided = items.filter((r) => decisions.has(r.full_name)).length;
  pill.textContent = `Queue: ${decided} of ${items.length} decided`;
  pill.setAttribute('aria-pressed', String(els.triageFilter().value === 'queue'));
}

/* ---------- compare up to 4 repos side by side ---------- */
function toggleCompare(fullName: string) {
  const i = compareSet.indexOf(fullName);
  if (i >= 0) {
    compareSet.splice(i, 1);
  } else if (compareSet.length >= MAX_COMPARE) {
    setStatus(`You can compare up to ${MAX_COMPARE} repos at once. Remove one first.`);
    return;
  } else {
    compareSet.push(fullName);
  }
  render();
}

function textCell(tag: 'th' | 'td', text: string, scope?: string) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (scope) el.setAttribute('scope', scope);
  return el;
}

const COMPARE_ROWS: [string, (r: StarRepo) => string][] = [
  ['Stars', (r) => (r.stargazers_count ?? 0).toLocaleString()],
  ['Language', (r) => r.language || 'none'],
  ['Last push', (r) => (r.pushed_at ? r.pushed_at.slice(0, 10) : 'unknown')],
  ['Release (30 days)', (r) => (r.latestRelease?.tagName ? `${r.latestRelease.tagName} (${String(r.latestRelease.publishedAt).slice(0, 10)})` : 'none')],
  ['License', (r) => (r.license === undefined ? 'unknown' : r.license || 'none')],
  ['Status', (r) => (r.isArchived ? 'Archived' : r.isStale ? 'Stale (no push for 2 years)' : 'Active')],
  ['Star list', (r) => r.listName || (r.suggestedLists?.length ? `none (suggested: ${r.suggestedLists.join(', ')})` : 'none')],
  ['Topics', (r) => (r.topics ?? []).join(', ') || 'none'],
  ['Your tag', (r) => decisions.get(r.full_name)?.action ?? 'untriaged'],
  ['Note', (r) => decisions.get(r.full_name)?.note || ''],
  ['Description', (r) => r.description || 'No description'],
];

function renderCompare() {
  const box = els.compareBox();
  box.replaceChildren();
  const byName = new Map(allRepos.map((r) => [r.full_name, r]));
  for (let i = compareSet.length - 1; i >= 0; i--) {
    if (!byName.has(compareSet[i])) compareSet.splice(i, 1);
  }
  if (!compareSet.length) return;
  const repos = compareSet.map((n) => byName.get(n)!);

  const head = document.createElement('div');
  head.className = 'compare-head';
  const title = document.createElement('h2');
  title.textContent = `Compare (${repos.length})`;
  const clear = document.createElement('button');
  clear.type = 'button';
  clear.className = 'btn';
  clear.textContent = 'Clear Comparison';
  clear.addEventListener('click', () => {
    compareSet.length = 0;
    render();
  });
  head.append(title, clear);
  if (repos.length < 2) {
    const hint = document.createElement('span');
    hint.className = 'muted';
    hint.textContent = 'Pick at least 2 repos with the Compare button (or press c).';
    head.appendChild(hint);
  }

  const table = document.createElement('table');
  table.setAttribute('aria-label', 'Comparison of selected repositories');
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  headRow.appendChild(textCell('th', '', 'col'));
  for (const r of repos) headRow.appendChild(textCell('th', r.full_name, 'col'));
  thead.appendChild(headRow);
  const tbody = document.createElement('tbody');
  for (const [label, fn] of COMPARE_ROWS) {
    const tr = document.createElement('tr');
    tr.appendChild(textCell('th', label, 'row'));
    for (const r of repos) tr.appendChild(textCell('td', fn(r)));
    tbody.appendChild(tr);
  }
  table.append(thead, tbody);
  const scroll = document.createElement('div');
  scroll.className = 'compare-scroll';
  scroll.appendChild(table);
  box.append(head, scroll);
}

/* ---------- saved views (stored with the triage state in scratch/) ---------- */
function currentView(name: string): SavedView {
  return {
    name,
    q: els.search().value.trim(),
    list: els.listFilter().value,
    lang: els.langFilter().value,
    triage: els.triageFilter().value,
    sort: els.sortSelect().value,
  };
}

function renderViews(selected = '') {
  const names = savedViews.map((v) => v.name).sort((a, b) => a.localeCompare(b));
  populateSelect(els.viewSelect(), names.length ? 'Choose a saved view' : 'No saved views yet', names.map((n) => ({ value: n, label: n })));
  els.viewSelect().value = names.includes(selected) ? selected : '';
  els.viewDelete().disabled = !els.viewSelect().value;
}

async function applyView(name: string) {
  const v = savedViews.find((x) => x.name === name);
  if (!v) return;
  els.search().value = v.q;
  els.triageFilter().value = v.triage;
  els.sortSelect().value = v.sort || 'pushed';
  let missing = '';
  if (els.listFilter().value !== v.list) {
    els.listFilter().value = v.list;
    if (els.listFilter().value !== v.list) missing = ` The star list "${v.list}" no longer exists, so all stars are shown.`;
    await syncActiveView({ refresh: false });
  }
  els.langFilter().value = v.lang;
  if (els.langFilter().value !== v.lang) missing += ` No loaded repos use ${v.lang}, so all languages are shown.`;
  render();
  setStatus(`Showing saved view "${v.name}".${missing}`);
}

function saveView() {
  const typed = els.viewName().value.trim().replace(/\s+/g, ' ').slice(0, 40);
  const name = typed || els.viewSelect().value;
  if (!name) {
    setStatus('Type a name for this view first.');
    els.viewName().focus();
    return;
  }
  const idx = savedViews.findIndex((v) => v.name.toLowerCase() === name.toLowerCase());
  if (idx < 0 && savedViews.length >= MAX_VIEWS) {
    setStatus(`You can keep up to ${MAX_VIEWS} saved views. Delete one first.`);
    return;
  }
  const view = currentView(idx >= 0 ? savedViews[idx].name : name);
  if (idx >= 0) savedViews[idx] = view;
  else savedViews.push(view);
  viewsLoaded = true;
  els.viewName().value = '';
  renderViews(view.name);
  void persistDraft(`${idx >= 0 ? 'Updated' : 'Saved'} view "${view.name}".`);
}

function deleteView() {
  const name = els.viewSelect().value;
  if (!name) return;
  savedViews = savedViews.filter((v) => v.name !== name);
  viewsLoaded = true;
  renderViews('');
  void persistDraft(`Deleted view "${name}".`);
}

function toggleTag(fullName: string, act: TriageAction) {
  const existing = decisions.get(fullName);
  if (existing?.action === act) {
    decisions.delete(fullName);
  } else {
    decisions.set(fullName, { fullName, mode: activeMode, action: act, note: existing?.note });
  }
  render();
  void persistDraft();
}

function saveNote(fullName: string, noteText: string) {
  const clean = noteText.trim();
  const existing = decisions.get(fullName);
  if (existing) {
    decisions.set(fullName, { ...existing, note: clean });
  } else if (clean) {
    decisions.set(fullName, { fullName, mode: activeMode, action: 'explore', note: clean });
  }
  activeNoteRepo = null;
  render();
  void persistDraft();
}

function scoreStarMatch(r: StarRepo, q: string, terms: string[]): number {
  const hay = `${r.full_name} ${r.description ?? ''} ${r.language ?? ''} ${(r.topics ?? []).join(' ')} ${decisions.get(r.full_name)?.note ?? ''}`.toLowerCase();
  let score = hay.includes(q) ? 5 : 0;
  for (const t of terms) {
    if (hay.includes(t)) score += 1;
  }
  return score;
}

function render() {
  const q = els.search().value.trim().toLowerCase();
  const terms = q ? q.split(/[^a-z0-9]+/).filter(Boolean) : [];
  const lang = els.langFilter().value;
  const triage = els.triageFilter().value;
  const sort = els.sortSelect().value;

  const filtered = allRepos.filter((r) => {
    if (lang && r.language !== lang) return false;
    const act = decisions.get(r.full_name)?.action;
    if (triage === 'releases' && !r.latestRelease?.tagName) return false;
    if (triage === 'untriaged' && act) return false;
    if (triage === 'queue' && !isQueueRepo(r)) return false;
    if (triage && !['untriaged', 'releases', 'queue'].includes(triage) && act !== triage) return false;
    if (q && scoreStarMatch(r, q, terms) === 0) return false;
    return true;
  });

  if (q) {
    filtered.sort((a, b) => scoreStarMatch(b, q, terms) - scoreStarMatch(a, q, terms));
  } else {
    filtered.sort((a, b) => {
      if (sort === 'stars') return (b.stargazers_count ?? 0) - (a.stargazers_count ?? 0);
      if (sort === 'name') return a.full_name.toLowerCase().localeCompare(b.full_name.toLowerCase());
      return String(b.pushed_at ?? '').localeCompare(String(a.pushed_at ?? ''));
    });
  }

  renderedRepos = filtered;
  if (selectedIndex >= renderedRepos.length) selectedIndex = renderedRepos.length - 1;

  updateTagSummary();
  updateQueuePill();
  renderCompare();
  els.count().textContent = `${filtered.length} / ${allRepos.length} repos`;
  const container = els.repoList();
  container.replaceChildren();

  if (!filtered.length) {
    const empty = document.createElement('div');
    empty.className = 'loading';
    empty.textContent = triage === 'queue' ? 'Nothing in the decision queue: no archived or stale repos are loaded.' : 'No repositories match the active filter.';
    container.appendChild(empty);
    return;
  }

  if (triage === 'queue') {
    const banner = document.createElement('div');
    banner.className = 'compare-head';
    const txt = document.createElement('span');
    txt.className = 'muted';
    txt.textContent = 'Archived or stale repos. Tag each one keep (key 1) or remove (key 4).';
    banner.appendChild(txt);
    if (filtered.length > 1) {
      const n = Math.min(MAX_COMPARE, filtered.length);
      const cmpTop = document.createElement('button');
      cmpTop.type = 'button';
      cmpTop.className = 'btn';
      cmpTop.textContent = `Compare Top ${n} by Stars`;
      cmpTop.addEventListener('click', () => {
        compareSet.length = 0;
        [...filtered]
          .sort((a, b) => (b.stargazers_count ?? 0) - (a.stargazers_count ?? 0))
          .slice(0, n)
          .forEach((r) => compareSet.push(r.full_name));
        render();
        els.compareBox().scrollIntoView({ block: 'nearest' });
      });
      banner.appendChild(cmpTop);
    }
    container.appendChild(banner);
  }

  filtered.forEach((repo, idx) => {
    const card = document.createElement('article');
    card.className = `repo-card${idx === selectedIndex ? ' selected' : ''}`;
    card.addEventListener('click', () => { selectedIndex = idx; });

    const main = document.createElement('div');
    main.className = 'card-main';

    const left = document.createElement('div');
    left.className = 'card-left';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'select-cb';
    cb.checked = checkedRepos.has(repo.full_name);
    cb.setAttribute('aria-label', `Select ${repo.full_name}`);
    cb.addEventListener('click', (ev) => ev.stopPropagation());
    cb.addEventListener('change', () => {
      if (cb.checked) checkedRepos.add(repo.full_name);
      else checkedRepos.delete(repo.full_name);
      updateTagSummary();
    });
    left.appendChild(cb);

    const info = document.createElement('div');
    info.className = 'repo-info';

    const titleRow = document.createElement('div');
    titleRow.className = 'title-row';

    const titleBtn = document.createElement('button');
    titleBtn.type = 'button';
    titleBtn.className = 'repo-name';
    titleBtn.textContent = repo.full_name;
    titleBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (canOpenLinks && repo.html_url?.startsWith('https://')) {
        void app.openLink({ url: repo.html_url });
      }
    });
    titleRow.appendChild(titleBtn);

    if (repo.isArchived) {
      const p = document.createElement('span');
      p.className = 'pill danger';
      p.textContent = 'Archived';
      titleRow.appendChild(p);
    } else if (repo.isStale) {
      const p = document.createElement('span');
      p.className = 'pill warn';
      p.textContent = 'Stale >2y';
      titleRow.appendChild(p);
    }

    if (repo.latestRelease?.tagName) {
      const rel = document.createElement('span');
      rel.className = 'pill release';
      rel.textContent = `Rel ${repo.latestRelease.tagName}`;
      titleRow.appendChild(rel);
    }

    if (repo.suggestedLists?.length && !repo.listName) {
      const sugBtn = document.createElement('button');
      sugBtn.type = 'button';
      sugBtn.className = 'pill warn';
      sugBtn.style.background = 'transparent';
      sugBtn.style.cursor = 'pointer';
      sugBtn.textContent = `+ ${repo.suggestedLists[0]}`;
      sugBtn.title = `Assign to suggested list "${repo.suggestedLists[0]}"`;
      sugBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        activeAssignRepo = repo.full_name;
        activeNoteRepo = null;
        render();
      });
      titleRow.appendChild(sugBtn);
    }

    for (const topic of (repo.topics ?? []).slice(0, 3)) {
      const tp = document.createElement('span');
      tp.className = 'pill';
      tp.textContent = topic;
      titleRow.appendChild(tp);
    }
    info.appendChild(titleRow);

    const desc = document.createElement('div');
    desc.className = 'repo-desc';
    desc.textContent = repo.description || 'No description';
    info.appendChild(desc);

    const savedNote = decisions.get(repo.full_name)?.note;
    if (savedNote) {
      const noteEl = document.createElement('div');
      noteEl.className = 'repo-note';
      noteEl.textContent = `Note: ${savedNote}`;
      info.appendChild(noteEl);
    }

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
    if (repo.pushed_at) {
      const dt = document.createElement('span');
      dt.textContent = `Pushed ${repo.pushed_at.slice(0, 10)}`;
      meta.appendChild(dt);
    }
    info.appendChild(meta);
    left.appendChild(info);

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

    const noteBtn = document.createElement('button');
    noteBtn.type = 'button';
    noteBtn.className = 'btn';
    noteBtn.textContent = 'Note';
    noteBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      activeNoteRepo = activeNoteRepo === repo.full_name ? null : repo.full_name;
      activeAssignRepo = null;
      render();
    });
    actions.appendChild(noteBtn);

    const cmpBtn = document.createElement('button');
    cmpBtn.type = 'button';
    cmpBtn.className = 'btn';
    cmpBtn.textContent = 'Compare';
    cmpBtn.setAttribute('aria-pressed', String(compareSet.includes(repo.full_name)));
    cmpBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      toggleCompare(repo.full_name);
    });
    actions.appendChild(cmpBtn);

    if (allLists.length) {
      const listBtn = document.createElement('button');
      listBtn.type = 'button';
      listBtn.className = 'btn skill-btn';
      listBtn.textContent = 'List';
      listBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        activeAssignRepo = activeAssignRepo === repo.full_name ? null : repo.full_name;
        activeNoteRepo = null;
        render();
      });
      actions.appendChild(listBtn);
    }

    if (activeMode === 'skills' && canMessage) {
      const skillBtn = document.createElement('button');
      skillBtn.type = 'button';
      skillBtn.className = 'btn skill-btn';
      skillBtn.textContent = 'Audit Skill';
      skillBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        await app.sendMessage({
          role: 'user',
          content: [{ type: 'text', text: `Review ${repo.full_name} (${repo.html_url ?? ''}) using starred-repo-reviewer / skill-importer.` }]
        });
      });
      actions.appendChild(skillBtn);
    }

    main.appendChild(left);
    main.appendChild(actions);
    card.appendChild(main);

    if (activeNoteRepo === repo.full_name) {
      const panel = document.createElement('div');
      panel.className = 'inline-panel';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.placeholder = 'Add triage note…';
      inp.value = savedNote ?? '';
      inp.addEventListener('click', (ev) => ev.stopPropagation());
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') saveNote(repo.full_name, inp.value);
      });
      const ok = document.createElement('button');
      ok.type = 'button';
      ok.className = 'btn keep active';
      ok.textContent = 'Save Note';
      ok.addEventListener('click', (ev) => {
        ev.stopPropagation();
        saveNote(repo.full_name, inp.value);
      });
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'btn';
      cancel.textContent = 'Cancel';
      cancel.addEventListener('click', (ev) => {
        ev.stopPropagation();
        activeNoteRepo = null;
        render();
      });
      panel.appendChild(inp);
      panel.appendChild(ok);
      panel.appendChild(cancel);
      card.appendChild(panel);
    }

    if (activeAssignRepo === repo.full_name && allLists.length) {
      const panel = document.createElement('div');
      panel.className = 'inline-panel';
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', `Select star list for ${repo.full_name}`);
      for (const l of allLists) {
        const opt = document.createElement('option');
        opt.value = l.name;
        opt.textContent = `${l.name} (${l.itemCount})`;
        sel.appendChild(opt);
      }
      sel.addEventListener('click', (ev) => ev.stopPropagation());
      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'btn keep active';
      confirmBtn.textContent = 'Confirm Assign';
      confirmBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        confirmBtn.disabled = true;
        try {
          setStatus(`Assigning ${repo.full_name} -> ${sel.value}…`);
          await app.callServerTool({
            name: 'stars_assign_list',
            arguments: { fullName: repo.full_name, listNames: [sel.value], confirm: true }
          });
          activeAssignRepo = null;
          setStatus(`Assigned ${repo.full_name} to "${sel.value}".`);
          render();
        } catch (err: any) {
          setStatus(`Assign error: ${err?.message ?? String(err)}`);
        } finally {
          confirmBtn.disabled = false;
        }
      });
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        activeAssignRepo = null;
        render();
      });
      panel.appendChild(sel);
      panel.appendChild(confirmBtn);
      panel.appendChild(cancelBtn);
      card.appendChild(panel);
    }

    container.appendChild(card);
  });
}

function hydrateData(sc: any) {
  if (!sc) return;
  if (sc.mode === 'skills' || sc.mode === 'utility') activeMode = sc.mode;
  els.modeBtn().textContent = activeMode === 'utility' ? 'Mode: Personal Utility' : 'Mode: Skill Extraction';

  if (sc.trend && Array.isArray(sc.trend.entries)) {
    const d = sc.trend.starDelta ?? 0;
    const sign = d > 0 ? `+${d}` : String(d);
    els.trendPill().textContent = sc.trend.entries.length >= 2 ? `Trend: ★ ${sign}` : `Snapshots: ${sc.trend.entries.length}`;
  }

  if (Array.isArray(sc.savedDecisions)) {
    decisions.clear();
    for (const d of sc.savedDecisions) {
      if (d?.fullName && ACTIONS.includes(d.action)) {
        decisions.set(d.fullName, d);
      }
    }
  }

  if (Array.isArray(sc.savedViews)) {
    savedViews = sc.savedViews.filter((v: any) => v && typeof v.name === 'string' && v.name.trim()).slice(0, MAX_VIEWS);
    viewsLoaded = true;
    renderViews(els.viewSelect().value);
  }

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
        ? app.callServerTool({ name: 'stars_get_list_items', arguments: { listName, first: 100, refresh } })
        : app.callServerTool({ name: 'search_stars', arguments: { refresh } })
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
  els.triageFilter().addEventListener('change', render);
  els.sortSelect().addEventListener('change', render);
  els.saveBtn().addEventListener('click', () => void persistDraft());
  els.refreshBtn().addEventListener('click', () => void syncActiveView({ refresh: true }));

  els.bulkSelectVis().addEventListener('click', () => {
    for (const r of renderedRepos) checkedRepos.add(r.full_name);
    render();
  });

  els.bulkClear().addEventListener('click', () => {
    checkedRepos.clear();
    render();
  });

  els.bulkApply().addEventListener('click', () => {
    if (!checkedRepos.size) {
      setStatus('Select one or more repositories first.');
      return;
    }
    const act = els.bulkAction().value as TriageAction;
    for (const slug of checkedRepos) {
      const existing = decisions.get(slug);
      decisions.set(slug, { fullName: slug, mode: activeMode, action: act, note: existing?.note });
    }
    render();
    void persistDraft();
  });

  els.modeBtn().addEventListener('click', () => {
    activeMode = activeMode === 'utility' ? 'skills' : 'utility';
    els.modeBtn().textContent = activeMode === 'utility' ? 'Mode: Personal Utility' : 'Mode: Skill Extraction';
    render();
  });

  els.listFilter().addEventListener('change', () => void syncActiveView({ refresh: false }));

  els.queuePill().addEventListener('click', () => {
    els.triageFilter().value = els.triageFilter().value === 'queue' ? '' : 'queue';
    render();
  });
  els.viewSelect().addEventListener('change', () => {
    els.viewDelete().disabled = !els.viewSelect().value;
    if (els.viewSelect().value) void applyView(els.viewSelect().value);
  });
  els.viewSave().addEventListener('click', saveView);
  els.viewName().addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') saveView();
  });
  els.viewDelete().addEventListener('click', deleteView);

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
    } else if (ev.key === 'n' && selectedIndex >= 0 && renderedRepos[selectedIndex]) {
      const target = renderedRepos[selectedIndex].full_name;
      activeNoteRepo = activeNoteRepo === target ? null : target;
      render();
    } else if (ev.key === 'c' && selectedIndex >= 0 && renderedRepos[selectedIndex]) {
      toggleCompare(renderedRepos[selectedIndex].full_name);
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
      content: [{ type: 'text', text: `Review StarForge triage tags (${list.length} items) saved to scratch/triage-draft.md.` }]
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
