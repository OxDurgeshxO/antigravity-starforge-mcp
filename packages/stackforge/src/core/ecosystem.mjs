/**
 * src/core/ecosystem.mjs
 * Unified StackForge orchestrator with 5-minute TTL cache, category separation, and item lookup.
 */
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { redactSecrets, resolveRoots } from './redactor.mjs';
import { scanSkills } from './scanners/skills.mjs';
import { scanMcps } from './scanners/mcps.mjs';
import { scanPlugins } from './scanners/plugins.mjs';
import { scanClis } from './scanners/clis.mjs';
import { scanExtensions } from './scanners/extensions.mjs';
import { scanArchitecture } from './scanners/architecture.mjs';
import { buildHealthReport, simulateIntentRoute } from './health.mjs';
import { computeDailyDelta, loadStackNotes } from './snapshot.mjs';
import {
  buildDependencyGraph,
  computeTotalTokenBudget,
  generateGapFixPlan
} from './graph-and-budget.mjs';

const execFileAsync = promisify(execFile);
const TTL_MS = 5 * 60 * 1000;

export class StackForgeEngine {
  #cache = null;
  #cacheAt = 0;
  #opts;

  constructor(opts = {}) {
    this.#opts = opts;
  }

  async scanAll({ refresh = false } = {}) {
    const now = Date.now();
    if (!refresh && this.#cache && now - this.#cacheAt < TTL_MS) {
      return this.#cache;
    }
    const mock = Boolean(this.#opts.mock || process.env.STACKFORGE_MOCK === '1');
    const scanOpts = { ...this.#opts, mock };

    const [skills, mcps, plugins, clis, extensions, architecture] = await Promise.all([
      scanSkills(scanOpts),
      scanMcps(scanOpts),
      scanPlugins(scanOpts),
      scanClis(scanOpts),
      scanExtensions(scanOpts),
      scanArchitecture(scanOpts)
    ]);

    const health = await buildHealthReport(scanOpts, { skills, mcps, plugins, clis, arch: architecture });
    const full = {
      generatedAt: new Date().toISOString(),
      mock,
      skills,
      mcps,
      plugins,
      clis,
      extensions,
      architecture,
      health
    };

    this.#cache = full;
    this.#cacheAt = now;
    return full;
  }

  async getOverview({ refresh = false, dataRoot } = {}) {
    const state = await this.scanAll({ refresh });
    const delta = dataRoot ? await this.getDailyDelta({ refresh, dataRoot, save: false }) : null;
    return JSON.parse(
      redactSecrets({
        generatedAt: state.generatedAt,
        score: state.health.score,
        grade: state.health.grade,
        rulesBudget: state.architecture.rulesBudget,
        constitutionShaMatch: state.health.constitutionShaMatch,
        counts: {
          skills: state.skills.counts,
          mcps: state.mcps.summary,
          plugins: state.plugins.counts,
          clis: state.clis.counts,
          extensions: state.extensions.counts,
          hierarchyLevels: state.architecture.hierarchyLevels.length,
          frameworks: state.architecture.frameworks.length,
          harnesses: state.architecture.harnesses.length,
          rules: state.architecture.rules.length,
          hooks: state.architecture.hooks.length,
          agents: state.architecture.agents.length
        },
        gaps: state.health.gaps,
        delta,
        restrictedPaths: [
          ...(state.skills.restrictedPaths || []),
          ...(state.mcps.restrictedPaths || []),
          ...(state.plugins.restrictedPaths || []),
          ...(state.clis.restrictedPaths || []),
          ...(state.extensions.restrictedPaths || []),
          ...(state.architecture.restrictedPaths || [])
        ]
      })
    );
  }

  async listCategory(category, { subgroup, status, query, refresh = false } = {}) {
    const state = await this.scanAll({ refresh });
    let items = [];
    let meta = {};

    switch (category) {
      case 'skills':
        items = state.skills.items;
        if (subgroup && subgroup !== 'all') items = items.filter((i) => i.source === subgroup);
        meta = state.skills.counts;
        break;
      case 'mcps':
        items = state.mcps.items;
        if (subgroup === 'missing-docs') items = items.filter((i) => i.schemaDir && !i.instructionsPresent);
        else if (subgroup && subgroup !== 'all') items = items.filter((i) => i.scope === subgroup);
        meta = state.mcps.summary;
        break;
      case 'plugins':
        items = state.plugins.items;
        if (subgroup === 'enabled') items = items.filter((i) => i.enabled);
        else if (subgroup === 'disabled') items = items.filter((i) => !i.enabled);
        else if (subgroup === 'ui') items = items.filter((i) => i.hasUiWorkbench);
        meta = state.plugins.counts;
        break;
      case 'clis':
        items = state.clis.items;
        if (subgroup === 'installed') items = items.filter((i) => i.installed);
        else if (subgroup === 'missing') items = items.filter((i) => !i.installed);
        else if (subgroup === 'warnings') items = items.filter((i) => Boolean(i.warning));
        meta = { ...state.clis.counts, scripts: state.clis.scripts, githooks: state.clis.githooks };
        break;
      case 'extensions':
        items = state.extensions.items;
        if (subgroup && subgroup !== 'all') items = items.filter((i) => i.kind === subgroup);
        meta = state.extensions.counts;
        break;
      case 'hierarchy':
        items = state.architecture.hierarchyLevels;
        meta = { routesCount: state.architecture.routes.length };
        break;
      case 'frameworks':
        items = state.architecture.frameworks;
        break;
      case 'harnesses':
        items = state.architecture.harnesses;
        break;
      case 'rules':
        items = state.architecture.rules;
        if (subgroup && subgroup !== 'all') items = items.filter((i) => i.mode === subgroup);
        meta = state.architecture.rulesBudget;
        break;
      case 'hooks':
        items = state.architecture.hooks;
        break;
      case 'agents':
        items = state.architecture.agents;
        break;
      case 'sidecars':
        items = state.extensions.items.filter((i) => i.kind === 'sidecar');
        break;
      default:
        throw new Error(`Unsupported category: ${category}`);
    }

    if (status) {
      const st = status.toLowerCase();
      items = items.filter((i) => String(i.status || i.health || (i.enabled === false ? 'disabled' : 'enabled')).toLowerCase() === st);
    }
    if (query) {
      const q = query.toLowerCase();
      items = items.filter((i) => JSON.stringify(i).toLowerCase().includes(q));
    }

    return JSON.parse(redactSecrets({ category, total: items.length, meta, items }));
  }

  async inspectItem(category, id, { refresh = false } = {}) {
    const res = await this.listCategory(category, { refresh });
    const needle = String(id).toLowerCase();
    const item = res.items.find(
      (i) => String(i.id || i.name || i.dir || i.file || i.level).toLowerCase() === needle
    ) || res.items.find((i) => String(i.name || i.dir || i.file).toLowerCase() === needle);
    if (!item) return { found: false, category, id };
    return JSON.parse(redactSecrets({ found: true, category, item }));
  }

  async getHierarchyMap({ level, intentQuery, refresh = false } = {}) {
    const state = await this.scanAll({ refresh });
    const arch = state.architecture;
    const levels = level != null ? arch.hierarchyLevels.filter((l) => l.level === level) : arch.hierarchyLevels;
    const simulation = intentQuery ? simulateIntentRoute(intentQuery, arch) : null;
    return JSON.parse(
      redactSecrets({
        levels,
        routes: arch.routes,
        autoIntents: arch.autoIntents,
        frameworks: arch.frameworks,
        harnesses: arch.harnesses,
        hooks: arch.hooks,
        agents: arch.agents,
        governance: arch.governance,
        memoryAndGraphs: arch.memoryAndGraphs,
        simulation
      })
    );
  }

  async getDailyDelta({ refresh = false, dataRoot , save = true } = {}) {
    const state = await this.scanAll({ refresh });
    const snapshot = {
      generatedAt: state.generatedAt,
      score: state.health.score,
      alwaysOnTokens: state.architecture.rulesBudget.alwaysOnTokens,
      counts: {
        skills: state.skills.counts.totalActive,
        mcps: state.mcps.summary.schemaServers,
        plugins: state.plugins.counts.total,
        clis: state.clis.counts.installed,
        extensions: state.extensions.counts.total
      },
      ids: {
        skills: state.skills.items.map((s) => s.id),
        plugins: state.plugins.items.map((p) => p.dir),
        mcps: state.mcps.items.map((m) => m.name)
      }
    };
    return computeDailyDelta(snapshot, { dataRoot, save });
  }

  async getWorkbenchPayload({ category = 'overview', query = '', refresh = false, dataRoot, scratchRoot } = {}) {
    const state = await this.scanAll({ refresh });
    const [saved, delta] = await Promise.all([
      scratchRoot ? loadStackNotes({ scratchRoot }).catch(() => ({ decisions: [] })) : Promise.resolve({ decisions: [] }),
      dataRoot ? this.getDailyDelta({ refresh, dataRoot, save: false }).catch(() => null) : Promise.resolve(null)
    ]);
    const dependencyGraph = buildDependencyGraph(state);
    const tokenBudget = computeTotalTokenBudget(state);
    const forgeTrilogy = ['starforge', 'repoforge', 'stackforge'].map((name) => {
      const p = state.plugins.items.find((x) => x.dir === name || x.name === name);
      const sidecar = state.extensions.items.find((e) => e.kind === 'sidecar' && e.id.includes(name));
      return {
        name,
        installed: Boolean(p),
        enabled: Boolean(p?.enabled),
        version: p?.version || null,
        hasSidecar: Boolean(sidecar),
        sidecarSchedule: sidecar?.schedule || null
      };
    });
    return JSON.parse(
      redactSecrets({
        activeCategory: category,
        initialQuery: query,
        generatedAt: state.generatedAt,
        health: state.health,
        delta,
        skills: state.skills,
        mcps: state.mcps,
        plugins: state.plugins,
        clis: state.clis,
        extensions: state.extensions,
        architecture: state.architecture,
        dependencyGraph,
        tokenBudget,
        forgeTrilogy,
        savedDecisions: saved.decisions ?? []
      })
    );
  }

  async getDependencyGraph({ focusId, refresh = false } = {}) {
    const state = await this.scanAll({ refresh });
    const full = buildDependencyGraph(state);
    if (!focusId) return JSON.parse(redactSecrets(full));
    const needle = String(focusId).toLowerCase();
    const matchedEdges = full.edges.filter(
      (e) => e.from.toLowerCase() === needle || e.to.toLowerCase() === needle
    );
    const keepIds = new Set([focusId, ...matchedEdges.flatMap((e) => [e.from, e.to])]);
    const matchedNodes = full.nodes.filter((n) => keepIds.has(n.id) || n.id.toLowerCase() === needle);
    return JSON.parse(redactSecrets({ focusId, nodes: matchedNodes, edges: matchedEdges, totalNodes: full.nodes.length }));
  }

  async runDiagnostic(target) {
    const mock = Boolean(this.#opts.mock || process.env.STACKFORGE_MOCK === '1');
    const started = Date.now();
    if (mock) {
      return {
        target,
        ok: true,
        exitCode: 0,
        durationMs: 12,
        summary: `Mock diagnostic '${target}' passed (100/100)`,
        output: `[mock] ${target} completed cleanly`
      };
    }
    const roots = resolveRoots(this.#opts);
    const platform = this.#opts._platform ?? process.platform;
    const map = {
      harness: [process.execPath, [path.join(roots.configRoot, 'skills', 'enterprise-harness', 'harness.mjs'), '--all'], roots.configRoot],
      'workspace-fast': [process.execPath, [path.join(roots.configRoot, 'tests', 'run_all.mjs'), '--fast'], roots.configRoot],
      doctor: platform === 'win32'
        ? ['cmd.exe', ['/d', '/s', '/c', 'agy-forge', 'doctor', '--json'], roots.configRoot]
        : ['agy-forge', ['doctor', '--json'], roots.configRoot]
    };
    const spec = map[target];
    if (!spec) throw new Error(`Unsupported diagnostic target: ${target}`);
    const execRunner = this.#opts._execFile ?? execFileAsync;
    try {
      const { stdout, stderr } = await execRunner(spec[0], spec[1], {
        cwd: spec[2],
        shell: false,
        timeout: 20000,
        windowsHide: true
      });
      const text = redactSecrets(`${stdout || ''}\n${stderr || ''}`.trim()).slice(0, 4000);
      return {
        target,
        ok: true,
        exitCode: 0,
        durationMs: Date.now() - started,
        summary: `${target} passed (exit 0)`,
        output: text
      };
    } catch (err) {
      const text = redactSecrets(`${err.stdout || ''}\n${err.stderr || err.message || ''}`.trim()).slice(0, 4000);
      return {
        target,
        ok: false,
        exitCode: typeof err.code === 'number' ? err.code : 1,
        durationMs: Date.now() - started,
        summary: `${target} exited with error`,
        output: text
      };
    }
  }

  async generateFix(gapCode, { scratchRoot, refresh = false } = {}) {
    const state = await this.scanAll({ refresh });
    return JSON.parse(redactSecrets(await generateGapFixPlan(gapCode, state, { scratchRoot })));
  }
}
