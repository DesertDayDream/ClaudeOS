// Task workspaces: each side session in a git project works in a git worktree of its own that TerminalOS
// makes (not the agent), so every agent (Claude, Codex, Gemini…) gets the same isolation. A workspace starts
// from the project as the user has it, uncommitted and untracked changes included (a "start" commit on its
// own branch), gets the project's ignored local files it needs (.env…), a block of ports and an optional
// setup script. Its work comes back by review (diff against the start) and merge: its own commits are
// cherry-picked onto the project's current branch, one workspace at a time, and only when that can't touch
// the user's own uncommitted work. Nothing the user had is ever deleted: a discarded workspace's branch
// is gone, the user's checkout never changes except by a merge they asked for.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';

const PORT_BASE = 4100, PORT_BLOCK = 10, PORT_SLOTS = 200;
const ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0', NO_COLOR: '1' };
// the user's own git identity when they have one; TerminalOS's otherwise (only for the workspace's commits)
const ID = ['-c', 'user.name=TerminalOS', '-c', 'user.email=terminalos@localhost'];

function git(cwd, args, { input, ok = false } = {}) {
  const r = spawnSync('git', args, { cwd, input, encoding: input && typeof input !== 'string' ? 'buffer' : 'utf8', windowsHide: true, env: ENV, maxBuffer: 64 * 1024 * 1024, timeout: 120000 });
  const out = { code: r.status ?? (r.error ? -1 : 0), stdout: r.stdout ? String(r.stdout) : '', stderr: r.stderr ? String(r.stderr) : (r.error?.message || '') };
  if (!ok && out.code !== 0) throw new Error((out.stderr || out.stdout || `git ${args[0]} failed`).trim().split('\n').slice(-3).join(' '));
  return out;
}
const gitBuf = (cwd, args) => spawnSync('git', args, { cwd, windowsHide: true, env: ENV, maxBuffer: 256 * 1024 * 1024, timeout: 120000 }).stdout || Buffer.alloc(0);
// a commit that works without a configured identity
function commit(cwd, message) {
  const r = git(cwd, ['commit', '-q', '--no-verify', '-m', message], { ok: true });
  if (r.code === 0) return;
  if (/identity|user\.email|user\.name/i.test(r.stderr)) return void git(cwd, [...ID, 'commit', '-q', '--no-verify', '-m', message]);
  throw new Error((r.stderr || r.stdout).trim().split('\n').slice(-2).join(' '));
}

export function gitRoot(folder) {
  try { return path.resolve(git(folder, ['rev-parse', '--show-toplevel']).stdout.trim()); } catch { return null; }
}

