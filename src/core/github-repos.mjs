/**
 * src/core/github-repos.mjs
 * Pure domain layer: GitHub GraphQL all-repositories query (public, private, forks, archived, templates),
 * filtering, sorting, readiness audit, language breakdown, LRU cache, and scratch containment.
 * Zero shell interpolation (execFile shell:false only); treats remote repo metadata as untrusted data.
 */
import { execFile as execFileCb } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const execFile = promisify(execFileCb);
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX = 200;
const REPO_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const OWNER_RE = /^[A-Za-z0-9-]+$/;

/** Bounded in-memory LRU cache with TTL */
class LRUCache {
  #map = new Map();
  #max;
  #hits = 0;
  #misses = 0;

  constructor(max = CACHE_MAX) {
    this.#max = max;
  }

  get(key) {
    const entry = this.#map.get(key);
    if (!entry) {
      this.#misses++;
      return undefined;
    }
    if (Date.now() > entry.expiresAt) {
      this.#map.delete(key);
      this.#misses++;
      return undefined;
    }
    this.#hits++;
    this.#map.delete(key);
    this.#map.set(key, entry);
    return entry.value;
  }

  set(key, value, ttl = CACHE_TTL_MS) {
    if (this.#map.size >= this.#max) {
      this.#map.delete(this.#map.keys().next().value);
    }
    this.#map.set(key, { value, expiresAt: Date.now() + ttl });
  }

  clear() {
    this.#map.clear();
  }

