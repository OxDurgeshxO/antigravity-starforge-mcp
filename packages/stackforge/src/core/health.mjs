/**
 * src/core/health.mjs
 * Live ecosystem health scoring (delegating to enterprise-harness scorecard), 4-bucket gap radar,
 * and interactive Intent Router Simulator.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { pathExists, resolveRoots } from './redactor.mjs';
import { scanSkills } from './scanners/skills.mjs';
import { scanMcps } from './scanners/mcps.mjs';
import { scanPlugins } from './scanners/plugins.mjs';
import { scanClis } from './scanners/clis.mjs';
import { scanArchitecture } from './scanners/architecture.mjs';

/**
 * Simulate which owner skill(s), fallback, and action win for a natural-language task intent.
 */
export function simulateIntentRoute(intentQuery, arch) {
  const q = String(intentQuery || '').trim().toLowerCase();
  if (!q) return { query: '', matchedIntent: false, owners: [], fallback: null, domain: null, action: null };

  const tokens = q.split(/[^a-z0-9_-]+/).filter((t) => t.length >= 2);
  let bestIntent = null;
  let bestIntentScore = 0;

  for (const intent of arch?.autoIntents || []) {
    const words = intent.pattern.toLowerCase().split(/[^a-z0-9_-]+/).filter(Boolean);
    const hits = tokens.filter((t) => words.some((w) => w.includes(t) || t.includes(w))).length;
    if (hits > bestIntentScore) {
      bestIntentScore = hits;
      bestIntent = intent;
    }
  }

  let bestRoute = null;
  let bestRouteScore = 0;
  for (const r of arch?.routes || []) {
    const hay = `${r.domain} ${r.owner} ${r.winsWhen}`.toLowerCase();
    const hits = tokens.filter((t) => hay.includes(t)).length;
    if (hits > bestRouteScore) {
      bestRouteScore = hits;
      bestRoute = r;
    }
  }

  if (bestIntentScore > 0) {
    return {
      query: intentQuery,
      matchedIntent: true,
      source: 'auto-skill-routing',
      owners: bestIntent.owners,
      fallback: bestRoute?.fallback || null,
      domain: bestRoute?.domain || bestIntent.pattern,
      action: bestIntent.action
    };
  }
  if (bestRouteScore > 0) {
    return {
      query: intentQuery,
      matchedIntent: true,
      source: 'framework-routing',
      owners: [bestRoute.owner],
      fallback: bestRoute.fallback,
      domain: bestRoute.domain,
      action: bestRoute.winsWhen
    };
  }
  return {
    query: intentQuery,
    matchedIntent: false,
    source: 'fallback-default',
    owners: ['master-brain-routing'],
    fallback: 'superpowers',
    domain: 'General Triage',
    action: 'Classify deliverable as DIRECT, SPECIALIST, or BLOCKED'
  };
}

/**
 * Generate truthful ecosystem health scorecard + prioritized gap list.
 */
