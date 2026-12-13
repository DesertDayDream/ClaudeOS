// Share an employee with a friend: their skill folder (SKILL.md and any scripts) goes into one
// JSON file in a secret GitHub gist, and the gist's link is what you send. Only the skill travels:
// their name, file cabinet, chats and memories stay here. The friend pastes the link into
// "+ From link", sees what's inside, and hires them into their own brain.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const FORMAT = 'claudeos-employee';
const SUFFIX = '.claudeos-employee.json';
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SKIP = new Set(['__pycache__', 'node_modules', '.git', '.venv', '.DS_Store', 'Thumbs.db']);
const MAX_FILE = 1024 * 1024, MAX_TOTAL = 5 * 1024 * 1024, MAX_FILES = 300;

// a path inside the skill folder, in / form, that can't climb out of it or name a device
export function safeRel(rel) {
  if (typeof rel !== 'string' || !rel || rel.length > 200) return null;
  const parts = rel.split('/');
  if (parts.some(p => !p || p === '.' || p === '..' || /[\\:*?"<>|\x00-\x1f]/.test(p) || /[. ]$/.test(p)
    || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(p))) return null;
  return parts.join('/');
}

const isText = buf => !buf.includes(0) && Buffer.from(buf.toString('utf8'), 'utf8').equals(buf);

export function packEmployee(dir) {
  const skill = path.join(dir, 'SKILL.md');
  if (!fs.existsSync(skill)) return { error: 'That employee has no SKILL.md to share.' };
  const text = fs.readFileSync(skill, 'utf8');
  const name = (text.match(/^name:\s*["']?([^"'\r\n]+)/m) || [])[1]?.trim() || path.basename(dir);
  const description = (text.match(/^description:\s*(.+)$/m) || [])[1]?.trim().replace(/^["']|["']$/g, '') || '';
  const files = {};
  let total = 0, count = 0;
  const walk = (abs, rel) => {
    for (const ent of fs.readdirSync(abs, { withFileTypes: true })) {
      if (SKIP.has(ent.name) || ent.isSymbolicLink()) continue;
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) { walk(path.join(abs, ent.name), r); continue; }
      if (!ent.isFile() || !safeRel(r)) continue;
      const buf = fs.readFileSync(path.join(abs, ent.name));
      if (buf.length > MAX_FILE) throw new Error(`${r} is over 1 MB. Move big files out of the skill folder before sharing.`);
      total += buf.length;
      if (++count > MAX_FILES || total > MAX_TOTAL) throw new Error('This skill folder is too big to share (over 5 MB or 300 files).');
      files[r] = isText(buf) ? { text: buf.toString('utf8') } : { base64: buf.toString('base64') };
    }
  };
  try { walk(dir, ''); } catch (err) { return { error: err.message }; }
  return { format: FORMAT, version: 1, name, description, files };
}

// checks a pack from someone else before anything is written
export function checkPack(pack) {
  if (!pack || pack.format !== FORMAT) return { error: 'That link isn’t a TerminalOS employee.' };
  if (!NAME.test(String(pack.name || '')) || pack.name.length > 64) return { error: 'That employee has an invalid skill name.' };
  const files = pack.files && typeof pack.files === 'object' ? pack.files : {};
  if (!files['SKILL.md']?.text) return { error: 'That employee has no SKILL.md.' };
  const list = [];
  let total = 0;
  for (const [rel, f] of Object.entries(files)) {
    if (!safeRel(rel) || !f || (typeof f.text !== 'string' && typeof f.base64 !== 'string')) return { error: `That employee has a file TerminalOS won’t write: ${String(rel).slice(0, 80)}` };
    const size = typeof f.text === 'string' ? Buffer.byteLength(f.text) : Math.floor(f.base64.length * 3 / 4);
    total += size;
    list.push({ path: rel, size });
  }
  if (list.length > MAX_FILES || total > MAX_TOTAL) return { error: 'That employee is too big (over 5 MB or 300 files).' };
  // anything besides Markdown and plain data is code Claude may run when it uses them
  const scripts = list.filter(f => !/\.(md|txt|json|ya?ml|csv|png|jpe?g|gif|svg|webp)$/i.test(f.path)).map(f => f.path);
  return { ok: true, name: pack.name, description: String(pack.description || ''), files: list.sort((a, b) => a.path.localeCompare(b.path)), scripts };
}

// writes a checked pack into teamDir/<as || name>; a new name is written into SKILL.md too
export function installPack(teamDir, pack, as) {
  const c = checkPack(pack);
  if (c.error) return c;
  const name = String(as || pack.name).trim();
  if (!NAME.test(name) || name.length > 64) return { error: 'Use lowercase letters, numbers and dashes for the skill name (up to 64), like "proof-reader".' };
  const dest = path.join(teamDir, name);
  if (fs.existsSync(dest)) return { error: `You already have a ${name} skill. Give this one another name.`, taken: true };
  fs.mkdirSync(teamDir, { recursive: true });
  const tmp = `${dest}.hiring-${process.pid}`;
  fs.rmSync(tmp, { recursive: true, force: true });
  try {
    for (const [rel, f] of Object.entries(pack.files)) {
      const out = path.join(tmp, ...rel.split('/'));
      fs.mkdirSync(path.dirname(out), { recursive: true });
      let data = typeof f.text === 'string' ? f.text : Buffer.from(f.base64, 'base64');
      if (rel === 'SKILL.md' && name !== pack.name) data = data.replace(/^(---\r?\n[\s\S]*?^name:\s*).*$/m, `$1${name}`);
      fs.writeFileSync(out, data);
    }
    fs.renameSync(tmp, dest);
  } catch (err) { fs.rmSync(tmp, { recursive: true, force: true }); return { error: err.message }; }
  return { ok: true, name, folder: name };
}

// the gist id in a link: https://gist.github.com/<user>/<id>, a raw or API link, or the bare id
export function gistId(link) {
  const s = String(link || '').trim();
  const m = s.match(/^(?:https?:\/\/)?(?:gist\.github\.com|gist\.githubusercontent\.com|api\.github\.com\/gists)\/(?:[\w-]+\/)?([0-9a-f]{20,40})(?:[/?#]|$)/i)
    || s.match(/^([0-9a-f]{20,40})$/i);
  return m ? m[1].toLowerCase() : null;
}

export async function fetchPack(link, fetchFn = fetch) {
  const id = gistId(link);
  if (!id) return { error: 'Paste the gist link your friend sent, like https://gist.github.com/name/1a2b3c…' };
  const get = async url => {
    const r = await fetchFn(url, { headers: { 'User-Agent': 'TerminalOS', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(r.status === 404 ? 'That link doesn’t lead anywhere. It may have been deleted.' : `GitHub said ${r.status}. Try again in a minute.`);
    const len = Number(r.headers?.get?.('content-length') || 0);
    if (len > 3 * MAX_TOTAL) throw new Error('That employee is too big.');
    return r;
  };
  try {
    const gist = await (await get(`https://api.github.com/gists/${id}`)).json();
    const file = Object.values(gist.files || {}).find(f => f.filename?.endsWith(SUFFIX));
    if (!file) return { error: 'That gist isn’t a TerminalOS employee.' };
    let text = file.content;
    if (file.truncated || typeof text !== 'string') {
      const raw = new URL(file.raw_url);
      if (raw.hostname !== 'gist.githubusercontent.com') return { error: 'That gist isn’t a TerminalOS employee.' };
      text = await (await get(raw.href)).text();
    }
    const pack = JSON.parse(text);
    return { pack, from: gist.owner?.login || '', id };
  } catch (err) { return { error: err instanceof SyntaxError ? 'That gist isn’t a TerminalOS employee.' : err.message }; }
}

function run(cmd, args) {
  return new Promise(resolve => {
    let out = '', err = '';
    const p = spawn(cmd, args, { windowsHide: true });
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err += d; });
    p.on('error', e => resolve({ code: -1, out, err: e.message }));
    p.on('close', code => resolve({ code, out, err }));
  });
}

// uploads the pack as a secret gist with the user's signed-in GitHub CLI and returns its link
export async function sharePack(pack, runFn = run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claudeos-share-'));
  const file = path.join(dir, `${pack.name}${SUFFIX}`);
  try {
    fs.writeFileSync(file, JSON.stringify(pack, null, 1));
    const r = await runFn('gh', ['gist', 'create', '--desc', `TerminalOS employee: ${pack.name}. Open TerminalOS → + From link and paste this link to hire them.`, file]);
    if (r.code === -1) return { error: 'Sharing uses the GitHub CLI (gh), which isn’t installed. Add GitHub in Apps → Accounts.' };
    const url = (String(r.out).match(/https:\/\/gist\.github\.com\/\S+/) || [])[0];
    if (r.code !== 0 || !url) return { error: /auth|log ?in|logged|token/i.test(r.err) ? 'Sign in to GitHub first (Apps → Accounts), then share again.' : `GitHub didn’t take it: ${String(r.err).trim().slice(0, 200)}` };
    return { ok: true, url };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
