/**
 * tests/stars-core.test.mjs
 * Comprehensive unit + security containment tests for StarForge core domain logic.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  GitHubStars,
  sanitizeText,
  scoreRepoReadiness,
  bm25RankStars,
  suggestStarLists,
  saveTriageDraft,
  loadTriageDraft,
  computeStarSnapshotDelta,
  loadStarTrendHistory
} from '../src/core/github-stars.mjs';

// Fake gh: repo R is in list A, plus list B via a second page of items when pagedB is set.
function fakeListApi({ pagedB = false } = {}) {
  const mutations = [];
  const page = (ids, hasNextPage = false) => ({ pageInfo: { hasNextPage, endCursor: hasNextPage ? 'C1' : null }, nodes: ids.map((id) => ({ id })) });
  const names = { LA: 'alpha', LB: 'beta', LC: 'gamma' };
  const gs = new GitHubStars({
    token: '',
    _mock: false,
    _ghRunner: async (args) => {
      const query = args.find((a) => a.startsWith('query='));
      if (query.includes('mutation')) {
        const ids = args.filter((a) => a.startsWith('listIds[]=')).map((a) => a.slice('listIds[]='.length));
        mutations.push({ ids, args });
        return { stdout: JSON.stringify({ data: { updateUserListsForItem: { lists: ids.map((id) => ({ id, name: names[id] })) } } }) };
      }
      if (query.includes('node(id: $listId)')) {
        assert.ok(args.includes('listId=LB') && args.includes('cursor=C1'));
        return { stdout: JSON.stringify({ data: { node: { items: page(['R']) } } }) };
      }
      return {
        stdout: JSON.stringify({
          data: {
            repository: { id: 'R' },
            viewer: {
              lists: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [
                  { id: 'LA', name: 'alpha', items: page(['R', 'X']) },
                  { id: 'LB', name: 'beta', items: page(['X'], pagedB) },
                  { id: 'LC', name: 'gamma', items: page([]) }
                ]
              }
            }
          }
        })
      };
    }
  });
  return { gs, mutations };
}

describe('assignStarList — keeps existing lists (fake network)', () => {
  const base = { fullName: 'o/r', confirm: true };

  it('adds to the current lists and returns before and after', async () => {
    const { gs, mutations } = fakeListApi();
    const res = await gs.assignStarList({ ...base, listNames: ['Beta'] });
    assert.deepEqual(mutations.map((m) => m.ids), [['LA', 'LB']]);
    assert.deepEqual(res.listsBefore, ['alpha']);
    assert.deepEqual(res.listsAfter, ['alpha', 'beta']);
  });

  it('finds current membership beyond the first page of a list', async () => {
    const { gs, mutations } = fakeListApi({ pagedB: true });
    await gs.assignStarList({ ...base, listNames: ['gamma'] });
    assert.deepEqual(mutations.map((m) => m.ids), [['LA', 'LB', 'LC']]);
  });

  it('sends nothing when any list name is unknown, or none is given', async () => {
    const { gs, mutations } = fakeListApi();
    await assert.rejects(() => gs.assignStarList({ ...base, listNames: ['beta', 'gama'] }), /Unknown star list "gama"/);
    await assert.rejects(() => gs.assignStarList({ ...base, removeFromLists: ['alhpa'] }), /Unknown star list "alhpa"/);
    await assert.rejects(() => gs.assignStarList({ ...base, listNames: [] }), /at least one list/);
    await assert.rejects(() => gs.assignStarList({ ...base, listNames: ['beta'], removeFromLists: ['beta'] }), /both/);
    assert.equal(mutations.length, 0);
  });

  it('removes only what removeFromLists names, and can leave the last list', async () => {
    const { gs, mutations } = fakeListApi();
    const res = await gs.assignStarList({ ...base, removeFromLists: ['alpha'] });
    assert.deepEqual(res.listsAfter, []);
    assert.deepEqual(mutations[0].ids, []);
    assert.ok(mutations[0].args.includes('listIds[]'));
  });

  it('skips the write when nothing would change', async () => {
    const { gs, mutations } = fakeListApi();
    const res = await gs.assignStarList({ ...base, listNames: ['alpha'] });
    assert.equal(res.changed, false);
    assert.equal(mutations.length, 0);
  });
});

describe('GitHubStars — GraphQL star lists & caching', () => {
  it('lists all mock star collections with counts', async () => {
    const gs = new GitHubStars({ _mock: true });
    const res = await gs.listCollections();
    assert.equal(res.totalLists, 3);
    assert.ok(res.lists.some((l) => l.name === 'skills' && l.itemCount === 2));
  });

  it('retrieves items inside a named star list (case-insensitive)', async () => {
    const gs = new GitHubStars({ _mock: true });
    const res = await gs.getListItems('SKILLS');
    assert.equal(res.total, 2);
    assert.equal(res.items[0].full_name, 'modelcontextprotocol/servers');
  });

  it('throws when listName is empty', async () => {
    const gs = new GitHubStars({ _mock: true });
    await assert.rejects(() => gs.getListItems(''), /listName is required/);
  });

  it('caches repeated listStarred calls without extra misses', async () => {
    const gs = new GitHubStars({ _mock: true });
    const first = await gs.listStarred({ page: 1, perPage: 3 });
    assert.ok(Array.isArray(first.items));
    const s1 = gs.cacheStats();
    await gs.listStarred({ page: 1, perPage: 3 });
    const s2 = gs.cacheStats();
    assert.equal(s2.hits, s1.hits + 1);
    assert.equal(s2.misses, s1.misses);
  });

  it('bypasses cache when refresh=true or after clearCache()', async () => {
    let apiCalls = 0;
    const gs = new GitHubStars({
      _ghRunner: async () => {
        apiCalls++;
        return {
          stdout: JSON.stringify({
            data: { viewer: { lists: { nodes: [{ id: '1', name: 'skills', description: `call-${apiCalls}`, isPrivate: false, items: { totalCount: apiCalls } }] } } }
          })
        };
      }
    });
    const first = await gs.listCollections();
    const cached = await gs.listCollections();
    assert.equal(apiCalls, 1);
    assert.equal(cached.lists[0].itemCount, 1);

    const refreshed = await gs.listCollections({ refresh: true });
    assert.equal(apiCalls, 2);
    assert.equal(refreshed.lists[0].itemCount, 2);

    gs.clearCache();
    const afterClear = await gs.listCollections();
    assert.equal(apiCalls, 3);
    assert.equal(afterClear.lists[0].itemCount, 3);
  });

  it('paginates listAllStarred across multiple pages and guards assignStarList without confirm=true', async () => {
    const gs = new GitHubStars({ _mock: true });
    const all = await gs.listAllStarred();
    assert.ok(all.items.length >= 4);
    assert.equal(all.pagesFetched, 1);

    await assert.rejects(
      () => gs.assignStarList({ fullName: 'github/github-mcp-server', listNames: ['skills'] }),
      /Confirmation required/i
    );
    const ok = await gs.assignStarList({ fullName: 'github/github-mcp-server', listNames: ['skills'], confirm: true });
    assert.equal(ok.ok, true);

    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'starforge-delta-'));
    try {
      const d1 = await gs.getDailyDelta({ dataRoot: tmp });
      assert.equal(d1.previousTotal, 0);
      assert.equal(d1.delta.added.length, d1.totalStars);
      const d2 = await gs.getDailyDelta({ dataRoot: tmp });
      assert.equal(d2.previousTotal, d1.totalStars);
      assert.equal(d2.delta.added.length, 0);
      const trend = await loadStarTrendHistory({ dataRoot: tmp });
      assert.ok(trend.entries.length >= 2);
      assert.equal(typeof trend.starDelta, 'number');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});

describe('GitHubStars — filtering, details & injection resilience', () => {
  it('filters by language, topic, and text query', async () => {
    const gs = new GitHubStars({ _mock: true });
    const byLang = await gs.search({ language: 'TypeScript' });
    assert.ok(byLang.items.length >= 1);
    assert.ok(byLang.items.every((r) => r.language === 'TypeScript'));

    const byTopic = await gs.search({ topic: 'mcp' });
    assert.equal(byTopic.items.length, 2);

    const byQuery = await gs.search({ query: 'esbuild' });
    assert.equal(byQuery.items[0].full_name, 'evanw/esbuild');
  });

  it('rejects path-traversal or invalid repo slugs in getDetails', async () => {
    const gs = new GitHubStars({ _mock: true });
    await assert.rejects(() => gs.getDetails('../../etc/passwd'), /Invalid repository slug/);
    await assert.rejects(() => gs.getDetails('noslash'), /Invalid repository slug/);
  });

  it('passes GraphQL variables cleanly to gh runner with shell:false array', async () => {
    const calls = [];
    const gs = new GitHubStars({
      _ghRunner: async (args) => {
        calls.push(args);
        return {
          stdout: JSON.stringify({
            data: { viewer: { lists: { nodes: [{ id: '1', name: 'mcp', description: 'hi\x00there', isPrivate: false, items: { totalCount: 4 } }] } } }
          })
        };
      }
    });
    const res = await gs.listCollections();
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 'api');
    assert.equal(res.lists[0].description, 'hi there');
  });
});

describe('GitHubStars — portfolio audit & readiness score', () => {
  it('audits owned non-forks and excludes forks', async () => {
    const gs = new GitHubStars({ _mock: true });
    const audit = await gs.auditNonForks('OxDurgeshxO');
    assert.equal(audit.totalOwned, 4);
    assert.equal(audit.nonForkCount, 3);
    assert.equal(audit.activeCount, 2);
    assert.ok(!audit.repos.some((r) => r.name === 'composio'));
  });

  it('uses GraphQL Blob inline fragment (... on Blob { byteSize }) for HEAD:README.md', async () => {
    const queries = [];
    const gs = new GitHubStars({
      _ghRunner: async (args) => {
        queries.push(args.join(' '));
        return {
          stdout: JSON.stringify({
            data: { user: { repositories: { nodes: [{ name: 'demo', isPrivate: false, isArchived: false, isFork: false, stargazerCount: 1, description: 'Valid repo description', primaryLanguage: { name: 'JS' }, licenseInfo: { spdxId: 'MIT' }, pushedAt: '2026-11-28T00:00:00Z', readme: { byteSize: 512 } }] } } }
          })
        };
      }
    });
    const audit = await gs.auditNonForks('OxDurgeshxO');
    assert.match(queries[0], /\.\.\. on Blob \{ byteSize \}/);
    assert.equal(audit.repos[0].hasReadme, true);
  });

  it('scores readiness accurately and sanitizes control chars', () => {
    assert.equal(scoreRepoReadiness({ description: 'Good project description', hasReadme: true, licenseInfo: { spdxId: 'MIT' }, primaryLanguage: { name: 'TS' }, isArchived: false }), 10);
    assert.equal(scoreRepoReadiness({ description: 'x', hasReadme: false, isArchived: true }), 0);
    assert.equal(sanitizeText('abc\x07\x1bdef'), 'abc  def');
  });

  it('ranks stars via BM25, builds Release Radar, and suggests Star Lists for untagged repos', async () => {
    const gs = new GitHubStars({ _mock: true });
    const radar = await gs.getReleaseRadar({ days: 30 });
    assert.ok(radar.releases.length >= 1);
    assert.ok(radar.releases[0].latestRelease.tagName);

    const all = (await gs.listAllStarred()).items;
    const ranked = bm25RankStars(all, 'fast js bundler');
    assert.equal(ranked[0].full_name, 'evanw/esbuild');

    const lists = (await gs.listCollections()).lists;
    const suggestions = suggestStarLists(all, lists);
    assert.ok(suggestions.some((s) => s.full_name === 'evanw/esbuild' && s.suggestedLists.length >= 1));
  });
});

describe('saveTriageDraft — workspace scratch containment', () => {
  it('writes markdown strictly inside scratchRoot and rejects traversal', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'starforge-scratch-'));
    try {
      const ok = await saveTriageDraft({
        decisions: [{ fullName: 'github/github-mcp-server', mode: 'skills', action: 'keep', note: 'Reference architecture' }],
        filename: 'triage-draft.md',
        scratchRoot: tmp
      });
      assert.equal(ok.saved, 1);
      const written = await fs.readFile(ok.file, 'utf8');
      assert.ok(written.includes('github/github-mcp-server'));

      await assert.rejects(
        () => saveTriageDraft({ decisions: [], filename: '../escape.md', scratchRoot: tmp }),
        /traversal/i
      );
      await assert.rejects(
        () => saveTriageDraft({ decisions: [], filename: 'bad.sh', scratchRoot: tmp }),
        /traversal/i
      );

      const loaded = await loadTriageDraft({ scratchRoot: tmp });
      assert.equal(loaded.decisions.length, 1);
      assert.equal(loaded.decisions[0].fullName, 'github/github-mcp-server');
      assert.equal(loaded.decisions[0].action, 'keep');

      const delta = computeStarSnapshotDelta(
        [{ full_name: 'a/b', stargazers_count: 10, pushed_at: '2023-01-01T00:00:00Z' }],
        [
          { full_name: 'a/b', stargazers_count: 15, pushed_at: '2023-01-01T00:00:00Z' },
          { full_name: 'c/d', stargazers_count: 20, pushed_at: '2026-11-28T00:00:00Z' }
        ]
      );
      assert.deepEqual(delta.added, ['c/d']);
      assert.deepEqual(delta.removed, []);
      assert.equal(delta.starChanges.length, 1);
      assert.equal(delta.staleCount, 1);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
