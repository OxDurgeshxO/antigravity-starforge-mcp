/**
 * tests/redactor-scanners.test.mjs
 * Stage 1 TDD suite: redactor, YAML frontmatter, skills, mcps, plugins, clis, mock mode & EPERM resilience.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  redactSecrets,
  sanitizeMcpServerEntry,
  parseFrontmatter,
  readJsoncSafe,
  toFileUri
} from '../src/core/redactor.mjs';
import { scanSkills } from '../src/core/scanners/skills.mjs';
import { scanMcps } from '../src/core/scanners/mcps.mjs';
import { scanPlugins } from '../src/core/scanners/plugins.mjs';
import { scanClis } from '../src/core/scanners/clis.mjs';

describe('Stage 1 — Secret Shield & Parsers', () => {
  it('redacts AWS, Gemini, OpenAI, GitHub tokens, private keys, and secret flags', () => {
    const kGemini = 'AIza' + 'SyDummyGoogleKey12345678901234567890';
    const kAws = 'AKIA' + 'IOSFODNN7EXAMPLE';
    const kGh = 'ghp_' + '1234567890abcdefghijklmnopqrstuvwxyz';
    const kOpenAi = 'sk-' + 'proj-1234567890123456789012345';
    const kPem = '-----BEGIN ' + 'PRIVATE KEY-----\nMIIEv...\n-----END ' + 'PRIVATE KEY-----';
    const sample = [
      `key=${kGemini}`,
      `aws=${kAws}`,
      `gh=${kGh}`,
      `openai=${kOpenAi}`,
      kPem,
      '--api-key=super_secret_token_999'
    ].join('\n');
    const clean = redactSecrets(sample);
    assert.ok(!clean.includes(kGemini), 'Gemini key leaked');
    assert.ok(!clean.includes(kAws), 'AWS key leaked');
    assert.ok(!clean.includes(kGh), 'GitHub PAT leaked');
    assert.ok(!clean.includes(kOpenAi), 'OpenAI key leaked');
    assert.ok(!clean.includes('PRIVATE KEY'), 'Private key leaked');
    assert.ok(!clean.includes('super_secret_token_999'), 'Flag token leaked');
    assert.ok(clean.includes('[REDACTED_SECRET_MATCH]'));
  });

  it('strips env and header secret values from MCP entries, preserving key names only', () => {
    const fakePat = 'ghp_' + 'secret12345678901234567890';
    const fakeEnvPat = 'ghp_' + 'really_secret';
    const entry = sanitizeMcpServerEntry('github', {
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-github', `--token=${fakePat}`],
      env: { GITHUB_PERSONAL_ACCESS_TOKEN: fakeEnvPat },
      headers: { Authorization: 'Bearer secret_bearer_xyz' },
      disabled: false
    });
    assert.equal(entry.name, 'github');
    assert.deepEqual(entry.envKeys, ['GITHUB_PERSONAL_ACCESS_TOKEN']);
    assert.deepEqual(entry.headerKeys, ['Authorization']);
    assert.ok(!JSON.stringify(entry).includes(fakeEnvPat));
    assert.ok(!JSON.stringify(entry).includes('secret_bearer_xyz'));
    assert.ok(!JSON.stringify(entry).includes(fakePat));
  });

  it('parses multiline YAML block scalars (>-) and lists in SKILL.md frontmatter', () => {
    const md = [
      '---',
      'name: sample-skill',
      'version: 1.2.0',
      'load_tier: S',
      'last_verified: 2026-11-28',
      'triggers:',
      '  - "sample"',
      '  - "/sample"',
      'negative_triggers:',
      '  - "unrelated"',
      'description: >-',
      '  First line of description',
      '  second line joined cleanly.',
      '---',
      '# Body'
    ].join('\n');
    const meta = parseFrontmatter(md);
    assert.equal(meta.name, 'sample-skill');
    assert.equal(meta.load_tier, 'S');
    assert.equal(meta.last_verified, '2026-11-28');
    assert.deepEqual(meta.triggers, ['sample', '/sample']);
    assert.deepEqual(meta.negative_triggers, ['unrelated']);
    assert.equal(meta.description, 'First line of description second line joined cleanly.');
  });

  it('parses JSONC with comments and trailing commas, returning structured error on missing path', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-jsonc-'));
    const p = path.join(tmp, 'sample.jsonc');
    await fs.writeFile(p, '// comment\n{\n  "name": "ok",\n}\n', 'utf8');
    const parsed = await readJsoncSafe(p);
    assert.equal(parsed.name, 'ok');
    const missing = await readJsoncSafe(path.join(tmp, 'nope.json'));
    assert.equal(missing._error, 'ENOENT');
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('formats file URIs cleanly on Windows and POSIX paths', () => {
    assert.equal(toFileUri('C:\\Users\\Durgesh\\test.md'), 'file:///C:/Users/Durgesh/test.md');
    assert.equal(toFileUri('/home/user/test.md'), 'file:///home/user/test.md');
  });
});

describe('Stage 1 — Mock & Live Category Scanners', () => {
  it('returns deterministic mock datasets when mock=true', async () => {
    const skills = await scanSkills({ mock: true });
    assert.ok(skills.items.length >= 4);
    assert.ok(skills.counts.global > 0 && skills.counts.plugin > 0 && skills.counts.builtin > 0);

    const mcps = await scanMcps({ mock: true });
    assert.ok(mcps.items.length >= 3);
    assert.ok(mcps.summary.schemaServers > 0);

    const plugins = await scanPlugins({ mock: true });
    assert.ok(plugins.items.length >= 3);

    const clis = await scanClis({ mock: true });
    assert.ok(clis.items.some((c) => c.name === 'node' && c.installed));
  });

  it('scans a synthetic filesystem cleanly and handles missing roots without throwing', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-scan-'));
    const skillDir = path.join(tmp, 'config', 'skills', 'alpha');
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(
      path.join(skillDir, 'SKILL.md'),
      '---\nname: alpha\nversion: 1.0.0\nload_tier: S\nlast_verified: 2026-11-28\ndescription: Alpha skill\ntriggers:\n  - "alpha"\nnegative_triggers:\n  - "beta"\n---\n# Alpha',
      'utf8'
    );
    const res = await scanSkills({
      configRoot: path.join(tmp, 'config'),
      builtinRoot: path.join(tmp, 'missing-builtin'),
      agentsRoot: path.join(tmp, 'missing-agents')
    });
    assert.equal(res.counts.global, 1);
    assert.equal(res.items[0].name, 'alpha');
    assert.equal(res.items[0].hasTier1, true);
    await fs.rm(tmp, { recursive: true, force: true });
  });
});
