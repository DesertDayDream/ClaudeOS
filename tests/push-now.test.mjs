import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createChat } from '../chat.mjs';

const turn = () => new Promise(r => setTimeout(r, 5));

test('messages sent while answering queue up; Send now interrupts; Stop holds the queue', async () => {
  const lab = fs.mkdtempSync(path.join(os.tmpdir(), 'push-now-'));
  const processes = [], writes = [], events = [];
  const chat = createChat({ cwd: lab, dir: path.join(lab, 'chats'), memoryFile: path.join(lab, 'memory.jsonl'), globalClaudeDir: path.join(lab, 'home-claude'),
    activityFile: path.join(lab, 'activity.jsonl'), helper: () => ({ command: 'test' }), memoryServer: () => ({ command: 'test' }),
    broadcast: (type, ev) => events.push(ev), team: () => [], spawnProcess: () => {
      const proc = new EventEmitter();
      proc.stdout = new PassThrough(); proc.stderr = new PassThrough();
      proc.stdin = new Writable({ write(chunk, enc, cb) { writes.push(JSON.parse(String(chunk))); cb(); } });
      processes.push(proc); return proc;
    } });
  chat.setOptions({ engine: 'claude' });
  const answer = result => processes.at(-1).stdout.write(JSON.stringify({ type: 'result', session_id: 's1', result }) + '\n');
  const last = () => String(writes.at(-1).message.content);
  try {
    assert.equal(chat.send('First', { queue: true }).ok, true);
    assert.equal(chat.busy(), true);
    // typed ahead: refused without queue, waits with it
    assert.match(chat.send('Nope').error, /still answering/);
    assert.equal(chat.send('Second', { queue: true }).queued, true);
    const third = chat.send('Third', { queue: true });
    assert.equal(third.queued, true);
    let q = chat.snapshot().queued;
    assert.deepEqual(q.map(x => x.text), ['Second', 'Third']);
    assert.equal(writes.length, 1);

    // the answer ends: the next queued one goes out by itself
    answer('one'); await turn();
    assert.equal(writes.length, 2); assert.match(last(), /Second$/);
    assert.deepEqual(chat.snapshot().queued.map(x => x.text), ['Third']);

    // Send now: interrupts the answer in progress and sends that message
    chat.send('Fourth', { queue: true });
    const fourth = chat.snapshot().queued.find(x => x.text === 'Fourth');
    assert.equal(chat.pushNow(fourth.id).ok, true);
    processes.at(-1).emit('close', 1); await turn(); // the killed process ends
    assert.match(last(), /Fourth$/);
    const stopped = chat.snapshot().messages.filter(m => m.role === 'assistant').at(-2);
    assert.equal(stopped.note, 'Stopped.');
    assert.deepEqual(chat.snapshot().queued.map(x => x.text), ['Third']);

    // Stop holds what's waiting; it doesn't go out by itself
    chat.stop(); processes.at(-1).emit('close', 1); await turn();
    assert.equal(chat.busy(), false);
    assert.equal(chat.snapshot().held, true);
    assert.deepEqual(chat.snapshot().queued.map(x => x.text), ['Third']);
    const sent = writes.length;
    // Send now on a held message sends it at once; removing one drops it
    chat.pushNow(chat.snapshot().queued[0].id); await turn();
    assert.equal(writes.length, sent + 1); assert.match(last(), /Third$/);
    chat.send('Fifth', { queue: true });
    chat.unqueue(chat.snapshot().queued[0].id);
    assert.equal(chat.snapshot().queued.length, 0);
    assert.ok(events.some(e => e.kind === 'queued'));
    answer('done'); await turn();
    assert.equal(chat.busy(), false);
  } finally {
    chat.stopAll?.();
    fs.rmSync(lab, { recursive: true, force: true });
  }
});
