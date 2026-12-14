// Every agent a chat can run on besides Claude and Codex. They're all reached the same way, through the
// Agent Client Protocol (ACP: JSON-RPC over stdio, see acp.mjs), so adding one is a catalog entry, not code.
// The built-in list holds well-known agents with a one-click install. Anything else that speaks ACP can be
// added by the user as a command (Apps → Accounts → Add an agent) and is kept in <data>/agents.json.
// Launch commands follow the official ACP registry (cdn.agentclientprotocol.com/registry/v1/latest/registry.json).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const WIN = process.platform === 'win32';
const MAC = process.platform === 'darwin';

export const ACP_AGENTS = [
  { id: 'gemini', name: 'Gemini', by: 'Gemini CLI, by Google', exe: ['gemini'], args: ['--acp'], npm: '@google/gemini-cli',
    what: 'Google Gemini. Signs in with a Gemini API key or a Google Cloud / Workspace account.', site: 'https://geminicli.com',
    keyEnv: 'GEMINI_API_KEY', keyUrl: 'https://aistudio.google.com/apikey' },
  { id: 'antigravity', name: 'Antigravity', by: 'Antigravity CLI, by Google', exe: ['agy', 'antigravity'], args: ['acp'],
    installer: { win: 'irm https://antigravity.google/cli/install.ps1 | iex', mac: 'curl -fsSL https://antigravity.google/cli/install.sh | bash' },
    what: 'Google\'s agent for personal Google accounts (free tier). Replaces Gemini CLI for free and Google AI Pro/Ultra users.', site: 'https://antigravity.google' },
  { id: 'copilot', name: 'GitHub Copilot', by: 'Copilot CLI, by GitHub', exe: ['copilot'], args: ['--acp'], npm: '@github/copilot',
    what: 'GitHub Copilot, with your GitHub Copilot plan.', site: 'https://github.com/features/copilot/cli' },
  { id: 'cursor', name: 'Cursor', by: 'Cursor CLI, by Anysphere', exe: ['cursor-agent', 'agent'], args: ['acp'],
    installer: { win: "irm 'https://cursor.com/install?win32=true' | iex", mac: 'curl https://cursor.com/install -fsS | bash' },
    what: 'Cursor\'s agent, with your Cursor plan.', site: 'https://cursor.com/cli' },
  { id: 'opencode', name: 'OpenCode', by: 'OpenCode, open source', exe: ['opencode'], args: ['acp'], npm: 'opencode-ai',
    what: 'Open-source agent that works with many model providers, including local models.', site: 'https://opencode.ai' },
  { id: 'qwen', name: 'Qwen Code', by: 'Qwen Code, by Alibaba', exe: ['qwen'], args: ['--acp'], npm: '@qwen-code/qwen-code',
    what: 'Alibaba\'s Qwen coding agent.', site: 'https://github.com/QwenLM/qwen-code' },
];

const dataDir = () => path.resolve(process.env.CLAUDEOS_HOME || path.join(os.homedir(), '.claudeos'));
const customFile = () => path.join(dataDir(), 'agents.json');

// What the user added: [{ id: 'custom-…', name, command, args, env }]. Keys in env stay on this PC only.
export function customAgents() {
  try {
    const list = JSON.parse(fs.readFileSync(customFile(), 'utf8'));
    return (Array.isArray(list) ? list : []).filter(a => a && /^custom-[\w-]{1,40}$/.test(a.id) && a.command);
  } catch { return []; }
}
function saveCustom(list) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(customFile(), JSON.stringify(list, null, 2));
}

// Per-agent settings for built-in ones (an API key), in the same file under "settings".
function readSettings() { try { return JSON.parse(fs.readFileSync(path.join(dataDir(), 'agent-settings.json'), 'utf8')) || {}; } catch { return {}; } }
export function agentKey(id) { return String(readSettings()[id]?.key || ''); }
export function setAgentKey(id, key) {
  const agent = ACP_AGENTS.find(a => a.id === id);
  if (!agent?.keyEnv) return { error: 'That agent doesn\'t take an API key here.' };
  key = String(key || '').trim();
  if (key && !/^[\w.\-:]{10,300}$/.test(key)) return { error: 'That doesn\'t look like an API key.' };
  const s = readSettings();
  if (key) s[id] = { ...s[id], key }; else delete s[id]?.key;
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(path.join(dataDir(), 'agent-settings.json'), JSON.stringify(s, null, 2));
  return { ok: true };
}

// What an agent offered the last time it was started (models, thought levels, modes) and whether it was
// signed in, so the chat box can list its models before the next message.
export function agentInfo(id) { return readSettings()[id]?.info || null; }
export function saveAgentInfo(id, info, extra = {}) {
  if (!findAgent(id)) return;
  const s = readSettings();
  const keep = list => (Array.isArray(list) ? list : []).slice(0, 60).map(m => ({ id: String(m.id).slice(0, 120), name: String(m.name || m.id).slice(0, 120) }));
  s[id] = { ...s[id], info: { ...(s[id]?.info || {}), ...(info ? { models: keep(info.models), efforts: keep(info.efforts), modes: keep(info.modes) } : {}), ...extra, at: Date.now() } };
  try { fs.mkdirSync(dataDir(), { recursive: true }); fs.writeFileSync(path.join(dataDir(), 'agent-settings.json'), JSON.stringify(s, null, 2)); } catch { /* a cache */ }
}