  stats() {
    return { hits: this.#hits, misses: this.#misses, size: this.#map.size };
  }
}

export const MOCK_OWNED_REPOS = [
  {
    name: 'agy-forge',
    full_name: 'OxDurgeshxO/agy-forge',
    html_url: 'https://github.com/OxDurgeshxO/agy-forge',
    description: 'Cross-platform Antigravity CLI for doctor diagnostics, skill linting, scaffolding, and MCP stdio tests',
    isPrivate: false,
    isFork: false,
    isArchived: false,
    isTemplate: false,
    stargazers_count: 6,
    forks_count: 1,
    pushed_at: '2026-11-28T13:45:00Z',
    updated_at: '2026-11-28T13:45:00Z',
    language: 'JavaScript',
    languageColor: '#f1e05a',
    license: 'MIT',
    licenseName: 'MIT License',
    topics: ['antigravity', 'cli', 'mcp'],
    openIssues: 1,
    openPrs: 0,
    hasReadme: true,
    recentCommits: ['2026-11-28T13:40:00Z', '2026-11-27T10:00:00Z', '2026-11-25T09:00:00Z']
  },
  {
    name: 'antigravity-starforge-mcp',
    full_name: 'OxDurgeshxO/antigravity-starforge-mcp',
    html_url: 'https://github.com/OxDurgeshxO/antigravity-starforge-mcp',
    description: 'GitHub Stars & Portfolio Intelligence MCP server with Zero-Vite SEP-1865 Workbench UI',
    isPrivate: false,
    isFork: false,
    isArchived: false,
    isTemplate: false,
    stargazers_count: 5,
    forks_count: 0,
    pushed_at: '2026-11-28T13:44:00Z',
    updated_at: '2026-11-28T13:44:00Z',
    language: 'JavaScript',
    languageColor: '#f1e05a',
    license: 'MIT',
    licenseName: 'MIT License',
    topics: ['mcp', 'sep-1865', 'github-stars'],
    openIssues: 0,
    openPrs: 0,
    hasReadme: true,
    recentCommits: ['2026-11-28T13:00:00Z', '2026-11-26T12:00:00Z']
  },
  {
    name: 'pagelens-ext',
    full_name: 'OxDurgeshxO/pagelens-ext',
    html_url: 'https://github.com/OxDurgeshxO/pagelens-ext',
    description: 'Chrome MV3 Side Panel extension for design-token & WCAG AA audit with loopback MCP bridge',
    isPrivate: false,
    isFork: false,
    isArchived: false,
    isTemplate: false,
    stargazers_count: 4,
    forks_count: 0,
    pushed_at: '2026-11-28T13:40:00Z',
    updated_at: '2026-11-28T13:40:00Z',
    language: 'JavaScript',
    languageColor: '#f1e05a',
    license: 'MIT',
    licenseName: 'MIT License',
    topics: ['chrome-extension', 'wcag', 'mcp'],
    openIssues: 0,
    openPrs: 0,
    hasReadme: true,
    recentCommits: ['2026-11-28T13:10:00Z']
  },
  {
    name: 'antigravity-master-config',
    full_name: 'OxDurgeshxO/antigravity-master-config',
    html_url: 'https://github.com/OxDurgeshxO/antigravity-master-config',
    description: 'Governed Antigravity agent configuration, skills, rules, hooks, and custom MCP servers',
    isPrivate: true,
    isFork: false,
    isArchived: false,
    isTemplate: false,
    stargazers_count: 1,
    forks_count: 0,
    pushed_at: '2026-11-28T13:39:00Z',
    updated_at: '2026-11-28T13:39:00Z',
    language: 'Python',
    languageColor: '#3572A5',
    license: 'MIT',
    licenseName: 'MIT License',
    topics: ['governance', 'agents'],
    openIssues: 2,
    openPrs: 1,
    hasReadme: true,
    recentCommits: ['2026-11-28T13:35:00Z', '2026-11-28T11:00:00Z', '2026-11-27T18:00:00Z', '2026-11-24T08:00:00Z']
  },
  {
    name: 'mcp-starter-template',
    full_name: 'OxDurgeshxO/mcp-starter-template',
    html_url: 'https://github.com/OxDurgeshxO/mcp-starter-template',
    description: 'Reusable SEP-1865 MCP starter repository template',
    isPrivate: false,
    isFork: false,
    isArchived: false,
    isTemplate: true,
    stargazers_count: 3,
    forks_count: 1,
    pushed_at: '2026-11-20T10:00:00Z',
    updated_at: '2026-11-20T10:00:00Z',
    language: 'TypeScript',
    languageColor: '#3178c6',
    license: 'MIT',
    licenseName: 'MIT License',
    topics: ['template', 'mcp'],
    openIssues: 0,
    openPrs: 0,
    hasReadme: true,
    recentCommits: ['2026-11-20T10:00:00Z']
  },
  {
    name: 'ROLEFIT',
    full_name: 'OxDurgeshxO/ROLEFIT',
    html_url: 'https://github.com/OxDurgeshxO/ROLEFIT',
    description: 'Legacy archived prototype',
    isPrivate: true,
    isFork: false,
    isArchived: true,
    isTemplate: false,
    stargazers_count: 0,
    forks_count: 0,
    pushed_at: '2026-09-09T09:55:52Z',
    updated_at: '2026-09-09T09:55:52Z',
    language: 'TypeScript',
    languageColor: '#3178c6',
    license: null,
    licenseName: null,
    topics: [],
    openIssues: 0,
    openPrs: 0,
    hasReadme: false,
    recentCommits: []
  },
  {
    name: 'composio',
    full_name: 'OxDurgeshxO/composio',
    html_url: 'https://github.com/OxDurgeshxO/composio',
    description: 'Forked tooling experiments',
    isPrivate: false,
    isFork: true,
    isArchived: false,
    isTemplate: false,
    stargazers_count: 0,
    forks_count: 0,
    pushed_at: '2026-11-18T10:06:37Z',
    updated_at: '2026-11-18T10:06:37Z',
    language: 'Python',
    languageColor: '#3572A5',
    license: 'Apache-2.0',
    licenseName: 'Apache License 2.0',
    topics: [],
    openIssues: 0,
    openPrs: 0,
    hasReadme: true,
    recentCommits: []
  }
];

/** Strip ASCII control chars from untrusted GitHub API text */
export function sanitizeText(value, maxLen = 400) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

/** Score repository portfolio readiness 0..10 */
export function scoreRepoReadiness(repo) {
  let score = 0;
  if (repo.description && repo.description.length > 10) score += 2;
  if (repo.hasReadme !== false) score += 2;
  if (repo.licenseInfo?.spdxId || repo.license) score += 2;
  if (repo.primaryLanguage?.name || repo.language) score += 2;
  if (!repo.isArchived) score += 2;
  return score;
}

function getMissingItems(repo) {
  const missing = [];
  if (!repo.description || repo.description.length <= 10) missing.push('description');
  if (repo.hasReadme === false) missing.push('README.md');
  if (!repo.licenseInfo?.spdxId && !repo.license) missing.push('license');
  if (!repo.primaryLanguage?.name && !repo.language) missing.push('language');
  if (repo.isArchived) missing.push('archived');
  return missing;
}

function normalizeGraphqlNode(r) {
  const recentCommits = (r.defaultBranchRef?.target?.history?.nodes ?? [])
    .map((c) => c?.committedDate)
    .filter(Boolean);
  const normalized = {
    name: sanitizeText(r.name, 120),
    full_name: sanitizeText(r.nameWithOwner, 200),
    html_url: r.url ?? '',
    description: sanitizeText(r.description),
    isPrivate: Boolean(r.isPrivate),
    isFork: Boolean(r.isFork),
    isArchived: Boolean(r.isArchived),
    isTemplate: Boolean(r.isTemplate),
    stargazers_count: r.stargazerCount ?? 0,
    forks_count: r.forkCount ?? 0,
    pushed_at: r.pushedAt ?? '',
    updated_at: r.updatedAt ?? r.pushedAt ?? '',
    language: r.primaryLanguage?.name ?? null,
    languageColor: r.primaryLanguage?.color ?? null,
    license: r.licenseInfo?.spdxId ?? null,
    licenseName: r.licenseInfo?.name ?? null,
    topics: (r.repositoryTopics?.nodes ?? []).map((t) => t?.topic?.name).filter(Boolean),
    openIssues: r.issues?.totalCount ?? 0,
    openPrs: r.pullRequests?.totalCount ?? 0,
    hasReadme: Boolean(r.readme?.byteSize > 0),
    recentCommits
  };
  return { ...normalized, readinessScore: scoreRepoReadiness(normalized) };
}

function applyTypeFilter(items, type = 'all') {
  switch (type) {
    case 'public': return items.filter((r) => !r.isPrivate);
    case 'private': return items.filter((r) => r.isPrivate);
    case 'sources': return items.filter((r) => !r.isFork);
    case 'forks': return items.filter((r) => r.isFork);
    case 'archived': return items.filter((r) => r.isArchived);
    case 'templates': return items.filter((r) => r.isTemplate);
    case 'all':
    default:
      return items;
  }
}

function applySort(items, sort = 'updated') {
  const copy = [...items];
  switch (sort) {
    case 'name':
      return copy.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    case 'stars':
      return copy.sort((a, b) => (b.stargazers_count ?? 0) - (a.stargazers_count ?? 0));
    case 'readiness':
      return copy.sort((a, b) => (b.readinessScore ?? 0) - (a.readinessScore ?? 0));
    case 'updated':
    default:
      return copy.sort((a, b) => String(b.pushed_at ?? '').localeCompare(String(a.pushed_at ?? '')));
  }
}

const VIEWER_REPOS_QUERY = `
  query($cursor: String) {
    viewer {
      login
      repositories(first: 100, after: $cursor, ownerAffiliations: [OWNER], orderBy: { field: PUSHED_AT, direction: DESC }) {
        totalCount
        pageInfo { hasNextPage endCursor }
        nodes {
          name
          nameWithOwner
          url
          description
          isPrivate
          isFork
          isArchived
          isTemplate
          stargazerCount
          forkCount
          pushedAt
          updatedAt
          primaryLanguage { name color }
          licenseInfo { spdxId name }
          repositoryTopics(first: 8) { nodes { topic { name } } }
          issues(states: OPEN) { totalCount }
          pullRequests(states: OPEN) { totalCount }
          readme: object(expression: "HEAD:README.md") { ... on Blob { byteSize } }
          defaultBranchRef {
            name
            target {
              ... on Commit {
                history(first: 12) {
                  nodes { committedDate }
                }
              }
            }
          }
        }
      }
    }
  }
`;

export class GitHubRepos {
  #token;
  #mock;
  #cache = new LRUCache();
  #ghRunner;

