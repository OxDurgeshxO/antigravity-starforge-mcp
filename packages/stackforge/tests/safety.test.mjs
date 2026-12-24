import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { redactSecrets, sanitizeMcpServerEntry } from '../src/core/redactor.mjs';
import { computeDailyDelta } from '../src/core/snapshot.mjs';
import { buildHealthReport } from '../src/core/health.mjs';

const FAKE = 'abcdefghij0123456789ZZ';

describe('secret filter', () => {
  it('never returns argument values or URL credentials', () => {
    const out = JSON.stringify(sanitizeMcpServerEntry('x', {
      args: ['--api-key', FAKE, '-e', `API_KEY=${FAKE}`, '--header', `X-Api-Key: ${FAKE}`, `--token=${FAKE}`],
      url: `https://user:${FAKE}@example.test/sse?api_key=${FAKE}`
    }));
    assert.ok(!out.includes(FAKE), out);
    assert.match(out, /--api-key/);
  });

  it('masks known formats in free text and keeps JSON valid', () => {
    const samples = [`API_KEY=${FAKE}`, `X-Api-Key: ${FAKE}`, `Authorization: Basic ${FAKE}`, `https://h/sse?api_key=${FAKE}`,
      `ghs_${FAKE}`, `npm_${FAKE}`, `hf_${FAKE}`, `glpat-${FAKE}`, `--token="${FAKE}"`, `--token=${FAKE}`];
    for (const sample of samples) {
      const out = redactSecrets({ text: sample });
      JSON.parse(out);
      if (!sample.includes('"')) assert.ok(!out.includes(FAKE), `${sample} -> ${out}`);
    }
  });
});

describe('health and delta', () => {
  it('reports no score when the scorecard cannot run', async () => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'stackforge-home-'));
    try {
      const report = await buildHealthReport({ homeDir: home });
      assert.equal(report.score, null);
      assert.equal(report.grade, null);
    } finally {
      await fs.rm(home, { recursive: true, force: true });
    }
  });

  it('leaves the baseline alone when not asked to save', async () => {
    const dataRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'stackforge-delta-'));
    try {
      await computeDailyDelta({ generatedAt: 'a', score: 1, counts: {} }, { dataRoot, save: false });
      const written = (await fs.readdir(dataRoot, { recursive: true, withFileTypes: true })).filter((e) => e.isFile());
      assert.deepEqual(written, []);
    } finally {
      await fs.rm(dataRoot, { recursive: true, force: true });
    }
  });
});
