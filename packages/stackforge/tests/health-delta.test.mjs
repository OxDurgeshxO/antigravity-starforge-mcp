/**
 * tests/health-delta.test.mjs
 * Stage 2 TDD suite: extensions, 6-level hierarchy, intent simulator, health scorecard, daily delta & scratch containment.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { scanExtensions } from '../src/core/scanners/extensions.mjs';
import { scanArchitecture } from '../src/core/scanners/architecture.mjs';
import { buildHealthReport, simulateIntentRoute } from '../src/core/health.mjs';
import { computeDailyDelta, saveStackNotes, loadStackNotes } from '../src/core/snapshot.mjs';

describe('Stage 2 — Extensions, Hierarchy & Intent Simulation', () => {
  it('returns separated extension kinds in mock mode without browser profile snooping', async () => {
    const ext = await scanExtensions({ mock: true });
    assert.ok(ext.items.some((i) => i.kind === 'browser-mv3'));
    assert.ok(ext.items.some((i) => i.kind === 'sidecar'));
    assert.ok(ext.items.some((i) => i.kind === 'sep-1865-app'));
    assert.ok(ext.items.some((i) => i.kind === 'scheduled-task'));
    assert.ok(ext.counts.total >= 4);
  });

  it('returns 6-level hierarchy, frameworks, harnesses, rules token budget, hooks, and agents', async () => {
    const arch = await scanArchitecture({ mock: true });
    assert.equal(arch.hierarchyLevels.length, 6);
    assert.ok(arch.frameworks.length >= 3);
    assert.ok(arch.harnesses.length >= 3);
    assert.ok(arch.rulesBudget.alwaysOnTokens <= arch.rulesBudget.ceiling);
    assert.ok(arch.hooks.length >= 2);
    assert.ok(arch.agents.length >= 3);
  });

  it('simulates intent routing against rules/framework-routing and auto-skill-routing', async () => {
    const arch = await scanArchitecture({ mock: true });
    const res = simulateIntentRoute('build a website landing hero ui', arch);
    assert.ok(res.matchedIntent, 'Expected intent match for UI query');
    assert.ok(res.owners.includes('taste-skill') || res.owners.includes('motionsites-web-builder'));
  });
});

describe('Stage 2 — Health Report, Daily Delta & Scratch Containment', () => {
  it('computes health score, rule meter, and 4-bucket defects cleanly', async () => {
    const report = await buildHealthReport({ mock: true });
    assert.ok(report.score >= 0 && report.score <= 100);
    assert.ok(['A+', 'A', 'B', 'C'].includes(report.grade));
    assert.ok(Array.isArray(report.gaps));
    assert.ok(report.gaps.some((g) => g.code === 'MCP_MOCK_STUB' || g.code === 'WINDOWS_PYTHON_STUB'));
  });

  it('computes daily delta comparing live snapshot against stored baseline', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-delta-'));
    const snapA = {
      generatedAt: '2026-11-29T00:00:00Z',
      score: 95,
      alwaysOnTokens: 2800,
      counts: { skills: 190, mcps: 33, plugins: 19, clis: 18, extensions: 5 },
      ids: { skills: ['a', 'b'], plugins: ['starforge'], mcps: ['serena'] }
    };
    const snapB = {
      generatedAt: '2026-11-30T00:00:00Z',
      score: 100,
      alwaysOnTokens: 2915,
      counts: { skills: 193, mcps: 34, plugins: 20, clis: 18, extensions: 6 },
      ids: { skills: ['a', 'b', 'c'], plugins: ['starforge', 'stackforge'], mcps: ['serena'] }
    };
    await computeDailyDelta(snapA, { dataRoot: tmp });
    const delta = await computeDailyDelta(snapB, { dataRoot: tmp });
    assert.equal(delta.scoreDelta, 5);
    assert.equal(delta.tokenDelta, 115);
    assert.deepEqual(delta.added.skills, ['c']);
    assert.deepEqual(delta.added.plugins, ['stackforge']);
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('persists triage notes strictly inside scratch/ and blocks path traversal', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-notes-'));
    const saved = await saveStackNotes(
      [{ category: 'mcps', id: 'cloudflare-mcp', action: 'consolidate', note: 'Replace stub with cf CLI' }],
      { scratchRoot: tmp, filename: 'stack-triage.md' }
    );
    assert.equal(saved.saved, 1);
    const loaded = await loadStackNotes({ scratchRoot: tmp });
    assert.equal(loaded.decisions.length, 1);
    assert.equal(loaded.decisions[0].action, 'consolidate');

    await assert.rejects(
      () => saveStackNotes([], { scratchRoot: tmp, filename: '../evil.md' }),
      /Invalid filename|traversal/i
    );
    await fs.rm(tmp, { recursive: true, force: true });
  });
});
