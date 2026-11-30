/**
 * tests/repos-core.test.mjs
 * Unit + security containment tests for RepoForge core domain logic.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  GitHubRepos,
  sanitizeText,
  scoreRepoReadiness,
  saveRepoTriageDraft,
  loadRepoTriageDraft,
  computeRepoSnapshotDelta,
  loadRepoTrendHistory
} from '../src/core/github-repos.mjs';

describe('GitHubRepos — all owned repos, filtering, sorting & caching', () => {
  it('lists all mock owned repositories including public, private, forks, archived, and templates', async () => {
    const gr = new GitHubRepos({ _mock: true });
    const res = await gr.listAll();
    assert.ok(res.totalCount >= 5);
    assert.ok(res.items.some((r) => r.isPrivate === true));
    assert.ok(res.items.some((r) => r.isPrivate === false));
    assert.ok(res.items.some((r) => r.isFork === true));
    assert.ok(res.items.some((r) => r.isArchived === true));
    assert.ok(res.items.some((r) => r.isTemplate === true));
  });

  it('filters cleanly by type (public, private, sources, forks, archived, templates)', async () => {
    const gr = new GitHubRepos({ _mock: true });
    const pub = await gr.listAll({ type: 'public' });
    assert.ok(pub.items.length >= 1 && pub.items.every((r) => !r.isPrivate));

    const priv = await gr.listAll({ type: 'private' });
    assert.ok(priv.items.length >= 1 && priv.items.every((r) => r.isPrivate));

    const sources = await gr.listAll({ type: 'sources' });
    assert.ok(sources.items.length >= 1 && sources.items.every((r) => !r.isFork));

    const forks = await gr.listAll({ type: 'forks' });
    assert.ok(forks.items.length >= 1 && forks.items.every((r) => r.isFork));

    const archived = await gr.listAll({ type: 'archived' });
    assert.ok(archived.items.length >= 1 && archived.items.every((r) => r.isArchived));

    const templates = await gr.listAll({ type: 'templates' });
    assert.ok(templates.items.length >= 1 && templates.items.every((r) => r.isTemplate));
  });

  it('sorts by updated, name, stars, and readiness', async () => {
    const gr = new GitHubRepos({ _mock: true });
    const byName = await gr.listAll({ sort: 'name' });
    const names = byName.items.map((r) => r.name.toLowerCase());
    assert.deepEqual(names, [...names].sort());

    const byStars = await gr.listAll({ sort: 'stars' });
    for (let i = 1; i < byStars.items.length; i++) {
      assert.ok(byStars.items[i - 1].stargazers_count >= byStars.items[i].stargazers_count);
    }

    const byReadiness = await gr.listAll({ sort: 'readiness' });
    for (let i = 1; i < byReadiness.items.length; i++) {
      assert.ok(byReadiness.items[i - 1].readinessScore >= byReadiness.items[i].readinessScore);
    }
  });

  it('caches repeated listAll calls and bypasses cache on refresh=true or clearCache()', async () => {
    let apiCalls = 0;
    const gr = new GitHubRepos({
      _ghRunner: async () => {
        apiCalls++;
        return {
          stdout: JSON.stringify({
            data: {
              viewer: {
                login: 'OxDurgeshxO',
                repositories: {
                  totalCount: 1,
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: [
                    {
                      name: `repo-${apiCalls}`,
                      nameWithOwner: `OxDurgeshxO/repo-${apiCalls}`,
                      url: `https://github.com/OxDurgeshxO/repo-${apiCalls}`,
                      description: 'Owned repository',
                      isPrivate: false,
                      isFork: false,
                      isArchived: false,
                      isTemplate: false,
                      stargazerCount: apiCalls,
                      forkCount: 0,
                      pushedAt: '2026-11-28T10:00:00Z',
                      updatedAt: '2026-11-28T10:00:00Z',
                      primaryLanguage: { name: 'JavaScript', color: '#f1e05a' },
                      licenseInfo: { spdxId: 'MIT', name: 'MIT License' },
                      repositoryTopics: { nodes: [] },
                      issues: { totalCount: 0 },
                      pullRequests: { totalCount: 0 },
                      readme: { byteSize: 400 },
                      defaultBranchRef: { target: { history: { nodes: [] } } }
                    }
                  ]
                }
              }
            }
          })
        };
      }
    });

    const first = await gr.listAll();
    const cached = await gr.listAll();
    assert.equal(apiCalls, 1);
    assert.equal(cached.items[0].name, first.items[0].name);

    const refreshed = await gr.listAll({ refresh: true });
    assert.equal(apiCalls, 2);
    assert.equal(refreshed.items[0].name, 'repo-2');

    gr.clearCache();
    const cleared = await gr.listAll();
    assert.equal(apiCalls, 3);
    assert.equal(cleared.items[0].name, 'repo-3');
  });

  it('guards updateRepoMetadata without confirm=true and computes daily delta snapshots', async () => {
    const gr = new GitHubRepos({ _mock: true });
    await assert.rejects(
      () => gr.updateRepoMetadata({ fullName: 'OxDurgeshxO/agy-forge', description: 'Updated' }),
      /Confirmation required/i
    );
    const ok = await gr.updateRepoMetadata({ fullName: 'OxDurgeshxO/agy-forge', description: 'Updated', confirm: true });
    assert.equal(ok.ok, true);

    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'repoforge-delta-'));
    try {
      const d1 = await gr.getDailyDelta({ dataRoot: tmp });
      assert.equal(d1.previousTotal, 0);
      assert.equal(d1.delta.added.length, d1.totalRepos);
      const d2 = await gr.getDailyDelta({ dataRoot: tmp });
      assert.equal(d2.previousTotal, d1.totalRepos);
      assert.equal(d2.delta.added.length, 0);
      const trend = await loadRepoTrendHistory({ dataRoot: tmp });
      assert.ok(trend.entries.length >= 2);
      assert.equal(typeof trend.readinessDelta, 'number');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});

describe('GitHubRepos — search, details, audit, language summary & security', () => {
  it('searches by type, language, topic, and text query', async () => {
    const gr = new GitHubRepos({ _mock: true });
    const byLang = await gr.search({ language: 'JavaScript' });
    assert.ok(byLang.items.length >= 1 && byLang.items.every((r) => r.language === 'JavaScript'));

    const byTopic = await gr.search({ topic: 'mcp' });
    assert.ok(byTopic.items.length >= 1);

    const byQuery = await gr.search({ query: 'pagelens' });
    assert.equal(byQuery.items[0].name, 'pagelens-ext');
  });

  it('rejects path-traversal or invalid slugs in getDetails and invalid owner handles', async () => {
    const gr = new GitHubRepos({ _mock: true });
    await assert.rejects(() => gr.getDetails('../../etc/passwd'), /Invalid repository slug/);
    await assert.rejects(() => gr.getDetails('noslash'), /Invalid repository slug/);
    await assert.rejects(() => gr.auditPortfolio({ owner: 'bad/owner' }), /Invalid GitHub owner/);
  });

  it('audits portfolio readiness across all repos or non-forks only and computes language summary', async () => {
    const gr = new GitHubRepos({ _mock: true });
    const allAudit = await gr.auditPortfolio({ includeForks: true });
    assert.ok(allAudit.totalRepos >= 5);
    assert.ok(allAudit.gaps.some((g) => g.readinessScore < 10));

    const nonForkAudit = await gr.auditPortfolio({ includeForks: false });
    assert.ok(nonForkAudit.repos.every((r) => !r.isFork));

    const summary = await gr.languageSummary();
    assert.ok(summary.totalRepos >= 5);
    assert.ok(summary.publicCount >= 1);
    assert.ok(summary.privateCount >= 1);
    assert.ok(Array.isArray(summary.languages) && summary.languages.length >= 1);
  });

  it('uses GraphQL Blob inline fragment for HEAD:README.md and sanitizes control chars', async () => {
    const queries = [];
    const gr = new GitHubRepos({
      _ghRunner: async (args) => {
        queries.push(args.join(' '));
        return {
          stdout: JSON.stringify({
            data: {
              viewer: {
                login: 'OxDurgeshxO',
                repositories: {
                  totalCount: 1,
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: [
                    {
                      name: 'agy-forge',
                      nameWithOwner: 'OxDurgeshxO/agy-forge',
                      url: 'https://github.com/OxDurgeshxO/agy-forge',
                      description: 'CLI\x07for\x1bAntigravity',
                      isPrivate: false,
                      isFork: false,
                      isArchived: false,
                      isTemplate: false,
                      stargazerCount: 3,
                      forkCount: 0,
                      pushedAt: '2026-11-28T10:00:00Z',
                      updatedAt: '2026-11-28T10:00:00Z',
                      primaryLanguage: { name: 'JavaScript', color: '#f1e05a' },
                      licenseInfo: { spdxId: 'MIT', name: 'MIT License' },
                      repositoryTopics: { nodes: [] },
                      issues: { totalCount: 0 },
                      pullRequests: { totalCount: 0 },
                      readme: { byteSize: 1024 },
                      defaultBranchRef: { target: { history: { nodes: [{ committedDate: '2026-11-28T10:00:00Z' }] } } }
                    }
                  ]
                }
              }
            }
          })
        };
      }
    });
    const res = await gr.listAll();
    assert.match(queries[0], /\.\.\. on Blob \{ byteSize \}/);
    assert.equal(res.items[0].description, 'CLI for Antigravity');
    assert.equal(scoreRepoReadiness(res.items[0]), 10);
    assert.equal(sanitizeText('abc\x00\x1bdef'), 'abc  def');
  });
});

describe('saveRepoTriageDraft — scratch containment', () => {
  it('writes markdown strictly inside scratchRoot and rejects traversal', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'repoforge-scratch-'));
    try {
      const ok = await saveRepoTriageDraft({
        decisions: [{ fullName: 'OxDurgeshxO/agy-forge', mode: 'audit', action: 'keep', note: 'Ready for showcase' }],
        filename: 'repo-triage.md',
        scratchRoot: tmp
      });
      assert.equal(ok.saved, 1);
      const written = await fs.readFile(ok.file, 'utf8');
      assert.ok(written.includes('OxDurgeshxO/agy-forge'));

      await assert.rejects(
        () => saveRepoTriageDraft({ decisions: [], filename: '../escape.md', scratchRoot: tmp }),
        /traversal/i
      );
      await assert.rejects(
        () => saveRepoTriageDraft({ decisions: [], filename: 'bad.sh', scratchRoot: tmp }),
        /traversal/i
      );

      const loaded = await loadRepoTriageDraft({ scratchRoot: tmp });
      assert.equal(loaded.decisions.length, 1);
      assert.equal(loaded.decisions[0].fullName, 'OxDurgeshxO/agy-forge');
      assert.equal(loaded.decisions[0].action, 'keep');

      const delta = computeRepoSnapshotDelta(
        [{ full_name: 'OxDurgeshxO/a', readinessScore: 6, pushed_at: '2026-01-01T00:00:00Z' }],
        [
          { full_name: 'OxDurgeshxO/a', readinessScore: 10, pushed_at: '2026-11-28T00:00:00Z' },
          { full_name: 'OxDurgeshxO/b', readinessScore: 8, pushed_at: '2026-01-01T00:00:00Z' }
        ]
      );
      assert.deepEqual(delta.added, ['OxDurgeshxO/b']);
      assert.equal(delta.readinessChanges.length, 1);
      assert.equal(delta.staleOver90d.length, 1);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});
