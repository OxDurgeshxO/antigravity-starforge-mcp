/**
 * src/core/github-stars.mjs
 * Pure domain layer: GitHub GraphQL star lists, starred repos, non-fork portfolio audit,
 * LRU caching, and workspace-contained triage draft persistence.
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
const DAY_MS = 24 * 60 * 60 * 1000;
const REPO_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const OWNER_RE = /^[A-Za-z0-9-]+$/;

function isStaleDate(iso, thresholdDays = 730) {
  if (!iso) return false;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return false;
  return (Date.now() - ts) / DAY_MS > thresholdDays;
}

function resolveContainedFile(rootDir, filename, allowedRe = /^[A-Za-z0-9_.-]+\.(md|json)$/) {
  if (!rootDir) throw new Error('scratchRoot is required');
  if (typeof filename !== 'string' || filename.includes('..') || path.isAbsolute(filename) || !allowedRe.test(filename)) {
    throw new Error('Invalid draft filename: traversal or disallowed characters rejected');
  }
  fs.mkdirSync(rootDir, { recursive: true });
  const realRoot = fs.realpathSync(rootDir);
  const resolved = path.resolve(realRoot, filename);
  if (resolved !== realRoot && !resolved.startsWith(realRoot + path.sep)) {
    throw new Error('Path traversal rejected: escapes scratch directory');
  }
  return resolved;
}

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

export const MOCK_LISTS = [
  { id: 'list_1', name: 'skills', description: 'Agentic skills and MCP references', isPrivate: false, itemCount: 2, items: [
    { full_name: 'modelcontextprotocol/servers', language: 'TypeScript', topics: ['mcp', 'ai'], stargazers_count: 5000, description: 'Official MCP servers', html_url: 'https://github.com/modelcontextprotocol/servers', pushed_at: '2026-11-20T00:00:00Z', latestRelease: null },
    { full_name: 'github/github-mcp-server', language: 'Go', topics: ['mcp', 'github'], stargazers_count: 14000, description: 'GitHub MCP Server', html_url: 'https://github.com/github/github-mcp-server', pushed_at: '2026-11-21T00:00:00Z', latestRelease: { tagName: 'v1.4.0', publishedAt: new Date().toISOString() } }
  ]},
  { id: 'list_2', name: '26nov', description: 'Chrome extension & design extractors', isPrivate: false, itemCount: 1, items: [
    { full_name: 'Manavarya09/design-extract', language: 'JavaScript', topics: ['chrome-extension', 'design-tokens'], stargazers_count: 1200, description: 'Design system extractor extension', html_url: 'https://github.com/Manavarya09/design-extract', pushed_at: '2026-11-26T00:00:00Z', latestRelease: null }
  ]},
  { id: 'list_3', name: 'TO BE REMOVED', description: 'Empty cleanup bucket', isPrivate: true, itemCount: 0, items: [] }
];

export const MOCK_REPOS = [
  ...MOCK_LISTS[0].items.map((r, i) => ({ id: i + 1, listName: 'skills', ...r })),
  ...MOCK_LISTS[1].items.map((r, i) => ({ id: i + 10, listName: '26nov', ...r })),
  { id: 20, listName: null, full_name: 'evanw/esbuild', language: 'Go', topics: ['bundler', 'build', 'cli'], stargazers_count: 38000, description: 'Fast JS bundler', html_url: 'https://github.com/evanw/esbuild', pushed_at: '2026-11-18T00:00:00Z', latestRelease: { tagName: 'v0.28.2', publishedAt: new Date(Date.now() - 2 * DAY_MS).toISOString() } }
];

export const MOCK_OWNED_REPOS = [
  { name: 'mini-redis', isPrivate: false, isArchived: false, isFork: false, stargazers_count: 4, description: 'TypeScript RESP2 wire-protocol TCP server', primaryLanguage: { name: 'TypeScript' }, licenseInfo: { spdxId: 'MIT' }, pushedAt: '2026-11-22T10:33:24Z', hasReadme: true },
  { name: 'RoleRadar', isPrivate: false, isArchived: false, isFork: false, stargazers_count: 2, description: 'Job telemetry & role radar', primaryLanguage: { name: 'TypeScript' }, licenseInfo: { spdxId: 'MIT' }, pushedAt: '2026-11-22T13:53:44Z', hasReadme: true },
  { name: 'ROLEFIT', isPrivate: true, isArchived: true, isFork: false, stargazers_count: 0, description: 'Duplicate archived trial', primaryLanguage: { name: 'TypeScript' }, licenseInfo: null, pushedAt: '2026-09-09T09:55:52Z', hasReadme: false },
  { name: 'composio', isPrivate: false, isArchived: false, isFork: true, stargazers_count: 0, description: 'Fork', primaryLanguage: { name: 'Python' }, licenseInfo: { spdxId: 'MIT' }, pushedAt: '2026-11-18T10:06:37Z', hasReadme: true }
];

/** Zero-dependency BM25 + substring ranking over starred repo metadata */
export function bm25RankStars(items = [], query = '') {
  const q = String(query).trim().toLowerCase();
  if (!q) return items;
  const terms = q.split(/[^a-z0-9]+/).filter(Boolean);
  if (!terms.length) return items;

  const docs = items.map((r) => {
    const text = `${r.full_name} ${r.description ?? ''} ${r.language ?? ''} ${(r.topics ?? []).join(' ')}`.toLowerCase();
    const tokens = text.split(/[^a-z0-9]+/).filter(Boolean);
    const freq = new Map();
    for (const tok of tokens) freq.set(tok, (freq.get(tok) ?? 0) + 1);
    return { item: r, text, len: tokens.length || 1, freq };
  });

  const avgLen = docs.reduce((s, d) => s + d.len, 0) / (docs.length || 1);
  const k1 = 1.5;
  const b = 0.75;
  const scored = [];
  for (const d of docs) {
    let score = d.text.includes(q) ? 3.0 : 0;
    for (const term of terms) {
      const df = docs.filter((x) => x.freq.has(term) || x.text.includes(term)).length;
      if (!df) continue;
      const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
      const tf = d.freq.get(term) ?? (d.text.includes(term) ? 0.5 : 0);
      if (tf > 0) {
        score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (d.len / avgLen))));
      }
    }
    if (score > 0) scored.push({ item: d.item, score });
  }
  return scored.sort((a, b) => b.score - a.score).map((x) => x.item);
}

