/**
 * src/core/scanners/architecture.mjs
 * Scans the 6-level hierarchy, routing table, SDLC frameworks, harnesses, rules token budget,
 * hooks, subagents, governance parity, and memory/graph stores.
 */
import path from 'node:path';
import {
  listDirSafe,
  parseFrontmatter,
  pathExists,
  readJsoncSafe,
  readTextSafe,
  resolveRoots,
  toFileUri
} from '../redactor.mjs';
import { probeMemoryAndGraphStats } from '../graph-and-budget.mjs';
import { MOCK_ARCHITECTURE } from '../mock-fixtures.mjs';

const FRAMEWORK_DEFS = [
  { id: 'superpowers', kind: 'sdlc', role: 'Plan-First + TDD Red-Green-Refactor + Systematic Debugging' },
  { id: 'ecc', kind: 'personas', role: 'Planner, Architect, Code-Reviewer, Security-Reviewer, Build-Resolver' },
  { id: 'gsd-core', kind: 'execution', role: 'Git Ship Done phased milestone worktree isolation' },
  { id: 'high-velocity-delivery', kind: 'concurrency', role: 'Parallel subagent fan-out & concurrent verification' },
  { id: 'vibe-to-prod', kind: 'refactor', role: 'Prototype-to-production typed modularization' },
  { id: 'advisory-personas', kind: 'advisory', role: 'CTO, CAIO, CEO Review, Product VP, Finance personas' },
  { id: 'project-docs', kind: 'documentation', role: 'Mandatory 6-file docs/ pre-flight (PRD, ARCHITECTURE, RULES, DESIGN, TASKS, MEMORY)' },
  { id: 'skill-orchestrator', kind: 'orchestration', role: 'CKG skill selection & outcome memory (/orchestrate)' },
  { id: 'master-brain-routing', kind: 'dispatcher', role: 'DIRECT / SPECIALIST / BLOCKED deliverable triage (/brain)' },
  { id: 'master-skill-framework', kind: 'standard', role: 'Tier-1/Tier-2 skill governance standard' },
  { id: 'custom-skill-architect', kind: 'authoring', role: 'Tailored skill synthesis & ledger registration' }
];

const HARNESS_DEFS = [
  { id: 'enterprise-harness', entrypoint: 'skills/enterprise-harness/harness.mjs', role: 'Integrity, secrets, code quality, rules ceiling & scorecard' },
  { id: 'workspace-harness', entrypoint: 'tests/run_all.mjs', role: 'Token audit + P0/P1/P2/MCP tests + 7-stage pre-commit' },
  { id: 'agentic-os-guardrails', entrypoint: 'skills/agentic-os-guardrails/SKILL.md', role: '5-step proof gates (plan, build, review, test, ship)' },
  { id: 'antigravity-governance', entrypoint: 'skills/antigravity-governance/SKILL.md', role: 'Policy drift, constitution parity & 6-state evidence coordinator' }
];

function extractShaHeader(text) {
  const m = String(text ?? '').match(/sha256=([0-9a-f]{16,64})/i);
  return m ? m[1] : null;
}

