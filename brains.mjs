// Brains: the environments TerminalOS can switch between. Each brain is a folder with its own
// shared-brain file (brain/memory.jsonl), team (.claude/skills), CLAUDE.md and chat.
// Setting a folder up only ever adds what is missing; it never overwrites or deletes anything.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isOurMemoryServer } from './runtime.mjs';
const HOOK_EVENTS = [['UserPromptSubmit'], ['PreToolUse', 'Skill'], ['Stop']];

const BRAIN_SECTION = `## The shared brain
Long-term memory lives in the \`memory\` MCP server (\`brain/memory.jsonl\` in this folder).
- **Search first.** Before answering about the user's work, plans, preferences or past decisions, call \`mcp__memory__search_nodes\` or \`mcp__memory__open_nodes\`. Prefer what you find over guessing; say so if it looks out of date.
- **Save after.** When the user makes a decision, states a preference ("from now on…", "always…", "never…") or a fact worth keeping comes up, save it right away: \`mcp__memory__add_observations\` on the matching entity, or \`mcp__memory__create_entities\` for a new one. One short, dated fact per observation. Confirm in one line.
- **Only this brain.** Save memories only here, never in Claude Code's own memory files (\`MEMORY.md\` and the \`memory/\` folder under \`~/.claude/projects\`), even when the user says "remember". Other agents and new chats can't see those.
- Never save passwords, API keys, tokens or private details about other people.
`;

const TEAM_SECTION = `## The team
Skills in \`.claude/skills/\` are this brain's team. Hand work to the skills that match the task, and only those; when a task has several parts, give each part to its own skill. When the user wants a new kind of help, offer to write a new skill (a folder with a \`SKILL.md\`) and show it before saving.
`;

const HOME_TEAM_SECTION = `## The team
The user's personal skills (\`skills/\` in this folder, the ones Claude and Codex load everywhere) are this brain's team, along with the plugins turned on in Claude's settings. Other brains start with none of them and hire copies from here. Hand work to the skills that match the task, and only those. When the user wants a new kind of help, offer to write a new skill (a folder with a \`SKILL.md\` in \`skills/\`) and show it before saving.
`;

export function slugFor(dir) {
  return path.resolve(dir).replace(/[^a-zA-Z0-9]/g, '-');
}

export function samePath(a, b) {
  const n = p => path.resolve(p).replace(/[\\/]+$/, '').toLowerCase();
  return n(a) === n(b);
}

export function inside(child, parent) {
  const c = path.resolve(child).toLowerCase() + path.sep;
  const p = path.resolve(parent).replace(/[\\/]+$/, '').toLowerCase() + path.sep;
  return c.startsWith(p);
}

function readJsonFile(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return e.code === 'ENOENT' ? undefined : null; }
}
function writeJsonFile(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

// Adds missing TerminalOS hooks and points existing ones at this copy of the app, so moving the
// app folder heals itself. Returns true if the settings changed.
function ensureHooks(s, command) {
  let changed = false;
  s.hooks ||= {};
  for (const [event, matcher] of HOOK_EVENTS) {
    s.hooks[event] ||= [];
    let found = false;
    for (const g of s.hooks[event]) {
      for (const h of g.hooks || []) {
        if (!String(h.command || '').includes('claude-os-hook')) continue;
        found = true;
        if (h.command !== command) { h.command = command; changed = true; }
      }
    }
    if (!found) { s.hooks[event].push({ ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command }] }); changed = true; }
  }
  return changed;
}

// Claude Code's own auto-memory keeps notes only that one tool can see; a brain keeps everything in
// its shared memory instead. Set once: if the user turns it back on, it stays on.
function ensureBrainMemoryOnly(s) {
  if ('autoMemoryEnabled' in s) return false;
  s.autoMemoryEnabled = false;
  return true;
}

export function repairHooks(dir, command, memoryServer) {
  const file = path.join(dir, '.claude', 'settings.json');
  const s = readJsonFile(file);
  if (s && (ensureHooks(s, command) | ensureBrainMemoryOnly(s))) writeJsonFile(file, s);
  // a brain set up by ClaudeOS.exe runs the exe's memory server: follow the exe if it moved
  const mcpFile = path.join(dir, '.mcp.json');
  const mcp = readJsonFile(mcpFile);
  const mem = mcp?.mcpServers?.memory;
  if (isOurMemoryServer(mem) && isOurMemoryServer(memoryServer) && mem.command !== memoryServer.command) {
    mem.command = memoryServer.command;
    writeJsonFile(mcpFile, mcp);
  }
}

