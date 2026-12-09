/**
 * tests/mcp-protocol.test.mjs
 * Live stdio protocol & SEP-1865 integration test spawning dist/server.mjs under STACKFORGE_MOCK=1.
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
      env: { ...process.env, STACKFORGE_MOCK: '1' },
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
before(() => { client = new McpStdioClient(serverPath); });
after(() => { client?.close(); });

describe('Stage 3 — MCP Protocol & SEP-1865 live stdio verification', () => {
  it('completes initialize + notifications/initialized cleanly', async () => {
    const res = await client.request(1, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'stackforge-test', version: '0.1.0' }
    });
    assert.equal(res.result?.serverInfo?.name, 'antigravity-stackforge-mcp');
    assert.ok(res.result?.instructions?.includes('open_stack_workbench'));
    assert.ok(res.result?.capabilities?.resources);
    assert.ok(res.result?.capabilities?.tools);
    client.notify('notifications/initialized', {});
  });

  it('lists all 11 tools with expected metadata and app-only visibility', async () => {
    const res = await client.request(2, 'tools/list', {});
    const tools = res.result?.tools ?? [];
    assert.equal(tools.length, 11);

    const openTool = tools.find((t) => t.name === 'open_stack_workbench');
    assert.equal(openTool._meta?.ui?.resourceUri, 'ui://stackforge/workbench.html');
    assert.ok(Array.isArray(openTool._meta?.['com.google.antigravity/ui']?.entrypoints));

    const saveTool = tools.find((t) => t.name === 'app_save_stack_notes');
    assert.deepEqual(saveTool._meta?.ui?.visibility, ['app']);

    for (const expected of ['stack_dependency_graph', 'stack_run_diagnostic', 'app_generate_fix_plan']) {
      assert.ok(tools.some((t) => t.name === expected), `missing ${expected}`);
    }
  });

  it('serves SEP-1865 ui://stackforge/workbench.html under 10 MiB with Zero-Vite bundle', async () => {
    const listRes = await client.request(3, 'resources/list', {});
    const resource = (listRes.result?.resources ?? []).find((r) => r.uri === 'ui://stackforge/workbench.html');
    assert.ok(resource);

    const readRes = await client.request(4, 'resources/read', { uri: 'ui://stackforge/workbench.html' });
    const item = readRes.result?.contents?.[0];
    assert.equal(item?.mimeType, 'text/html;profile=mcp-app');
    assert.ok(item?.text.includes('<script>'));
    assert.ok(!item?.text.includes('vite'));
    assert.equal(item.text.match(/<\/body>/gi)?.length, 1);
    assert.ok(Buffer.byteLength(item.text, 'utf8') < 10 * 1024 * 1024);
  });

  it('executes all 8 tools cleanly including separated categories, intent simulation, and {} workbench open', async () => {
    const ov = await client.request(5, 'tools/call', { name: 'stack_overview', arguments: {} });
    assert.equal(ov.result?.structuredContent?.grade, 'A+');

    let nextId = 10;
    for (const cat of ['skills', 'mcps', 'plugins', 'clis', 'extensions', 'frameworks', 'harnesses', 'rules', 'hooks', 'agents']) {
      const r = await client.request(nextId++, 'tools/call', { name: 'stack_list_category', arguments: { category: cat } });
      assert.equal(r.result?.structuredContent?.category, cat);
      assert.ok(r.result?.structuredContent?.items?.length >= 1, `Expected items for ${cat}`);
    }

    const inspect = await client.request(nextId++, 'tools/call', { name: 'stack_inspect_item', arguments: { category: 'plugins', id: 'starforge' } });
    assert.equal(inspect.result?.structuredContent?.found, true);

    const hier = await client.request(nextId++, 'tools/call', { name: 'stack_hierarchy_map', arguments: { intentQuery: 'build a website landing' } });
    assert.equal(hier.result?.structuredContent?.levels?.length, 6);
    assert.equal(hier.result?.structuredContent?.simulation?.matchedIntent, true);

    const health = await client.request(nextId++, 'tools/call', { name: 'stack_health_audit', arguments: {} });
    assert.equal(health.result?.structuredContent?.score, 100);

    const delta = await client.request(nextId++, 'tools/call', { name: 'stack_daily_delta', arguments: {} });
    assert.equal(typeof delta.result?.structuredContent?.scoreDelta, 'number');

    const open = await client.request(nextId++, 'tools/call', { name: 'open_stack_workbench', arguments: {} });
    assert.ok(open.result?.structuredContent?.skills?.items?.length >= 1);
    assert.ok(open.result?.structuredContent?.dependencyGraph?.nodes?.length >= 4);
    assert.equal(open.result?.structuredContent?.tokenBudget?.ceiling, 10240);

    const graph = await client.request(nextId++, 'tools/call', { name: 'stack_dependency_graph', arguments: { focusId: 'plugin:starforge' } });
    assert.ok(graph.result?.structuredContent?.nodes?.length >= 2);

    const diag = await client.request(nextId++, 'tools/call', { name: 'stack_run_diagnostic', arguments: { target: 'doctor' } });
    assert.equal(diag.result?.structuredContent?.ok, true);

    const fix = await client.request(nextId++, 'tools/call', { name: 'app_generate_fix_plan', arguments: { gapCode: 'MISSING_MCP_INSTRUCTIONS' } });
    assert.equal(fix.result?.structuredContent?.code, 'MISSING_MCP_INSTRUCTIONS');

    const save = await client.request(nextId++, 'tools/call', {
      name: 'app_save_stack_notes',
      arguments: { decisions: [{ category: 'mcps', id: 'cloudflare-mcp', action: 'consolidate', note: 'Use cf CLI' }] }
    });
    assert.equal(save.result?.structuredContent?.saved, 1);
    assert.equal(client.nonJsonLines.length, 0);
  });
});
