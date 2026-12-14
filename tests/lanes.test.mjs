// Two agents in one chat at the same time (lanes) and a chat in a window of its own (scoped calls),
// with fake ACP agents that echo what they're sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const agent = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-acp-agent.mjs');
const lab = fs.mkdtempSync(path.join(os.tmpdir(), 'lanes-'));
const catalog = await import('../agent-catalog.mjs');
const { createChat } = await import('../chat.mjs');
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise(r => setTimeout(r, 50)); } };

test('a second agent works in the same chat at the same time and shares its context', async t => {
  const before = { home: process.env.CLAUDEOS_HOME, authed: process.env.FAKE_ACP_AUTHED };
  process.env.CLAUDEOS_HOME = lab; process.env.FAKE_ACP_AUTHED = '1';
  t.after(() => { for (const [k, v] of [['CLAUDEOS_HOME', before.home], ['FAKE_ACP_AUTHED', before.authed]]) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  const game = catalog.addCustomAgent({ name: 'Game Agent', command: `"${process.execPath}" ${agent}` });
  const anim = catalog.addCustomAgent({ name: 'Anim Agent', command: `"${process.execPath}" ${agent}` });
  const events = [];
  const chat = createChat({ cwd: lab, dir: path.join(lab, 'chats'), memoryFile: path.join(lab, 'memory.jsonl'), globalClaudeDir: path.join(lab, 'home-claude'),
    activityFile: path.join(lab, 'activity.jsonl'), helper: () => ({ command: 'test' }), memoryServer: () => ({ command: 'test' }), broadcast: (type, ev) => events.push(ev) });
  t.after(() => chat.stopAll());
  chat.setOptions({ engine: game.id });
  chat.setMode('bypassPermissions');
  const id = chat.currentId();
  const replies = () => chat.snapshot().messages.filter(m => m.role === 'assistant');

  // the game agent starts a long task
  assert.equal(chat.send('hang', { queue: true }).ok, true);
  await until(() => replies()[0]?.text.includes('Got'));
  // picking another agent while it works: the next message goes to that one, beside it, not after it
  chat.setOptions({ engine: anim.id });
  assert.equal(chat.snapshot().options.engine, anim.id);
  assert.equal(chat.send('Make the walk animation', { queue: true }).ok, true);
  await until(() => replies().length === 2 && !replies()[1].streaming);
  const s = chat.snapshot();
  assert.equal(s.id, id, 'still the same chat');
  assert.equal(s.busy, true, 'the game agent is still working');
  assert.deepEqual(s.working, [game.id]);
  assert.equal(s.queued.length, 0, 'nothing waited');
  assert.equal(replies()[1].engine, anim.id);
  assert.match(replies()[1].text, /Meanwhile in this chat/, 'the new agent is told what the other is doing');
  assert.match(replies()[1].text, /\[User → Game Agent\]\nhang/);
  assert.equal(s.messages.find(m => m.text === 'Make the walk animation')?.to, anim.id);
  // the chat list shows one chat, working
  const rows = chat.list().chats;
  assert.deepEqual(rows.map(r => r.id), [id]);
  assert.equal(rows[0].busy, true);
  // the events of the lane reach the chat on screen
  assert.ok(events.some(e => e.kind === 'message' && e.chat === id && e.message.text === 'Make the walk animation'));

  // Stop stops both; back to the game agent, which now hears what the animation agent did
  chat.stop();
  await until(() => !chat.snapshot().busy);
  chat.setOptions({ engine: game.id });
  assert.equal(chat.send('carry on', { queue: true }).ok, true);
  await until(() => replies().length === 3 && !replies()[2].streaming);
  assert.equal(replies()[2].engine, game.id);
  // what it hears starts with your message to the other agent: it already has its own (the fake echoes
  // its whole prompt, so the other agent's reply quotes what that one heard)
  const news = replies()[2].text.split('ask the user if your parts overlap.)\n\n')[1];
  assert.match(news, /^\[User → Anim Agent\]\nMake the walk animation/);

  // deleting the chat takes its lane along
  assert.equal(chat.remove(id).ok, true);
  assert.equal(fs.readdirSync(path.join(lab, 'chats')).filter(f => f.endsWith('.json') && f !== 'index.json').length, 0);
});

test('a chat in a window of its own works on that chat, not the main window\'s', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-'));
  const before = { home: process.env.CLAUDEOS_HOME, authed: process.env.FAKE_ACP_AUTHED };
  process.env.CLAUDEOS_HOME = dir; process.env.FAKE_ACP_AUTHED = '1';
  t.after(() => { for (const [k, v] of [['CLAUDEOS_HOME', before.home], ['FAKE_ACP_AUTHED', before.authed]]) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  const a = catalog.addCustomAgent({ name: 'Solo Agent', command: `"${process.execPath}" ${agent}` });
  const chat = createChat({ cwd: dir, dir: path.join(dir, 'chats'), memoryFile: path.join(dir, 'memory.jsonl'), globalClaudeDir: path.join(dir, 'home-claude'),
    activityFile: path.join(dir, 'activity.jsonl'), helper: () => ({ command: 'test' }), memoryServer: () => ({ command: 'test' }), broadcast: () => {} });
  t.after(() => chat.stopAll());
  chat.setOptions({ engine: a.id });
  chat.setMode('bypassPermissions');
  const main = chat.currentId();
  const { id } = chat.create();
  assert.notEqual(id, main);
  const solo = chat.scoped(id);
  assert.equal(solo.snapshot().id, id);
  assert.equal(chat.snapshot().id, main, 'the main window keeps its chat');
  assert.equal(solo.send('hang', { queue: true }).ok, true);
  await until(() => solo.snapshot().busy);
  assert.equal(chat.snapshot().busy, false);
  assert.equal(chat.send('in the main window', { queue: true }).ok, true);
  await until(() => chat.snapshot().messages.some(m => m.role === 'assistant' && !m.streaming));
  assert.equal(solo.snapshot().busy, true, 'both chats answer at the same time');
  solo.stop();
  await until(() => !solo.snapshot().busy);
  assert.equal(chat.scoped('../evil').snapshot().id, main, 'a bad id is ignored');
});