export async function buildHealthReport(opts = {}, preloaded = null) {
  const mock = Boolean(opts.mock || process.env.STACKFORGE_MOCK === '1');
  const roots = resolveRoots(opts);

  const skills = preloaded?.skills || (await scanSkills({ ...opts, mock }));
  const mcps = preloaded?.mcps || (await scanMcps({ ...opts, mock }));
  const plugins = preloaded?.plugins || (await scanPlugins({ ...opts, mock }));
  const clis = preloaded?.clis || (await scanClis({ ...opts, mock }));
  const arch = preloaded?.arch || (await scanArchitecture({ ...opts, mock }));

  let scorecard = null;
  const scorecardPath = path.join(roots.configRoot, 'skills', 'enterprise-harness', 'gates', 'scorecard.mjs');
  const ledgerPath = path.join(roots.configRoot, 'skills', 'skills_audit_ledger.json');
  const skillsDir = path.join(roots.configRoot, 'skills');

  if (!mock && (await pathExists(scorecardPath)) && (await pathExists(ledgerPath))) {
    try {
      const mod = await import(pathToFileURL(scorecardPath).href);
      scorecard = await mod.generateHealthScorecard(ledgerPath, skillsDir);
    } catch {
      scorecard = null;
    }
  }

  // No scorecard means unknown, not perfect. Mock mode keeps its fixture value.
  const score = scorecard?.score ?? (mock ? 100 : null);
  const grade = scorecard?.grade ?? (mock ? 'A+' : null);
  const gaps = [];

  if (mcps.summary?.missingInstructions > 0) {
    gaps.push({
      code: 'MISSING_MCP_INSTRUCTIONS',
      severity: 'medium',
      bucket: 'Weak / Missing',
      title: `${mcps.summary.missingInstructions} MCP server schema dirs lack instructions.md`,
      targets: mcps.items.filter((m) => m.schemaDir && !m.instructionsPresent).map((m) => m.name)
    });
  }
  if (mcps.summary?.mockStubs > 0) {
    gaps.push({
      code: 'MCP_MOCK_STUB',
      severity: 'medium',
      bucket: 'Weak / Mock',
      title: `${mcps.summary.mockStubs} local MCP servers run mock-only stubs`,
      targets: mcps.items.filter((m) => m.health === 'MOCK_STUB').map((m) => m.name)
    });
  }
  if (mcps.summary?.blocked > 0) {
    gaps.push({
      code: 'MCP_BLOCKED',
      severity: 'low',
      bucket: 'Blocked',
      title: `${mcps.summary.blocked} unsupported MCP server(s) disabled/blocked`,
      targets: mcps.items.filter((m) => m.health === 'BLOCKED').map((m) => m.name)
    });
  }
  for (const ov of mcps.overlaps || []) {
    gaps.push({
      code: 'MCP_OVERLAP',
      severity: 'medium',
      bucket: 'Redundant',
      title: ov.reason,
      targets: ov.pair
    });
  }
  const pyStubs = (clis.items || []).filter((c) => Boolean(c.warning));
  if (pyStubs.length > 0) {
    gaps.push({
      code: 'WINDOWS_PYTHON_STUB',
      severity: 'high',
      bucket: 'Weak / Runtime',
      title: `CLI stub warning: ${pyStubs.map((c) => `${c.name} (${c.warning})`).join(', ')}`,
      targets: pyStubs.map((c) => c.name)
    });
  }
  if (arch.rulesBudget?.alwaysOnTokens > arch.rulesBudget?.ceiling) {
    gaps.push({
      code: 'RULES_TOKEN_CEILING',
      severity: 'high',
      bucket: 'Budget',
      title: `Always-on rules (${arch.rulesBudget.alwaysOnTokens}) exceed 4000 token ceiling`,
      targets: (arch.rules || []).filter((r) => r.mode === 'always_on').slice(0, 3).map((r) => r.file)
    });
  }
  if (arch.governance && !arch.governance.constitutionShaMatch) {
    gaps.push({
      code: 'CONSTITUTION_DRIFT',
      severity: 'high',
      bucket: 'Governance',
      title: 'AGENTS.md and GEMINI.md SHA-256 headers differ',
      targets: ['AGENTS.md', 'GEMINI.md']
    });
  }
  const staleSkills = (skills.items || []).filter((s) => s.isStale);
  if (staleSkills.length > 0) {
    gaps.push({
      code: 'STALE_SKILL',
      severity: 'low',
      bucket: 'Outdated',
      title: `${staleSkills.length} skill(s) exceed 90-day last_verified threshold`,
      targets: staleSkills.map((s) => s.name)
    });
  }
  const forgeUnrouted = ['starforge', 'repoforge', 'stackforge'].filter((f) =>
    (plugins.items || []).some((p) => p.dir === f) && !(arch.routes || []).some((r) => r.owner === f)
  );
  if (forgeUnrouted.length > 0) {
    gaps.push({
      code: 'UNROUTED_FORGE_PLUGINS',
      severity: 'low',
      bucket: 'Missing Route',
      title: `Forge plugins missing from framework-routing.md: ${forgeUnrouted.join(', ')}`,
      targets: forgeUnrouted
    });
  }

  return {
    score,
    grade,
    scorecard,
    rulesBudget: arch.rulesBudget,
    constitutionShaMatch: arch.governance?.constitutionShaMatch ?? true,
    gaps
  };
}