// Adds the TerminalOS pieces a folder is missing. Returns a list of what it did, for the page.
export function setupBrain(dir, { name, hookCommand: command, memoryServer, template, templatesDir, home = false }) {
  const done = [];
  const creative = template === 'creative' ? path.join(templatesDir, 'creative') : null;
  fs.mkdirSync(path.join(dir, 'brain'), { recursive: true });

  const memFile = path.join(dir, 'brain', 'memory.jsonl');
  if (!fs.existsSync(memFile)) {
    let seed = '';
    if (creative) { try { seed = fs.readFileSync(path.join(creative, 'memory.jsonl'), 'utf8'); } catch { /* start empty */ } }
    fs.writeFileSync(memFile, seed);
    done.push(seed ? 'brain/memory.jsonl (with starter brand rules)' : 'brain/memory.jsonl (empty brain)');
  }

  const mcpFile = path.join(dir, '.mcp.json');
  const mcp = readJsonFile(mcpFile);
  if (mcp === null) done.push('skipped .mcp.json: it is not valid JSON, so I left it alone');
  else {
    const cfg = mcp || {};
    cfg.mcpServers ||= {};
    if (!cfg.mcpServers.memory) {
      cfg.mcpServers.memory = memoryServer(memFile);
      writeJsonFile(mcpFile, cfg);
      done.push(mcp ? 'added the memory server to .mcp.json' : '.mcp.json');
    }
  }

  const settingsFile = path.join(dir, '.claude', 'settings.json');
  const settings = readJsonFile(settingsFile);
  if (settings === null) done.push('skipped .claude/settings.json: it is not valid JSON, so I left it alone');
  else {
    const s = settings || {};
    let changed = false;
    s.permissions ||= {};
    const extra = creative ? (readJsonFile(path.join(creative, 'settings.json'))?.permissions || {}) : {};
    for (const kind of ['allow', 'ask', 'deny']) {
      const want = [...(kind === 'allow' ? ['mcp__memory'] : []), ...(extra[kind] || [])];
      if (!want.length) continue;
      s.permissions[kind] ||= [];
      for (const rule of want) if (!s.permissions[kind].includes(rule)) { s.permissions[kind].push(rule); changed = true; }
    }
    s.enabledMcpjsonServers ||= [];
    if (!s.enabledMcpjsonServers.includes('memory')) { s.enabledMcpjsonServers.push('memory'); changed = true; }
    if (ensureHooks(s, command)) changed = true;
    if (ensureBrainMemoryOnly(s)) changed = true;
    if (changed) { writeJsonFile(settingsFile, s); done.push(settings ? 'added TerminalOS settings to .claude/settings.json' : '.claude/settings.json'); }
  }

  // Home lives in Claude's own folder (~/.claude), where a CLAUDE.md would apply to every Claude
  // session: its instructions go in .claude/CLAUDE.md, which only chats started in Home read
  const claudeMd = home ? path.join(dir, '.claude', 'CLAUDE.md') : path.join(dir, 'CLAUDE.md');
  const title = name || path.basename(dir);
  if (!fs.existsSync(claudeMd)) {
    let text = home ? `# ${title}\n\nThis is the Home brain of TerminalOS: the user's own Claude, in Claude's folder (${dir}).\n\n${BRAIN_SECTION}\n${HOME_TEAM_SECTION}`
      : `# ${title}\n\nThis folder is a TerminalOS brain: one Claude with its own shared brain and team.\n\n${BRAIN_SECTION}\n${TEAM_SECTION}`;
    fs.mkdirSync(path.dirname(claudeMd), { recursive: true });
    if (creative) { try { text = fs.readFileSync(path.join(creative, 'CLAUDE.md'), 'utf8').replace('{{NAME}}', title); } catch { /* generic */ } }
    fs.writeFileSync(claudeMd, text);
    done.push('CLAUDE.md');
  } else if (!fs.readFileSync(claudeMd, 'utf8').includes('## The shared brain')) {
    fs.appendFileSync(claudeMd, `\n\n${BRAIN_SECTION}`);
    done.push('added a "shared brain" section to CLAUDE.md');
  }

  const agentsMd = path.join(dir, 'AGENTS.md');
  if (!home && !fs.existsSync(agentsMd)) {
    fs.writeFileSync(agentsMd, `# ${title} (for Codex and other agents)\n\nRead \`CLAUDE.md\` in this folder; its rules apply to you too. The shared brain is the \`memory\` MCP server with \`MEMORY_FILE_PATH\` set to this folder's \`brain/memory.jsonl\`.\n`);
    done.push('AGENTS.md');
  }

  if (creative) {
    const from = path.join(creative, 'skills');
    const to = path.join(dir, '.claude', 'skills');
    for (const entry of fs.existsSync(from) ? fs.readdirSync(from) : []) {
      const dest = path.join(to, entry);
      if (fs.existsSync(dest)) continue;
      fs.cpSync(path.join(from, entry), dest, { recursive: true, filter: src => !src.includes('__pycache__') });
      done.push(`.claude/skills/${entry}`);
    }
    for (const sub of ['inbox/radar', 'inbox/stats', 'out', 'done']) {
      if (!fs.existsSync(path.join(dir, sub))) { fs.mkdirSync(path.join(dir, sub), { recursive: true }); done.push(sub + '/'); }
    }
  }
  return done;
}

