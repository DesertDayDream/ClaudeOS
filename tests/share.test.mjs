import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { packEmployee, checkPack, installPack, gistId, fetchPack, sharePack, safeRel } from '../share.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'share-test-'));
function makeSkill(root) {
  const dir = path.join(root, 'proof-reader');
  fs.mkdirSync(path.join(dir, 'scripts', '__pycache__'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: proof-reader\ndescription: Checks text.\n---\n\n# Steps\n');
  fs.writeFileSync(path.join(dir, 'scripts', 'fix.py'), 'print(1)\n');
  fs.writeFileSync(path.join(dir, 'scripts', '__pycache__', 'x.pyc'), 'junk');
  fs.writeFileSync(path.join(dir, 'logo.bin'), Buffer.from([0, 1, 2, 255]));
  return dir;
}

test('packs a skill folder, skipping caches, keeping binaries', () => {
  const pack = packEmployee(makeSkill(tmp()));
  assert.equal(pack.name, 'proof-reader');
  assert.equal(pack.description, 'Checks text.');
  assert.deepEqual(Object.keys(pack.files).sort(), ['SKILL.md', 'logo.bin', 'scripts/fix.py']);
  assert.ok(pack.files['logo.bin'].base64);
});

test('a pack round-trips into another team, with a new name if wanted', () => {
  const pack = JSON.parse(JSON.stringify(packEmployee(makeSkill(tmp()))));
  const c = checkPack(pack);
  assert.ok(c.ok);
  assert.deepEqual(c.scripts, ['logo.bin', 'scripts/fix.py']);
  const team = tmp();
  assert.ok(installPack(team, pack).ok);
  assert.equal(fs.readFileSync(path.join(team, 'proof-reader', 'scripts', 'fix.py'), 'utf8'), 'print(1)\n');
  assert.deepEqual([...fs.readFileSync(path.join(team, 'proof-reader', 'logo.bin'))], [0, 1, 2, 255]);
  assert.ok(installPack(team, pack).taken);
  const r = installPack(team, pack, 'proof-reader-2');
  assert.ok(r.ok);
  assert.match(fs.readFileSync(path.join(team, 'proof-reader-2', 'SKILL.md'), 'utf8'), /^name: proof-reader-2$/m);
});

test('refuses files that would land outside the skill folder', () => {
  for (const bad of ['../x', 'a/../../x', '/etc/x', 'C:/x', 'a\\b', 'con', 'x/nul.txt', 'a//b', 'dots.']) assert.equal(safeRel(bad), null, bad);
  const pack = { format: 'claudeos-employee', name: 'x', files: { 'SKILL.md': { text: '---\nname: x\n---' }, '../evil.js': { text: '' } } };
  assert.ok(checkPack(pack).error);
  const team = tmp();
  assert.ok(installPack(team, pack).error);
  assert.equal(fs.existsSync(path.join(team, 'x')), false);
  assert.ok(checkPack({ format: 'claudeos-employee', name: '../x', files: { 'SKILL.md': { text: 'a' } } }).error);
  assert.ok(checkPack({ format: 'other' }).error);
});

test('reads gist ids from the links people paste', () => {
  const id = 'aa11bb22cc33dd44ee55ff66aa77bb88';
  for (const l of [`https://gist.github.com/someone/${id}`, `gist.github.com/${id}`, `https://gist.github.com/someone/${id}#file-x`,
    `https://api.github.com/gists/${id}`, id, ` ${id.toUpperCase()} `]) assert.equal(gistId(l), id, l);
  for (const l of ['https://evil.com/gist.github.com/x/' + id, 'hello', '']) assert.equal(gistId(l), null, l);
});

test('fetches a pack from a gist, following a truncated file to its raw link', async () => {
  const pack = packEmployee(makeSkill(tmp()));
  const id = 'aa11bb22cc33dd44ee55ff66aa77bb88';
  const res = body => ({ ok: true, status: 200, headers: new Map(), json: async () => body, text: async () => body });
  const calls = [];
  const fetchFn = async url => {
    calls.push(url);
    if (url.includes('api.github.com')) return res({ owner: { login: 'friend' }, files: { 'p.claudeos-employee.json': { filename: 'p.claudeos-employee.json', truncated: true, raw_url: 'https://gist.githubusercontent.com/friend/raw/p' } } });
    return res(JSON.stringify(pack));
  };
  const r = await fetchPack(`https://gist.github.com/friend/${id}`, fetchFn);
  assert.equal(r.from, 'friend');
  assert.equal(r.pack.name, 'proof-reader');
  assert.equal(calls.length, 2);
  const evil = async () => res({ files: { 'p.claudeos-employee.json': { filename: 'p.claudeos-employee.json', truncated: true, raw_url: 'https://evil.com/p' } } });
  assert.ok((await fetchPack(id, evil)).error);
  const missing = async () => ({ ok: false, status: 404, headers: new Map() });
  assert.match((await fetchPack(id, missing)).error, /deleted/);
});

test('shares through gh gist create and returns the link', async () => {
  const pack = packEmployee(makeSkill(tmp()));
  let args;
  const r = await sharePack(pack, async (cmd, a) => { args = a; assert.ok(fs.existsSync(a.at(-1))); return { code: 0, out: 'https://gist.github.com/me/abc123\n', err: '' }; });
  assert.equal(r.url, 'https://gist.github.com/me/abc123');
  assert.deepEqual(args.slice(0, 2), ['gist', 'create']);
  assert.ok(!args.includes('--public'));
  assert.match((await sharePack(pack, async () => ({ code: 1, out: '', err: 'not logged in' }))).error, /Sign in/);
});
