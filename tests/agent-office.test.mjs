// The office shows which agent runs each employee's skill: a run on any agent other than Claude (whose own
// hook logs it) is logged by the chat with the agent that really ran it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const agent = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-acp-agent.mjs');
const lab = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-'));
const catalog = await import('../agent-catalog.mjs');
const { createChat } = await import('../chat.mjs');

test('a skill an ACP agent loads is logged with that agent, from task to stop', async t => {
  const before = { home: process.env.CLAUDEOS_HOME, authed: process.env.FAKE_ACP_AUTHED };
  process.env.CLAUDEOS_HOME = lab; process.env.FAKE_ACP_AUTHED = '1';
  t.after(() => { for (const [k, v] of [['CLAUDEOS_HOME', before.home], ['FAKE_ACP_AUTHED', before.authed]]) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  const added = catalog.addCustomAgent({ name: 'Office Agent', command: `"${process.execPath}" ${agent}` });
  const activityFile = path.join(lab, 'activity.jsonl');
  const chat = createChat({ cwd: lab, dir: path.join(lab, 'chats'), memoryFile: path.join(lab, 'memory.jsonl'), globalClaudeDir: path.join(lab, 'home-claude'),
    activityFile, helper: () => ({ command: 'test' }), memoryServer: () => ({ command: 'test' }), broadcast: () => {},
    team: () => [{ name: 'Juno', skill: 'researcher', invokeAs: 'researcher' }] });
  assert.ok(chat.setOptions({ engine: added.id }).ok !== false);
  assert.equal(chat.send('Please use a skill').ok, true);
  const deadline = Date.now() + 15000;
  const lines = () => { try { return fs.readFileSync(activityFile, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
  while (!lines().some(e => e.type === 'stop') && Date.now() < deadline) await new Promise(r => setTimeout(r, 50));
  const log = lines();
  assert.deepEqual(log.map(e => e.type), ['task', 'skill', 'stop']);
  assert.ok(log.every(e => e.agent === added.id && e.session === log[0].session && e.cwd === lab));
  assert.equal(log[1].skill, 'researcher');
  assert.equal(log[0].prompt, 'Please use a skill');
  assert.equal(log[2].outcome, 'done');
});
