// Task workspaces: a worktree per session that TerminalOS makes for any agent (workspaces.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createWorkspaces, gitRoot } from '../workspaces.mjs';

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8', windowsHide: true });
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-repo-'));
  git(dir, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'bee\n');
  fs.writeFileSync(path.join(dir, '.gitignore'), '.env\nsecrets/\n');
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'init');
  return dir;
}
const data = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ws-data-'));

test('a workspace starts from the project as the user has it, with its local files, ports and setup', async () => {
  const top = repo(), ws = createWorkspaces({ dataDir: data() });
  fs.writeFileSync(path.join(top, 'a.txt'), 'one\nedited by the user\n');       // uncommitted
  fs.writeFileSync(path.join(top, 'new.txt'), 'untracked\n');                    // untracked
  fs.writeFileSync(path.join(top, '.env'), 'KEY=1\n');                           // ignored, copied
  fs.mkdirSync(path.join(top, 'secrets')); fs.writeFileSync(path.join(top, 'secrets', 'k.pem'), 'x');
  fs.writeFileSync(path.join(top, '.worktreeinclude'), '# local files\nsecrets/*.pem\n');
  fs.writeFileSync(path.join(top, 'terminalos.json'), JSON.stringify({ setup: 'node -e "require(\'fs\').writeFileSync(\'setup-ran.txt\', process.env.TERMINALOS_PORT)"' }));
  const w = await ws.create({ chat: 's1', folder: top, title: 'Task one', agent: 'codex' });
  assert.ok(!w.error, w.error);
  assert.equal(fs.readFileSync(path.join(w.dir, 'a.txt'), 'utf8'), 'one\nedited by the user\n');
  assert.ok(fs.existsSync(path.join(w.dir, 'new.txt')));
  assert.equal(fs.readFileSync(path.join(w.dir, '.env'), 'utf8'), 'KEY=1\n');
  assert.ok(fs.existsSync(path.join(w.dir, 'secrets', 'k.pem')));
  assert.equal(w.setup.state, 'done');
  assert.equal(fs.readFileSync(path.join(w.dir, 'setup-ran.txt'), 'utf8'), String(w.port));
  assert.notEqual(w.start, w.base);
  // the user's own checkout is untouched
  assert.equal(git(top, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'main');
  assert.match(git(top, 'status', '--porcelain'), /a\.txt/);
  // a second workspace gets its own port block
  const w2 = await ws.create({ chat: 's2', folder: top });
  assert.notEqual(w2.port, w.port);
  assert.equal(path.resolve(gitRoot(w.dir)), path.resolve(w.dir));
});

test('review shows only the session\'s own changes; merge cherry-picks them onto the current branch', async () => {
  const top = repo(), ws = createWorkspaces({ dataDir: data() });
  const w = await ws.create({ chat: 's1', folder: top, title: 'Edit b' });
  fs.writeFileSync(path.join(w.dir, 'b.txt'), 'bee\nmore\n');
  fs.writeFileSync(path.join(w.dir, 'c.txt'), 'sea\n');
  const r = ws.review('s1');
  assert.deepEqual(r.files.map(f => f.file).sort(), ['b.txt', 'c.txt']);
  assert.match(r.patch, /\+more/);
  assert.equal(r.uncommitted, true);
  // the user edits another file meanwhile: merging still works
  fs.writeFileSync(path.join(top, 'a.txt'), 'one\nmine\n');
  const m = ws.merge('s1');
  assert.ok(m.ok, m.error);
  assert.equal(fs.readFileSync(path.join(top, 'b.txt'), 'utf8'), 'bee\nmore\n');
  assert.equal(fs.readFileSync(path.join(top, 'a.txt'), 'utf8'), 'one\nmine\n');
  assert.ok(!fs.existsSync(w.dir));
  assert.equal(ws.get('s1').status, 'merged');
});

test('merge refuses to touch the user\'s uncommitted work and undoes a conflict', async () => {
  const top = repo(), ws = createWorkspaces({ dataDir: data() });
  const w = await ws.create({ chat: 's1', folder: top });
  fs.writeFileSync(path.join(w.dir, 'b.txt'), 'theirs\n');
  fs.writeFileSync(path.join(top, 'b.txt'), 'mine, not committed\n');
  assert.match(ws.merge('s1').error, /uncommitted changes in files this session changed/);
  assert.equal(fs.readFileSync(path.join(top, 'b.txt'), 'utf8'), 'mine, not committed\n');
  // the user commits a different change to the same line: a conflict, undone
  git(top, 'commit', '-q', '-am', 'mine');
  const c = ws.merge('s1');
  assert.match(c.error, /conflict/);
  assert.deepEqual(c.conflicts, ['b.txt']);
  assert.equal(git(top, 'status', '--porcelain').trim(), '');
  assert.equal(ws.get('s1').status, 'active');
  assert.ok(ws.discard('s1').ok);
  assert.ok(!fs.existsSync(w.dir));
  assert.doesNotMatch(git(top, 'branch'), /terminalos\/s1/);
});

test('a folder that is not a git project gets no workspace', async () => {
  const ws = createWorkspaces({ dataDir: data() });
  assert.match((await ws.create({ chat: 'x', folder: fs.mkdtempSync(path.join(os.tmpdir(), 'nogit-')) })).error, /not a git project/);
});
