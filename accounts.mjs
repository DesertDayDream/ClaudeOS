// Accounts for tools Claude runs on this PC that aren't MCP servers: GitHub's gh CLI (pushing,
// pull requests, CI in the Git tab). Signing in uses GitHub's device flow: gh prints a one-time code,
// the page shows it and opens github.com/login/device, and gh finishes by itself once you approve.
// Nothing here sees or stores the token; gh keeps it in Windows' credential store.
import { execFile, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { refreshPath, findExe, codexCommand, codexHome, runInstaller, INSTALLERS } from './agents.mjs';
import { agentList, agentInstaller, findAgent, acpCommand, saveAgentInfo } from './agent-catalog.mjs';
import { probeAcp } from './acp.mjs';

const run = (cmd, args, timeout = 20000) => new Promise(resolve =>
  execFile(cmd, args, { windowsHide: true, timeout }, (err, out, errOut) =>
    resolve({ ok: !err, missing: err?.code === 'ENOENT', text: String(out || '') + String(errOut || '') })));

// Claude Code and Codex: which account each is signed in to here, with sign-in and sign-out.
// Each CLI runs its own browser sign-in and keeps its own credentials; TerminalOS only starts it,
// shows the link, and (for Claude) passes on a code the sign-in page shows, if it asks for one.
const plan = p => p ? ' · ' + p[0].toUpperCase() + p.slice(1) : '';

async function claudeAccount() {
  let r = await run('claude', ['auth', 'status']);
  // just installed: the installer may still be putting claude.exe in place for a moment
  for (let i = 0; r.missing && findExe('claude') && i < 5; i++) {
    await new Promise(ok => setTimeout(ok, 1500));
    r = await run('claude', ['auth', 'status']);
  }
  if (r.missing) return { state: 'missing' };
  try {
    const j = JSON.parse(r.text.slice(r.text.indexOf('{'), r.text.lastIndexOf('}') + 1));
    if (!j.loggedIn) return { state: 'signed-out' };
    const who = j.email || j.orgName || (j.authMethod === 'api-key' ? 'an API key' : 'an account');
    return { state: 'signed-in', user: who + plan(j.subscriptionType) };
  } catch { return { state: 'signed-out' }; }
}

function codexAccount() {
  if (!codexCommand()) return { state: 'missing' };
  let j;
  try { j = JSON.parse(readFileSync(path.join(codexHome(), 'auth.json'), 'utf8')); }
  catch { return { state: 'signed-out' }; }
  const idt = j.tokens?.id_token;
  if (idt) {
    try {
      const c = JSON.parse(Buffer.from(idt.split('.')[1], 'base64url').toString('utf8'));
      return { state: 'signed-in', user: (c.email || 'a ChatGPT account') + plan(c['https://api.openai.com/auth']?.chatgpt_plan_type) };
    } catch {}
    return { state: 'signed-in', user: 'a ChatGPT account' };
  }
  return j.OPENAI_API_KEY ? { state: 'signed-in', user: 'an OpenAI API key' } : { state: 'signed-out' };
}

// Each agent's CLI, wherever it's installed (agents.mjs finds Codex's own codex.exe, so no shell is needed).
const AI = {
  claude: { name: 'Claude', cli: () => ({ command: 'claude', args: [], env: {} }), login: ['auth', 'login', '--claudeai'], logout: ['auth', 'logout'],
    url: /https:\/\/claude\.(?:com|ai)\/\S*oauth\S*/ },
  codex: { name: 'Codex', cli: codexCommand, login: ['login'], logout: ['logout'],
    url: /https:\/\/auth\.openai\.com\/\S+/ },
};
// stop the CLI and anything it started (a shell's child keeps Codex's localhost port otherwise)
function stop(proc) {
  if (process.platform === 'win32' && proc.pid) execFile('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else proc.kill();
}

export function createAccounts({ broadcast, open }) {
  const aiFlows = {}; // key -> { proc, url, text, timer, cancelled }
  const installs = {}; // key -> { proc, text, error } while an agent installs (error stays until the next try)
  const agentFlows = {}; // ACP agent id -> { login } while it starts to list its models or to sign in
  let github = { state: 'checking' };
  let claudeAcct = { state: 'checking' };
  let codexAcct = { state: 'checking' };
  let flow = null; // { proc, code, url, timer }

  async function check() {
    refreshPath();
    claudeAccount().then(a => { claudeAcct = a; broadcast(); });
    codexAcct = codexAccount();
    const r = await run('gh', ['auth', 'status', '--hostname', 'github.com']);
    const user = r.text.match(/Logged in to github\.com (?:account|as) ([\w-]+)/)?.[1];
    github = r.missing ? { state: 'missing' }
      : user && r.ok ? { state: 'signed-in', user }
      : user ? { state: 'expired', user } // gh knows the account but its token no longer works
      : { state: 'signed-out' };
    broadcast();
  }

  function view() {
    return [{
      key: 'github', title: 'GitHub', ...github,
      flow: flow?.code ? { code: flow.code, url: flow.url } : flow ? { starting: true } : null,
      what: 'Pushing to GitHub, pull requests and CI in the Git tab',
      install: 'https://cli.github.com',
    }, {
      key: 'claude', title: 'Claude', ...claudeAcct, ai: true, flow: aiView('claude'),
      what: 'Claude Code, which runs your chats and employees',
      install: 'https://claude.com/claude-code', installer: installView('claude'),
    }, {
      key: 'codex', title: 'Codex', ...codexAcct, ai: true, flow: aiView('codex'),
      what: 'OpenAI Codex, for chats that run on Codex',
      install: 'https://developers.openai.com/codex/cli', installer: installView('codex'),
    }, ...agentList().map(a => ({
      key: a.id, title: a.name, acp: true, state: !a.installed ? 'missing' : a.signedIn === false ? 'signed-out' : a.signedIn ? 'signed-in' : 'ready', what: a.what, by: a.by, custom: a.custom,
      ...(agentFlows[a.id] ? { flow: { login: agentFlows[a.id].login, starting: true } } : {}),
      install: a.site, ...(a.installer ? { installer: installView(a.id) } : {}),
      ...(a.keyEnv ? { keyEnv: a.keyEnv, keyUrl: a.keyUrl, hasKey: a.hasKey } : {}),
    }))];
  }
  function aiView(key) {
    const f = aiFlows[key];
    return f ? { url: f.url, paste: key === 'claude', starting: !f.url } : null;
  }

  // the official installer, run on this PC: its command, and while it runs (or if it failed) its last lines
  const lastLines = (text, n) => text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(-n).join('\n');
  function installView(key) {
    const i = installs[key];
    const inst = INSTALLERS[key] || agentInstaller(key);
    return { command: inst.display || inst.command, running: !!i?.proc, error: i?.error || '', log: i?.proc ? lastLines(i.text, 3).slice(-400) : '' };
  }
  function install(key) {
    if (installs[key]?.proc || acctOf(key).state !== 'missing') return { ok: true, already: true };
    const name = (INSTALLERS[key] || agentInstaller(key))?.name || key;
    const i = installs[key] = { proc: null, text: '', error: '' };
    let last = 0;
    const r = runInstaller(key, d => { i.text = (i.text + d).slice(-4000); if (Date.now() - last > 500) { last = Date.now(); broadcast(); } });
    if (r.error) { delete installs[key]; return r; }
    i.proc = r.proc;
    r.done.then(async res => {
      i.proc = null;
      await recheck(key);
      if (res.ok) delete installs[key];
      else i.error = `${name} didn't install${res.code ? ` (exit code ${res.code})` : ''}. ${lastLines(i.text, 1).slice(0, 200)}`.trim();
      broadcast({ key, title: AI[key]?.name || findAgent(key)?.name || key, installed: res.ok, text: res.ok ? '' : i.error });
    });
    broadcast();
    return { ok: true };
  }

  async function recheck(key) {
    refreshPath();
    if (key === 'claude') claudeAcct = await claudeAccount();
    else if (key === 'codex') codexAcct = codexAccount();
  }
  const acctOf = key => key === 'claude' ? claudeAcct : key === 'codex' ? codexAcct : { state: acpCommand(key) ? 'ready' : 'missing' };

  function aiLogin(key) {
    const a = AI[key];
    const cli = a.cli();
    if (acctOf(key).state === 'missing' || !cli) return { error: `${a.name} isn't installed on this PC yet. Press Install first.` };
    if (aiFlows[key]) { if (aiFlows[key].url) open(aiFlows[key].url); return { ok: true, already: true }; }
    const proc = spawn(cli.command, [...cli.args, ...a.login], { windowsHide: true, env: { ...process.env, ...cli.env }, stdio: ['pipe', 'pipe', 'pipe'] });
    const f = aiFlows[key] = { proc, url: '', text: '' };
    // the CLI opens the browser itself; the page shows the link too, in case it didn't
    const read = d => {
      f.text = (f.text + d).slice(-4000);
      const url = f.text.match(a.url)?.[0];
      if (url && !f.url) { f.url = url; broadcast(); }
    };
    proc.stdout.on('data', read);
    proc.stderr.on('data', read);
    f.timer = setTimeout(() => stop(proc), 15 * 60 * 1000);
    const finish = async () => {
      if (aiFlows[key] !== f) return;
      clearTimeout(f.timer);
      delete aiFlows[key];
      await recheck(key);
      const now = acctOf(key);
      broadcast({ key, title: a.name, ok: now.state === 'signed-in', user: now.user, cancelled: f.cancelled,
        text: now.state === 'signed-in' ? '' : f.text.replace(/https?:\/\/\S+/g, '').replace(/^.*prompted >\s*/m, '').trim().split('\n').pop()?.slice(0, 200) });
    };
    proc.on('exit', finish);
    proc.on('error', err => { f.text += err.message; finish(); });
    broadcast();
    return { ok: true };
  }

  // the code Claude's sign-in page shows when it can't hand the sign-in back by itself
  function aiCode(key, code) {
    const f = aiFlows[key];
    code = String(code || '').trim();
    if (!f) return { error: 'No sign-in is running. Press Sign in again.' };
    if (!/^[\w#.~-]{8,400}$/.test(code)) return { error: "That doesn't look like a sign-in code. Copy the whole code from the page." };
    f.proc.stdin.write(code + '\n');
    return { ok: true };
  }

  async function aiLogout(key) {
    const a = AI[key];
    if (aiFlows[key]) { aiFlows[key].cancelled = true; stop(aiFlows[key].proc); }
    const cli = a.cli();
    if (!cli) return { error: `${a.name} isn't installed on this PC.` };
    const r = await new Promise(resolve => execFile(cli.command, [...cli.args, ...a.logout], { windowsHide: true, env: { ...process.env, ...cli.env }, timeout: 20000 },
      (err, out, errOut) => resolve({ ok: !err, text: String(out || '') + String(errOut || '') })));
    await recheck(key);
    broadcast();
    return acctOf(key).state !== 'signed-in' ? { ok: true } : { error: r.text.trim().split('\n').pop() || `${a.name} sign-out failed.` };
  }

  function login() {
    if (github.state === 'missing') return { error: 'The GitHub CLI (gh) is not installed. Get it from cli.github.com, then press Refresh.' };
    if (flow) { if (flow.url) open(flow.url); return { ok: true, already: true }; }
    const proc = spawn('gh', ['auth', 'login', '--web', '--git-protocol', 'https', '--hostname', 'github.com', '--skip-ssh-key'],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    flow = { proc, code: '', url: '', text: '' };
    const f = flow;
    const read = d => {
      f.text = (f.text + d).slice(-4000);
      const code = f.text.match(/one-time code: ([A-Z0-9]{4}-[A-Z0-9]{4})/)?.[1];
      const url = f.text.match(/https:\/\/github\.com\/login\/device\S*/)?.[0];
      if (code && url && !f.code) { f.code = code; f.url = url; open(url); broadcast(); }
      // older gh asks for Enter before opening the browser; we open it ourselves
      if (/Press Enter/i.test(String(d))) proc.stdin.write('\n');
    };
    proc.stdout.on('data', read);
    proc.stderr.on('data', read);
    // GitHub's codes last 15 minutes
    f.timer = setTimeout(() => proc.kill(), 15 * 60 * 1000);
    const finish = async code => {
      if (flow !== f) return;
      clearTimeout(f.timer);
      flow = null;
      // let git push use the same sign-in
      if (code === 0) await run('gh', ['auth', 'setup-git', '--hostname', 'github.com']);
      await check();
      broadcast({ key: 'github', ok: code === 0 && github.state === 'signed-in', user: github.user, cancelled: f.cancelled,
        text: code === 0 ? '' : f.text.replace(/[A-Z0-9]{4}-[A-Z0-9]{4}/g, '').trim().split('\n').pop()?.slice(0, 200) });
    };
    proc.on('exit', finish);
    proc.on('error', err => { f.text += err.message; finish(1); });
    broadcast();
    return { ok: true };
  }

  function cancel() {
    if (!flow) return { ok: true };
    flow.cancelled = true;
    flow.proc.kill();
    return { ok: true };
  }

  async function logout() {
    const r = await run('gh', ['auth', 'logout', '--hostname', 'github.com', ...(github.user ? ['--user', github.user] : [])]);
    await check();
    return r.ok || github.state === 'signed-out' ? { ok: true } : { error: r.text.trim().split('\n').pop() || 'GitHub sign-out failed.' };
  }

  async function act(key, what, code) {
    if (AI[key]) {
      if (what === 'install') return install(key);
      if (what === 'login') return aiLogin(key);
      if (what === 'code') return aiCode(key, code);
      if (what === 'cancel') { const f = aiFlows[key]; if (f) { f.cancelled = true; stop(f.proc); } return { ok: true }; }
      if (what === 'logout') return aiLogout(key);
      if (what === 'check') { await recheck(key); broadcast(); return { ok: true }; }
      return { error: 'Unknown action.' };
    }
    if (findAgent(key)) {
      if (what === 'install' && agentInstaller(key)) return install(key);
      if (what === 'login' || what === 'probe') return checkAgent(key, what === 'login');
      if (what === 'check') { refreshPath(); broadcast(); return { ok: true }; }
      return { error: 'Unknown action.' };
    }
    if (key !== 'github') return { error: 'Unknown account.' };
    if (what === 'login') return login();
    if (what === 'cancel') return cancel();
    if (what === 'logout') return logout();
    if (what === 'check') { await check(); return { ok: true }; }
    return { error: 'Unknown action.' };
  }

  // Starts an ACP agent without a prompt: lists its models and whether it's signed in; with login it signs in
  // the way the agent offers (its browser page, or the API key saved for it). Resolves when that's done.
  function checkAgent(key, login) {
    const cmd = acpCommand(key), agent = findAgent(key);
    if (!cmd) return { error: `${agent?.name || key} isn't installed on this PC yet. Press Install first.` };
    if (agentFlows[key]) return agentFlows[key].done;
    const f = agentFlows[key] = { login };
    broadcast();
    f.done = probeAcp({ ...cmd, name: agent.name, login }).then(r => {
      delete agentFlows[key];
      if (!r.error) saveAgentInfo(key, r.info || null, { signedIn: !!r.signedIn });
      broadcast(login ? { key, title: agent.name, ok: !!r.signedIn, text: r.error || (r.signedIn ? '' : `${agent.name} isn't signed in.`) } : undefined);
      return r.error ? { error: r.error } : { ok: true, signedIn: !!r.signedIn };
    });
    return f.done;
  }

  check();
  return { view, act, check };
}
