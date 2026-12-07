import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

test('Codex desk actions ask before running and respect denial', async () => {
  let allow = false; const requests = [];
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', chunk => { body += chunk; });
    req.on('end', () => { requests.push({ path: req.url, body: JSON.parse(body) }); res.end(JSON.stringify(req.url === '/api/approval' ? { behavior: allow ? 'allow' : 'deny' } : { text: 'started' })); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const child = spawn(process.execPath, ['approval-mcp.mjs'], { env: { ...process.env, CLAUDEOS_PORT: String(server.address().port), CLAUDEOS_DESK: '1', CLAUDEOS_CHAT: 'lab', CLAUDEOS_DESK_APPROVAL: '1' }, stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const call = async id => { child.stdin.write(JSON.stringify({ id, method: 'tools/call', params: { name: 'terminal_run', arguments: { command: 'echo lab' } } }) + '\n'); return JSON.parse((await lines.next()).value).result; };
  try {
    assert.equal((await call(1)).isError, true);
    assert.deepEqual(requests.map(x => x.path), ['/api/approval']);
    allow = true;
    assert.equal((await call(2)).isError, false);
    assert.deepEqual(requests.map(x => x.path), ['/api/approval', '/api/approval', '/api/desk/terminal_run']);
    assert.equal(requests[1].body.input.command, 'echo lab');
  } finally { child.kill(); await new Promise(resolve => server.close(resolve)); }
});
