// The memory server must work in a brain folder whose brain/ subfolder is missing (it used to fail with
// ENOENT on brain/memory.jsonl.lock).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('memory server creates a missing brain/ folder and saves', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cos-memdir-'));
  const file = path.join(dir, 'brain', 'memory.jsonl');
  const p = spawn(process.execPath, [path.join(ROOT, 'memory-mcp.mjs')], { env: { ...process.env, MEMORY_FILE_PATH: file.split(path.sep).join('/') } });
  let out = '';
  p.stdout.on('data', d => { out += d; });
  const send = m => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
  const waitFor = id => new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('timeout: ' + out)), 15000);
    const iv = setInterval(() => {
      const line = out.split('\n').find(l => l.includes(`"id":${id}`));
      if (line) { clearInterval(iv); clearTimeout(t); res(JSON.parse(line)); }
    }, 20);
  });
  try {
    send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
    await waitFor(1);
    send({ method: 'notifications/initialized' });
    send({ id: 2, method: 'tools/call', params: { name: 'create_entities', arguments: { entities: [{ name: 'X', entityType: 't', observations: ['hi'] }] } } });
    const r = await waitFor(2);
    assert.ok(!r.error && !r.result?.isError, JSON.stringify(r));
    assert.match(fs.readFileSync(file, 'utf8'), /"name":"X"/);
  } finally { p.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
});
