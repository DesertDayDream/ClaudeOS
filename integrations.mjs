// Integrations: add, sign in to and remove Claude Code's MCP servers from the page.
// Everything goes through the `claude mcp` commands (no shell, arguments passed as a list), so the
// result is exactly what typing them would do. "This brain" = local scope (only in the brain's folder),
// "All projects" = user scope.
import { execFile, spawn } from 'node:child_process';

// The app directory on the Apps page. Addresses, descriptions and categories come from Anthropic's
// connector directory (claude.com/connectors, read 2026-12-11). how: 'connector' = turned on in your
// claude.ai account (Anthropic-hosted apps whose sign-in only works there; they then show up here by
// themselves); 'http' = added to Claude Code here, signing in once in the browser; 'stdio' = runs on
// this PC. signin: false = no account needed. featured = shown first.
const app = (key, how, url, desc, cats, extra = {}) => ({ key, how, name: key, ...(url ? { url } : {}), desc, cats, ...extra });
export const CATALOG = [
  app('gmail', 'connector', '', 'Draft replies, summarize threads and search your inbox', ['Communication'], { featured: true }),
  app('googledrive', 'connector', '', 'Search, read and upload files', ['Productivity', 'Data & analytics'], { featured: true }),
  app('googlecalendar', 'connector', '', 'Manage your schedule and coordinate meetings', ['Productivity'], { featured: true }),
  app('slack', 'connector', '', 'Send messages, create canvases and fetch Slack data', ['Communication', 'Productivity'], { featured: true }),
  app('microsoft365', 'connector', '', 'SharePoint, OneDrive, Outlook and Teams', ['Communication', 'Productivity'], { featured: true }),
  app('canva', 'connector', '', 'Search, create, autofill and export Canva designs', ['Creative'], { featured: true }),
  app('dropbox', 'connector', '', 'Search, organize and act on your Dropbox content', ['Productivity']),
  app('salesforce', 'connector', '', 'Sell, serve and operate at scale with Salesforce', ['Sales & marketing']),
  app('elevenlabs', 'connector', '', 'Manage your ElevenLabs voice agents', ['Creative']),
  app('accuweather', 'connector', '', 'Hyper-local forecasts and alerts', ['Travel'], { signin: false }),
  app('pubmed', 'connector', '', 'Search biomedical literature from PubMed', ['Health & science'], { signin: false }),
  app('clinicaltrials', 'connector', '', 'Look up ClinicalTrials.gov studies', ['Health & science'], { signin: false }),
  app('notion', 'http', 'https://mcp.notion.com/mcp', 'Search and update your Notion workspace', ['Productivity'], { featured: true }),
  app('figma', 'http', 'https://mcp.figma.com/mcp', 'Diagrams and better code from your Figma designs', ['Creative'], { featured: true }),
  app('atlassian', 'http', 'https://mcp.atlassian.com/v2/mcp', 'Jira, Confluence, Bitbucket and Loom', ['Productivity', 'Developer tools'], { featured: true }),
  app('linear', 'http', 'https://mcp.linear.app/mcp', 'Manage issues, projects and team workflows', ['Productivity', 'Developer tools'], { featured: true }),
  app('asana', 'http', 'https://mcp.asana.com/v2/mcp', 'Coordinate tasks, projects and goals', ['Productivity']),
  app('monday', 'http', 'https://mcp.monday.com/mcp', 'Boards, items and workflows on monday.com', ['Productivity']),
  app('clickup', 'http', 'https://mcp.clickup.com/mcp', 'Project management and collaboration', ['Productivity']),
  app('todoist', 'http', 'https://ai.todoist.net/mcp', 'Search, complete and manage your tasks', ['Productivity']),
  app('airtable', 'http', 'https://mcp.airtable.com/mcp', 'Bring your structured data to Claude', ['Data & analytics']),
  app('box', 'http', 'https://mcp.box.com/', 'Search, edit and get insights on your Box content', ['Productivity', 'Data & analytics']),
  app('miro', 'http', 'https://mcp.miro.com/', 'Read and create content on Miro boards', ['Creative', 'Productivity']),
  app('zoom', 'http', 'https://mcp.zoom.us/mcp/zoom/streamable', 'Search, recap and act on your Zoom meetings', ['Communication', 'Productivity']),
  app('granola', 'http', 'https://mcp.granola.ai/mcp', 'Your meeting notes, summaries and transcripts', ['Productivity']),
  app('zapier', 'http', 'https://mcp.zapier.com/api/v1/connect', 'Automate workflows across thousands of apps', ['Productivity'], { featured: true }),
  app('intercom', 'http', 'https://mcp.intercom.com/mcp', 'Customer conversations and insights', ['Communication', 'Sales & marketing']),
  app('hubspot', 'http', 'https://mcp.hubspot.com/anthropic', 'CRM context for every answer and action', ['Sales & marketing']),
  app('adobe', 'http', 'https://adobe-creativity.adobe.io/mcp', 'Design, combine and edit with Adobe tools', ['Creative']),
  app('webflow', 'http', 'https://mcp.webflow.com/mcp', 'Design pages, manage CMS content and launch sites', ['Creative', 'Developer tools']),
  app('wix', 'http', 'https://mcp.wix.com/mcp', 'Build and manage a website or online store', ['Creative', 'Commerce & shopping']),
  app('wordpress', 'http', 'https://public-api.wordpress.com/wpcom/v2/mcp/v1', 'Build and publish with WordPress.com', ['Creative']),
  app('shopify', 'http', 'https://setup.shopify.com/mcp', 'Build, manage and analyze your Shopify store', ['Commerce & shopping'], { signin: false }),
  app('stripe', 'http', 'https://mcp.stripe.com', 'Payments and financial infrastructure', ['Financial services']),
  app('paypal', 'http', 'https://mcp.paypal.com/mcp', 'Your PayPal payments platform', ['Financial services']),
  app('square', 'http', 'https://mcp.squareup.com/mcp', 'Transactions, merchant and payment data', ['Financial services']),
  app('supabase', 'http', 'https://mcp.supabase.com/mcp', 'Manage databases, authentication and storage', ['Developer tools', 'Data & analytics']),
  app('vercel', 'http', 'https://mcp.vercel.com/', 'Analyze, debug and manage deployments', ['Developer tools']),
  app('netlify', 'http', 'https://mcp.netlify.com/mcp', 'Create, deploy and manage websites', ['Developer tools']),
  app('cloudflare', 'http', 'https://bindings.mcp.cloudflare.com/mcp', 'Compute, storage and AI on Cloudflare', ['Developer tools']),
  app('sentry', 'http', 'https://mcp.sentry.dev/mcp', 'Search, query and debug errors', ['Developer tools']),
  app('huggingface', 'http', 'https://huggingface.co/mcp?login&gradio=none', 'The Hugging Face Hub and Gradio apps', ['Developer tools']),
  app('mapbox', 'http', 'https://mcp.mapbox.com/mcp', 'Geocoding, place search, routing and maps', ['Travel', 'Developer tools']),
  app('expedia', 'http', 'https://www.expedia.com/mcp', 'Search flights and hotels with live prices', ['Travel'], { signin: false }),
  app('strava', 'http', 'https://mcp.strava.com/mcp', 'Analyze and explore your Strava activities', ['Health & science']),
  app('consensus', 'http', 'https://mcp.consensus.app/mcp', 'Explore scientific research', ['Health & science']),
  app('blender', 'stdio', '', 'Build and edit 3D scenes in your Blender', ['Creative'], { command: ['uvx', 'blender-mcp'],
    note: 'Needs uv (docs.astral.sh/uv) and the Blender MCP add-on (github.com/ahujasid/blender-mcp) running inside Blender.' }),
];
export const CONNECTORS_URL = 'https://claude.ai/settings/connectors';

