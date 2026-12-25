/**
 * tests/starhub-port.test.mjs
 * Features ported from star-hub: change alerts, rising repos, the mass-drop guard, the digest and the risk audit.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {
  GitHubStars,
  computeStarSnapshotDelta,
  computeRisingRepos,
  scoreStarRisk,
  buildStarDigest,
  sanitizeViews,
  saveTriageDraft,
  loadTriageDraft
} from '../src/core/github-stars.mjs';

describe('workbench saved views', () => {
  it('cleans names and values, drops duplicates and caps at 20', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ name: `v${i}` }));
    assert.equal(sanitizeViews(many).length, 20);
    const v = sanitizeViews([
      { name: '  Rust   tools ', q: 'cli', triage: 'queue', sort: 'stars' },
      { name: 'rust tools', q: 'dup' },
      { name: 'Bad', triage: 'rm -rf', sort: 'evil' },
      { name: '' },
      null
    ]);
    assert.deepEqual(v.map((x) => x.name), ['Rust tools', 'Bad']);
    assert.equal(v[0].triage, 'queue');
    assert.equal(v[1].triage, '');
    assert.equal(v[1].sort, 'pushed');
    assert.deepEqual(sanitizeViews('nope'), []);
  });

  it('a tag-only save keeps the saved views; an explicit list replaces them', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'starforge-views-'));
    const d = [{ fullName: 'a/x', action: 'keep' }];
    await saveTriageDraft({ decisions: d, scratchRoot: dir, views: [{ name: 'Mine', lang: 'Go' }] });
    await saveTriageDraft({ decisions: d, scratchRoot: dir });
    assert.deepEqual((await loadTriageDraft({ scratchRoot: dir })).views.map((v) => v.name), ['Mine']);
    await saveTriageDraft({ decisions: d, scratchRoot: dir, views: [] });
    assert.deepEqual((await loadTriageDraft({ scratchRoot: dir })).views, []);
  });
});

const repo = (id, full_name, extra = {}) => ({ id, full_name, stargazers_count: 10, license: 'MIT', default_branch: 'main', ...extra });

describe('computeStarSnapshotDelta — change alerts', () => {
  it('matches a renamed repo by id instead of reporting unstar + new star', () => {
    const d = computeStarSnapshotDelta([repo(1, 'a/old')], [repo(1, 'a/new')]);
    assert.deepEqual(d.added, []);
    assert.deepEqual(d.removed, []);
    assert.deepEqual(d.alerts, [{ kind: 'renamed', old: 'a/old', new: 'a/new' }]);
  });

  it('reports an owner change as transferred', () => {
    const d = computeStarSnapshotDelta([repo(1, 'a/x')], [repo(1, 'b/x')]);
    assert.equal(d.alerts[0].kind, 'transferred');
  });

  it('alerts on license and default-branch changes, and newly archived repos', () => {
    const d = computeStarSnapshotDelta(
      [repo(1, 'a/x')],
      [repo(1, 'a/x', { license: 'GPL-3.0', default_branch: 'trunk', isArchived: true })]
    );
    assert.deepEqual(d.alerts.map((a) => a.kind).sort(), ['branch', 'license']);
    assert.deepEqual(d.newlyArchived, ['a/x']);
  });

  it('does not raise license alerts against old snapshots that never stored a license', () => {
    const d = computeStarSnapshotDelta([{ id: 1, full_name: 'a/x', stargazers_count: 1 }], [repo(1, 'a/x')]);
    assert.deepEqual(d.alerts, []);
  });

  it('does not steal an id match when the old name is still starred', () => {
    const d = computeStarSnapshotDelta([repo(1, 'a/x')], [repo(1, 'a/x'), repo(1, 'a/y')]);
    assert.deepEqual(d.added, ['a/y']);
    assert.deepEqual(d.alerts, []);
  });

  it('ranks the biggest gains first, keeping existing fields', () => {
    const d = computeStarSnapshotDelta(
      [repo(1, 'a/x'), repo(2, 'a/y')],
      [repo(1, 'a/x', { stargazers_count: 15 }), repo(2, 'a/y', { stargazers_count: 60 })]
    );
    assert.deepEqual(d.gains.map((g) => g.full_name), ['a/y', 'a/x']);
    assert.equal(d.starChanges.length, 2);
    assert.equal(typeof d.staleCount, 'number');
  });
});

describe('computeRisingRepos', () => {
  const items = [repo(1, 'a/x', { stargazers_count: 30 }), repo(2, 'a/y', { stargazers_count: 12 })];
  it('needs at least 3 snapshots with per-repo counts', () => {
    assert.deepEqual(computeRisingRepos([{ stars: { 1: 1 } }, { stars: { 1: 5 } }], items), []);
    assert.deepEqual(computeRisingRepos([{ totalStars: 2 }, { totalStars: 3 }, { stars: { 1: 1 } }], items), []);
  });
  it('ranks by gain since the previous snapshot and returns the series', () => {
    const entries = [{ stars: { 1: 10, 2: 10 } }, { stars: { 1: 12, 2: 11 } }, { stars: { 1: 30, 2: 12 } }];
    const rising = computeRisingRepos(entries, items);
    assert.deepEqual(rising.map((r) => r.full_name), ['a/x', 'a/y']);
    assert.deepEqual(rising[0].series, [10, 12, 30]);
  });
});

describe('getDailyDelta — guard and save=false', () => {
  it('save=false writes nothing; the mass-drop guard keeps the old snapshot', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'starforge-port-'));
    const gs = new GitHubStars({ _mock: true });
    const dry = await gs.getDailyDelta({ dataRoot: dir, save: false });
    assert.equal(dry.saved, false);
    await assert.rejects(fs.stat(path.join(dir, 'stars-snapshot.json')));

    const big = Array.from({ length: 40 }, (_, i) => repo(1000 + i, `big/r${i}`));
    const snap = path.join(dir, 'stars-snapshot.json');
    await fs.writeFile(snap, JSON.stringify({ updatedAt: '2026-12-01T00:00:00Z', items: big }));
    const res = await gs.getDailyDelta({ dataRoot: dir });
    assert.equal(res.saved, false);
    assert.match(res.guard, /more than half/);
    assert.equal(JSON.parse(await fs.readFile(snap, 'utf8')).items.length, 40);
    assert.equal(res.previousUpdatedAt, '2026-12-01T00:00:00Z');
  });
});

describe('buildStarDigest', () => {
  it('says there is nothing to compare on the first run', () => {
    const d = buildStarDigest({ previousUpdatedAt: null, updatedAt: '2026-12-18T00:00:00Z', delta: {} });
    assert.equal(d.empty, true);
    assert.equal(d.title, null);
  });
  it('writes sections, links repo names and strips @ mentions', () => {
    const d = buildStarDigest({
      previousUpdatedAt: '2026-12-11T00:00:00Z',
      updatedAt: '2026-12-18T00:00:00Z',
      delta: { added: ['a/new'], removed: ['@someone'], alerts: [{ kind: 'renamed', old: 'a/old', new: 'a/new2' }], gains: [], newlyArchived: [] },
      rising: []
    }, [{ full_name: 'a/rel', latestRelease: { tagName: 'v1.0', publishedAt: '2026-12-15T00:00:00Z' } }]);
    assert.equal(d.title, 'StarForge digest 2026-12-18');
    assert.match(d.markdown, /\[a\/new\]\(https:\/\/github\.com\/a\/new\)/);
    assert.match(d.markdown, /a\/old was renamed to/);
    assert.match(d.markdown, /1 new releases/);
    assert.ok(!d.markdown.includes('@'));
  });
});

describe('risk audit', () => {
  const now = Date.parse('2026-12-18T00:00:00Z');
  it('flags trust and upkeep signals', () => {
    const r = scoreStarRisk({
      ownerType: 'User', ownerCreatedAt: '2026-10-01T00:00:00Z', ownerFollowers: 3,
      repoCreatedAt: '2026-11-01T00:00:00Z', pushed_at: '2026-12-10T00:00:00Z', license: null
    }, now);
    assert.deepEqual(r.flags, ['young-owner', 'few-followers', 'young-repo', 'no-license']);
  });
  it('does not apply the follower rule to organizations', () => {
    const r = scoreStarRisk({ ownerType: 'Organization', ownerFollowers: null, ownerCreatedAt: '2015-01-01T00:00:00Z',
      repoCreatedAt: '2019-01-01T00:00:00Z', pushed_at: '2026-12-01T00:00:00Z', license: 'MIT' }, now);
    assert.equal(r.score, 0);
  });
  it('mock audit returns only flagged repos, worst first', async () => {
    const res = await new GitHubStars({ _mock: true }).auditRiskyStars();
    assert.equal(res.flagged[0].full_name, 'fresh-dev/shiny-agent');
    assert.ok(res.flagged.every((r) => r.score > 0));
    assert.ok(res.totalChecked > res.flaggedCount);
  });
});
