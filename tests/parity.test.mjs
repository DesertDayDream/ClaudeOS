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
    out({ type: 'result', session_id: 'forked', result: 'ok' }); await turn();

    // /btw: a throwaway fork with no tools, answered without touching the chat
    const msgs = chat.snapshot().messages.length;
    const asked = chat.btw('what did we call it?');
    const b = launches.at(-1);
    assert.ok(b.includes('--fork-session') && b.includes('--no-session-persistence') && b.includes('--strict-mcp-config'));
    assert.equal(b[b.indexOf('--tools') + 1], '');
    assert.equal(b[b.indexOf('--resume') + 1], 'forked');
    processes.at(-1).stdout.end(JSON.stringify({ type: 'result', result: 'We called it Foo.', is_error: false, total_cost_usd: 0.01 }) + '\n');
    processes.at(-1).emit('close', 0);
    assert.deepEqual(await asked, { ok: true, answer: 'We called it Foo.', cost: 0.01 });
    assert.equal(chat.snapshot().messages.length, msgs);

    // /fast: fast mode goes to Claude Code as a setting at the next start
    assert.equal(chat.setOptions({ fast: true }).options.fast, true);
    chat.send('Quick one'); await turn();
    const s = launches.at(-1);
    assert.equal(JSON.parse(s[s.indexOf('--settings') + 1]).fastMode, true);
    assert.equal(chat.setOptions({}).options.fast, undefined);
  } finally {
    chat.stopAll?.();
    fs.rmSync(lab, { recursive: true, force: true });
    fs.rmSync(extra, { recursive: true, force: true });
  }
});

test('each chat keeps its own agent: picking another one in a new chat leaves the busy chat alone', async () => {
  const lab = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-agent-'));
  const chat = createChat({ cwd: lab, dir: path.join(lab, 'chats'), memoryFile: path.join(lab, 'memory.jsonl'), globalClaudeDir: path.join(lab, 'home-claude'),
    activityFile: path.join(lab, 'activity.jsonl'), helper: () => ({ command: 'test' }), memoryServer: () => ({ command: 'test' }),
    broadcast: () => {}, team: () => [], spawnProcess: () => {
      const proc = new EventEmitter();
      proc.stdout = new PassThrough(); proc.stderr = new PassThrough();
      proc.stdin = new Writable({ write(chunk, enc, cb) { cb(); } });
      return proc;
    } });
  chat.setOptions({ engine: 'claude' });
  try {
    const first = chat.currentId();
    assert.equal(chat.send('A long task').ok, true);
    assert.equal(chat.snapshot().busy, true);
    assert.equal(chat.newChat().ok, true);
    assert.notEqual(chat.currentId(), first);
    chat.setOptions({ engine: 'codex' });
    assert.equal(chat.snapshot().options.engine, 'codex');
    chat.open(first);
    assert.equal(chat.snapshot().options.engine || '', '', 'the working chat still answers with Claude');
    assert.equal(chat.newChat().ok, true);
    assert.equal(chat.snapshot().options.engine, 'codex', 'a new chat starts with the last agent picked');
  } finally { chat.stopAll?.(); }
});