const NAME = /^[A-Za-z0-9_-]{1,40}$/;

function claude(args, cwd, timeout = 60000) {
  return new Promise(resolve => {
    execFile('claude', args, { cwd, windowsHide: true, timeout, maxBuffer: 1 << 20 }, (err, out, errOut) =>
      resolve({ ok: !err, text: String(out || '') + String(errOut || '') }));
  });
}

// Splits a command line into words, keeping "quoted parts" together.
function words(line) {
  return [...String(line).matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(m => m[1] ?? m[2] ?? m[3]);
}

export async function addIntegration(brain, { key, name, target, extra, scope }) {
  scope = scope === 'user' ? 'user' : 'local';
  const pick = key && CATALOG.find(c => c.key === key);
  let args;
  if (pick) {
    if (pick.how === 'connector') return { error: 'Turn this one on at claude.ai, then press Refresh.' };
    name = pick.name;
    args = pick.how === 'stdio' ? ['mcp', 'add', '-s', scope, name, '--', ...pick.command]
      : ['mcp', 'add', '--transport', pick.how, '-s', scope, name, pick.url];
  } else {
    name = String(name || '').trim();
    target = String(target || '').trim();
    if (!NAME.test(name)) return { error: 'Give it a short name: letters, numbers, - and _ only.' };
    if (!target) return { error: 'Paste the app’s MCP address (https://…) or the command that starts it.' };
    const lines = String(extra || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (/^https?:\/\//i.test(target)) {
      if (/\s/.test(target)) return { error: 'An address can’t have spaces in it.' };
      const bad = lines.find(l => !/^[\w-]+:\s*\S/.test(l));
      if (bad) return { error: `"${bad}" isn't a header. Write it as Name: value, like Authorization: Bearer …` };
      // --header and -e take several values, so they go after the name and address
      args = ['mcp', 'add', '--transport', /\/sse\/?$/i.test(target) ? 'sse' : 'http', '-s', scope, name, target,
        ...lines.flatMap(l => ['--header', l])];
    } else {
      const bad = lines.find(l => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(l));
      if (bad) return { error: `"${bad}" isn't a setting. Write it as NAME=value, like API_KEY=abc123` };
      args = ['mcp', 'add', '-s', scope, name, ...lines.flatMap(l => ['-e', l]), '--', ...words(target)];
    }
  }
  const r = await claude(args, brain.path);
  if (!r.ok) return { error: r.text.trim().split('\n').pop() || 'Claude Code couldn’t add it.' };
  return { ok: true, name };
}

export async function removeIntegration(brain, server) {
  if (/^claude\.ai /.test(server)) return { error: 'This one comes from claude.ai. Turn it off there.' };
  if (/^plugin:/.test(server)) return { error: 'This one comes with a plugin. Disable the plugin to remove it.' };
  // try the scopes TerminalOS adds to first; a .mcp.json server is the project's to remove
  for (const scope of ['local', 'user', 'project']) {
    const r = await claude(['mcp', 'remove', '-s', scope, server], brain.path);
    if (r.ok) return { ok: true, scope };
  }
  return { error: `Couldn't remove ${server}. It may be set up somewhere TerminalOS can't change.` };
}

// Opens the app's sign-in page in the browser and waits (up to 5 minutes) for it to finish.
// `claude mcp login` only runs in a terminal, so it gets a hidden one (node-pty, as in the Terminal tab).
// The page gets the link too, in case the browser didn't open, and can pass on the address the
// browser ended up at if the sign-in can't hand itself back.
const signingIn = new Map(); // server -> { proc, url, cancelled }
let loadPty = null;
export const setPtyLoader = fn => { loadPty = fn; };
const plain = s => s.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\x1b[()][\w]/g, '');
export function loginIntegration(brain, server, onDone, onChange = () => {}) {
  if (signingIn.has(server)) return { ok: true, already: true };
  let proc;
  try {
    proc = loadPty().spawn(process.platform === 'win32' ? 'claude.exe' : 'claude', ['mcp', 'login', server],
      { name: 'xterm', cols: 4000, rows: 40, cwd: brain.path, env: process.env, ...(process.platform === 'win32' ? { useConpty: true } : {}) });
  } catch (err) { return { error: `Couldn't start the sign-in: ${err.message}` }; }
  const f = { proc, url: '' };
  let raw = '';
  proc.onData(d => {
    raw = (raw + d).slice(-16000);
    const url = plain(raw).match(/https?:\/\/(?!localhost|127\.0\.0\.1)[^\s"'<>\\]+/)?.[0];
    if (url && !f.url) { f.url = url; onChange(); }
  });
  const timer = setTimeout(() => { try { proc.kill(); } catch {} }, 5 * 60 * 1000);
  signingIn.set(server, f);
  proc.onExit(({ exitCode }) => {
    if (signingIn.get(server) !== f) return;
    clearTimeout(timer); signingIn.delete(server);
    const text = plain(raw).replace(/https?:\/\/\S+/g, '').split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^\[mcp-sdk\]/.test(l));
    onDone({ ok: exitCode === 0 && !f.cancelled, cancelled: f.cancelled, text: (text.pop() || '').slice(0, 300) });
  });
  return { ok: true };
}
export const isSigningIn = server => signingIn.has(server);
export const signInLink = server => signingIn.get(server)?.url || '';
export function cancelLogin(server) {
  const f = signingIn.get(server);
  if (f) { f.cancelled = true; try { f.proc.kill(); } catch {} }
  return { ok: true };
}
// the address the browser ended up at (localhost/callback?code=…), for when it can't reach TerminalOS by itself
export function sendLoginRedirect(server, address) {
  const f = signingIn.get(server);
  address = String(address || '').trim();
  if (!f) return { error: 'No sign-in is running for that app. Press Sign in again.' };
  if (!/^https?:\/\/\S+[?&]code=\S+$/.test(address) || address.length > 4000) return { error: 'Paste the whole address from the browser’s address bar (it has code= in it).' };
  f.proc.write(address + '\r');
  return { ok: true };
}

// Signs Claude Code out of an app that signed in through the browser (clears its saved sign-in).
export async function logoutIntegration(brain, server) {
  const r = await claude(['mcp', 'logout', server], brain.path, 30000);
  const last = r.text.trim().split('\n').pop() || '';
  if (!r.ok || /^No MCP server named/i.test(r.text.trim())) return { error: last.slice(0, 200) || 'Sign-out failed.' };
  return { ok: true, text: last.slice(0, 200) };
}

// ---------- API keys ----------
// Some apps sign in with a key instead of a browser: their config says `Bearer ${FAL_KEY}` and
// Claude Code fills it in from the environment. These find the ${NAME}s an integration needs and
// save a pasted key as a Windows user variable (and in TerminalOS's own environment, which every chat
// inherits from its next message). The key is never written to a log or sent back to the page.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// where to get a key, for the ones we know
export const KEY_HELP = {
  FAL_KEY: 'https://fal.ai/dashboard/keys',
  OPENAI_API_KEY: 'https://platform.openai.com/api-keys',
  ANTHROPIC_API_KEY: 'https://console.anthropic.com/settings/keys',
  GITHUB_TOKEN: 'https://github.com/settings/tokens',
  GITHUB_PERSONAL_ACCESS_TOKEN: 'https://github.com/settings/tokens',
  ELEVENLABS_API_KEY: 'https://elevenlabs.io/app/settings/api-keys',
  REPLICATE_API_TOKEN: 'https://replicate.com/account/api-tokens',
  BRAVE_API_KEY: 'https://api-dashboard.search.brave.com/app/keys',
};
const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const norm = p => String(p || '').replace(/[\\]/g, '/').replace(/\/+$/, '').toLowerCase();

// the config Claude Code uses for one server: a plugin's, the brain's .mcp.json, or ~/.claude.json
function serverConfig(brainPath, server) {
  const home = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const plugin = server.match(/^plugin:([^:]+):(.+)$/);
  if (plugin) {
    const installed = readJson(path.join(home, 'plugins', 'installed_plugins.json'))?.plugins || {};
    for (const [id, installs] of Object.entries(installed)) {
      if (id.split('@')[0] !== plugin[1]) continue;
      for (const { installPath } of installs || []) {
        const fromFile = readJson(path.join(installPath, '.mcp.json'));
        const manifest = readJson(path.join(installPath, '.claude-plugin', 'plugin.json'))?.mcpServers;
        for (const c of [fromFile?.mcpServers || fromFile, typeof manifest === 'object' ? manifest : null, typeof manifest === 'string' ? readJson(path.join(installPath, manifest))?.mcpServers : null]) {
          if (c?.[plugin[2]]) return c[plugin[2]];
        }
      }
    }
    return null;
  }
  const project = readJson(path.join(brainPath, '.mcp.json'))?.mcpServers?.[server];
  const user = readJson(path.join(os.homedir(), '.claude.json'));
  const local = Object.entries(user?.projects || {}).find(([p]) => norm(p) === norm(brainPath))?.[1]?.mcpServers?.[server];
  return local || project || user?.mcpServers?.[server] || null;
}

// the ${NAME}s a server needs that have no default (${NAME:-default} works without one)
export function keysFor(brainPath, server) {
  if (/^claude\.ai /.test(server)) return [];
  const cfg = serverConfig(brainPath, server);
  if (!cfg) return [];
  const names = new Set();
  // CLAUDE_PLUGIN_ROOT and the like are filled in by Claude Code itself, not keys to paste
  for (const m of JSON.stringify(cfg).matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)(:-[^}]*)?\}/g)) if (!m[2] && !/^CLAUDE_/.test(m[1])) names.add(m[1]);
  // a stdio server given an empty -e KEY= needs that key too
  for (const [k, v] of Object.entries(cfg.env || {})) if (v === '' && /key|token|secret/i.test(k)) names.add(k);
  return [...names];
}

