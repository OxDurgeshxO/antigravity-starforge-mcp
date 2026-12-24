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
      // gh builds a JSON array from repeated key[]=value fields; a bare key[] is an empty array
      if (Array.isArray(v)) args.push(...(v.length ? v.flatMap((x) => ['-f', `${k}[]=${x}`]) : ['-f', `${k}[]`]));
      else if (typeof v === 'number') args.push('-F', `${k}=${v}`);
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
        isStale: isStaleDate(r.pushed_at, 730),
        license: r.license?.spdx_id ?? null,
        default_branch: r.default_branch ?? null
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

  /** Every star list of the viewer, with whether it holds the repo. Reads all pages, since a missed one would lose data on write. */
  async #loadListMembership(fullName) {
    if (this.#mock) {
      return {
        itemId: fullName,
        lists: MOCK_LISTS.map(({ id, name, items }) => ({ id, name, hasRepo: items.some((r) => r.full_name === fullName) }))
      };
    }

    const [owner, name] = fullName.split('/');
    const lists = [];
    let itemId;
    let cursor;
    do {
      const data = await this.#runGraphql(`
        query($owner: String!, $name: String!, $cursor: String) {
          repository(owner: $owner, name: $name) { id }
          viewer {
            lists(first: 50, after: $cursor) {
              pageInfo { hasNextPage endCursor }
              nodes {
                id name
                items(first: 100) { pageInfo { hasNextPage endCursor } nodes { ... on Repository { id } } }
              }
            }
          }
        }
      `, { owner, name, ...(cursor ? { cursor } : {}) });
      itemId = data?.repository?.id;
      if (!itemId) throw new Error(`Repository not found: ${fullName}`);
      const page = data.viewer?.lists;
      if (!page?.nodes) throw new Error('Could not read current star lists; nothing was changed');
      for (const list of page.nodes) {
        let items = list.items;
        let hasRepo = false;
        for (;;) {
          if (!items?.nodes) throw new Error(`Could not read star list "${list.name}"; nothing was changed`);
          hasRepo = items.nodes.some((n) => n?.id === itemId);
          if (hasRepo || !items.pageInfo?.hasNextPage) break;
          const more = await this.#runGraphql(`
            query($listId: ID!, $cursor: String) {
              node(id: $listId) {
                ... on UserList {
                  items(first: 100, after: $cursor) { pageInfo { hasNextPage endCursor } nodes { ... on Repository { id } } }
                }
              }
            }
          `, { listId: list.id, cursor: items.pageInfo.endCursor });
          items = more?.node?.items;
        }
        lists.push({ id: list.id, name: sanitizeText(list.name, 100), hasRepo });
      }
      cursor = page.pageInfo?.hasNextPage ? page.pageInfo.endCursor : null;
    } while (cursor);
    return { itemId, lists };
  }

  /**
   * Add a repo to star lists, keeping the lists it is already in. Lists are only left when named in removeFromLists.
   * GitHub's mutation replaces the full set, so the current set is read first and unknown names are refused.
   */
  async assignStarList({ fullName, listNames = [], removeFromLists = [], confirm = false, dryRun = false } = {}) {
    if (confirm !== true && !dryRun) {
      throw new Error('Confirmation required: pass confirm=true to mutate GitHub star lists');
    }
    if (!fullName || !REPO_SLUG_RE.test(fullName) || fullName.includes('..')) {
      throw new Error('Invalid repository slug: expected owner/repo');
    }
    if (!Array.isArray(listNames)) throw new Error('listNames must be an array');
    if (!Array.isArray(removeFromLists)) throw new Error('removeFromLists must be an array');
    if (!listNames.length && !removeFromLists.length) {
      throw new Error('Name at least one list in listNames or removeFromLists');
    }

    const { itemId, lists } = await this.#loadListMembership(fullName);
    const key = (n) => sanitizeText(String(n), 100).toLowerCase();
    const resolve = (names) => names.map((n) => {
      const found = lists.filter((l) => key(l.name) === key(n));
      if (found.length === 1) return found[0];
      const problem = found.length ? 'Ambiguous' : 'Unknown';
      throw new Error(`${problem} star list "${n}"; nothing was changed. Available lists: ${lists.map((l) => l.name).join(', ')}`);
    });
    const add = new Set(resolve(listNames));
    const remove = new Set(resolve(removeFromLists));
    const both = [...add].find((l) => remove.has(l));
    if (both) throw new Error(`Star list "${both.name}" is in both listNames and removeFromLists; nothing was changed`);

    const before = lists.filter((l) => l.hasRepo);
    const target = lists.filter((l) => (l.hasRepo || add.has(l)) && !remove.has(l));
    const changed = target.length !== before.length || target.some((l) => !l.hasRepo);
    let after = target;
    if (changed && !this.#mock && !dryRun) {
      const res = await this.#runGraphql(`
        mutation($itemId: ID!, $listIds: [ID!]!) {
          updateUserListsForItem(input: { itemId: $itemId, listIds: $listIds }) {
            lists { id name }
          }
        }
      `, { itemId, listIds: target.map((l) => l.id) });
      after = res?.updateUserListsForItem?.lists ?? target;
    }

    this.clearCache();
    return {
      ok: !dryRun,
      ...(this.#mock ? { mock: true } : {}),
      fullName,
      changed,
      assignedLists: [...add].map((l) => l.name),
      removedLists: [...remove].map((l) => l.name),
      listsBefore: before.map((l) => l.name),
      listsAfter: after.map((l) => sanitizeText(l.name, 100))
    };
  }

  /**
   * Diff live stars against the stored snapshot. save=false compares without writing anything
   * (used by stars_digest). A drop of more than half the repos is treated as a bad fetch:
   * the snapshot and history are left untouched (ported from star-hub's refresh guard).
   */
  async getDailyDelta({ dataRoot, refresh = false, save = true } = {}) {
    const { items, total } = await this.listAllStarred({ refresh });
    const staleRepos = items.filter((r) => r.isStale).map((r) => r.full_name);
    let prevItems = [];
    let previousUpdatedAt = null;
    let snapshotFile = null;
    if (dataRoot) {
      snapshotFile = resolveContainedFile(dataRoot, 'stars-snapshot.json');
      try {
        const prev = JSON.parse(await fsp.readFile(snapshotFile, 'utf8'));
        prevItems = prev?.items ?? [];
        previousUpdatedAt = prev?.updatedAt ?? null;
      } catch {}
    }
    const delta = computeStarSnapshotDelta(prevItems, items);
    const updatedAt = new Date().toISOString();
    const dropped = prevItems.length >= 10 && total < prevItems.length / 2;
    const guard = dropped
      ? `Snapshot not saved: star count fell from ${prevItems.length} to ${total} (more than half), which looks like a failed fetch.`
      : null;
    const currentEntry = { date: updatedAt, totalStars: total, staleCount: staleRepos.length, stars: starCountMap(items) };
    const history = await loadStarTrendHistory({ dataRoot }).catch(() => ({ entries: [] }));
    const rising = computeRisingRepos([...history.entries, currentEntry], items);
    const saved = Boolean(snapshotFile && save && !dropped);
    if (saved) {
      await fsp.writeFile(snapshotFile, JSON.stringify({ updatedAt, total, items }, null, 2), 'utf8');
      const histFile = resolveContainedFile(dataRoot, 'stars-history.jsonl', /^[A-Za-z0-9_.-]+\.(md|json|jsonl)$/);
      await fsp.appendFile(histFile, JSON.stringify(currentEntry) + '\n', 'utf8');
    }
    return {
      totalStars: total,
      previousTotal: prevItems.length,
      previousUpdatedAt,
      delta,
      rising,
      staleRepos,
      updatedAt,
      saved,
      guard
    };
  }

  /** Flag starred repos with weak trust or maintenance signals (read-only; ported from star-hub's audit). */
  async auditRiskyStars({ maxPages = 3, refresh = false } = {}) {
    return this.#withCache(`risk-audit:${maxPages}`, refresh, async () => {
      let repos = [];
      if (this.#mock) {
        repos = mockRiskRepos();
      } else {
        let cursor = null;
        for (let page = 0; page < maxPages; page++) {
          const data = await this.#runGraphql(`
            query($cursor: String) {
              viewer {
                starredRepositories(first: 100, after: $cursor, orderBy: { field: STARRED_AT, direction: DESC }) {
                  pageInfo { hasNextPage endCursor }
                  nodes {
                    nameWithOwner url createdAt pushedAt isArchived stargazerCount
                    licenseInfo { spdxId }
                    owner {
                      __typename login
                      ... on User { createdAt followers { totalCount } }
                      ... on Organization { createdAt }
                    }
                  }
                }
              }
            }
          `, cursor ? { cursor } : {});
          const conn = data?.viewer?.starredRepositories;
          repos.push(...(conn?.nodes ?? []).filter((n) => n?.nameWithOwner).map((n) => ({
            full_name: n.nameWithOwner,
            html_url: n.url,
            stargazers_count: n.stargazerCount ?? 0,
            repoCreatedAt: n.createdAt ?? null,
            pushed_at: n.pushedAt ?? '',
            isArchived: Boolean(n.isArchived),
            license: n.licenseInfo?.spdxId ?? null,
            ownerType: n.owner?.__typename ?? null,
            ownerCreatedAt: n.owner?.createdAt ?? null,
            ownerFollowers: n.owner?.__typename === 'User' ? (n.owner?.followers?.totalCount ?? 0) : null
          })));
          if (!conn?.pageInfo?.hasNextPage || !conn?.pageInfo?.endCursor) break;
          cursor = conn.pageInfo.endCursor;
        }
      }
      const now = Date.now();
      const flagged = repos
        .map((r) => ({ full_name: r.full_name, html_url: r.html_url, stargazers_count: r.stargazers_count, ...scoreStarRisk(r, now) }))
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score || a.full_name.localeCompare(b.full_name));
      const counts = {};
      for (const r of flagged) for (const f of r.flags) counts[f] = (counts[f] ?? 0) + 1;
      return { totalChecked: repos.length, flaggedCount: flagged.length, counts, flagged };
    });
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

/**
 * Diff two star snapshots. Repos are matched by name, then by GitHub id, so a renamed or
 * transferred repo is reported as a change alert instead of an unstar plus a new star.
 * License and default-branch changes are alerts too (only when both snapshots recorded the field).
 */
export function computeStarSnapshotDelta(prevItems = [], nextItems = []) {
  const prevByName = new Map(prevItems.map((r) => [r.full_name, r]));
  const prevById = new Map(prevItems.filter((r) => r.id != null).map((r) => [r.id, r]));
  const nextNames = new Set(nextItems.map((r) => r.full_name));
  const matchedPrev = new Set();
  const added = [];
  const starChanges = [];
  const alerts = [];
  const newlyArchived = [];

  for (const item of nextItems) {
    let prev = prevByName.get(item.full_name);
    if (!prev && item.id != null) {
      const byId = prevById.get(item.id);
      if (byId && !nextNames.has(byId.full_name)) prev = byId;
    }
    if (!prev) {
      added.push(item.full_name);
      continue;
    }
    matchedPrev.add(prev.full_name);
    if (prev.full_name !== item.full_name) {
      const ownerChanged = prev.full_name.split('/')[0].toLowerCase() !== item.full_name.split('/')[0].toLowerCase();
      alerts.push({ kind: ownerChanged ? 'transferred' : 'renamed', old: prev.full_name, new: item.full_name });
    }
    if ('license' in prev && 'license' in item && (prev.license ?? null) !== (item.license ?? null)) {
      alerts.push({ kind: 'license', old: prev.full_name, new: item.full_name, from: prev.license ?? null, to: item.license ?? null });
    }
    if (prev.default_branch && item.default_branch && prev.default_branch !== item.default_branch) {
      alerts.push({ kind: 'branch', old: prev.full_name, new: item.full_name, from: prev.default_branch, to: item.default_branch });
    }
    if (item.isArchived && !prev.isArchived) newlyArchived.push(item.full_name);
    const from = prev.stargazers_count ?? 0;
    const to = item.stargazers_count ?? 0;
    if (from !== to) starChanges.push({ full_name: item.full_name, from, to });
  }
  const removed = prevItems.filter((r) => !matchedPrev.has(r.full_name)).map((r) => r.full_name);
  const gains = starChanges
    .filter((c) => c.to > c.from)
    .map((c) => ({ full_name: c.full_name, gain: c.to - c.from, stars: c.to }))
    .sort((a, b) => b.gain - a.gain)
    .slice(0, 10);
  const staleCount = nextItems.filter((r) => r.isStale || isStaleDate(r.pushed_at, 730)).length;
  return { added, removed, starChanges, gains, alerts, newlyArchived, staleCount };
}

/** Star count per repo for one history entry, keyed by GitHub id (follows renames) or name. */
function starCountMap(items = []) {
  const out = {};
  for (const r of items) out[r.id != null ? String(r.id) : r.full_name] = r.stargazers_count ?? 0;
  return out;
}

/**
 * Repos that gained the most stars since the previous history entry, with their star series
 * over the last `window` entries. Needs 3 or more entries with per-repo counts, else returns [].
 */
export function computeRisingRepos(entries = [], items = [], { limit = 10, window = 26 } = {}) {
  const snaps = entries.filter((e) => e && e.stars && typeof e.stars === 'object').slice(-window);
  if (snaps.length < 3) return [];
  const before = snaps[snaps.length - 2].stars;
  const latest = snaps[snaps.length - 1].stars;
  return items
    .map((r) => {
      const key = r.id != null ? String(r.id) : r.full_name;
      const a = before[key];
      const b = latest[key];
      return {
        full_name: r.full_name,
        gain: a == null || b == null ? 0 : b - a,
        stars: r.stargazers_count ?? b ?? 0,
        series: snaps.map((s) => s.stars[key] ?? null)
      };
    })
    .filter((r) => r.gain > 0)
    .sort((a, b) => b.gain - a.gain)
    .slice(0, limit);
}

const MONTH_MS = 30.44 * DAY_MS;

/** Risk flags for one starred repo. Trust: young owner, few followers, young repo. Upkeep: archived, no license, stale. */
export function scoreStarRisk(repo, now = Date.now()) {
  const ageMonths = (iso) => {
    const ts = Date.parse(iso ?? '');
    return Number.isNaN(ts) ? null : (now - ts) / MONTH_MS;
  };
  const flags = [];
  const ownerAge = ageMonths(repo.ownerCreatedAt);
  const repoAge = ageMonths(repo.repoCreatedAt);
  if (ownerAge != null && ownerAge < 12) flags.push('young-owner');
  if (repo.ownerType === 'User' && repo.ownerFollowers != null && repo.ownerFollowers < 10) flags.push('few-followers');
  if (repoAge != null && repoAge < 6) flags.push('young-repo');
  if (repo.isArchived) flags.push('archived');
  if (!repo.license) flags.push('no-license');
  if (isStaleDate(repo.pushed_at, 730)) flags.push('stale');
  return {
    flags,
    score: flags.length,
    ownerAgeMonths: ownerAge == null ? null : Math.round(ownerAge * 10) / 10,
    repoAgeMonths: repoAge == null ? null : Math.round(repoAge * 10) / 10,
    ownerFollowers: repo.ownerFollowers ?? null
  };
}

function mockRiskRepos() {
  const ago = (months) => new Date(Date.now() - months * MONTH_MS).toISOString();
  return [
    ...MOCK_REPOS.map((r) => ({
      full_name: r.full_name,
      html_url: r.html_url,
      stargazers_count: r.stargazers_count,
      repoCreatedAt: '2019-01-01T00:00:00Z',
      pushed_at: r.pushed_at,
      isArchived: false,
      license: 'MIT',
      ownerType: 'Organization',
      ownerCreatedAt: '2015-01-01T00:00:00Z',
      ownerFollowers: null
    })),
    {
      full_name: 'fresh-dev/shiny-agent',
      html_url: 'https://github.com/fresh-dev/shiny-agent',
      stargazers_count: 900,
      repoCreatedAt: ago(1),
      pushed_at: ago(0.2),
      isArchived: false,
      license: null,
      ownerType: 'User',
      ownerCreatedAt: ago(3),
      ownerFollowers: 2
    }
  ];
}

const DIGEST_MAX_ITEMS = 15;

/** Repo names become links; anything else is printed with `@` removed so it can't ping anyone. */
function digestLink(name) {
  return REPO_SLUG_RE.test(name) ? `[${name}](https://github.com/${name})` : String(name).replace(/@/g, '');
}

function digestSection(title, items, fmt) {
  if (!items?.length) return [];
  const out = ['', `### ${title} (${items.length})`, ...items.slice(0, DIGEST_MAX_ITEMS).map((x) => `- ${fmt(x)}`)];
  if (items.length > DIGEST_MAX_ITEMS) out.push(`- and ${items.length - DIGEST_MAX_ITEMS} more`);
  return out;
}

const ALERT_TEXT = {
  renamed: (a) => `${a.old} was renamed to ${digestLink(a.new)}`,
  transferred: (a) => `${a.old} moved to a new owner: ${digestLink(a.new)}`,
  license: (a) => `${digestLink(a.new)} license changed: ${a.from ?? 'none'} → ${a.to ?? 'none'}`,
  branch: (a) => `${digestLink(a.new)} default branch changed: ${a.from} → ${a.to}`
};

/**
 * Markdown digest of a getDailyDelta result plus releases (ported from star-hub's weekly issue).
 * Returns { title: null, empty: true } when there is no earlier snapshot to compare with.
 */
export function buildStarDigest(result, releases = []) {
  const since = result?.previousUpdatedAt ? result.previousUpdatedAt.slice(0, 10) : null;
  const until = String(result?.updatedAt ?? new Date().toISOString()).slice(0, 10);
  if (!since) {
    return { title: null, empty: true, markdown: 'No earlier snapshot yet. Run `stars_daily_delta` once to save one, then ask for a digest later.\n' };
  }
  const d = result.delta ?? {};
  const counts = [
    [d.added?.length, 'new stars'],
    [d.removed?.length, 'unstarred'],
    [d.newlyArchived?.length, 'newly archived'],
    [d.alerts?.length, 'change alerts']
  ].filter(([n]) => n);
  const summary = counts.map(([n, label]) => `${n} ${label}`).join(', ') || 'no star changes';
  const lines = [
    `StarForge digest for ${since} to ${until}. Read-only summary; nothing on GitHub was changed.`,
    '',
    `**Summary:** ${summary}, ${releases.length} new releases.`,
    ...(result.guard ? ['', `> ${result.guard}`] : []),
    ...digestSection('Change alerts', d.alerts, (a) => (ALERT_TEXT[a.kind] ?? ((x) => JSON.stringify(x)))(a)),
    ...digestSection('New stars', d.added, digestLink),
    ...digestSection('Unstarred', d.removed, (n) => String(n).replace(/@/g, '')),
    ...digestSection('Newly archived', d.newlyArchived, digestLink),
    ...digestSection('Biggest star gains', d.gains, (g) => `${digestLink(g.full_name)} +${g.gain}, now ${g.stars}`),
    ...digestSection('Rising', result.rising, (r) => `${digestLink(r.full_name)} +${r.gain} since the previous snapshot`),
    ...digestSection('New releases', releases, (r) => `${digestLink(r.full_name)} ${sanitizeText(r.latestRelease?.tagName ?? '', 60)} (${String(r.latestRelease?.publishedAt ?? '').slice(0, 10)})`)
  ];
  return { title: `StarForge digest ${until}`, empty: false, markdown: lines.join('\n') + '\n' };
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
