import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAcpTurn, acpMcpServers, permissionChoices } from '../acp.mjs';

const agent = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-acp-agent.mjs');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'acp-test-'));
process.env.CLAUDEOS_HOME = home;
const catalog = await import('../agent-catalog.mjs');

function turn(extra = {}) {
  const events = [], approvals = [];
  let session = null;
  const t = runAcpTurn({ command: process.execPath, args: [agent], name: 'Fake', cwd: process.cwd(), prompt: 'hi',
    mcpServers: { memory: { command: 'node', args: ['m.js'], env: { A: '1' } }, web: { url: 'http://x' } },
    onSession: s => { session = s; }, onEvent: e => events.push(e),
    onApproval: async r => { approvals.push(r); return extra.decision || 'accept'; }, ...extra });
  return { t, events, approvals, session: () => session };
}
const text = events => events.filter(e => e.type === 'agent.delta').map(e => e.text).join('');

test('signs in when asked, streams the reply, asks permission and maps tools and the plan', async () => {
  const { t, events, approvals, session } = turn();
  const r = await t.done;
  assert.equal(r.error, null);
  // http servers are dropped when the agent can't take them
  assert.equal(session(), 'sess-memory');
  assert.match(text(events), /^Got "hi" with 0 image\(s\)\. Permission: yes\.$/);
  assert.equal(approvals.length, 1);
  assert.equal(approvals[0].command, 'npm test');
  assert.deepEqual(approvals[0].choices, ['accept', 'acceptForSession', 'decline', 'cancel']);
  const plan = events.find(e => e.item?.type === 'todo_list');
  assert.deepEqual(plan.item.items.map(i => [i.text, i.completed, i.active]), [['Look', true, false], ['Run', false, true]]);
  assert.ok(events.some(e => e.type === 'item.started' && e.item.type === 'command_execution' && e.item.command === 'npm test'));
  assert.ok(events.some(e => e.type === 'item.completed' && e.item.type === 'acp_tool' && e.item.title === 'Read README.md'));
  assert.ok(events.some(e => e.type === 'turn.completed'));
});

test('a denied tool comes back failed; plan mode denies writes without asking; bypass allows', async () => {
  const denied = turn({ decision: 'decline', env: { FAKE_ACP_AUTHED: '1' } });
  await denied.t.done;
  assert.match(text(denied.events), /Permission: no\./);
  assert.ok(denied.events.some(e => e.item?.type === 'command_execution' && e.item.status === 'failed'));
  const plan = turn({ mode: 'plan', env: { FAKE_ACP_AUTHED: '1' } });
  await plan.t.done;
  assert.equal(plan.approvals.length, 0);
  assert.match(text(plan.events), /Permission: no\./);
  const bypass = turn({ mode: 'bypassPermissions', env: { FAKE_ACP_AUTHED: '1' } });
  await bypass.t.done;
  assert.equal(bypass.approvals.length, 0);
  assert.match(text(bypass.events), /Permission: yes\./);
});

test('resuming loads the session without replaying its history into the chat', async () => {
  const { t, events, session } = turn({ session: 'sess-old', env: { FAKE_ACP_AUTHED: '1' } });
  await t.done;
  assert.equal(session(), 'sess-old');
  assert.doesNotMatch(text(events), /OLD HISTORY/);
});

test('stop cancels the turn', async () => {
  const { t } = turn({ prompt: 'hang', env: { FAKE_ACP_AUTHED: '1' } });
  await new Promise(r => setTimeout(r, 500));
  t.stop();
  const r = await t.done;
  assert.equal(r.error, null);
});

test('a missing command fails with a clear error', async () => {
  const r = await runAcpTurn({ command: path.join(home, 'nope.exe'), name: 'Nope', cwd: home, prompt: 'x' }).done;
  assert.match(r.error, /Nope/);
});

test('helpers: MCP servers, permission options', () => {
  assert.deepEqual(acpMcpServers({ a: { command: 'c', args: ['1'], env: { K: 'v' } }, b: { url: 'u', headers: { H: 'h' } } }),
    [{ name: 'a', command: 'c', args: ['1'], env: [{ name: 'K', value: 'v' }] }, { type: 'http', name: 'b', url: 'u', headers: [{ name: 'H', value: 'h' }] }]);
  assert.deepEqual(permissionChoices([{ optionId: 'a', kind: 'allow_once' }, { optionId: 'r', kind: 'reject_always' }]), { accept: 'a', decline: 'r' });
});

test('catalog: custom agents, keys and command lines', () => {
  assert.deepEqual(catalog.splitCommand('goose acp --x "a b"'), ['goose', 'acp', '--x', 'a b']);
  assert.match(catalog.addCustomAgent({ name: '', command: 'x' }).error, /name/);
  const added = catalog.addCustomAgent({ name: 'My Agent', command: `"${process.execPath}" ${agent}` });
  assert.equal(added.id, 'custom-my-agent');
  assert.equal(catalog.addCustomAgent({ name: 'My Agent', command: 'x' }).id, 'custom-my-agent-2');
  assert.ok(catalog.isAcpEngine('custom-my-agent') && catalog.isAcpEngine('gemini') && !catalog.isAcpEngine('codex'));
  assert.equal(catalog.agentName('custom-my-agent'), 'My Agent');
  const cmd = catalog.acpCommand('custom-my-agent');
  assert.equal(cmd.command, process.execPath);
  assert.deepEqual(cmd.args, [agent]);
  assert.equal(catalog.setAgentKey('gemini', 'AIzaSyTestKey_123456').ok, true);
  assert.equal(catalog.agentKey('gemini'), 'AIzaSyTestKey_123456');
  assert.match(catalog.setAgentKey('copilot', 'whatever-key-1').error, /API key/);
  assert.ok(catalog.removeCustomAgent('custom-my-agent').ok);
  assert.ok(catalog.agentList().some(a => a.id === 'custom-my-agent-2'));
  assert.ok(catalog.agentInstaller('gemini').command.includes('npm install -g @google/gemini-cli'));
});