function parseHierarchyLevels(mdText) {
  if (!mdText) return structuredClone(MOCK_ARCHITECTURE.hierarchyLevels);
  const levels = [];
  const sections = mdText.split(/^###\s+Level\s+(\d+):\s+([^\r\n]+)/gm);
  for (let i = 1; i < sections.length; i += 3) {
    const levelNum = Number(sections[i]);
    const rawTitle = sections[i + 1].trim();
    const body = sections[i + 2] || '';
    const members = [];
    for (const m of body.matchAll(/\[([^\]]+)\]|`([^`]+)`/g)) {
      const name = m[1] || m[2];
      if (name && !members.includes(name) && !name.includes('SKILL.md')) members.push(name);
    }
    levels.push({
      level: levelNum,
      title: rawTitle.replace(/\s*\([^)]*\)\s*$/, ''),
      latency: levelNum === 0 ? 'Always-On' : levelNum === 1 ? 'Step 0' : levelNum === 4 ? 'Verify' : 'On-Demand',
      members: members.slice(0, 20)
    });
  }
  return levels.length === 6 ? levels : structuredClone(MOCK_ARCHITECTURE.hierarchyLevels);
}

/**
 * Scan hierarchy, routing rules, frameworks, harnesses, rules, hooks, agents, governance, and memory.
 */
export async function scanArchitecture(opts = {}) {
  if (opts.mock || process.env.STACKFORGE_MOCK === '1') {
    return structuredClone(MOCK_ARCHITECTURE);
  }
  const roots = resolveRoots(opts);
  const restrictedPaths = [];

  // 1. 6-Level Hierarchy
  let hierRes = await readTextSafe(path.join(roots.configRoot, 'skills', 'SKILL_HIERARCHY_FRAMEWORK.md'));
  if (!hierRes.text) {
    hierRes = await readTextSafe(path.join(roots.masterMirrorRoot, 'skills', 'SKILL_HIERARCHY_FRAMEWORK.md'));
  }
  const hierarchyLevels = parseHierarchyLevels(hierRes.text);

  // 2. Routing table (framework-routing.md + .governance/routing.json)
  const routes = [];
  const routingMd = await readTextSafe(path.join(roots.configRoot, 'rules', 'framework-routing.md'));
  if (routingMd.text) {
    for (const line of routingMd.text.split(/\r?\n/)) {
      const m = line.match(/^\|\s*\*\*(.+?)\*\*\s*\|\s*`([^`]+)`\s*\|\s*`([^`]+)`\s*\|\s*(.+?)\s*\|$/);
      if (m) routes.push({ domain: m[1], owner: m[2], fallback: m[3], winsWhen: m[4] });
    }
  }

  // 3. Auto-skill-routing intent table
  const autoIntents = [];
  const autoMd = await readTextSafe(path.join(roots.configRoot, 'rules', 'auto-skill-routing.md'));
  if (autoMd.text) {
    for (const line of autoMd.text.split(/\r?\n/)) {
      if (!line.startsWith('|') || line.includes('Intent Pattern') || line.includes('---')) continue;
      const cols = line.split('|').slice(1, -1).map((c) => c.trim());
      if (cols.length >= 3) {
        const owners = [...cols[1].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
        autoIntents.push({ pattern: cols[0].replace(/"/g, ''), owners, action: cols[2] });
      }
    }
  }

  // 4. Rules & Token Budget
  const rulesDir = path.join(roots.configRoot, 'rules');
  const rulesRes = await listDirSafe(rulesDir);
  if (rulesRes.error === 'EPERM') restrictedPaths.push(rulesDir);
  const rules = [];
  let alwaysOnTokens = 0;
  let alwaysOnCount = 0;
  let modelDecisionCount = 0;

  for (const r of rulesRes.entries.filter((e) => e.isFile() && e.name.endsWith('.md'))) {
    const full = path.join(rulesDir, r.name);
    const { text } = await readTextSafe(full);
    if (!text) continue;
    const meta = parseFrontmatter(text);
    const mode = meta.trigger === 'model_decision' ? 'model_decision' : 'always_on';
    const estTokens = Math.round(text.split(/\s+/).filter(Boolean).length * 1.35);
    if (mode === 'always_on') {
      alwaysOnTokens += estTokens;
      alwaysOnCount++;
    } else {
      modelDecisionCount++;
    }
    rules.push({
      file: r.name,
      mode,
      estTokens,
      version: meta.version || null,
      lastVerified: meta.last_verified || null,
      path: full,
      fileUri: toFileUri(full)
    });
  }
  rules.sort((a, b) => b.estTokens - a.estTokens);

  // 5. Frameworks & Harnesses
  const frameworks = [];
  for (const def of FRAMEWORK_DEFS) {
    const skillMd = path.join(roots.configRoot, 'skills', def.id, 'SKILL.md');
    const { text } = await readTextSafe(skillMd);
    const meta = parseFrontmatter(text || '');
    frameworks.push({
      ...def,
      name: def.id,
      version: meta.version || null,
      installed: Boolean(text),
      path: skillMd,
      fileUri: toFileUri(skillMd)
    });
  }
  for (const pluginFw of ['feature-dev', 'code-simplifier', 'ralph-loop']) {
    const pj = await readJsoncSafe(path.join(roots.configRoot, 'plugins', pluginFw, 'plugin.json'));
    if (!pj._error) {
      frameworks.push({
        id: pluginFw,
        name: pluginFw,
        kind: 'plugin-framework',
        version: pj.version || null,
        role: String(pj.description || '').slice(0, 140),
        installed: true,
        path: path.join(roots.configRoot, 'plugins', pluginFw, 'plugin.json'),
        fileUri: toFileUri(path.join(roots.configRoot, 'plugins', pluginFw, 'plugin.json'))
      });
    }
  }

  const harnesses = [];
  for (const def of HARNESS_DEFS) {
    const skillMd = path.join(roots.configRoot, 'skills', def.id, 'SKILL.md');
    const { text } = await readTextSafe(skillMd);
    const meta = parseFrontmatter(text || '');
    harnesses.push({
      ...def,
      name: def.id,
      version: meta.version || null,
      installed: Boolean(text),
      path: skillMd,
      fileUri: toFileUri(skillMd)
    });
  }

  // 6. Hooks (global + plugin)
  const hooks = [];
  const liveHooksPath = path.join(roots.configRoot, 'hooks.json');
  let rawHooks = await readJsoncSafe(liveHooksPath);
  if (rawHooks._error) {
    if (rawHooks._error === 'EPERM') restrictedPaths.push(liveHooksPath);
    rawHooks = await readJsoncSafe(path.join(roots.masterMirrorRoot, '.governance', 'hooks.json'));
  }
  if (!rawHooks._error && rawHooks && typeof rawHooks === 'object') {
    const eventsContainer = rawHooks.events || rawHooks;
    for (const [group, obj] of Object.entries(eventsContainer)) {
      if (Array.isArray(obj)) {
        hooks.push({ group, event: group, target: obj.join(', '), timeoutSec: null, source: 'governance-spec' });
        continue;
      }
      if (!obj || typeof obj !== 'object') continue;
      for (const [event, arr] of Object.entries(obj)) {
        if (!Array.isArray(arr)) continue;
        for (const item of arr) {
          const cmd = item?.command || item?.hooks?.[0]?.command || '';
          const match = cmd.match(/([^\\/"]+\.(?:mjs|cmd|ps1|js))/i);
          hooks.push({
            group,
            event,
            target: match ? match[1] : 'configured',
            timeoutSec: item?.timeout ?? item?.hooks?.[0]?.timeout ?? null,
            source: 'global'
          });
        }
      }
    }
  }
  const pluginsDir = path.join(roots.configRoot, 'plugins');
  const pEntries = await listDirSafe(pluginsDir);
  for (const p of pEntries.entries.filter((e) => e.isDirectory())) {
    const pHooks = await readJsoncSafe(path.join(pluginsDir, p.name, 'hooks.json'));
    if (pHooks._error) continue;
    for (const [name, obj] of Object.entries(pHooks)) {
      if (!obj || typeof obj !== 'object') continue;
      for (const ev of Object.keys(obj).filter((k) => k !== 'enabled')) {
        hooks.push({ group: `${p.name}:${name}`, event: ev, target: `plugins/${p.name}`, timeoutSec: null, source: `plugin:${p.name}` });
      }
    }
  }

  // 7. Subagents (builtin + plugin agents)
  const agents = [
    { name: 'self', kind: 'builtin', ownerPlugin: null, role: 'Inherits full parent configuration and tools' },
    { name: 'research', kind: 'builtin', ownerPlugin: null, role: 'Read-only sandboxed codebase & web discovery' },
    { name: 'browser', kind: 'builtin', ownerPlugin: null, role: 'Chrome DevTools live browser UI automation' },
    { name: 'image-generator', kind: 'builtin', ownerPlugin: null, role: 'Generates or edits images from briefs' }
  ];
  for (const p of pEntries.entries.filter((e) => e.isDirectory())) {
    const aRes = await listDirSafe(path.join(pluginsDir, p.name, 'agents'));
    for (const a of aRes.entries.filter((f) => f.isFile() && f.name.endsWith('.md'))) {
      const aPath = path.join(pluginsDir, p.name, 'agents', a.name);
      const { text } = await readTextSafe(aPath);
      const meta = parseFrontmatter(text || '');
      agents.push({
        name: a.name.replace(/\.md$/, ''),
        kind: 'plugin',
        ownerPlugin: p.name,
        role: String(meta.description || 'Plugin specialist subagent').slice(0, 140),
        path: aPath,
        fileUri: toFileUri(aPath)
      });
    }
  }

  // 8. Governance parity & Memory/Graphs
  const agentsMd = await readTextSafe(path.join(roots.configRoot, 'AGENTS.md'));
  const geminiMd = await readTextSafe(path.join(roots.configRoot, 'GEMINI.md'));
  const agentsSha = extractShaHeader(agentsMd.text);
  const geminiSha = extractShaHeader(geminiMd.text);
  const mvg = await readJsoncSafe(path.join(roots.masterMirrorRoot, '.governance', 'profiles', 'mvg.json'));
  const decisions = await readJsoncSafe(path.join(roots.masterMirrorRoot, '.governance', 'decisions.json'));
  const schemasRes = await listDirSafe(path.join(roots.masterMirrorRoot, '.governance', 'schemas'));

  const memoryAndGraphs = await probeMemoryAndGraphStats(opts);

  return {
    hierarchyLevels,
    routes,
    autoIntents,
    frameworks,
    harnesses,
    rules,
    rulesBudget: {
      alwaysOnTokens,
      ceiling: 4000,
      alwaysOnCount,
      modelDecisionCount,
      totalRules: rules.length
    },
    hooks,
    agents,
    governance: {
      profile: mvg?.profile || 'mvg',
      constitutionSha: agentsSha || geminiSha || null,
      constitutionShaMatch: Boolean(agentsSha && geminiSha && agentsSha === geminiSha),
      adrsCount: Array.isArray(decisions?.decisions) ? decisions.decisions.length : 0,
      schemas: schemasRes.entries.filter((e) => e.isFile()).map((e) => e.name)
    },
    memoryAndGraphs,
    restrictedPaths
  };
}
