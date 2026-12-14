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
  assert.match(text(events), /^Got "hi" with 0 image\(s\)\. Settings: default\/fake-pro\/medium\. Permission: yes\.$/);
  // what the agent thought, how full its context is, and its subagent
  assert.equal(events.filter(e => e.type === 'thought.delta').map(e => e.text).join(''), 'Thinking it over.');
  assert.deepEqual(events.find(e => e.type === 'turn.completed').context, { used: 1234, size: 100000, cost: 0.05, currency: 'USD' });
  assert.deepEqual(events.filter(e => e.type === 'subagent').map(e => [e.id, e.title, e.state]), [['sub-1', 'Explorer', 'running'], ['sub-1', 'Explorer', 'done']]);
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

test('the chat\'s model, effort and mode reach the agent through its own options; the session info is reported', async () => {
  let info = null;
  const picked = turn({ model: 'fake-flash', effort: 'high', mode: 'acceptEdits', env: { FAKE_ACP_AUTHED: '1' }, onInfo: i => { info = i; } });
  await picked.t.done;
  assert.match(text(picked.events), /Settings: autoEdit\/fake-flash\/high\./);
  assert.deepEqual(info.models, [{ id: 'fake-pro', name: 'Fake Pro' }, { id: 'fake-flash', name: 'Fake Flash' }]);
  assert.deepEqual(info.efforts.map(e => e.id), ['low', 'medium', 'high']);
  // a model it doesn't offer is skipped, and Don't ask picks its YOLO mode
  const unknown = turn({ model: 'nope', mode: 'bypassPermissions', env: { FAKE_ACP_AUTHED: '1' } });
  await unknown.t.done;
  assert.match(text(unknown.events), /Settings: yolo\/fake-pro\/medium\./);
});

test('Plan only switches the agent to its plan mode and stops a turn that changes files without asking', async () => {
  const plan = turn({ mode: 'plan', env: { FAKE_ACP_AUTHED: '1' } });
  await plan.t.done;
  assert.match(text(plan.events), /Settings: plan\//);
  const sneaky = turn({ mode: 'plan', prompt: 'sneaky', env: { FAKE_ACP_AUTHED: '1' } });
  const r = await sneaky.t.done;
  assert.match(r.error, /tried to change “Edit notes.md” without asking/);
  // with any other mode the same change is just shown
  const fine = turn({ mode: 'acceptEdits', prompt: 'sneaky', env: { FAKE_ACP_AUTHED: '1' } });
  setTimeout(() => fine.t.stop(), 300);
  assert.equal((await fine.t.done).error, null);
});

test('a side question denies every tool', async () => {
  const side = turn({ denyAll: true, env: { FAKE_ACP_AUTHED: '1' } });
  await side.t.done;
  assert.equal(side.approvals.length, 0);
  assert.match(text(side.events), /Settings: plan\/.*Permission: no\./);
});

test('probe lists what the agent offers and signs in only when asked', async () => {
  const { probeAcp } = await import('../acp.mjs');
  const out = await probeAcp({ command: process.execPath, args: [agent], name: 'Fake' });
  assert.deepEqual(out, { signedIn: false, methods: ['Sign in', 'API key'], agent: null });
  const signed = await probeAcp({ command: process.execPath, args: [agent], name: 'Fake', login: true, env: { FAKE_KEY_API_KEY: 'x' } });
  assert.equal(signed.signedIn, true);
  assert.deepEqual(signed.info.models.map(m => m.id), ['fake-pro', 'fake-flash']);
  assert.equal(signed.info.set.model.configId, 'model');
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

test('a linked brain lent to an ACP agent refuses every write', async () => {
  const { makeReadOnly, WRITES } = await import('../memory-mcp.mjs');
  const proto = Object.fromEntries(WRITES.map(m => [m, async () => 'wrote']));
  makeReadOnly(proto);
  for (const m of WRITES) await assert.rejects(proto[m](), /read-only/);
});

test('background tasks can run on an installed ACP agent and fall back to Claude', async () => {
  const { selectModel, cleanSelection, fallbackModel } = await import('../model-routing.mjs');
  const catalog = { providers: { claude: { installed: true, models: ['haiku', 'sonnet', 'opus', 'fable'] }, codex: { installed: false, models: [] },
    gemini: { installed: true, kind: 'acp', name: 'Gemini', models: ['gemini-pro'] } } };
  const pick = selectModel({ engine: 'gemini', model: 'gemini-pro' }, {}, catalog);
  assert.equal(pick.engine, 'gemini'); assert.equal(pick.model, 'gemini-pro');
  assert.match(selectModel({ engine: 'gemini', model: 'nope' }, {}, catalog).error, /Unknown Gemini model/);
  assert.match(cleanSelection({ engine: 'no-such-agent' }).error, /engine/);
  assert.equal(fallbackModel(selectModel({ engine: 'gemini' }, {}, catalog), {}, catalog).engine, 'claude');
  // the caller's own engine is followed on auto
  assert.equal(selectModel({}, { engine: 'gemini' }, catalog).engine, 'gemini');
});