/** Suggest matching Star Lists for uncategorized starred repositories */
export function suggestStarLists(items = [], lists = []) {
  const activeLists = lists.filter((l) => l.name && !/remove/i.test(l.name));
  const listKeywords = activeLists.map((l) => {
    const tokens = new Set(
      `${l.name} ${l.description ?? ''}`.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1)
    );
    if (/skill/i.test(l.name)) ['mcp', 'agent', 'ai', 'llm', 'prompt', 'cli'].forEach((k) => tokens.add(k));
    if (/ui|design|front/i.test(`${l.name} ${l.description ?? ''}`)) ['css', 'react', 'chrome', 'extension', 'design'].forEach((k) => tokens.add(k));
    if (/tool|util|dev/i.test(`${l.name} ${l.description ?? ''}`)) ['bundler', 'build', 'cli', 'go', 'rust'].forEach((k) => tokens.add(k));
    return { name: l.name, tokens };
  });

  const suggestions = [];
  for (const repo of items) {
    const hayTokens = `${repo.full_name} ${repo.description ?? ''} ${repo.language ?? ''} ${(repo.topics ?? []).join(' ')}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    const matches = [];
    for (const lk of listKeywords) {
      const hits = hayTokens.filter((t) => lk.tokens.has(t));
      if (hits.length > 0) matches.push({ name: lk.name, score: hits.length, matched: [...new Set(hits)] });
    }
    matches.sort((a, b) => b.score - a.score);
    if (matches.length) {
      suggestions.push({
        full_name: repo.full_name,
        suggestedLists: matches.slice(0, 2).map((m) => m.name),
        reason: matches[0].matched.slice(0, 3).join(', ')
      });
    }
  }
  return suggestions;
}

/** Strip ASCII control chars from untrusted GitHub API text */
export function sanitizeText(value, maxLen = 400) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

/** Score non-fork repo portfolio readiness 0..10 */
export function scoreRepoReadiness(repo) {
  let score = 0;
  if (repo.description && repo.description.length > 10) score += 2;
  if (repo.hasReadme !== false) score += 2;
  if (repo.licenseInfo?.spdxId) score += 2;
  if (repo.primaryLanguage?.name || repo.language) score += 2;
  if (!repo.isArchived) score += 2;
  return score;
}

export class GitHubStars {
  #token;
  #mock;
  #cache = new LRUCache();
  #ghRunner;

  constructor({ token = process.env.GITHUB_TOKEN ?? '', _mock = false, _ghRunner } = {}) {
    this.#mock = Boolean(_mock || process.env.STARFORGE_MOCK === '1');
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
          'User-Agent': 'antigravity-starforge-mcp'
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
      if (typeof v === 'number') args.push('-F', `${k}=${v}`);
      else args.push('-f', `${k}=${String(v)}`);
    }
    const { stdout } = await this.#ghRunner(args);
    const json = JSON.parse(stdout);
    if (json.errors?.length) throw new Error(json.errors[0].message);
    return json.data;
  }

  async #runRest(apiPath, { method = 'GET', body } = {}) {
    if (this.#token) {
      const res = await fetch(`https://api.github.com${apiPath}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.#token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'antigravity-starforge-mcp',
          ...(body ? { 'Content-Type': 'application/json' } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      if (!res.ok) throw new Error(`GitHub API ${res.status}`);
      return res.json();
    }
    const { stdout } = await this.#ghRunner(['api', apiPath]);
    return JSON.parse(stdout);
  }

  async listCollections({ refresh = false } = {}) {
    return this.#withCache('collections:all', refresh, async () => {
      if (this.#mock) {
        return {
          lists: MOCK_LISTS.map(({ id, name, description, isPrivate, itemCount }) => ({
            id, name, description: sanitizeText(description), isPrivate, itemCount
          })),
          totalLists: MOCK_LISTS.length
        };
      }

      const data = await this.#runGraphql(`
        query {
          viewer {
            lists(first: 50) {
              nodes { id name description isPrivate items { totalCount } }
            }
          }
        }
      `);
      const nodes = data?.viewer?.lists?.nodes ?? [];
      const lists = nodes.map((n) => ({
        id: n.id,
        name: sanitizeText(n.name, 100),
        description: sanitizeText(n.description),
        isPrivate: Boolean(n.isPrivate),
        itemCount: n.items?.totalCount ?? 0
      }));
      return { lists, totalLists: lists.length };
    });
  }

  async getListItems(listName, { first = 50, refresh = false } = {}) {
    if (!listName || typeof listName !== 'string') throw new Error('listName is required');
    const cleanName = listName.trim();
    return this.#withCache(`list-items:${cleanName}:${first}`, refresh, async () => {
      if (this.#mock) {
        const found = MOCK_LISTS.find((l) => l.name.toLowerCase() === cleanName.toLowerCase());
        const items = (found?.items ?? []).slice(0, first).map((r) => ({
          ...r,
          description: sanitizeText(r.description)
        }));
        return { listName: cleanName, items, total: items.length };
      }

      const data = await this.#runGraphql(`
        query($first: Int!) {
          viewer {
            lists(first: 50) {
              nodes {
                name
                items(first: $first) {
                  nodes {
                    ... on Repository {
                      nameWithOwner
                      description
                      url
                      stargazerCount
                      pushedAt
                      primaryLanguage { name }
                      repositoryTopics(first: 8) { nodes { topic { name } } }
                    }
                  }
                }
              }
            }
          }
        }
      `, { first });

      const target = (data?.viewer?.lists?.nodes ?? []).find(
        (n) => n.name?.toLowerCase() === cleanName.toLowerCase()
      );
      const items = (target?.items?.nodes ?? [])
        .filter((r) => r?.nameWithOwner)
        .map((r) => ({
          full_name: r.nameWithOwner,
          description: sanitizeText(r.description),
          html_url: r.url,
          stargazers_count: r.stargazerCount ?? 0,
          pushed_at: r.pushedAt ?? '',
          language: r.primaryLanguage?.name ?? null,
          topics: (r.repositoryTopics?.nodes ?? []).map((t) => t.topic?.name).filter(Boolean)
        }));
      return { listName: cleanName, items, total: items.length };
    });
  }

  async listStarred({ page = 1, perPage = 30, refresh = false } = {}) {
    return this.#withCache(`starred:${page}:${perPage}`, refresh, async () => {
      if (this.#mock) {
        const start = (page - 1) * perPage;
        const items = MOCK_REPOS.slice(start, start + perPage);
        return { items, total: MOCK_REPOS.length, hasMore: start + perPage < MOCK_REPOS.length };
      }

      const raw = await this.#runRest(`/user/starred?page=${page}&per_page=${perPage}`);
      const items = raw.map((r) => ({
        id: r.id,
        full_name: r.full_name,
        language: r.language ?? null,
        topics: Array.isArray(r.topics) ? r.topics : [],
        stargazers_count: r.stargazers_count ?? 0,
        description: sanitizeText(r.description),
        html_url: r.html_url,
        pushed_at: r.pushed_at ?? '',
        isArchived: Boolean(r.archived),
        isStale: isStaleDate(r.pushed_at, 730)
      }));
      return { items, total: items.length, hasMore: items.length === perPage };
    });
  }

  async listAllStarred({ maxPages = 5, perPage = 100, refresh = false } = {}) {
    return this.#withCache(`starred:all:${maxPages}:${perPage}`, refresh, async () => {
      if (this.#mock) {
        const items = MOCK_REPOS.map((r) => ({
          ...r,
          isArchived: Boolean(r.isArchived),
          isStale: isStaleDate(r.pushed_at, 730)
        }));
        return { items, total: items.length, pagesFetched: 1 };
      }
      const items = [];
      let pagesFetched = 0;
      for (let page = 1; page <= maxPages; page++) {
        const res = await this.listStarred({ page, perPage, refresh });
        pagesFetched++;
        items.push(...res.items);
        if (!res.hasMore) break;
      }
      return { items, total: items.length, pagesFetched };
    });
  }

  async search({ language, topic, query, refresh = false } = {}) {
    const { items: allItems } = this.#mock
      ? { items: MOCK_REPOS.map((r) => ({ ...r, isArchived: Boolean(r.isArchived), isStale: isStaleDate(r.pushed_at, 730) })) }
      : await this.listAllStarred({ maxPages: 5, perPage: 100, refresh });
    let filtered = allItems;
    if (language) {
      filtered = filtered.filter((r) => (r.language ?? '').toLowerCase() === language.toLowerCase());
    }
    if (topic) {
      filtered = filtered.filter((r) => (r.topics ?? []).includes(topic));
    }
    if (query) {
      filtered = bm25RankStars(filtered, query);
    }
    return { items: filtered, total: filtered.length };
  }

  async getDetails(fullName, { refresh = false } = {}) {
    if (!fullName || !REPO_SLUG_RE.test(fullName) || fullName.includes('..')) {
      throw new Error('Invalid repository slug: expected owner/repo');
    }
    return this.#withCache(`detail:${fullName}`, refresh, async () => {
      if (this.#mock) {
        return MOCK_REPOS.find((r) => r.full_name === fullName) ?? {
          ...MOCK_REPOS[0],
          full_name: fullName
        };
      }

      const r = await this.#runRest(`/repos/${fullName}`);
      return {
        id: r.id,
        full_name: r.full_name,
        description: sanitizeText(r.description),
        language: r.language ?? null,
        topics: Array.isArray(r.topics) ? r.topics : [],
        stargazers_count: r.stargazers_count ?? 0,
        html_url: r.html_url,
        pushed_at: r.pushed_at ?? ''
      };
    });
  }

  async auditNonForks(owner = 'OxDurgeshxO', { refresh = false } = {}) {
    if (!OWNER_RE.test(owner)) throw new Error('Invalid GitHub owner handle');
    return this.#withCache(`audit:${owner}`, refresh, async () => {
      let repos;
      if (this.#mock) {
        repos = MOCK_OWNED_REPOS;
      } else {
        const data = await this.#runGraphql(`
          query($owner: String!) {
            user(login: $owner) {
              repositories(first: 40, orderBy: { field: PUSHED_AT, direction: DESC }) {
                nodes {
                  name isPrivate isArchived isFork stargazerCount description pushedAt
                  primaryLanguage { name }
                  licenseInfo { spdxId }
                  readme: object(expression: "HEAD:README.md") { ... on Blob { byteSize } }
                }
              }
            }
          }
        `, { owner });
        repos = (data?.user?.repositories?.nodes ?? []).map((r) => ({
          name: r.name,
          isPrivate: Boolean(r.isPrivate),
          isArchived: Boolean(r.isArchived),
          isFork: Boolean(r.isFork),
          stargazers_count: r.stargazerCount ?? 0,
          description: sanitizeText(r.description),
          primaryLanguage: r.primaryLanguage,
          licenseInfo: r.licenseInfo,
          pushedAt: r.pushedAt,
          hasReadme: Boolean(r.readme?.byteSize > 0)
        }));
      }

      const nonForks = repos
        .filter((r) => !r.isFork)
        .map((r) => ({
          name: r.name,
          isPrivate: r.isPrivate,
          isArchived: r.isArchived,
          language: r.primaryLanguage?.name ?? null,
          license: r.licenseInfo?.spdxId ?? null,
          hasReadme: Boolean(r.hasReadme),
          stargazers_count: r.stargazers_count ?? 0,
          pushedAt: r.pushedAt,
          readinessScore: scoreRepoReadiness(r)
        }));

      return {
        owner,
        totalOwned: repos.length,
        nonForkCount: nonForks.length,
        activeCount: nonForks.filter((r) => !r.isArchived).length,
        repos: nonForks
      };
    });
  }

  async assignStarList({ fullName, listNames = [], confirm = false } = {}) {
    if (confirm !== true) {
      throw new Error('Confirmation required: pass confirm=true to mutate GitHub star lists');
    }
    if (!fullName || !REPO_SLUG_RE.test(fullName) || fullName.includes('..')) {
      throw new Error('Invalid repository slug: expected owner/repo');
    }
    if (!Array.isArray(listNames)) throw new Error('listNames must be an array');
    const [owner, name] = fullName.split('/');

    if (this.#mock) {
      this.clearCache();
      return { ok: true, mock: true, fullName, assignedLists: listNames };
    }

    const meta = await this.#runGraphql(`
      query($owner: String!, $name: String!) {
        repository(owner: $owner, name: $name) { id }
        viewer { lists(first: 50) { nodes { id name } } }
      }
    `, { owner, name });

    const itemId = meta?.repository?.id;
    if (!itemId) throw new Error(`Repository not found: ${fullName}`);
    const allNodes = meta?.viewer?.lists?.nodes ?? [];
    const wanted = new Set(listNames.map((n) => String(n).trim().toLowerCase()));
    const listIds = allNodes.filter((n) => wanted.has(n.name.toLowerCase())).map((n) => n.id);

    await this.#runGraphql(`
      mutation($itemId: ID!, $listIds: [ID!]!) {
        updateUserListsForItem(input: { itemId: $itemId, listIds: $listIds }) {
          lists { id name }
        }
      }
    `, { itemId, listIds });

    this.clearCache();
    return { ok: true, fullName, assignedLists: listNames, matchedListIds: listIds };
  }

  async getDailyDelta({ dataRoot, refresh = false } = {}) {
    const { items, total } = await this.listAllStarred({ refresh });
    const staleRepos = items.filter((r) => r.isStale).map((r) => r.full_name);
    let prevItems = [];
    let snapshotFile = null;
    if (dataRoot) {
      snapshotFile = resolveContainedFile(dataRoot, 'stars-snapshot.json');
      try {
        const raw = await fsp.readFile(snapshotFile, 'utf8');
        prevItems = JSON.parse(raw)?.items ?? [];
      } catch {}
    }
    const delta = computeStarSnapshotDelta(prevItems, items);
    const updatedAt = new Date().toISOString();
    if (snapshotFile) {
      await fsp.writeFile(snapshotFile, JSON.stringify({ updatedAt, total, items }, null, 2), 'utf8');
      const histFile = resolveContainedFile(dataRoot, 'stars-history.jsonl', /^[A-Za-z0-9_.-]+\.(md|json|jsonl)$/);
      await fsp.appendFile(histFile, JSON.stringify({ date: updatedAt, totalStars: total, staleCount: staleRepos.length }) + '\n', 'utf8');
    }
    return {
      totalStars: total,
      previousTotal: prevItems.length,
      delta,
      staleRepos,
      updatedAt
    };
  }

  async getReleaseRadar({ days = 30, refresh = false } = {}) {
    return this.#withCache(`release-radar:${days}`, refresh, async () => {
      const cutoff = Date.now() - days * DAY_MS;
      let repos = [];
      if (this.#mock) {
        repos = MOCK_REPOS.filter((r) => r.latestRelease?.publishedAt);
      } else {
        let cursor = null;
        for (let page = 0; page < 3; page++) {
          const data = await this.#runGraphql(`
            query($cursor: String) {
              viewer {
                starredRepositories(first: 100, after: $cursor, orderBy: { field: STARRED_AT, direction: DESC }) {
                  pageInfo { hasNextPage endCursor }
                  nodes {
                    nameWithOwner
                    url
                    description
                    stargazerCount
                    primaryLanguage { name }
                    latestRelease { tagName publishedAt }
                  }
                }
              }
            }
          `, cursor ? { cursor } : {});
          const conn = data?.viewer?.starredRepositories;
          const nodes = conn?.nodes ?? [];
          repos.push(...nodes.map((n) => ({
            full_name: n.nameWithOwner,
            html_url: n.url,
            description: sanitizeText(n.description),
            stargazers_count: n.stargazerCount ?? 0,
            language: n.primaryLanguage?.name ?? null,
            latestRelease: n.latestRelease?.tagName
              ? { tagName: sanitizeText(n.latestRelease.tagName, 60), publishedAt: n.latestRelease.publishedAt ?? '' }
              : null
          })));
          if (!conn?.pageInfo?.hasNextPage || !conn?.pageInfo?.endCursor) break;
          cursor = conn.pageInfo.endCursor;
        }
      }

      const releases = repos
        .filter((r) => {
          const ts = Date.parse(r.latestRelease?.publishedAt ?? '');
          return !Number.isNaN(ts) && ts >= cutoff;
        })
        .sort((a, b) => String(b.latestRelease.publishedAt).localeCompare(String(a.latestRelease.publishedAt)));

      return { totalChecked: repos.length, days, releases };
    });
  }
}

export async function loadStarTrendHistory({ filename = 'stars-history.jsonl', dataRoot } = {}) {
  if (!dataRoot) return { entries: [], starDelta: 0 };
  const resolved = resolveContainedFile(dataRoot, filename, /^[A-Za-z0-9_.-]+\.(md|json|jsonl)$/);
  try {
    const raw = await fsp.readFile(resolved, 'utf8');
    const entries = raw
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .slice(-90);
    const len = entries.length;
    const starDelta = len >= 2 ? (entries[len - 1].totalStars ?? 0) - (entries[len - 2].totalStars ?? 0) : 0;
    return { entries, starDelta };
  } catch (err) {
    if (err?.code === 'ENOENT') return { entries: [], starDelta: 0 };
    throw err;
  }
}

export function computeStarSnapshotDelta(prevItems = [], nextItems = []) {
  const prevMap = new Map(prevItems.map((r) => [r.full_name, r]));
  const nextMap = new Map(nextItems.map((r) => [r.full_name, r]));
  const added = [];
  const removed = [];
  const starChanges = [];

  for (const [slug, item] of nextMap) {
    if (!prevMap.has(slug)) {
      added.push(slug);
    } else {
      const prev = prevMap.get(slug);
      if ((prev.stargazers_count ?? 0) !== (item.stargazers_count ?? 0)) {
        starChanges.push({
          full_name: slug,
          from: prev.stargazers_count ?? 0,
          to: item.stargazers_count ?? 0
        });
      }
    }
  }
  for (const slug of prevMap.keys()) {
    if (!nextMap.has(slug)) removed.push(slug);
  }
  const staleCount = nextItems.filter((r) => r.isStale || isStaleDate(r.pushed_at, 730)).length;
  return { added, removed, starChanges, staleCount };
}

/**
 * Safely resolve and persist triage draft markdown + JSON state strictly within scratchRoot.
 * Prevents path traversal (`..`), null bytes, and external symlinks.
 */
export async function saveTriageDraft({ decisions = [], filename = 'triage-draft.md', scratchRoot }) {
  if (!Array.isArray(decisions)) throw new Error('decisions must be an array');
  const resolved = resolveContainedFile(scratchRoot, filename);
  const statePath = resolveContainedFile(scratchRoot, 'triage-state.json');

  const counts = { keep: 0, explore: 0, archive: 0, remove: 0 };
  const cleanDecisions = decisions.map((d) => {
    const fullName = sanitizeText(d.fullName, 120);
    const mode = sanitizeText(d.mode ?? 'utility', 40);
    const action = sanitizeText(d.action, 40);
    const note = sanitizeText(d.note ?? '', 200);
    if (action in counts) counts[action]++;
    return { fullName, mode, action, note };
  });

  const updatedAt = new Date().toISOString();
  const lines = [
    '# StarForge Triage Draft',
    `Updated: ${updatedAt}`,
    `Summary: keep=${counts.keep}, explore=${counts.explore}, archive=${counts.archive}, remove=${counts.remove}`,
    '',
    '| Repo | Mode | Action | Note |',
    '|---|---|---|---|',
    ...cleanDecisions.map((d) => `| ${d.fullName} | ${d.mode} | ${d.action} | ${d.note} |`)
  ];
  await fsp.writeFile(resolved, lines.join('\n') + '\n', 'utf8');
  await fsp.writeFile(statePath, JSON.stringify({ updatedAt, decisions: cleanDecisions }, null, 2), 'utf8');
  return { saved: cleanDecisions.length, file: resolved, counts };
}

export async function loadTriageDraft({ filename = 'triage-state.json', scratchRoot }) {
  const resolved = resolveContainedFile(scratchRoot, filename);
  try {
    const raw = await fsp.readFile(resolved, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      updatedAt: parsed?.updatedAt ?? null,
      decisions: Array.isArray(parsed?.decisions) ? parsed.decisions : []
    };
  } catch (err) {
    if (err?.code === 'ENOENT') return { updatedAt: null, decisions: [] };
    throw err;
  }
}
