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
      env: { ...process.env, STARFORGE_MOCK: '1' },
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
      clientInfo: { name: 'starforge-test', version: '0.2.0' }
    });
    assert.equal(res.result?.serverInfo?.name, 'antigravity-starforge-mcp');
    assert.ok(res.result?.instructions?.includes('open_stars_workbench'), 'InitializeResult.instructions missing');
    assert.ok(res.result?.capabilities?.resources, 'resources capability missing');
    assert.ok(res.result?.capabilities?.tools, 'tools capability missing');
    client.notify('notifications/initialized', {});
  });

  it('lists all 13 tools with expected metadata and app-only visibility', async () => {
    const res = await client.request(2, 'tools/list', {});
    const tools = res.result?.tools ?? [];
    assert.equal(tools.length, 13);
    for (const name of ['stars_digest', 'stars_audit_risky']) {
      assert.equal(tools.find((t) => t.name === name)?.annotations?.readOnlyHint, true, `${name} must be read-only`);
    }

    const openTool = tools.find((t) => t.name === 'open_stars_workbench');
    assert.ok(openTool, 'missing open_stars_workbench');
    assert.equal(openTool._meta?.ui?.resourceUri, 'ui://starforge/workbench.html');
    assert.ok(Array.isArray(openTool._meta?.['com.google.antigravity/ui']?.entrypoints));

    const saveTool = tools.find((t) => t.name === 'app_save_triage_draft');
    assert.ok(saveTool, 'missing app_save_triage_draft');
    assert.deepEqual(saveTool._meta?.ui?.visibility, ['app']);

    for (const expected of ['stars_daily_delta', 'stars_assign_list', 'stars_release_radar', 'stars_suggest_lists']) {
      assert.ok(tools.some((t) => t.name === expected), `missing ${expected}`);
    }
  });

  it('lists and reads SEP-1865 ui://starforge/workbench.html HTML resource under 10 MiB', async () => {
    const listRes = await client.request(3, 'resources/list', {});
    const resource = (listRes.result?.resources ?? []).find((r) => r.uri === 'ui://starforge/workbench.html');
    assert.ok(resource, 'ui://starforge/workbench.html missing from resources/list');

    const readRes = await client.request(4, 'resources/read', { uri: 'ui://starforge/workbench.html' });
    const item = readRes.result?.contents?.[0];
    assert.equal(item?.mimeType, 'text/html;profile=mcp-app');
    assert.ok(item?.text.includes('<script>'), 'missing bundled JS script');
    assert.ok(!item?.text.includes('vite'), 'Zero-Vite policy violated in built HTML');
    assert.equal(item.text.match(/<\/body>/gi)?.length, 1, 'corrupted $ replacement in bundled HTML');
    // Verify bundled inline JS inside <script>...</script> parses with zero JS syntax errors
    const m = item.text.match(/<script>([\s\S]*)<\/script>/);
    assert.ok(m, 'script tag missing');
    const vm = await import('node:vm');
    assert.doesNotThrow(() => new vm.Script(m[1]), 'bundled workbench JS has syntax error');
    assert.ok(item.text.includes('id="refresh-btn"'), 'Refresh button missing in workbench HTML');
    assert.ok(item.text.includes('id="bulk-apply"'), 'Bulk triage bar missing in workbench HTML');
    assert.ok(item.text.includes('visibilitychange'), 'Daily auto-refresh visibility handler missing');
    assert.ok(Buffer.byteLength(item.text, 'utf8') < 10 * 1024 * 1024);
  });

  it('restores saved decisions with notes across app_save_triage_draft -> open_stars_workbench and allows confirmed stars_assign_list', async () => {
    const saveOk = await client.request(12, 'tools/call', {
      name: 'app_save_triage_draft',
      arguments: {
        decisions: [{ fullName: 'github/github-mcp-server', mode: 'skills', action: 'keep', note: 'Core MCP reference' }]
      }
    });
    assert.ok(!saveOk.result?.isError);

    const wb = await client.request(13, 'tools/call', { name: 'open_stars_workbench', arguments: {} });
    assert.ok(wb.result?.structuredContent?.savedDecisions?.some((d) => d.fullName === 'github/github-mcp-server' && d.note === 'Core MCP reference'));

    const assignArgs = { fullName: 'github/github-mcp-server', listNames: ['skills'] };
    const preview = await client.request(19, 'tools/call', { name: 'stars_assign_list', arguments: { ...assignArgs, confirm: true } });
    assert.equal(preview.result?.structuredContent?.preview, true);
    const wrongCode = await client.request(20, 'tools/call', { name: 'stars_assign_list', arguments: { ...assignArgs, confirm: true, previewCode: 'nope' } });
    assert.equal(wrongCode.result?.isError, true);
    const assignOk = await client.request(14, 'tools/call', {
      name: 'stars_assign_list',
      arguments: { ...assignArgs, confirm: true, previewCode: preview.result.structuredContent.previewCode }
    });
    assert.equal(assignOk.result?.structuredContent?.ok, true);

    const radarRes = await client.request(15, 'tools/call', { name: 'stars_release_radar', arguments: { days: 30 } });
    assert.ok(radarRes.result?.structuredContent?.releases?.length >= 1);

    const suggestRes = await client.request(16, 'tools/call', { name: 'stars_suggest_lists', arguments: {} });
    assert.ok(Array.isArray(suggestRes.result?.structuredContent?.suggestions));
  });

  it('calls stars_list_collections, portfolio_audit_nonforks, and open_stars_workbench with {} and refresh=true', async () => {
    const colRes = await client.request(5, 'tools/call', { name: 'stars_list_collections', arguments: {} });
    assert.equal(colRes.result?.structuredContent?.totalLists, 3);

    const colRefresh = await client.request(9, 'tools/call', { name: 'stars_list_collections', arguments: { refresh: true } });
    assert.equal(colRefresh.result?.structuredContent?.totalLists, 3);

    const auditRes = await client.request(6, 'tools/call', { name: 'portfolio_audit_nonforks', arguments: {} });
    assert.equal(auditRes.result?.structuredContent?.nonForkCount, 3);

    const uiRes = await client.request(7, 'tools/call', { name: 'open_stars_workbench', arguments: { refresh: true } });
    assert.ok(uiRes.result?.structuredContent?.lists?.length >= 1);
    assert.ok(uiRes.result?.structuredContent?.items?.length >= 1);
  });

  it('rejects path traversal inside app_save_triage_draft, guards stars_assign_list, and keeps stdout pure JSON', async () => {
    const errRes = await client.request(8, 'tools/call', {
      name: 'app_save_triage_draft',
      arguments: { filename: '../../pwned.md', decisions: [] }
    });
    assert.equal(errRes.result?.isError, true);

    const guardRes = await client.request(10, 'tools/call', {
      name: 'stars_assign_list',
      arguments: { fullName: 'github/github-mcp-server', listNames: ['skills'] }
    });
    assert.equal(guardRes.result?.structuredContent?.preview, true);
    assert.equal(guardRes.result?.structuredContent?.ok, false);

    const deltaRes = await client.request(11, 'tools/call', {
      name: 'stars_daily_delta',
      arguments: {}
    });
    assert.ok(deltaRes.result?.structuredContent?.totalStars >= 4);

    assert.equal(client.nonJsonLines.length, 0, `Non-JSON stdout detected: ${client.nonJsonLines.join(' | ')}`);
  });
});
