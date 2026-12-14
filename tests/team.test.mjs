// The multi-agent workspace end to end with fake ACP agents: a side session pinned to another agent works
// in a worktree TerminalOS made, gets its ports, is reviewed and merged; a message to a busy session is
// queued; the team and compare prompts; and which agents count as available.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createWorkspaces } from '../workspaces.mjs';
import { statusOf, claudeWindow, codexWindow, createAgentUsage } from '../agent-status.mjs';

const agent = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-acp-agent.mjs');
const lab = fs.mkdtempSync(path.join(os.tmpdir(), 'team-'));
const catalog = await import('../agent-catalog.mjs');
const { createChat, teamPrompt } = await import('../chat.mjs');
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise(r => setTimeout(r, 50)); } };

test('a side session runs on its own agent in its own worktree, and its work is reviewed and merged', async t => {
  const before = { home: process.env.CLAUDEOS_HOME, authed: process.env.FAKE_ACP_AUTHED };
  process.env.CLAUDEOS_HOME = lab; process.env.FAKE_ACP_AUTHED = '1';
  t.after(() => { for (const [k, v] of [['CLAUDEOS_HOME', before.home], ['FAKE_ACP_AUTHED', before.authed]]) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  const lead = catalog.addCustomAgent({ name: 'Lead Agent', command: `"${process.execPath}" ${agent}` });
  const worker = catalog.addCustomAgent({ name: 'Worker Agent', command: `"${process.execPath}" ${agent}` });
  // a git project with a change the user hasn't committed
  const project = path.join(lab, 'app'); fs.mkdirSync(project);
  const g = (...a) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@t', ...a], { cwd: project, encoding: 'utf8', windowsHide: true });
  g('init', '-q'); fs.writeFileSync(path.join(project, 'readme.md'), 'v1\n'); g('add', '-A'); g('commit', '-q', '-m', 'init');
  fs.writeFileSync(path.join(project, 'notes.md'), 'my own notes\n');
  const workspaces = createWorkspaces({ dataDir: path.join(lab, 'data') });
  const activityFile = path.join(lab, 'activity.jsonl');
  const runs = [];
  const chat = createChat({ cwd: lab, dir: path.join(lab, 'chats'), memoryFile: path.join(lab, 'memory.jsonl'), globalClaudeDir: path.join(lab, 'home-claude'),
    activityFile, helper: () => ({ command: 'test' }), memoryServer: () => ({ command: 'test' }), broadcast: () => {}, workspaces,
    onAgentRun: (a, err) => runs.push([a, err]) });
  chat.setOptions({ engine: lead.id });
  chat.setMode('bypassPermissions'); // the reports coming back start turns nobody answers approvals for here
  const parent = chat.currentId();

  const s = await chat.startSession({ chat: parent, title: 'Add a file', prompt: 'Please write a file', folder: project, agent: worker.id, group: 'team: demo', role: 'files' });
  assert.ok(s.ok, s.error);
  assert.match(s.text, /on Worker Agent.*own worktree on branch terminalos\//);
  const w = workspaces.get(s.session);
  await until(() => fs.existsSync(path.join(w.dir, 'from-agent.txt')) && !chat.sessions(parent)[0]?.busy);
  // it ran on the worker agent, in the worktree, with its ports; the user's project is untouched
  const log = fs.readFileSync(activityFile, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(e => e.session?.includes(s.session));
  assert.ok(log.length && log.every(e => e.agent === worker.id), 'logged on the worker agent');
  assert.ok(!fs.existsSync(path.join(project, 'from-agent.txt')));
  assert.ok(fs.existsSync(path.join(w.dir, 'notes.md')), 'the user\'s untracked file came along');
  assert.ok(runs.some(([a, err]) => a === worker.id && !err));
  const row = chat.sessions(parent)[0];
  assert.deepEqual([row.agent, row.role, row.group, row.workspace.status], [worker.id, 'files', 'team: demo', 'active']);

  const r = chat.reviewSession({ chat: parent, session: s.session });
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.files.map(f => f.file), ['from-agent.txt']);
  assert.match(r.patch, /\+written by/);
  // another chat can't touch it through the desk tools
  assert.match(chat.mergeSession({ chat: 'someone-else', session: s.session }).error, /No side session/);
  const m = chat.mergeSession({ chat: parent, session: s.session });
  assert.ok(m.ok, m.error);
  assert.ok(fs.existsSync(path.join(project, 'from-agent.txt')));
  assert.equal(fs.readFileSync(path.join(project, 'notes.md'), 'utf8'), 'my own notes\n');
  assert.match(g('log', '--format=%s', '-1'), /Add a file/);
  assert.ok(chat.sessions(parent)[0].merged);

  // a message to a session that's still working waits for its turn to end
  const busy = await chat.startSession({ chat: parent, title: 'Long one', prompt: 'hang', folder: project, agent: worker.id });
  await until(() => chat.sessions(parent).find(x => x.id === busy.session)?.busy);
  const q = chat.messageSession({ chat: parent, session: busy.session, message: 'also do this' });
  assert.equal(q.queued, true);
  assert.ok(chat.discardSession({ chat: parent, session: busy.session }).ok);
  assert.ok(!fs.existsSync(workspaces.get(busy.session)?.dir || '/nonexistent'));
  assert.match((await chat.startSession({ chat: parent, title: 'x', prompt: 'y', agent: 'no-such-agent' })).error, /Unknown agent/);
  // the stopped session's report reaches the lead as one more turn: let it finish
  await new Promise(r => setTimeout(r, 300));
  await until(() => !chat.anyBusy());
  chat.stopAll();
});

test('team and compare prompts tell the lead how to split, check and merge', () => {
  const team = teamPrompt('Build the login page', { mode: 'team', agents: ['claude', 'codex'] });
  assert.match(team, /\[Team mode\]/);
  assert.match(team, /Claude \(agent: claude\), Codex \(agent: codex\)/);
  assert.match(team, /do it yourself/);
  assert.match(team, /merge_session them one at a time/);
  assert.match(team, /Task: Build the login page$/);
  const cmp = teamPrompt('Fix the bug', { mode: 'compare', agents: ['codex', 'gemini', 'codex', 'bad id!'] });
  assert.match(cmp, /\[Compare mode\]/);
  assert.match(cmp, /discard_session the others/);
  assert.doesNotMatch(cmp, /bad id!/);
});

test('agent status: installed, signed in, out of usage from limit windows or a failed run, else usage unknown', () => {
  const now = 1_000_000;
  assert.equal(statusOf({ id: 'x', name: 'X', installed: false }, now).status, 'not installed');
  assert.equal(statusOf({ id: 'x', name: 'X', installed: true, signedIn: false }, now).status, 'not signed in');
  assert.equal(statusOf({ id: 'x', name: 'X', installed: true }, now).status, 'usage unknown');
  const full = statusOf({ id: 'c', name: 'C', installed: true, window: { used: 1, resetsAt: now + 5000 } }, now);
  assert.deepEqual([full.status, full.available, full.until], ['out of usage', false, now + 5000]);
  assert.equal(statusOf({ id: 'c', name: 'C', installed: true, window: { used: 1, resetsAt: now - 1 } }, now).status, 'available');
  assert.equal(statusOf({ id: 'c', name: 'C', installed: true, window: { used: 0.4 } }, now).used, 0.4);
  assert.deepEqual(claudeWindow({ unifiedWindows: { five_hour: { utilization: 0.3, resetsAt: 10 }, seven_day: { utilization: 0.9, resetsAt: 20 } } }), { used: 0.9, resetsAt: 20000 });
  assert.equal(claudeWindow({ unifiedWindows: { five_hour: { utilization: 0.3, status: 'rejected', resetsAt: 10 } } }).used, 1);
  assert.equal(codexWindow({ primary: { used_percent: 50, resets_at: 5 }, reached: 'primary' }).used, 1);
  assert.equal(codexWindow({ primary: { used_percent: 25 }, secondary: { used_percent: 75 } }).used, 0.75);
  let clock = now;
  const usage = createAgentUsage({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'usage-')), now: () => clock });
  assert.equal(usage.noteRun('gemini', 'Error: You exceeded your current quota (429)'), true);
  assert.equal(statusOf({ id: 'gemini', name: 'Gemini', installed: true, mark: usage.mark('gemini') }, clock).status, 'out of usage');
  usage.noteRun('gemini', 'some other failure');
  assert.ok(usage.mark('gemini'), 'an unrelated error keeps the mark');
  usage.noteRun('gemini', null);
  assert.equal(usage.mark('gemini'), null);
  usage.noteRun('qwen', 'rate limit reached');
  clock += 6 * 3600 * 1000;
  assert.equal(usage.mark('qwen'), null, 'marks expire');
});