// Splits a command line the way a user types it: words, "quoted words" and 'quoted words'.
export function splitCommand(line) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(String(line || '')))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

export function addCustomAgent({ name, command }) {
  name = String(name || '').trim().slice(0, 40);
  const words = splitCommand(command);
  if (!name) return { error: 'Give the agent a name.' };
  if (!words.length) return { error: 'Type the command that starts the agent in ACP mode, for example: goose acp' };
  const list = customAgents();
  const base = 'custom-' + (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'agent').slice(0, 30);
  let id = base, n = 2;
  while (list.some(a => a.id === id) || ACP_AGENTS.some(a => a.id === id)) id = `${base}-${n++}`;
  list.push({ id, name, command: words[0], args: words.slice(1) });
  saveCustom(list);
  return { ok: true, id };
}
export function removeCustomAgent(id) {
  const list = customAgents();
  if (!list.some(a => a.id === id)) return { error: 'That agent is gone.' };
  saveCustom(list.filter(a => a.id !== id));
  return { ok: true };
}

// A command on PATH: an .exe, or (Windows) the .cmd shim npm makes for global packages. Folders that only
// hold placeholders (Store aliases; VS Code's copilot-shim, which says "Copilot CLI was not found") don't count.
const PLACEHOLDERS = /\\Microsoft\\WindowsApps\\?$|copilot-shim/i;
export function findCli(name) {
  if (path.isAbsolute(name)) return fs.existsSync(name) ? name : null;
  const key = Object.keys(process.env).find(k => k.toLowerCase() === 'path') || 'PATH';
  for (const dir of String(process.env[key] || '').split(path.delimiter)) {
    if (!dir || PLACEHOLDERS.test(dir)) continue;
    for (const file of WIN ? [`${name}.exe`, `${name}.cmd`] : [name]) {
      const p = path.join(dir, file);
      try { if (fs.statSync(p).isFile()) return p; } catch { /* next */ }
    }
  }
  return null;
}

// How to start an agent in ACP mode: { command, args, env, shell } or null when it isn't installed.
// .cmd shims can only start through cmd.exe, so they're wrapped (the words are ours or the user's own).
export function acpCommand(id) {
  const agent = findAgent(id);
  if (!agent) return null;
  const words = agent.custom ? [agent.command, ...(agent.args || [])] : null;
  const exe = agent.custom ? findCli(words[0]) : agent.exe.map(findCli).find(Boolean);
  if (!exe) return null;
  const args = agent.custom ? words.slice(1) : agent.args;
  const env = {};
  if (agent.keyEnv && agentKey(agent.id)) env[agent.keyEnv] = agentKey(agent.id);
  if (WIN && /\.(cmd|bat)$/i.test(exe)) {
    const quote = s => /[\s"&|<>^]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : s;
    return { command: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', `"${[exe, ...args].map(quote).join(' ')}"`], env, windowsVerbatimArguments: true };
  }
  return { command: exe, args, env };
}

export const isAcpEngine = id => !!findAgent(id);
export function findAgent(id) {
  const built = ACP_AGENTS.find(a => a.id === id);
  if (built) return built;
  const c = customAgents().find(a => a.id === id);
  return c ? { ...c, custom: true, by: 'Added by you', what: `Runs: ${[c.command, ...(c.args || [])].join(' ')}` } : null;
}
export const agentName = id => id === 'codex' ? 'Codex' : id === 'claude' || !id ? 'Claude' : findAgent(id)?.name || id;

// The one-line installer for a built-in agent on this OS: its maker's script, or npm for npm packages.
// npm needs Node.js; on Windows the line installs it first with winget when it's missing.
export function agentInstaller(id) {
  const a = ACP_AGENTS.find(x => x.id === id);
  if (!a) return null;
  if (a.installer) { const command = WIN ? a.installer.win : MAC ? a.installer.mac : null; return command ? { name: a.by, command } : null; }
  if (!a.npm) return null;
  const npm = `npm install -g ${a.npm}`;
  return { name: a.by, command: WIN
    ? `if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { winget install -e --id OpenJS.NodeJS.LTS --silent --accept-package-agreements --accept-source-agreements; $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') }; ${npm}`
    : npm, display: npm };
}

// All the agents for the engine picker and Accounts: built-in ones, then the user's.
export function agentList() {
  return [...ACP_AGENTS, ...customAgents().map(c => findAgent(c.id))].map(a => ({
    id: a.id, name: a.name, by: a.by, what: a.what, site: a.site || '', custom: !!a.custom,
    installed: !!acpCommand(a.id), installer: !a.custom && !!agentInstaller(a.id),
    models: agentInfo(a.id)?.models || [], efforts: agentInfo(a.id)?.efforts || [],
    ...(agentInfo(a.id)?.signedIn != null ? { signedIn: agentInfo(a.id).signedIn } : {}),
    ...(a.keyEnv ? { keyEnv: a.keyEnv, keyUrl: a.keyUrl, hasKey: !!agentKey(a.id) || !!process.env[a.keyEnv] } : {}),
  }));
}
