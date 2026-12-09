/**
 * src/core/scanners/skills.mjs
 * Enumerates skills across Global, Plugin-bundled, Built-in, .agents, Archived, and Catalog briefs.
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
import { MOCK_SKILLS } from '../mock-fixtures.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;

function checkTier1(meta, body) {
  const hasTriggers = Array.isArray(meta.triggers) ? meta.triggers.length > 0 : Boolean(meta.triggers);
  const hasNeg =
    (Array.isArray(meta.negative_triggers) && meta.negative_triggers.length > 0) ||
    /Do NOT load/i.test(body || '');
  const hasDate = Boolean(meta.last_verified);
  return hasTriggers && hasNeg && hasDate;
}

async function parseRoutingRoles(configRoot, mirrorRoot) {
  const roles = new Map();
  const routingJsonPath = path.join(configRoot, '.governance', 'routing.json');
  let routing = await readJsoncSafe(routingJsonPath);
  if (routing._error && mirrorRoot) {
    routing = await readJsoncSafe(path.join(mirrorRoot, '.governance', 'routing.json'));
  }
  if (Array.isArray(routing?.routes)) {
    for (const r of routing.routes) {
      if (r.owner && !roles.has(r.owner)) roles.set(r.owner, { role: 'OWNER', domain: r.domain });
      if (r.fallback && !roles.has(r.fallback)) roles.set(r.fallback, { role: 'FALLBACK', domain: r.domain });
    }
  }
  const md = await readTextSafe(path.join(configRoot, 'rules', 'framework-routing.md'));
  if (md.text) {
    for (const line of md.text.split(/\r?\n/)) {
      const m = line.match(/^\|\s*\*\*(.+?)\*\*\s*\|\s*`([^`]+)`\s*\|\s*`([^`]+)`/);
      if (m) {
        if (!roles.has(m[2])) roles.set(m[2], { role: 'OWNER', domain: m[1] });
        if (!roles.has(m[3])) roles.set(m[3], { role: 'FALLBACK', domain: m[1] });
      }
    }
  }
  return roles;
}

async function scanSkillDirectory(rootPath, source, ownerPlugin, ledgerMap, rolesMap, restrictedPaths) {
  const { entries, error } = await listDirSafe(rootPath);
  if (error) {
    if (error === 'EPERM' || error === 'EACCES') restrictedPaths.push(rootPath);
    return [];
  }
  const out = [];
  const now = Date.now();

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('_') || entry.name.startsWith('.')) continue;
    const skillDir = path.join(rootPath, entry.name);
    const skillMd = path.join(skillDir, 'SKILL.md');
    if (!(await pathExists(skillMd))) continue;

    const { text } = await readTextSafe(skillMd);
    const meta = parseFrontmatter(text || '');
    const name = meta.name || entry.name;
    const ledger = ledgerMap.get(name) || ledgerMap.get(entry.name) || null;
    const bytes = Buffer.byteLength(text || '', 'utf8');
    const lastVerified = meta.last_verified || ledger?.last_verified || null;
    const isStale = lastVerified ? (now - Date.parse(lastVerified)) / DAY_MS > 90 : false;
    const subRes = await listDirSafe(skillDir);
    const subDirs = subRes.entries.filter((e) => e.isDirectory()).map((e) => e.name);
    const route = rolesMap.get(name) || rolesMap.get(entry.name) || null;

    out.push({
      id: ownerPlugin ? `${source}:${ownerPlugin}:${name}` : `${source}:${name}`,
      name,
      dir: entry.name,
      source,
      ownerPlugin: ownerPlugin || null,
      version: meta.version || ledger?.version || null,
      loadTier: meta.load_tier || ledger?.load_tier || null,
      lastVerified,
      estTokens: Math.ceil(bytes / 4),
      bytes,
      description: String(meta.description || '').slice(0, 220),
      triggers: Array.isArray(meta.triggers) ? meta.triggers : [],
      negativeTriggers: Array.isArray(meta.negative_triggers) ? meta.negative_triggers : [],
      hasTier1: checkTier1(meta, text),
      isStale,
      ledgerStatus: ledger?.functional_status || (source === 'global' ? 'UNINDEXED' : source.toUpperCase()),
      entrySha16: ledger?.entry_sha256_16 || null,
      routingRole: route?.role || 'UNROUTED',
      routingDomain: route?.domain || null,
      path: skillMd,
      fileUri: toFileUri(skillMd),
      subDirs
    });
  }
  return out;
}

/**
 * Scan all skill roots and return normalized skill inventory + counts.
 */
