import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createChat } from '../chat.mjs';

const turn = () => new Promise(r => setTimeout(r, 5));

test('Claude Code parity: thinking shows, /fork resumes a forked session, /add-dir passes folders', async () => {
  const lab = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-'));
  const extra = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-extra-'));
  const launches = [], processes = [], events = [];
  const chat = createChat({ cwd: lab, dir: path.join(lab, 'chats'), memoryFile: path.join(lab, 'memory.jsonl'), globalClaudeDir: path.join(lab, 'home-claude'),
    activityFile: path.join(lab, 'activity.jsonl'), helper: () => ({ command: 'test' }), memoryServer: () => ({ command: 'test' }),
    broadcast: (type, ev) => events.push(ev), team: () => [], spawnProcess: (cmd, args) => {
      launches.push(args);
      const proc = new EventEmitter();
      proc.stdout = new PassThrough(); proc.stderr = new PassThrough();
      proc.stdin = new Writable({ write(chunk, enc, cb) { cb(); } });
      processes.push(proc); return proc;
    } });
  chat.setOptions({ engine: 'claude' });
  const out = ev => processes.at(-1).stdout.write(JSON.stringify(ev) + '\n');
  try {
    chat.send('Think first');
    out({ type: 'stream_event', session_id: 'orig', event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'Hmm, ' } } });
    out({ type: 'stream_event', session_id: 'orig', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Answer' } } });
    out({ type: 'system', subtype: 'thinking_tokens', estimated_tokens_delta: 50, session_id: 'orig' });
    out({ type: 'result', session_id: 'orig', result: 'Answer' });
    await turn();
    const reply = chat.snapshot().messages.at(-1);
    assert.equal(reply.thinking, 'Hmm, ');
    assert.equal(reply.thinkTokens, 50);
    assert.ok(events.some(e => e.kind === 'think' && e.text === 'Hmm, '));

    // /add-dir: a missing folder is refused; a real one goes to the next start
    assert.match(chat.addDir(path.join(extra, 'nope')).error, /does not exist/);
    assert.deepEqual(chat.addDir(extra).addDirs, [path.resolve(extra)]);
    chat.send('Again'); await turn();
    const args = launches.at(-1);
    assert.equal(args[args.indexOf(path.resolve(extra)) - 1], '--add-dir');
    out({ type: 'result', session_id: 'orig', result: 'ok' }); await turn();

    // /fork: a new chat with the same messages, resuming a fork of the session
    const from = chat.currentId();
    const before = chat.snapshot().messages.length;
    assert.equal(chat.fork().ok, true);
    assert.notEqual(chat.currentId(), from);
    assert.equal(chat.snapshot().messages.length, before);
    chat.send('In the fork'); await turn();
    const f = launches.at(-1);
    assert.ok(f.includes('--fork-session'));
    assert.equal(f[f.indexOf('--resume') + 1], 'orig');
    out({ type: 'result', session_id: 'forked', result: 'fork answer' }); await turn();
    // the fork has its own session from then on
    chat.send('Next in fork'); await turn();
    assert.ok(processes.length === launches.length);
  } finally {
    chat.stopAll?.();
    fs.rmSync(lab, { recursive: true, force: true });
    fs.rmSync(extra, { recursive: true, force: true });
  }
});
