import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { discoverClaudeMcp, bridgeClaudeMcp } from '../codex-integrations.mjs';

test('discovers project and enabled scoped plugin servers without overriding TerminalOS', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'claudeos-integrations-'));
  const brain = path.join(root, 'brain'), claude = path.join(root, 'claude'), plugin = path.join(root, 'plugin');
  const put = (p, value) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(value)); };
  try {
    put(path.join(brain, '.mcp.json'), { mcpServers: { memory: { command: 'bad' }, project_server: { command: 'node', args: ['${PROJECT_ARG:-default}'] }, disabled: { command: 'bad' } } });
    put(path.join(brain, '.claude', 'settings.json'), { enabledPlugins: { 'enabled@market': true, 'disabled@market': false }, disabledMcpjsonServers: ['disabled'] });
    put(path.join(claude, 'plugins', 'installed_plugins.json'), { plugins: { 'enabled@market': [{ scope: 'user', installPath: plugin }], 'disabled@market': [{ scope: 'user', installPath: plugin }] } });
    put(path.join(plugin, '.mcp.json'), { mcpServers: { tool: { command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/main.js'] } } });
    const result = discoverClaudeMcp({ brain, claudeDir: claude, userFile: path.join(root, 'user.json'), env: { PROJECT_ARG: 'actual' } });
    assert.deepEqual(result.servers.map(s => s.source), ['project_server', 'plugin:enabled@market:tool']);
    assert.equal(result.servers[0].config.args[0], 'actual');
    assert.equal(result.servers[1].config.args[0], `${plugin}/main.js`);
    assert.equal(Object.keys(bridgeClaudeMcp({ servers: result.servers, helper: () => ({ command: 'node' }), mode: 'plan' })).length, 0);
    const scoped = discoverClaudeMcp({ brain, claudeDir: claude, userFile: path.join(root, 'user.json'), scope: { settings: { enabledPlugins: { 'enabled@market': false } } } });
    assert.deepEqual(scoped.servers.map(s => s.source), ['project_server']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('relay forwards real MCP calls only after approval', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'claudeos-relay-'));
  let allow = false; const calls = [];
  const server = http.createServer((req, res) => { let body = ''; req.on('data', x => { body += x; }); req.on('end', () => { calls.push(JSON.parse(body)); res.end(JSON.stringify({ behavior: allow ? 'allow' : 'deny' })); }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const file = path.join(root, 'memory.jsonl');
  const config = { command: process.execPath, args: [path.resolve('memory-mcp.mjs')], env: { MEMORY_FILE_PATH: file } };
  const child = spawn(process.execPath, ['mcp-relay.mjs'], { env: { ...process.env, CLAUDEOS_RELAY_CONFIG: JSON.stringify(config), CLAUDEOS_RELAY_SOURCE: 'project_test', CLAUDEOS_RELAY_APPROVAL: '1', CLAUDEOS_PORT: String(server.address().port), CLAUDEOS_CHAT: 'test', CLAUDEOS_TOKEN: 'secret' }, stdio: ['pipe', 'pipe', 'pipe'] });
  let err = ''; child.stderr.on('data', x => { err += x; });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const call = async (id, method, params) => { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); const line = await lines.next(); assert.ok(!line.done, err); return JSON.parse(line.value); };
  try {
    const init = await call(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.ok(init.result, JSON.stringify(init));
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const tools = await call(2, 'tools/list', {}); assert.ok(tools.result.tools.some(t => t.name === 'create_entities'));
    const params = { name: 'create_entities', arguments: { entities: [{ name: 'relay-test', entityType: 'test', observations: [] }] } };
    assert.equal((await call(3, 'tools/call', params)).result.isError, true);
    assert.equal(fs.existsSync(file), false);
    allow = true;
    const result = await call(4, 'tools/call', params); assert.ok(!result.result.isError, JSON.stringify(result));
    assert.match(fs.readFileSync(file, 'utf8'), /relay-test/);
    assert.equal(calls[0].tool_name, 'mcp__project_test__create_entities');
  } finally { child.kill(); await new Promise(resolve => server.close(resolve)); fs.rmSync(root, { recursive: true, force: true }); }
});

test('relay forwards streamable HTTP MCP requests', async () => {
  const upstream = http.createServer((req, res) => {
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    let body = ''; req.on('data', x => { body += x; }); req.on('end', () => {
      const request = JSON.parse(body); if (request.id == null) { res.writeHead(202).end(); return; }
      const result = request.method === 'initialize' ? { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } }
        : request.method === 'tools/list' ? { tools: [{ name: 'hello', inputSchema: { type: 'object' } }] } : { content: [{ type: 'text', text: 'http-ok' }] };
      res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'test-session' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }));
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const config = { type: 'http', url: `http://127.0.0.1:${upstream.address().port}/mcp` };
  const child = spawn(process.execPath, ['mcp-relay.mjs'], { env: { ...process.env, CLAUDEOS_RELAY_CONFIG: JSON.stringify(config), CLAUDEOS_RELAY_APPROVAL: '0' }, stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = ''; child.stderr.on('data', x => { stderr += x; });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const call = async (id, method, params) => { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); const line = await lines.next(); assert.ok(!line.done, stderr); return JSON.parse(line.value); };
  try {
    assert.ok((await call(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } })).result);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    assert.equal((await call(2, 'tools/call', { name: 'hello', arguments: {} })).result.content[0].text, 'http-ok');
  } finally { child.kill(); await new Promise(resolve => upstream.close(resolve)); }
});

test('relay forwards legacy SSE MCP requests', async () => {
  let stream;
  const upstream = http.createServer((req, res) => {
    if (req.method === 'GET') { stream = res; res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }); res.write('event: endpoint\ndata: /messages\n\n'); return; }
    let body = ''; req.on('data', x => { body += x; }); req.on('end', () => {
      const request = JSON.parse(body); res.writeHead(202).end(); if (request.id == null) return;
      const result = request.method === 'initialize' ? { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } } : { content: [{ type: 'text', text: 'sse-ok' }] };
      stream.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: request.id, result })}\n\n`);
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const config = { type: 'sse', url: `http://127.0.0.1:${upstream.address().port}/sse` };
  const child = spawn(process.execPath, ['mcp-relay.mjs'], { env: { ...process.env, CLAUDEOS_RELAY_CONFIG: JSON.stringify(config), CLAUDEOS_RELAY_APPROVAL: '0' }, stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = ''; child.stderr.on('data', x => { stderr += x; });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const call = async (id, method, params) => { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); const line = await lines.next(); assert.ok(!line.done, stderr); return JSON.parse(line.value); };
  try {
    assert.ok((await call(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } })).result);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    assert.equal((await call(2, 'tools/call', { name: 'hello', arguments: {} })).result.content[0].text, 'sse-ok');
  } finally { child.kill(); stream?.end(); await new Promise(resolve => upstream.close(resolve)); }
});
