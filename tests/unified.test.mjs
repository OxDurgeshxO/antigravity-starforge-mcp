import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

process.env.STARFORGE_MOCK = process.env.REPOFORGE_MOCK = process.env.STACKFORGE_MOCK = '1';
const { createUnifiedServer } = await import('../src/mcp/unified.mjs');

async function connect() {
  const server = createUnifiedServer();
  const client = new Client({ name: 'unified-test', version: '0.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return { server, client };
}

test('one server exposes all three tool families with unique names', async () => {
  const { client } = await connect();
  const names = (await client.listTools()).tools.map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  for (const prefix of ['stars_', 'repos_', 'stack_']) assert.ok(names.some((n) => n.startsWith(prefix)), prefix);
  for (const n of ['open_stars_workbench', 'open_repos_workbench']) assert.ok(names.includes(n), n);
});

test('three workbench resources are registered', async () => {
  const { client } = await connect();
  const uris = (await client.listResources()).resources.map((r) => r.uri).sort();
  assert.deepEqual(uris, ['ui://repoforge/workbench.html', 'ui://stackforge/workbench.html', 'ui://starforge/workbench.html']);
});

test('one tool per family answers in mock mode', async () => {
  const { client } = await connect();
  for (const [name, args] of [['stars_list_collections', {}], ['repos_list_all', {}], ['stack_overview', {}]]) {
    const r = await client.callTool({ name, arguments: args });
    assert.ok(!r.isError, `${name}: ${JSON.stringify(r.content)?.slice(0, 200)}`);
  }
});
