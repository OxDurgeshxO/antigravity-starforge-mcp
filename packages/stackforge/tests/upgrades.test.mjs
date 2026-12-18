/**
 * tests/upgrades.test.mjs
 * Stage A TDD suite: cross-layer dependency graph, 10,240 token budget simulator,
 * browser extension manifest-only scan, memory/graph telemetry, and gap fix-plan generator.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildDependencyGraph,
  computeTotalTokenBudget,
  generateGapFixPlan,
  probeMemoryAndGraphStats,
  scanBrowserExtensionsManifestOnly,
  scanIdeExtensions
} from '../src/core/graph-and-budget.mjs';
import { buildHealthReport } from '../src/core/health.mjs';
import { StackForgeEngine } from '../src/core/ecosystem.mjs';

describe('Stage A — Dependency Graph, Token Budget Simulator & Fix Plans', () => {
  it('builds cross-layer nodes and edges connecting plugins, skills, MCPs, rules, hooks, and CLIs', async () => {
    const engine = new StackForgeEngine({ mock: true });
    const state = await engine.scanAll({ mock: true });
    const graph = buildDependencyGraph(state);
    assert.ok(graph.nodes.length >= 6, 'Expected multi-layer nodes');
    assert.ok(graph.edges.length >= 2, 'Expected cross-layer edges');
    assert.ok(graph.nodes.some((n) => n.layer === 'plugin' && n.id === 'plugin:starforge'));
    assert.ok(graph.edges.some((e) => e.from === 'plugin:starforge' && e.to === 'skill:starforge'));
  });

  it('computes combined static context token budget (<= 10,240 ceiling) and simulates disabling plugins', async () => {
    const engine = new StackForgeEngine({ mock: true });
    const state = await engine.scanAll({ mock: true });
    const fullBudget = computeTotalTokenBudget(state);
    assert.equal(fullBudget.ceiling, 10240);
    assert.ok(fullBudget.totalTokens > 0);
    assert.ok(fullBudget.breakdown.rulesTokens >= 0);
    assert.ok(fullBudget.breakdown.skillsMetaTokens > 0);
    assert.ok(fullBudget.breakdown.mcpSchemaTokens > 0);

    const simBudget = computeTotalTokenBudget(state, { disabledPlugins: ['starforge'] });
    assert.ok(simBudget.totalTokens < fullBudget.totalTokens, 'Disabling a plugin must reduce simulated tokens');
  });

  it('generates safe fix plans in scratch/ for missing MCP instructions and unrouted forge plugins', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-fix-'));
    const engine = new StackForgeEngine({ mock: true });
    const state = await engine.scanAll({ mock: true });
    const plan = await generateGapFixPlan('MISSING_MCP_INSTRUCTIONS', state, { scratchRoot: tmp });
    assert.equal(plan.code, 'MISSING_MCP_INSTRUCTIONS');
    assert.ok(plan.steps.length >= 1);
    assert.ok(plan.previewFile?.startsWith('scratch/'));
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('scans browser extensions reading manifest.json metadata ONLY (never cookies/profiles)', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-bext-'));
    const extVerDir = path.join(tmp, 'Chrome', 'Default', 'Extensions', 'abcdef123', '1.0.0');
    await fs.mkdir(extVerDir, { recursive: true });
    await fs.writeFile(
      path.join(extVerDir, 'manifest.json'),
      JSON.stringify({ name: 'Test Helper', version: '1.0.0', manifest_version: 3, permissions: ['activeTab'] }),
      'utf8'
    );
    await fs.writeFile(path.join(tmp, 'Chrome', 'Default', 'Cookies'), 'SECRET_COOKIE_DATA', 'utf8');

    const res = await scanBrowserExtensionsManifestOnly([
      { browser: 'Chrome', dir: path.join(tmp, 'Chrome', 'Default', 'Extensions') }
    ]);
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].name, 'Test Helper');
    assert.equal(res.items[0].kind, 'browser-installed');
    assert.ok(!JSON.stringify(res).includes('SECRET_COOKIE_DATA'));
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('reads mempalace sqlite file metadata and graphify graph.json node/edge stats safely', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-mem-'));
    const sgDir = path.join(tmp, 'skills-graph', 'graphify-out');
    await fs.mkdir(sgDir, { recursive: true });
    await fs.writeFile(
      path.join(sgDir, 'graph.json'),
      JSON.stringify({ nodes: [{ id: '1' }, { id: '2' }], links: [{ source: '1', target: '2' }] }),
      'utf8'
    );
    const stats = await probeMemoryAndGraphStats({ configRoot: tmp });
    assert.ok(stats.some((s) => s.name === 'skills-graph' && s.nodes === 2 && s.edges === 1));
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('scans Antigravity IDE extensions.json cleanly and omits disabled MCPs from overlap alerts', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-ide-'));
    await fs.writeFile(
      path.join(tmp, 'extensions.json'),
      JSON.stringify([
        { identifier: { id: 'eamodio.gitlens' }, version: '19.7.0', relativeLocation: 'eamodio.gitlens-19.7.0-universal', metadata: { publisherDisplayName: 'GitKraken' } }
      ]),
      'utf8'
    );
    const ideRes = await scanIdeExtensions(tmp);
    assert.equal(ideRes.items.length, 1);
    assert.equal(ideRes.items[0].kind, 'ide-extension');
    assert.equal(ideRes.items[0].name, 'eamodio.gitlens');

    const health = await buildHealthReport(
      { mock: true },
      {
        skills: { items: [], counts: {} },
        plugins: { items: [], counts: {} },
        clis: { items: [] },
        arch: { rulesBudget: { alwaysOnTokens: 1000, ceiling: 4000 }, governance: { constitutionShaMatch: true }, routes: [] },
        mcps: {
          items: [
            { name: 'chrome-devtools-mcp', disabled: true, health: 'DISABLED', schemaDir: 'chrome-devtools-mcp', instructionsPresent: true },
            { name: 'chrome_devtools', disabled: false, health: 'HEALTHY', schemaDir: 'chrome_devtools', instructionsPresent: true }
          ],
          summary: { missingInstructions: 0, mockStubs: 0, blocked: 0 },
          overlaps: []
        }
      }
    );
    assert.ok(!health.gaps.some((g) => g.code === 'MCP_OVERLAP'), 'Disabled MCP must not trigger overlap gap');
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('invokes agy-forge doctor via cmd.exe on Windows so .cmd npm shims resolve with shell:false', async () => {
    let captured = null;
    const engine = new StackForgeEngine({
      configRoot: process.cwd(),
      _platform: 'win32',
      _execFile: async (cmd, args) => {
        captured = { cmd, args };
        return { stdout: JSON.stringify({ ok: true }), stderr: '' };
      }
    });
    const res = await engine.runDiagnostic('doctor');
    assert.equal(res.ok, true);
    assert.equal(captured?.cmd, 'cmd.exe');
    assert.deepEqual(captured?.args, ['/d', '/s', '/c', 'agy-forge', 'doctor', '--json']);
  });
});