export function createWorkspaces({ dataDir }) {
  const file = path.join(dataDir, 'workspaces.json');
  const root = path.join(dataDir, 'worktrees');
  let list = [];
  try { list = JSON.parse(fs.readFileSync(file, 'utf8')); if (!Array.isArray(list)) list = []; } catch { list = []; }
  const save = () => { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(list, null, 1)); };
  const get = chat => list.find(w => w.chat === chat && w.status !== 'discarded') || null;
  const live = () => list.filter(w => w.status === 'active');

  function freePort() {
    const used = new Set(live().map(w => w.port));
    for (let i = 0; i < PORT_SLOTS; i++) { const p = PORT_BASE + i * PORT_BLOCK; if (!used.has(p)) return p; }
    return PORT_BASE;
  }

  // Ignored local files a workspace needs: .env files at the project root by default, and whatever the
  // project lists in .worktreeinclude (one path per line; * works in the last part; # comments).
  function includes(top) {
    const want = new Set();
    for (const f of safeList(top)) if (/^\.env(\..+)?$/.test(f) && !/\.example$|\.sample$|\.template$/.test(f)) want.add(f);
    let lines = [];
    try { lines = fs.readFileSync(path.join(top, '.worktreeinclude'), 'utf8').split(/\r?\n/); } catch { /* none */ }
    for (let l of lines) {
      l = l.trim().replace(/^\/+/, '');
      if (!l || l.startsWith('#') || l.includes('..')) continue;
      const dir = path.dirname(l), base = path.basename(l);
      if (!base.includes('*')) { want.add(l); continue; }
      const re = new RegExp('^' + base.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
      for (const f of safeList(path.join(top, dir))) if (re.test(f)) want.add(path.join(dir, f));
    }
    return [...want].filter(f => fs.existsSync(path.join(top, f)));
  }

  // The project's own setup, run in a new workspace: terminalos.json { "setup": "npm ci" }, or a
  // .terminalos/setup.cmd / setup.ps1 / setup.sh script.
  function setupCommand(top) {
    try { const j = JSON.parse(fs.readFileSync(path.join(top, 'terminalos.json'), 'utf8')); if (j && typeof j.setup === 'string' && j.setup.trim()) return j.setup.trim(); } catch { /* none */ }
    const win = process.platform === 'win32';
    for (const [f, cmd] of win ? [['setup.cmd', p => `"${p}"`], ['setup.ps1', p => `powershell -NoProfile -ExecutionPolicy Bypass -File "${p}"`], ['setup.sh', p => `bash "${p}"`]]
      : [['setup.sh', p => `bash "${p}"`]]) {
      const p = path.join(top, '.terminalos', f);
      if (fs.existsSync(p)) return cmd(p);
    }
    return '';
  }
  const envOf = w => ({ TERMINALOS_WORKSPACE: w.dir, TERMINALOS_ROOT_PATH: w.repo, TERMINALOS_PORT: String(w.port), TERMINALOS_PORTS: `${w.port}-${w.port + PORT_BLOCK - 1}`, TERMINALOS_BRANCH: w.branch });

  function runSetup(w, cmd) {
    return new Promise(resolve => {
      const p = spawn(cmd, { cwd: w.dir, shell: true, windowsHide: true, env: { ...process.env, ...envOf(w) } });
      let log = '';
      const add = d => { log = (log + d).slice(-4000); };
      p.stdout?.on('data', add); p.stderr?.on('data', add);
      const timer = setTimeout(() => { try { p.kill(); } catch { /* gone */ } }, 10 * 60 * 1000);
      p.on('error', e => { clearTimeout(timer); resolve({ ok: false, log: e.message }); });
      p.on('close', code => { clearTimeout(timer); resolve({ ok: code === 0, code, log: log.trim() }); });
    });
  }

  // Make a workspace for a session (chat id) working in `folder`. Not a git project: { error } and the
  // caller runs the session without isolation, saying so.
  async function create({ chat, folder, title = '', agent = '' }) {
    if (get(chat)) return get(chat);
    const top = gitRoot(folder);
    if (!top) return { error: 'not a git project' };
    if (git(top, ['rev-parse', '--verify', '-q', 'HEAD'], { ok: true }).code !== 0) return { error: 'the git project has no commits yet' };
    const base = git(top, ['rev-parse', 'HEAD']).stdout.trim();
    const name = `${path.basename(top).replace(/[^\w.-]+/g, '-').slice(0, 30)}-${chat}`;
    const dir = path.join(root, name), branch = `terminalos/${chat}`;
    fs.mkdirSync(root, { recursive: true });
    git(top, ['worktree', 'add', '-q', '-b', branch, dir, base]);
    const w = { chat, title, agent, repo: top, sub: path.relative(top, path.resolve(folder)), dir, branch, base, start: base, port: freePort(), created: Date.now(), status: 'active', carried: [], copied: [], setup: null };
    try {
      // the user's uncommitted changes (tracked, staged or not) and untracked files come along
      const patch = gitBuf(top, ['diff', 'HEAD', '--binary']);
      if (patch.length) { git(dir, ['apply', '--binary', '--whitespace=nowarn', '-'], { input: patch }); w.carried.push('uncommitted changes'); }
      const untracked = git(top, ['ls-files', '--others', '--exclude-standard', '-z']).stdout.split('\0').filter(Boolean);
      for (const f of untracked) { const to = path.join(dir, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(top, f), to); }
      if (untracked.length) w.carried.push(`${untracked.length} untracked file${untracked.length > 1 ? 's' : ''}`);
      if (w.carried.length) {
        git(dir, ['add', '-A']);
        commit(dir, 'TerminalOS: start from your uncommitted changes');
        w.start = git(dir, ['rev-parse', 'HEAD']).stdout.trim();
      }
      // ignored local files (never committed: they stay ignored in the workspace too)
      for (const f of includes(top)) {
        const from = path.join(top, f), to = path.join(dir, f);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.cpSync(from, to, { recursive: true, force: false, errorOnExist: false });
        w.copied.push(f);
      }
    } catch (err) {
      try { git(top, ['worktree', 'remove', '--force', dir], { ok: true }); git(top, ['branch', '-D', branch], { ok: true }); } catch { /* best effort */ }
      return { error: `Could not prepare the workspace: ${err.message}` };
    }
    list.push(w);
    save();
    const cmd = setupCommand(top);
    if (cmd) {
      w.setup = { command: cmd, state: 'running' };
      const r = await runSetup(w, cmd);
      w.setup = { command: cmd, state: r.ok ? 'done' : 'failed', log: r.log };
      save();
    }
    return w;
  }

  const folderOf = w => path.join(w.dir, w.sub || '');

  // What a workspace changed since it started: files with +/- counts and the patch (clipped), its commits,
  // and whether the user's checkout has moved on since.
  function review(chat, { patch = true, max = 200000 } = {}) {
    const w = get(chat);
    if (!w) return { error: 'This session has no workspace.' };
    if (!fs.existsSync(w.dir)) return { error: 'The workspace folder is gone.', workspace: w };
    git(w.dir, ['add', '-A']);
    const num = git(w.dir, ['diff', '--cached', '--numstat', w.start]).stdout.trim();
    const files = num ? num.split('\n').map(l => { const [a, d, f] = l.split('\t'); return { file: f, added: a === '-' ? null : +a, removed: d === '-' ? null : +d }; }) : [];
    const commits = git(w.dir, ['log', '--format=%h %s', `${w.start}..HEAD`]).stdout.trim().split('\n').filter(Boolean);
    let text = patch ? git(w.dir, ['diff', '--cached', w.start]).stdout : '';
    const clipped = text.length > max;
    if (clipped) text = text.slice(0, max);
    const head = git(w.repo, ['rev-parse', 'HEAD']).stdout.trim();
    return { ok: true, workspace: w, files, commits, uncommitted: !!git(w.dir, ['diff', '--cached', '--name-only', 'HEAD']).stdout.trim(), patch: text, clipped, projectMoved: head !== w.base };
  }

  // Bring a workspace's work into the project: commit what's left, then cherry-pick its commits onto the
  // project's current branch. Refuses when the user has uncommitted changes in the same files; a conflict
  // is undone and reported (the workspace stays as it was).
  function merge(chat, { message = '' } = {}) {
    const w = get(chat);
    if (!w || w.status !== 'active') return { error: 'This session has no workspace to merge.' };
    const r = review(chat, { patch: false });
    if (r.error) return r;
    if (r.uncommitted) commit(w.dir, message || `TerminalOS: ${w.title || 'work from session ' + chat}`);
    const commits = git(w.dir, ['rev-list', '--reverse', `${w.start}..HEAD`]).stdout.trim().split('\n').filter(Boolean);
    if (!commits.length) return { error: 'Nothing to merge: the session changed no files.' };
    const changed = new Set(git(w.dir, ['diff', '--name-only', w.start, 'HEAD']).stdout.trim().split('\n').filter(Boolean));
    const dirty = git(w.repo, ['status', '--porcelain', '-z']).stdout.split('\0').filter(Boolean).map(l => l.slice(3));
    const overlap = dirty.filter(f => changed.has(f.replace(/\\/g, '/')));
    if (overlap.length) return { error: `You have uncommitted changes in files this session changed (${overlap.slice(0, 5).join(', ')}). Commit or stash them first, then merge again.` };
    if (git(w.repo, ['rev-parse', '-q', '--verify', 'CHERRY_PICK_HEAD'], { ok: true }).code === 0 || git(w.repo, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { ok: true }).code === 0) {
      return { error: 'The project is in the middle of a merge or cherry-pick. Finish or abort it first.' };
    }
    const into = git(w.repo, ['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim();
    let pick = git(w.repo, ['cherry-pick', ...commits], { ok: true });
    if (pick.code !== 0 && /identity|user\.email|user\.name/i.test(pick.stderr)) { git(w.repo, ['cherry-pick', '--abort'], { ok: true }); pick = git(w.repo, [...ID, 'cherry-pick', ...commits], { ok: true }); }
    if (pick.code !== 0) {
      const conflicts = git(w.repo, ['diff', '--name-only', '--diff-filter=U'], { ok: true }).stdout.trim().split('\n').filter(Boolean);
      git(w.repo, ['cherry-pick', '--abort'], { ok: true });
      return { error: conflicts.length ? `Merging would conflict in ${conflicts.slice(0, 5).join(', ')}. Nothing was changed; ask the session to rebase on the latest project, or merge by hand.` : `Could not merge: ${(pick.stderr || pick.stdout).trim().split('\n').slice(-2).join(' ')}`, conflicts };
    }
    w.status = 'merged'; w.merged = Date.now(); w.into = into;
    remove(w);
    save();
    return { ok: true, text: `Merged ${commits.length} commit${commits.length > 1 ? 's' : ''} (${changed.size} file${changed.size > 1 ? 's' : ''}) into ${into}. The workspace was removed.`, files: [...changed], into };
  }

  function remove(w) {
    git(w.repo, ['worktree', 'remove', '--force', w.dir], { ok: true });
    if (fs.existsSync(w.dir)) try { fs.rmSync(w.dir, { recursive: true, force: true }); } catch { /* a process still has it open */ }
    git(w.repo, ['worktree', 'prune'], { ok: true });
    git(w.repo, ['branch', '-D', w.branch], { ok: true });
  }
  // Throw a workspace's work away (asked for by the user or the chat that started it).
  function discard(chat) {
    const w = get(chat);
    if (!w || w.status !== 'active') return { error: 'This session has no workspace.' };
    remove(w);
    w.status = 'discarded'; w.discarded = Date.now();
    save();
    return { ok: true, text: 'Discarded the workspace and its branch.' };
  }

  return { create, get, review, merge, discard, folderOf, envOf, all: () => list.slice() };
}

function safeList(dir) { try { return fs.readdirSync(dir); } catch { return []; } }
