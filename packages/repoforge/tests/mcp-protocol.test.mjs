/**
 * tests/mcp-protocol.test.mjs
 * Live stdio protocol & SEP-1865 integration test spawning dist/server.mjs.
 * Asserts zero non-JSON stdout contamination, 7 tools, ui:// resource MIME/size, and traversal protection.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.join(__dirname, '..', 'dist', 'server.mjs');

class McpStdioClient {
  #proc;
  #pending = new Map();
  #rl;
  nonJsonLines = [];

  constructor(filePath) {
    this.#proc = spawn(process.execPath, [filePath], {
      env: { ...process.env, REPOFORGE_MOCK: '1' },
      stdio: ['pipe', 'pipe', 'pipe']
    });
    this.#proc.stderr.on('data', () => {});
    this.#rl = createInterface({ input: this.#proc.stdout });
    this.#rl.on('line', (line) => {
      try {
        const msg = JSON.parse(line);
        if (msg.id != null && this.#pending.has(msg.id)) {
          const { resolve, timer } = this.#pending.get(msg.id);
          clearTimeout(timer);
          this.#pending.delete(msg.id);
          resolve(msg);
        }
      } catch {
        this.nonJsonLines.push(line);
      }
    });
  }

  request(id, method, params = {}) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(`Timeout waiting for ${method} (id=${id})`));
      }, 6000);
      this.#pending.set(id, { resolve, timer });
      this.#proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  notify(method, params = {}) {
    this.#proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  close() {
    this.#rl.close();
    this.#proc.kill();
  }
}

let client;

before(async () => {
  client = new McpStdioClient(serverPath);
});

after(() => {
  client?.close();
});

describe('MCP Protocol & SEP-1865 live stdio verification', () => {
  it('completes initialize + notifications/initialized cleanly', async () => {
    const res = await client.request(1, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'repoforge-test', version: '0.1.0' }
    });
    assert.equal(res.result?.serverInfo?.name, 'antigravity-repoforge-mcp');
    assert.ok(res.result?.instructions?.includes('open_repos_workbench'), 'InitializeResult.instructions missing');
    assert.ok(res.result?.capabilities?.resources, 'resources capability missing');
    assert.ok(res.result?.capabilities?.tools, 'tools capability missing');
    client.notify('notifications/initialized', {});
  });

  it('lists all 13 tools with expected metadata and app-only visibility', async () => {
    const res = await client.request(2, 'tools/list', {});
    const tools = res.result?.tools ?? [];
    assert.equal(tools.length, 13);

    const openTool = tools.find((t) => t.name === 'open_repos_workbench');
    assert.ok(openTool, 'missing open_repos_workbench');
    assert.equal(openTool._meta?.ui?.resourceUri, 'ui://repoforge/workbench.html');
    assert.ok(Array.isArray(openTool._meta?.['com.google.antigravity/ui']?.entrypoints));

    const saveTool = tools.find((t) => t.name === 'app_save_repo_triage');
    assert.ok(saveTool, 'missing app_save_repo_triage');
    assert.deepEqual(saveTool._meta?.ui?.visibility, ['app']);

    for (const expected of ['repos_daily_delta', 'repo_update_metadata', 'repos_local_drift', 'repo_get_ci_logs', 'repo_scaffold_hygiene', 'repo_generate_profile_showcase']) {
      assert.ok(tools.some((t) => t.name === expected), `missing ${expected}`);
    }
  });

  it('lists and reads SEP-1865 ui://repoforge/workbench.html HTML resource under 10 MiB', async () => {
    const listRes = await client.request(3, 'resources/list', {});
    const resource = (listRes.result?.resources ?? []).find((r) => r.uri === 'ui://repoforge/workbench.html');
    assert.ok(resource, 'ui://repoforge/workbench.html missing from resources/list');

    const readRes = await client.request(4, 'resources/read', { uri: 'ui://repoforge/workbench.html' });
    const item = readRes.result?.contents?.[0];
    assert.equal(item?.mimeType, 'text/html;profile=mcp-app');
    assert.ok(item?.text.includes('<script>'), 'missing bundled JS script');
    assert.ok(!item?.text.includes('vite'), 'Zero-Vite policy violated in built HTML');
    assert.equal(item.text.match(/<\/body>/gi)?.length, 1, 'corrupted $ replacement in bundled HTML');
    const m = item.text.match(/<script>([\s\S]*)<\/script>/);
    assert.ok(m, 'script tag missing');
    const vm = await import('node:vm');
    assert.doesNotThrow(() => new vm.Script(m[1]), 'bundled workbench JS has syntax error');
    assert.ok(item.text.includes('id="refresh-btn"'), 'Refresh button missing');
    assert.ok(item.text.includes('id="type-filter"'), 'Type filter missing');
    assert.ok(item.text.includes('id="sort-select"'), 'Sort selector missing');
    assert.ok(item.text.includes('id="bulk-apply"'), 'Bulk triage bar missing');
    assert.ok(item.text.includes('visibilitychange'), 'Daily auto-refresh visibility handler missing');
    assert.ok(item.text.includes('open_repos_workbench'), 'UI Refresh must invoke open_repos_workbench to preserve local drift');
    assert.ok(item.text.includes('~standard'), 'toggle-aux-pane request must pass a Standard Schema validator');
    assert.ok(!item.text.includes('{parse:'), 'Invalid {parse:} schema passed to Protocol.request');
    assert.ok(Buffer.byteLength(item.text, 'utf8') < 10 * 1024 * 1024);
  });

  it('restores saved decisions with notes across app_save_repo_triage -> open_repos_workbench and allows confirmed repo_update_metadata', async () => {
    const saveOk = await client.request(13, 'tools/call', {
      name: 'app_save_repo_triage',
      arguments: {
        decisions: [{ fullName: 'OxDurgeshxO/agy-forge', mode: 'audit', action: 'keep', note: 'Flagship CLI' }]
      }
    });
    assert.ok(!saveOk.result?.isError);

    const wb = await client.request(14, 'tools/call', { name: 'open_repos_workbench', arguments: {} });
    assert.ok(wb.result?.structuredContent?.savedDecisions?.some((d) => d.fullName === 'OxDurgeshxO/agy-forge' && d.note === 'Flagship CLI'));

    const updArgs = { fullName: 'OxDurgeshxO/agy-forge', description: 'Updated CLI' };
    const preview = await client.request(19, 'tools/call', { name: 'repo_update_metadata', arguments: updArgs });
    assert.equal(preview.result?.structuredContent?.after?.description, 'Updated CLI');
    const updOk = await client.request(15, 'tools/call', {
      name: 'repo_update_metadata',
      arguments: { ...updArgs, confirm: true, previewCode: preview.result.structuredContent.previewCode }
    });
    assert.equal(updOk.result?.structuredContent?.ok, true);

    const showcase = await client.request(16, 'tools/call', { name: 'repo_generate_profile_showcase', arguments: {} });
    assert.ok(showcase.result?.structuredContent?.markdown?.includes('agy-forge'));

    const ciLogs = await client.request(17, 'tools/call', { name: 'repo_get_ci_logs', arguments: { fullName: 'OxDurgeshxO/agy-forge' } });
    assert.equal(ciLogs.result?.structuredContent?.runId, 1001);

    const scaffGuard = await client.request(18, 'tools/call', {
      name: 'repo_scaffold_hygiene',
      arguments: { fullName: 'some-org/prod', files: ['SECURITY.md'] }
    });
    assert.equal(scaffGuard.result?.isError, true);
  });

  it('calls repos_list_all, repos_audit_portfolio, repos_language_summary, and open_repos_workbench with {} and refresh=true', async () => {
    const listRes = await client.request(5, 'tools/call', { name: 'repos_list_all', arguments: {} });
    assert.ok(listRes.result?.structuredContent?.totalCount >= 5);

    const privRes = await client.request(6, 'tools/call', { name: 'repos_list_all', arguments: { type: 'private', refresh: true } });
    assert.ok(privRes.result?.structuredContent?.items?.every((r) => r.isPrivate));

    const auditRes = await client.request(7, 'tools/call', { name: 'repos_audit_portfolio', arguments: {} });
    assert.ok(auditRes.result?.structuredContent?.totalRepos >= 5);

    const langRes = await client.request(8, 'tools/call', { name: 'repos_language_summary', arguments: {} });
    assert.ok(langRes.result?.structuredContent?.languages?.length >= 1);

    const uiRes = await client.request(9, 'tools/call', { name: 'open_repos_workbench', arguments: { refresh: true } });
    assert.ok(uiRes.result?.structuredContent?.items?.length >= 5);
  });

  it('rejects path traversal inside app_save_repo_triage, guards repo_update_metadata, and keeps stdout pure JSON', async () => {
    const errRes = await client.request(10, 'tools/call', {
      name: 'app_save_repo_triage',
      arguments: { filename: '../../pwned.md', decisions: [] }
    });
    assert.equal(errRes.result?.isError, true);

    const guardRes = await client.request(11, 'tools/call', {
      name: 'repo_update_metadata',
      arguments: { fullName: 'OxDurgeshxO/agy-forge', description: 'Test' }
    });
    assert.equal(guardRes.result?.structuredContent?.preview, true);

    const deltaRes = await client.request(12, 'tools/call', {
      name: 'repos_daily_delta',
      arguments: {}
    });
    assert.ok(deltaRes.result?.structuredContent?.totalRepos >= 5);

    assert.equal(client.nonJsonLines.length, 0, `Non-JSON stdout detected: ${client.nonJsonLines.join(' | ')}`);
  });
});