export function createRegistry({ file }) {
  let reg = readJsonFile(file);
  if (!reg || !Array.isArray(reg.brains)) reg = { active: null, brains: [] }; // first run: no brains yet
  const save = () => writeJsonFile(file, reg);
  return {
    list: () => reg.brains,
    active: () => reg.brains.find(b => b.id === reg.active) || reg.brains[0] || null,
    find: id => reg.brains.find(b => b.id === id),
    byPath: p => reg.brains.find(b => samePath(b.path, p)),
    add(brain) { reg.brains.push(brain); save(); return brain; },
    remove(id) { reg.brains = reg.brains.filter(b => b.id !== id); for (const b of reg.brains) if (b.links) b.links = b.links.filter(l => l !== id); if (reg.active === id) reg.active = reg.brains[0]?.id ?? null; save(); },
    activate(id) { reg.active = id; save(); },
    update(id, patch) { const b = reg.brains.find(x => x.id === id); if (b) { Object.assign(b, patch); save(); } return b; },
    home: () => reg.brains.find(b => b.home) || null,
    // a link lets this brain read the other's shared brain, hand its team work and copy its skills
    setLinks(id, links) {
      const b = reg.brains.find(x => x.id === id);
      if (!b) return null;
      b.links = [...new Set(links)].filter(l => l !== id && reg.brains.some(x => x.id === l));
      save();
      return b;
    },
    linksOf: b => (b.links || []).map(l => reg.brains.find(x => x.id === l)).filter(Boolean),
  };
}

// Folder browser for the setup, "New brain" and "Add existing folder" dialogs.
export function listFolder(dir) {
  if (!dir) {
    const home = os.homedir();
    const places = [['Desktop', path.join(home, 'Desktop')], ['Documents', path.join(home, 'Documents')], ['Home', home]];
    const oneDrive = path.join(home, 'OneDrive', 'Desktop');
    if (fs.existsSync(oneDrive)) places.splice(1, 0, ['OneDrive Desktop', oneDrive]);
    const roots = [];
    if (process.platform === 'win32') { for (const l of 'CDEFGH') if (fs.existsSync(`${l}:\\`)) roots.push([`${l}:`, `${l}:\\`]); }
    else if (process.platform === 'darwin') { roots.push(['Macintosh HD', '/']); try { for (const v of fs.readdirSync('/Volumes')) if (fs.realpathSync(path.join('/Volumes', v)) !== '/') roots.push([v, path.join('/Volumes', v)]); } catch { /* no other disks */ } }
    else roots.push(['/', '/']);
    return { dir: '', parent: null, folders: [...places, ...roots].filter(([, p]) => fs.existsSync(p)).map(([name, p]) => ({ name, path: p })) };
  }
  const abs = path.resolve(dir);
  let entries = [];
  try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch (e) { return { error: `Can't open ${abs}: ${e.code}` }; }
  const folders = entries.filter(d => d.isDirectory() && !d.name.startsWith('.') && !d.name.startsWith('$') && d.name !== 'node_modules')
    .map(d => ({ name: d.name, path: path.join(abs, d.name) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const parent = path.dirname(abs);
  return { dir: abs, parent: parent === abs ? '' : parent, folders,
    isBrain: fs.existsSync(path.join(abs, 'brain', 'memory.jsonl')) };
}