const KEY_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const PROTECTED = /^(PATH|PATHEXT|COMSPEC|SYSTEMROOT|WINDIR|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|PSMODULEPATH|NODE_OPTIONS|CLAUDEOS_.*|CLAUDE_CONFIG_DIR)$/i;

// macOS has no user-wide environment like Windows' HKCU\Environment, so keys live in a file only
// you can read (<data>/keys.json, mode 600) and are put in TerminalOS's environment when it starts;
// Claude Code and the integrations it starts inherit them, as on Windows.
const MAC = process.platform === 'darwin';
const keysFile = () => path.join(path.resolve(process.env.CLAUDEOS_HOME || path.join(os.homedir(), '.claudeos')), 'keys.json');
const readKeys = () => { try { return JSON.parse(fs.readFileSync(keysFile(), 'utf8')) || {}; } catch { return {}; } };
if (MAC) for (const [k, v] of Object.entries(readKeys())) if (KEY_NAME.test(k) && !PROTECTED.test(k) && typeof v === 'string' && !(k in process.env)) process.env[k] = v;
function saveKeyMac(name, value) {
  try {
    const keys = readKeys();
    if (value == null) delete keys[name]; else keys[name] = value;
    fs.mkdirSync(path.dirname(keysFile()), { recursive: true });
    fs.writeFileSync(keysFile(), JSON.stringify(keys, null, 2), { mode: 0o600 });
    fs.chmodSync(keysFile(), 0o600);
  } catch (e) { return Promise.resolve({ error: `Couldn't save it: ${e.message}` }); }
  if (value == null) delete process.env[name]; else process.env[name] = value;
  return Promise.resolve({ ok: true });
}