export async function scanSkills(opts = {}) {
  if (opts.mock || process.env.STACKFORGE_MOCK === '1') {
    return structuredClone(MOCK_SKILLS);
  }
  const roots = resolveRoots(opts);
  const restrictedPaths = [];

  const ledgerPath = path.join(roots.configRoot, 'skills', 'skills_audit_ledger.json');
  const ledger = await readJsoncSafe(ledgerPath);
  const ledgerMap = new Map();
  if (Array.isArray(ledger?.entries)) {
    for (const e of ledger.entries) ledgerMap.set(e.skill, e);
  }

  const rolesMap = await parseRoutingRoles(roots.configRoot, roots.masterMirrorRoot);

  const globalItems = await scanSkillDirectory(
    path.join(roots.configRoot, 'skills'),
    'global',
    null,
    ledgerMap,
    rolesMap,
    restrictedPaths
  );

  // Plugin-bundled skills (both plugins/<p>/skills/* and root plugins/<p>/SKILL.md)
  const pluginItems = [];
  const pluginsList = await listDirSafe(path.join(roots.configRoot, 'plugins'));
  if (pluginsList.error === 'EPERM') restrictedPaths.push(path.join(roots.configRoot, 'plugins'));
  for (const pDir of pluginsList.entries.filter((e) => e.isDirectory())) {
    const pPath = path.join(roots.configRoot, 'plugins', pDir.name);
    const nested = await scanSkillDirectory(
      path.join(pPath, 'skills'),
      'plugin',
      pDir.name,
      ledgerMap,
      rolesMap,
      restrictedPaths
    );
    pluginItems.push(...nested);
    const rootSkill = path.join(pPath, 'SKILL.md');
    if (await pathExists(rootSkill)) {
      const { text } = await readTextSafe(rootSkill);
      const meta = parseFrontmatter(text || '');
      const name = meta.name || pDir.name;
      pluginItems.push({
        id: `plugin:${pDir.name}:${name}`,
        name,
        dir: pDir.name,
        source: 'plugin',
        ownerPlugin: pDir.name,
        version: meta.version || null,
        loadTier: meta.load_tier || null,
        lastVerified: meta.last_verified || null,
        estTokens: Math.ceil(Buffer.byteLength(text || '', 'utf8') / 4),
        bytes: Buffer.byteLength(text || '', 'utf8'),
        description: String(meta.description || '').slice(0, 220),
        triggers: Array.isArray(meta.triggers) ? meta.triggers : [],
        negativeTriggers: Array.isArray(meta.negative_triggers) ? meta.negative_triggers : [],
        hasTier1: checkTier1(meta, text),
        isStale: false,
        ledgerStatus: 'PLUGIN_BUNDLED',
        entrySha16: null,
        routingRole: rolesMap.get(name)?.role || 'UNROUTED',
        routingDomain: rolesMap.get(name)?.domain || null,
        path: rootSkill,
        fileUri: toFileUri(rootSkill),
        subDirs: []
      });
    }
  }

  const builtinItems = await scanSkillDirectory(
    path.join(roots.builtinRoot, 'skills'),
    'builtin',
    null,
    ledgerMap,
    rolesMap,
    restrictedPaths
  );

  const agentsItems = await scanSkillDirectory(
    path.join(roots.agentsRoot, 'skills'),
    'agents',
    null,
    ledgerMap,
    rolesMap,
    restrictedPaths
  );

  const archiveRes = await listDirSafe(path.join(roots.configRoot, 'skills', '_archive'));
  const archived = archiveRes.entries.filter((e) => e.isDirectory()).map((e) => e.name);

  let catalogDir = path.join(roots.configRoot, 'catalog', 'entries');
  let catalogRes = await listDirSafe(catalogDir);
  if (catalogRes.error) {
    catalogDir = path.join(roots.masterMirrorRoot, 'catalog', 'entries');
    catalogRes = await listDirSafe(catalogDir);
  }
  const catalogEntries = catalogRes.entries
    .filter((e) => e.isFile() && e.name.endsWith('.md'))
    .map((e) => ({
      id: `catalog:${e.name.replace(/\.md$/, '')}`,
      name: e.name.replace(/\.md$/, ''),
      source: 'catalog',
      description: 'Starred knowledge catalog brief',
      path: path.join(catalogDir, e.name),
      fileUri: toFileUri(path.join(catalogDir, e.name))
    }));

  const items = [...globalItems, ...pluginItems, ...builtinItems, ...agentsItems];
  return {
    items,
    archived,
    catalogEntriesCount: catalogEntries.length,
    catalogEntries,
    counts: {
      global: globalItems.length,
      plugin: pluginItems.length,
      builtin: builtinItems.length,
      agents: agentsItems.length,
      archived: archived.length,
      totalActive: items.length
    },
    restrictedPaths
  };
}
