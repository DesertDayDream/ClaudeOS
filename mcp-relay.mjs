// A transparent MCP transport relay. TerminalOS mediates calls before the external server sees them.
import http from 'node:http';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { SSEClientTransport, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const config = JSON.parse(process.env.CLAUDEOS_RELAY_CONFIG || '{}');
const source = process.env.CLAUDEOS_RELAY_SOURCE || 'external';
const approved = process.env.CLAUDEOS_RELAY_APPROVAL !== '1';
function ask(message) {
  if (approved) return Promise.resolve(true);
  return new Promise(resolve => {
    const body = JSON.stringify({ ...(process.env.CLAUDEOS_WHO ? { who: process.env.CLAUDEOS_WHO } : { chat: process.env.CLAUDEOS_CHAT }), tool_name: `mcp__${source}__${message.params?.name || ''}`, input: message.params?.arguments || {} });
    const req = http.request({ host: '127.0.0.1', port: Number(process.env.CLAUDEOS_PORT), path: '/api/approval', method: 'POST', headers: { 'content-type': 'application/json', 'x-claudeos-token': process.env.CLAUDEOS_TOKEN || '', 'content-length': Buffer.byteLength(body) } }, res => {
      let data = ''; res.on('data', chunk => { data += chunk; }); res.on('end', () => { try { resolve(JSON.parse(data).behavior === 'allow'); } catch { resolve(false); } });
    });
    req.on('error', () => resolve(false)); req.end(body);
  });
}

const inherited = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => v !== undefined && !/^CLAUDEOS_/i.test(k)));
const downstream = config.url ? new (config.type === 'sse' ? SSEClientTransport : StreamableHTTPClientTransport)(new URL(config.url), { requestInit: { headers: config.headers || {} } })
  : new StdioClientTransport({ command: config.command, args: config.args || [], env: { ...inherited, ...(config.env || {}) }, stderr: 'inherit' });
const upstream = new StdioServerTransport();
let closed = false;
const cancelled = new Set();
async function close() { if (closed) return; closed = true; await Promise.allSettled([upstream.close(), downstream.close()]); }
upstream.onclose = () => { void close(); };
downstream.onclose = () => { void close(); };
upstream.onerror = downstream.onerror = error => { console.error(`MCP relay error: ${error.message}`); };
downstream.onmessage = message => { void upstream.send(message).catch(error => console.error(`MCP relay response failed: ${error.message}`)); };
upstream.onmessage = message => { void (async () => {
  if (message.method === 'notifications/cancelled') cancelled.add(message.params?.requestId);
  if (message.method === 'tools/call' && message.id != null && !(await ask(message))) {
    await upstream.send({ jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text: 'This tool call was not approved in TerminalOS.' }], isError: true } }); return;
  }
  if (cancelled.delete(message.id) || closed) return;
  await downstream.send(message);
})().catch(async error => {
  if (message.id != null) await upstream.send({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: `MCP relay failed: ${error.message}` } });
}); };
void (async () => { await downstream.start(); await upstream.start(); })().catch(error => { console.error(`MCP relay startup failed: ${error.message}`); void close(); process.exitCode = 1; });