// Saves (or with value null, removes) a key. `allowed` is the names the integrations need: nothing else can be set.
export function saveKey(name, value, allowed) {
  name = String(name || '');
  if (!KEY_NAME.test(name) || PROTECTED.test(name) || !allowed.includes(name)) return Promise.resolve({ error: 'No integration here needs that key.' });
  if (value != null) {
    value = String(value).trim();
    if (!value) return Promise.resolve({ error: 'Paste the key first.' });
    if (/[\r\n]/.test(value) || value.length > 8192) return Promise.resolve({ error: 'That doesn’t look like a key (it has line breaks or is very long).' });
  }
  if (MAC) return saveKeyMac(name, value);
  // the value goes through stdin, never on a command line other programs can read
  const script = value == null
    ? `[Environment]::SetEnvironmentVariable($env:K_NAME, $null, 'User')`
    : `$v = [Console]::In.ReadToEnd(); [Environment]::SetEnvironmentVariable($env:K_NAME, $v, 'User')`;
  return new Promise(resolve => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, env: { ...process.env, K_NAME: name }, stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    ps.stderr.on('data', d => { err += d; });
    ps.on('error', e => resolve({ error: e.message }));
    ps.on('exit', code => {
      if (code !== 0) return resolve({ error: `Windows didn't save it: ${err.trim().split('\n').pop() || code}` });
      if (value == null) delete process.env[name]; else process.env[name] = value;
      resolve({ ok: true });
    });
    ps.stdin.end(value ?? '');
  });
}
