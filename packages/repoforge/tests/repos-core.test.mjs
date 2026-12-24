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
  scoreRepoSecurity,
  bm25RankRepos,
  detectLocalDrift,
  scaffoldRepoHygiene,
  generateProfileShowcase,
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

  it('rejects path-traversal or invalid slugs in getDetails', async () => {
    const gr = new GitHubRepos({ _mock: true });
    await assert.rejects(() => gr.getDetails('../../etc/passwd'), /Invalid repository slug/);
    await assert.rejects(() => gr.getDetails('noslash'), /Invalid repository slug/);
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

describe('Major Upgrades — Security Score, BM25 Search, Local Drift, CI Logs, Scaffolder & Showcase', () => {
  it('scores repository security 0..10 and ranks BM25 search results accurately', async () => {
    assert.equal(
      scoreRepoSecurity({ hasSecurityMd: true, hasBranchProtection: true, vulnCount: 0, hasCi: true, isArchived: false }),
      10
    );
    assert.equal(
      scoreRepoSecurity({ hasSecurityMd: false, hasBranchProtection: false, vulnCount: 3, hasCi: false, isArchived: true }),
      0
    );
    assert.equal(
      scoreRepoSecurity({ hasSecurityMd: false, hasBranchProtection: false, vulnCount: 3, hasCi: false, isArchived: false }),
      2
    );

    const gr = new GitHubRepos({ _mock: true });
    const ranked = bm25RankRepos((await gr.listAll()).items, 'wcag chrome extension');
    assert.equal(ranked[0].name, 'pagelens-ext');
  });

  it('detects local git drift using injected git runner and guards scaffoldRepoHygiene', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'repoforge-local-'));
    try {
      const repoDir = path.join(tmp, 'agy-forge');
      await fs.mkdir(path.join(repoDir, '.git'), { recursive: true });

      const drifted = await detectLocalDrift(
        [{ name: 'agy-forge', full_name: 'OxDurgeshxO/agy-forge' }, { name: 'uncloned-repo', full_name: 'OxDurgeshxO/uncloned-repo' }],
        [tmp],
        async (_dir, args) => {
          if (args[0] === 'status') return { stdout: ' M README.md\n' };
          if (args[0] === 'rev-list') return { stdout: '2\t0\n' };
          if (args[0] === 'branch') return { stdout: 'main\n' };
          return { stdout: '' };
        }
      );
      assert.equal(drifted[0].driftStatus, 'dirty+ahead');
      assert.equal(drifted[0].dirtyCount, 1);
      assert.equal(drifted[0].ahead, 2);
      assert.equal(drifted[1].driftStatus, 'uncloned');

      await assert.rejects(
        () => scaffoldRepoHygiene({ fullName: 'OxDurgeshxO/agy-forge', files: ['SECURITY.md'], searchRoots: [tmp] }),
        /Confirmation required/i
      );
      const _gitRunner = async () => ({ stdout: 'https://github.com/OxDurgeshxO/agy-forge.git\n' });
      const other = scaffoldRepoHygiene({ fullName: 'other-owner/agy-forge', files: ['README.md'], searchRoots: [tmp], confirm: true, _gitRunner });
      await assert.rejects(() => other, /Local clone not found/);
      const created = await scaffoldRepoHygiene({
        _gitRunner,
        fullName: 'OxDurgeshxO/agy-forge',
        files: ['SECURITY.md', 'LICENSE'],
        searchRoots: [tmp],
        confirm: true
      });
      assert.equal(created.written.length, 2);
      const secText = await fs.readFile(path.join(repoDir, 'SECURITY.md'), 'utf8');
      assert.ok(secText.includes('Security Policy'));

      const again = await scaffoldRepoHygiene({ fullName: 'OxDurgeshxO/agy-forge', files: ['SECURITY.md'], searchRoots: [tmp], confirm: true, overwrite: true, _gitRunner });
      assert.deepEqual(again.written, []);
      assert.deepEqual(again.skipped, ['SECURITY.md']);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('fetches CI failure logs securely and generates Profile README Showcase markdown', async () => {
    const gr = new GitHubRepos({
      _mock: false,
      _ghRunner: async (args) => {
        if (args[0] === 'run' && args[1] === 'list') {
          return { stdout: JSON.stringify([{ databaseId: 999, name: 'CI', conclusion: 'failure', createdAt: '2026-11-30T00:00:00Z', url: 'https://github.com/OxDurgeshxO/agy-forge/actions/runs/999' }]) };
        }
        if (args[0] === 'run' && args[1] === 'view') {
          return { stdout: 'FAIL test/index.test.mjs\nAssertionError: expected 1 to equal 2\x07\n' };
        }
        return { stdout: '{}' };
      }
    });
    const logs = await gr.getCiFailureLogs('OxDurgeshxO/agy-forge');
    assert.equal(logs.runId, 999);
    assert.ok(logs.excerpt.includes('AssertionError'));

    const mockGr = new GitHubRepos({ _mock: true });
    const showcase = await generateProfileShowcase(mockGr);
    assert.ok(showcase.markdown.includes('OxDurgeshxO'));
    assert.ok(showcase.markdown.includes('agy-forge'));
  });
});

describe('Regression fixes — inflight dedup, token fallback & topic replacement', () => {
  it('deduplicates concurrent listAll + languageSummary calls into one GraphQL fetch', async () => {
    let calls = 0;
    const gr = new GitHubRepos({
      _ghRunner: async () => {
        calls++;
        await new Promise((r) => setTimeout(r, 25));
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
                      description: 'Owned repository',
                      isPrivate: false,
                      isFork: false,
                      isArchived: false,
                      isTemplate: false,
                      stargazerCount: 1,
                      forkCount: 0,
                      pushedAt: '2026-12-01T10:00:00Z',
                      updatedAt: '2026-12-01T10:00:00Z',
                      primaryLanguage: { name: 'JavaScript', color: '#f1e05a' },
                      licenseInfo: { spdxId: 'MIT', name: 'MIT License' },
                      repositoryTopics: { nodes: [] },
                      issues: { totalCount: 0 },
                      pullRequests: { totalCount: 0 },
                      readme: { byteSize: 100 },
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

    const [listing, summary] = await Promise.all([
      gr.listAll({ refresh: true }),
      gr.languageSummary({ refresh: true })
    ]);
    assert.equal(listing.totalCount, 1);
    assert.equal(summary.totalRepos, 1);
    assert.equal(calls, 1);
  });

  it('uses GITHUB_PERSONAL_ACCESS_TOKEN fallback when GITHUB_TOKEN is unset and replaces/clears topics via gh REST PUT', async () => {
    const prevGhToken = process.env.GITHUB_TOKEN;
    const prevPat = process.env.GITHUB_PERSONAL_ACCESS_TOKEN;
    try {
      delete process.env.GITHUB_TOKEN;
      process.env.GITHUB_PERSONAL_ACCESS_TOKEN = 'pat_test_fallback';
      const grToken = new GitHubRepos();
      assert.equal(grToken.hasToken(), true);
    } finally {
      if (prevGhToken === undefined) delete process.env.GITHUB_TOKEN;
      else process.env.GITHUB_TOKEN = prevGhToken;
      if (prevPat === undefined) delete process.env.GITHUB_PERSONAL_ACCESS_TOKEN;
      else process.env.GITHUB_PERSONAL_ACCESS_TOKEN = prevPat;
    }

    const calls = [];
    const grGh = new GitHubRepos({
      allowedOwners: ['OxDurgeshxO'],
      _ghRunner: async (args, opts) => {
        calls.push({ args, input: opts?.input });
        return { stdout: '{}' };
      }
    });
    await grGh.updateRepoMetadata({
      fullName: 'OxDurgeshxO/agy-forge',
      topics: [],
      confirm: true
    });
    assert.equal(calls.length, 1);
    assert.ok(calls[0].args.includes('/repos/OxDurgeshxO/agy-forge/topics'));
    assert.ok(calls[0].args.includes('PUT'));
    assert.deepEqual(JSON.parse(calls[0].input), { names: [] });
  });

  it('falls back to gh CLI when env GITHUB_PERSONAL_ACCESS_TOKEN returns HTTP 401', async () => {
    const prevGhToken = process.env.GITHUB_TOKEN;
    const prevPat = process.env.GITHUB_PERSONAL_ACCESS_TOKEN;
    const prevFetch = globalThis.fetch;
    let fetchCalls = 0;
    let ghCalls = 0;
    try {
      delete process.env.GITHUB_TOKEN;
      process.env.GITHUB_PERSONAL_ACCESS_TOKEN = 'pat_expired_test';
      globalThis.fetch = async () => {
        fetchCalls++;
        return new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401 });
      };

      const gr = new GitHubRepos({
        _useEnvToken: true,
        _ghRunner: async () => {
          ghCalls++;
          return {
            stdout: JSON.stringify({
              data: {
                viewer: {
                  login: 'OxDurgeshxO',
                  repositories: { totalCount: 0, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] }
                }
              }
            })
          };
        }
      });

      const res = await gr.listAll({ refresh: true });
      assert.equal(res.totalCount, 0);
      assert.equal(fetchCalls, 1);
      assert.equal(ghCalls, 1);
      assert.equal(gr.hasToken(), false);
    } finally {
      globalThis.fetch = prevFetch;
      if (prevGhToken === undefined) delete process.env.GITHUB_TOKEN;
      else process.env.GITHUB_TOKEN = prevGhToken;
      if (prevPat === undefined) delete process.env.GITHUB_PERSONAL_ACCESS_TOKEN;
      else process.env.GITHUB_PERSONAL_ACCESS_TOKEN = prevPat;
    }
  });
});
