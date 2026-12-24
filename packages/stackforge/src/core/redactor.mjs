/**
 * src/core/redactor.mjs
 * Secret Shield redactor, safe JSON/JSONC/YAML-frontmatter parsers, and EPERM-resilient FS helpers.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const SECRET_PATTERNS = [
  /AKIA[0-9A-Z]{16}/g,
  /AIza[0-9A-Za-z\-_]{30,45}/g,
  /sk-[a-zA-Z0-9\-_]{20,}/g,
  /ghp_[a-zA-Z0-9]{20,}/g,
  /gho_[a-zA-Z0-9]{20,}/g,
  /github_pat_[a-zA-Z0-9_]{20,}/g,
  /xox[baprs]-[a-zA-Z0-9\-]{10,}/g,
  /(?:gh[usr]_|npm_|hf_|glpat-)[A-Za-z0-9\-_]{16,}/g,
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/g
];

/**
 * Redact common credential patterns and secret CLI flags from arbitrary text/objects.
 */
export function redactSecrets(input) {
  let out = typeof input === 'string' ? input : JSON.stringify(input ?? '');
  for (const rx of SECRET_PATTERNS) {
    out = out.replace(rx, '[REDACTED_SECRET_MATCH]');
  }
  // Values stop at quotes and backslashes so redacting JSON text cannot break it
  out = out.replace(/(--?[a-zA-Z0-9_-]*(?:token|key|secret|password|auth)[a-zA-Z0-9_-]*=)([^\s"'`\\]+)/gi, '$1[REDACTED_SECRET_MATCH]');
  out = out.replace(/((?:api[_-]?key|token|secret|password)[a-zA-Z0-9_-]*(?:=|:\s+))([^\s"'`\\&,;}\]]+)/gi, '$1[REDACTED_SECRET_MATCH]');
  out = out.replace(/(authorization:\s*(?:basic|token)\s+)[^\s"'`\\]+/gi, '$1[REDACTED_SECRET_MATCH]');
  return out;
}

/** Drop the login part, query string and fragment, where keys are usually carried. */
function stripUrlSecrets(raw) {
  try {
    const u = new URL(raw);
    return redactSecrets(`${u.protocol}//${u.host}${u.pathname}`);
  } catch {
    return '[unreadable URL]';
  }
}

/**
 * Sanitize a single MCP server definition, stripping all secret values while keeping key names.
 */
export function sanitizeMcpServerEntry(name, cfg = {}, extras = {}) {
  // Values can be secrets in any format, so only the flag names leave this function
  const rawArgs = Array.isArray(cfg.args) ? cfg.args.map(String) : [];
  const args = rawArgs.map((a) => a.match(/^--?[A-Za-z][A-Za-z0-9_-]*/)?.[0]).filter(Boolean);
  const url = cfg.url || cfg.serverUrl ? stripUrlSecrets(String(cfg.url || cfg.serverUrl)) : null;
  return {
    name,
    transport: url ? 'http' : 'stdio',
    command: cfg.command ? redactSecrets(String(cfg.command)) : null,
    url,
    args,
    argCount: rawArgs.length,
    disabled: Boolean(cfg.disabled),
    envKeys: cfg.env && typeof cfg.env === 'object' ? Object.keys(cfg.env) : [],
    headerKeys: cfg.headers && typeof cfg.headers === 'object' ? Object.keys(cfg.headers) : [],
    ...extras
  };
}

/**
 * Strip line comments (outside strings) and trailing commas safely for JSONC manifests.
 */
function stripJsonc(raw) {
  let inStr = false;
  let escape = false;
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const next = raw[i + 1];
    if (inStr) {
      out += ch;
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < raw.length && raw[i] !== '\n') i++;
      out += '\n';
      continue;
    }
    out += ch;
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

/**
 * Read and parse JSON/JSONC safely; returns `{ _error }` on EPERM/ENOENT/parse failure.
 */
export async function readJsoncSafe(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    try {
      return JSON.parse(raw);
    } catch {
      return JSON.parse(stripJsonc(raw));
    }
  } catch (err) {
    return { _error: err.code || err.message || 'READ_ERROR' };
  }
}

/**
 * Read UTF-8 file safely without throwing on EPERM/ENOENT.
 */
export async function readTextSafe(filePath) {
  try {
    return { text: await fs.readFile(filePath, 'utf8'), error: null };
  } catch (err) {
    return { text: null, error: err.code || err.message || 'READ_ERROR' };
  }
}

/**
 * List directory entries safely without throwing on EPERM/ENOENT.
 */
export async function listDirSafe(dirPath) {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    return { entries, error: null };
  } catch (err) {
    return { entries: [], error: err.code || err.message || 'READ_ERROR' };
  }
}

export async function pathExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * Parse YAML frontmatter supporting scalar values, lists, and `>-` / `|` multiline blocks.
 */
export function parseFrontmatter(text) {
  const m = String(text ?? '').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const lines = m[1].split(/\r?\n/);
  const meta = {};
  let activeKey = null;
  let blockMode = null;
  let blockLines = [];

  const flushBlock = () => {
    if (activeKey && blockMode) {
      meta[activeKey] = blockMode.startsWith('>') ? blockLines.join(' ').trim() : blockLines.join('\n').trim();
    }
    blockMode = null;
    blockLines = [];
  };

  for (const rawLine of lines) {
    const blockMatch = activeKey && blockMode && /^\s+/.test(rawLine);
    if (blockMatch) {
      blockLines.push(rawLine.trim());
      continue;
    }
    if (blockMode) flushBlock();

    const listMatch = rawLine.match(/^\s+-\s+(.*)$/);
    if (listMatch && activeKey) {
      if (!Array.isArray(meta[activeKey])) meta[activeKey] = [];
      const item = listMatch[1].trim().replace(/^['"]|['"]$/g, '');
      if (item) meta[activeKey].push(item);
      continue;
    }

    const kv = rawLine.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    activeKey = kv[1];
    const val = kv[2].trim();
    if (val === '>' || val === '>-' || val === '|' || val === '|-') {
      blockMode = val;
      blockLines = [];
      meta[activeKey] = '';
    } else if (val === '') {
      meta[activeKey] = [];
    } else {
      meta[activeKey] = val.replace(/^['"]|['"]$/g, '');
    }
  }
  if (blockMode) flushBlock();
  return meta;
}

/**
 * Convert local filesystem path to normalized file:/// URI across Windows and POSIX hosts.
 */
export function toFileUri(filePath) {
  if (!filePath) return null;
  const raw = String(filePath).replace(/\\/g, '/');
  if (/^[A-Za-z]:\//.test(raw)) return `file:///${raw}`;
  if (raw.startsWith('/')) return `file://${raw}`;
  const resolved = path.resolve(filePath).replace(/\\/g, '/');
  return resolved.startsWith('/') ? `file://${resolved}` : `file:///${resolved}`;
}

/**
 * Resolve canonical Antigravity root directories with optional test overrides.
 */
export function resolveRoots(opts = {}) {
  const home = opts.homeDir || os.homedir();
  const geminiRoot = path.join(home, '.gemini');
  return {
    home,
    configRoot: opts.configRoot || path.join(geminiRoot, 'config'),
    builtinRoot: opts.builtinRoot || path.join(geminiRoot, 'antigravity', 'builtin'),
    mcpSchemaRoot: opts.mcpSchemaRoot || path.join(geminiRoot, 'antigravity', 'mcp'),
    scratchRoot: opts.scratchRoot || path.join(geminiRoot, 'antigravity', 'scratch'),
    agentsRoot: opts.agentsRoot || path.join(home, '.agents'),
    masterMirrorRoot:
      opts.masterMirrorRoot || path.join(geminiRoot, 'antigravity', 'scratch', 'antigravity-master-config')
  };
}
