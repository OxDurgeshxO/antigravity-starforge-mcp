/**
 * src/core/snapshot.mjs
 * Daily delta snapshot comparisons and canonical scratch/ triage persistence.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { readJsoncSafe } from './redactor.mjs';

const SAFE_MD_NAME_RE = /^[A-Za-z0-9._-]+\.md$/;

function diffList(prev = [], curr = []) {
  const prevSet = new Set(prev);
  const currSet = new Set(curr);
  return {
    added: [...currSet].filter((x) => !prevSet.has(x)),
    removed: [...prevSet].filter((x) => !currSet.has(x))
  };
}

/**
 * Compare current snapshot against saved baseline in dataRoot/scratch/ and update baseline.
 */
export async function computeDailyDelta(currentSnapshot, { dataRoot, save = true }) {
  const scratchDir = path.join(dataRoot, 'scratch');
  await fs.mkdir(scratchDir, { recursive: true });
  const snapPath = path.join(scratchDir, 'stackforge-snapshot.json');
  const histPath = path.join(scratchDir, 'stackforge-history.json');

  const prev = await readJsoncSafe(snapPath);
  const hasPrev = Boolean(!prev._error && prev.counts);

  const skillDiff = hasPrev ? diffList(prev.ids?.skills, currentSnapshot.ids?.skills) : { added: [], removed: [] };
  const pluginDiff = hasPrev ? diffList(prev.ids?.plugins, currentSnapshot.ids?.plugins) : { added: [], removed: [] };
  const mcpDiff = hasPrev ? diffList(prev.ids?.mcps, currentSnapshot.ids?.mcps) : { added: [], removed: [] };

  const delta = {
    hasBaseline: hasPrev,
    previousAt: hasPrev ? prev.generatedAt : null,
    currentAt: currentSnapshot.generatedAt,
    scoreDelta: !hasPrev ? 0 : currentSnapshot.score == null || prev.score == null ? null : currentSnapshot.score - prev.score,
    tokenDelta: hasPrev ? (currentSnapshot.alwaysOnTokens ?? 0) - (prev.alwaysOnTokens ?? 0) : 0,
    added: {
      skills: skillDiff.added,
      plugins: pluginDiff.added,
      mcps: mcpDiff.added
    },
    removed: {
      skills: skillDiff.removed,
      plugins: pluginDiff.removed,
      mcps: mcpDiff.removed
    }
  };

  if (!save) return delta;

  await fs.writeFile(snapPath, JSON.stringify(currentSnapshot, null, 2), 'utf8');
  const histRaw = await readJsoncSafe(histPath);
  const entries = Array.isArray(histRaw?.entries) ? histRaw.entries : [];
  entries.push({
    date: currentSnapshot.generatedAt,
    score: currentSnapshot.score,
    alwaysOnTokens: currentSnapshot.alwaysOnTokens,
    counts: currentSnapshot.counts
  });
  await fs.writeFile(histPath, JSON.stringify({ entries: entries.slice(-30) }, null, 2), 'utf8');
  return delta;
}

/**
 * Save user triage tags & notes strictly inside verified scratch/ directory.
 */
export async function saveStackNotes(decisions, { scratchRoot, filename = 'stack-triage.md' }) {
  if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\') || filename.includes('\0') || !SAFE_MD_NAME_RE.test(filename)) {
    throw new Error(`Invalid filename or path traversal attempt: ${filename}`);
  }
  const base = path.resolve(scratchRoot);
  await fs.mkdir(base, { recursive: true });
  const realBase = await fs.realpath(base);
  const mdTarget = path.resolve(realBase, filename);
  const jsonTarget = path.resolve(realBase, 'stack-triage-state.json');

  if (!mdTarget.startsWith(realBase + path.sep) || !jsonTarget.startsWith(realBase + path.sep)) {
    throw new Error('Resolved target escaped scratchRoot');
  }

  const normalized = (Array.isArray(decisions) ? decisions : []).map((d) => ({
    category: String(d.category || 'general'),
    id: String(d.id || ''),
    action: ['keep', 'audit', 'consolidate', 'archive'].includes(d.action) ? d.action : 'audit',
    note: d.note ? String(d.note).slice(0, 500) : undefined
  }));

  const lines = [
    '# StackForge Triage Notes',
    `Updated: ${new Date().toISOString()}`,
    '',
    '| Category | Item | Action | Note |',
    '|---|---|---|---|',
    ...normalized.map((d) => `| ${d.category} | ${d.id} | ${d.action} | ${(d.note || '').replace(/\|/g, '/')} |`)
  ];

  await fs.writeFile(mdTarget, lines.join('\n') + '\n', 'utf8');
  await fs.writeFile(jsonTarget, JSON.stringify({ updatedAt: new Date().toISOString(), decisions: normalized }, null, 2), 'utf8');

  return {
    saved: normalized.length,
    file: `scratch/${filename}`,
    stateFile: 'scratch/stack-triage-state.json'
  };
}

export async function loadStackNotes({ scratchRoot }) {
  const jsonTarget = path.join(path.resolve(scratchRoot), 'stack-triage-state.json');
  const state = await readJsoncSafe(jsonTarget);
  return {
    decisions: Array.isArray(state?.decisions) ? state.decisions : [],
    updatedAt: state?.updatedAt || null
  };
}