  constructor({ token = process.env.GITHUB_TOKEN ?? '', _mock = false, _ghRunner } = {}) {
    this.#mock = Boolean(_mock || process.env.REPOFORGE_MOCK === '1');
    this.#token = token;
    this.#ghRunner = _ghRunner ?? ((args) => execFile('gh', args, { shell: false, timeout: 10000 }));
  }

  cacheStats() {
    return this.#cache.stats();
  }

  clearCache() {
    this.#cache.clear();
  }

  async #withCache(key, refresh, loader) {
    if (!refresh) {
      const cached = this.#cache.get(key);
      if (cached !== undefined) return cached;
    }
    const value = await loader();
    this.#cache.set(key, value);
    return value;
  }

  async #runGraphql(query, variables = {}) {
    if (this.#token) {
      const res = await fetch('https://api.github.com/graphql', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.#token}`,
          'Content-Type': 'application/json',
          'User-Agent': 'antigravity-repoforge-mcp'
        },
        body: JSON.stringify({ query, variables })
      });
      if (!res.ok) throw new Error(`GitHub GraphQL ${res.status}`);
      const json = await res.json();
      if (json.errors?.length) throw new Error(json.errors[0].message);
      return json.data;
    }

    const args = ['api', 'graphql', '-f', `query=${query}`];
    for (const [k, v] of Object.entries(variables)) {
      if (v === null || v === undefined) continue;
      if (typeof v === 'number') args.push('-F', `${k}=${v}`);
      else args.push('-f', `${k}=${String(v)}`);
    }
    const { stdout } = await this.#ghRunner(args);
    const json = JSON.parse(stdout);
    if (json.errors?.length) throw new Error(json.errors[0].message);
    return json.data;
  }

  async #runRest(apiPath) {
    if (this.#token) {
      const res = await fetch(`https://api.github.com${apiPath}`, {
        headers: {
          Authorization: `Bearer ${this.#token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'antigravity-repoforge-mcp'
        }
      });
      if (!res.ok) throw new Error(`GitHub API ${res.status}`);
      return res.json();
    }
    const { stdout } = await this.#ghRunner(['api', apiPath]);
    return JSON.parse(stdout);
  }

  async #fetchAllOwned({ refresh = false } = {}) {
    return this.#withCache('owned:all', refresh, async () => {
      if (this.#mock) {
        const items = MOCK_OWNED_REPOS.map((r) => ({ ...r, readinessScore: scoreRepoReadiness(r) }));
        return { owner: 'OxDurgeshxO', totalCount: items.length, items };
      }

      let cursor = null;
      let owner = 'OxDurgeshxO';
      let totalCount = 0;
      const items = [];
      for (let page = 0; page < 5; page++) {
        const data = await this.#runGraphql(VIEWER_REPOS_QUERY, cursor ? { cursor } : {});
        const viewer = data?.viewer;
        if (viewer?.login) owner = viewer.login;
        const repoConn = viewer?.repositories;
        totalCount = repoConn?.totalCount ?? totalCount;
        const nodes = repoConn?.nodes ?? [];
        items.push(...nodes.map(normalizeGraphqlNode));
        if (!repoConn?.pageInfo?.hasNextPage || !repoConn?.pageInfo?.endCursor) break;
        cursor = repoConn.pageInfo.endCursor;
      }
      return { owner, totalCount: totalCount || items.length, items };
    });
  }

  async listAll({ type = 'all', language, sort = 'updated', page = 1, perPage = 100, refresh = false } = {}) {
    const raw = await this.#fetchAllOwned({ refresh });
    let filtered = applyTypeFilter(raw.items, type);
    if (language) {
      filtered = filtered.filter((r) => (r.language ?? '').toLowerCase() === language.toLowerCase());
    }
    const sorted = applySort(filtered, sort);
    const start = (page - 1) * perPage;
    const items = sorted.slice(start, start + perPage);
    return {
      owner: raw.owner,
      totalCount: raw.totalCount,
      filteredCount: sorted.length,
      page,
      perPage,
      hasMore: start + perPage < sorted.length,
      items
    };
  }

  async search({ type = 'all', language, topic, query, sort = 'updated', refresh = false } = {}) {
    const { owner, totalCount, items: base } = await this.listAll({ type, language, sort, page: 1, perPage: 300, refresh });
    let filtered = base;
    if (topic) {
      const t = topic.toLowerCase();
      filtered = filtered.filter((r) => (r.topics ?? []).some((x) => x.toLowerCase() === t));
    }
    if (query) {
      const q = query.toLowerCase();
      filtered = filtered.filter(
        (r) =>
          r.full_name.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          (r.description ?? '').toLowerCase().includes(q) ||
          (r.topics ?? []).some((x) => x.toLowerCase().includes(q))
      );
    }
    return { owner, totalCount, total: filtered.length, items: filtered };
  }

  async getDetails(fullName, { refresh = false } = {}) {
    if (!fullName || !REPO_SLUG_RE.test(fullName) || fullName.includes('..')) {
      throw new Error('Invalid repository slug: expected owner/repo');
    }
    return this.#withCache(`detail:${fullName}`, refresh, async () => {
      if (this.#mock) {
        const hit = MOCK_OWNED_REPOS.find((r) => r.full_name.toLowerCase() === fullName.toLowerCase());
        const base = hit ?? { ...MOCK_OWNED_REPOS[0], full_name: fullName, name: fullName.split('/')[1] };
        return { ...base, readinessScore: scoreRepoReadiness(base) };
      }

      const cachedAll = await this.#fetchAllOwned({ refresh: false });
      const inOwned = cachedAll.items.find((r) => r.full_name.toLowerCase() === fullName.toLowerCase());
      if (inOwned && !refresh) return inOwned;

      const r = await this.#runRest(`/repos/${fullName}`);
      const detail = {
        name: sanitizeText(r.name, 120),
        full_name: sanitizeText(r.full_name, 200),
        html_url: r.html_url ?? '',
        description: sanitizeText(r.description),
        isPrivate: Boolean(r.private),
        isFork: Boolean(r.fork),
        isArchived: Boolean(r.archived),
        isTemplate: Boolean(r.is_template),
        stargazers_count: r.stargazers_count ?? 0,
        forks_count: r.forks_count ?? 0,
        pushed_at: r.pushed_at ?? '',
        updated_at: r.updated_at ?? r.pushed_at ?? '',
        language: r.language ?? null,
        languageColor: null,
        license: r.license?.spdx_id ?? null,
        licenseName: r.license?.name ?? null,
        topics: Array.isArray(r.topics) ? r.topics : [],
        openIssues: r.open_issues_count ?? 0,
        openPrs: 0,
        hasReadme: inOwned?.hasReadme ?? true,
        recentCommits: inOwned?.recentCommits ?? []
      };
      return { ...detail, readinessScore: scoreRepoReadiness(detail) };
    });
  }

  async auditPortfolio({ owner, includeForks = true, refresh = false } = {}) {
    if (owner && !OWNER_RE.test(owner)) {
      throw new Error('Invalid GitHub owner handle');
    }
    const raw = await this.#fetchAllOwned({ refresh });
    const scoped = includeForks ? raw.items : raw.items.filter((r) => !r.isFork);
    const repos = scoped.map((r) => ({
      name: r.name,
      full_name: r.full_name,
      isPrivate: r.isPrivate,
      isFork: r.isFork,
      isArchived: r.isArchived,
      isTemplate: r.isTemplate,
      language: r.language,
      license: r.license,
      hasReadme: r.hasReadme,
      stargazers_count: r.stargazers_count,
      pushed_at: r.pushed_at,
      readinessScore: r.readinessScore,
      missing: getMissingItems(r)
    }));
    const gaps = repos.filter((r) => r.readinessScore < 10);
    const averageReadiness = repos.length
      ? Number((repos.reduce((sum, r) => sum + r.readinessScore, 0) / repos.length).toFixed(2))
      : 0;

    return {
      owner: owner ?? raw.owner,
      totalRepos: repos.length,
      publicCount: repos.filter((r) => !r.isPrivate).length,
      privateCount: repos.filter((r) => r.isPrivate).length,
      forkCount: repos.filter((r) => r.isFork).length,
      archivedCount: repos.filter((r) => r.isArchived).length,
      averageReadiness,
      gapCount: gaps.length,
      gaps,
      repos
    };
  }

  async languageSummary({ refresh = false } = {}) {
    const raw = await this.#fetchAllOwned({ refresh });
    const byLang = new Map();
    for (const r of raw.items) {
      const lang = r.language || 'Unknown';
      const cur = byLang.get(lang) ?? { language: lang, color: r.languageColor ?? '#8b949e', count: 0, stars: 0 };
      cur.count++;
      cur.stars += r.stargazers_count ?? 0;
      byLang.set(lang, cur);
    }
    const languages = [...byLang.values()].sort((a, b) => b.count - a.count || a.language.localeCompare(b.language));
    return {
      owner: raw.owner,
      totalRepos: raw.items.length,
      publicCount: raw.items.filter((r) => !r.isPrivate).length,
      privateCount: raw.items.filter((r) => r.isPrivate).length,
      sourcesCount: raw.items.filter((r) => !r.isFork).length,
      forksCount: raw.items.filter((r) => r.isFork).length,
      archivedCount: raw.items.filter((r) => r.isArchived).length,
      templatesCount: raw.items.filter((r) => r.isTemplate).length,
      languages
    };
  }
}

/**
 * Safely resolve and persist repo triage draft markdown strictly within scratchRoot.
 * Prevents path traversal (`..`), null bytes, and external symlinks.
 */
export async function saveRepoTriageDraft({ decisions = [], filename = 'repo-triage.md', scratchRoot }) {
  if (!scratchRoot) throw new Error('scratchRoot is required');
  if (!Array.isArray(decisions)) throw new Error('decisions must be an array');
  if (typeof filename !== 'string' || filename.includes('..') || path.isAbsolute(filename) || !/^[A-Za-z0-9_.-]+\.(md|json)$/.test(filename)) {
    throw new Error('Invalid draft filename: traversal or disallowed characters rejected');
  }

  await fsp.mkdir(scratchRoot, { recursive: true });
  const realRoot = fs.realpathSync(scratchRoot);
  const resolved = path.resolve(realRoot, filename);
  if (resolved !== realRoot && !resolved.startsWith(realRoot + path.sep)) {
    throw new Error('Path traversal rejected: escapes scratch directory');
  }

  const lines = [
    '# RepoForge Triage Draft',
    `Updated: ${new Date().toISOString()}`,
    '',
    '| Repo | Mode | Action | Note |',
    '|---|---|---|---|',
    ...decisions.map((d) => {
      const repo = sanitizeText(d.fullName, 120);
      const mode = sanitizeText(d.mode ?? 'audit', 40);
      const act = sanitizeText(d.action, 40);
      const note = sanitizeText(d.note ?? '', 200);
      return `| ${repo} | ${mode} | ${act} | ${note} |`;
    })
  ];
  await fsp.writeFile(resolved, lines.join('\n') + '\n', 'utf8');
  return { saved: decisions.length, file: resolved };
}
