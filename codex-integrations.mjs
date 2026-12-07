// Resolve Claude Code MCP configuration without importing Claude-only OAuth credentials.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const read = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw new Error(`Could not read ${file}: ${e.message}`); } };
const norm = p => path.resolve(p).replace(/\\/g, '/').toLowerCase();
const expand = (v, vars) => typeof v === 'string' ? v.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (_, key, fallback) => {
  const value = vars[key] ?? fallback; if (value == null) throw new Error(`missing environment variable ${key}`); return value;
})
  : Array.isArray(v) ? v.map(x => expand(x, vars)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, expand(x, vars)])) : v;
export const integrationName = name => `external_${name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40)}_${crypto.createHash('sha256').update(name).digest('hex').slice(0, 10)}`;

export function discoverClaudeMcp({ brain, cwd = brain, claudeDir = path.join(os.homedir(), '.claude'), userFile = path.join(os.homedir(), '.claude.json'), scope = {}, env = process.env }) {
  const settings = Object.assign({}, ...[path.join(claudeDir, 'settings.json'), path.join(brain, '.claude', 'settings.json'), path.join(brain, '.claude', 'settings.local.json'), ...(norm(cwd) === norm(brain) ? [] : [path.join(cwd, '.claude', 'settings.json'), path.join(cwd, '.claude', 'settings.local.json')])].map(read));
  const user = read(userFile);
  const localFor = dir => Object.entries(user.projects || {}).find(([p]) => norm(p) === norm(dir))?.[1] || {};
  const local = { ...(localFor(brain).mcpServers || {}), ...(localFor(cwd).mcpServers || {}) };
  const brainProject = read(path.join(brain, '.mcp.json')).mcpServers || {};
  const project = norm(cwd) === norm(brain) ? brainProject : { ...brainProject, ...(read(path.join(cwd, '.mcp.json')).mcpServers || {}) };
  const disabled = new Set(settings.disabledMcpjsonServers || []);
  const candidates = { ...(user.mcpServers || {}), ...Object.fromEntries(Object.entries(project).filter(([n]) => !disabled.has(n))), ...local };
  const result = [], warnings = [];
  const add = (source, cfg, extra = {}) => {
    if (['memory', 'claudeos', 'browser', 'computer'].includes(source) || /^brain_\d+$/.test(source)) return;
    try { cfg = expand(cfg, { ...env, ...extra }); }
    catch (error) { warnings.push(`${source}: ${error.message}`); return; }
    if (!cfg || typeof cfg !== 'object' || (!cfg.command && !cfg.url)) { warnings.push(`${source}: unsupported MCP configuration`); return; }
    result.push({ name: integrationName(source), source, config: cfg });
  };
  for (const [name, cfg] of Object.entries(candidates)) add(name, cfg);
  const enabled = { ...(read(path.join(claudeDir, 'settings.json')).enabledPlugins || {}), ...(read(path.join(brain, '.claude', 'settings.json')).enabledPlugins || {}), ...(read(path.join(brain, '.claude', 'settings.local.json')).enabledPlugins || {}), ...(scope.settings?.enabledPlugins || {}) };
  if (norm(cwd) !== norm(brain)) Object.assign(enabled, read(path.join(cwd, '.claude', 'settings.json')).enabledPlugins || {}, read(path.join(cwd, '.claude', 'settings.local.json')).enabledPlugins || {});
  Object.assign(enabled, scope.settings?.enabledPlugins || {});
  const installed = read(path.join(claudeDir, 'plugins', 'installed_plugins.json')).plugins || {};
  for (const [id, entries] of Object.entries(installed)) {
    if (!enabled[id]) continue;
    const install = entries.find(e => e.scope === 'local' && e.projectPath && norm(e.projectPath) === norm(cwd)) || entries.find(e => e.scope === 'project' && e.projectPath && norm(e.projectPath) === norm(cwd)) || entries.find(e => e.scope === 'user');
    if (!install?.installPath) continue;
    const root = install.installPath, manifest = read(path.join(root, '.claude-plugin', 'plugin.json'));
    let servers = read(path.join(root, '.mcp.json')); servers = servers.mcpServers || servers;
    let declared = manifest.mcpServers || {};
    if (typeof declared === 'string') { const f = path.resolve(root, expand(declared, { ...env, CLAUDE_PLUGIN_ROOT: root })); const contents = read(f); declared = contents.mcpServers || contents; }
    Object.assign(servers, declared);
    for (const [name, cfg] of Object.entries(servers)) add(`plugin:${id}:${name}`, cfg, { CLAUDE_PLUGIN_ROOT: root });
  }
  return { servers: result, warnings };
}

export function bridgeClaudeMcp({ servers, helper, mode, port, token, chat, who }) {
  if (mode === 'plan') return {}; // Unknown external tools cannot safely be classified as read-only.
  return Object.fromEntries(servers.map(s => [s.name, { ...helper('mcp-relay'), timeout: 600000,
    ...(s.config.enabled_tools ? { enabled_tools: s.config.enabled_tools } : {}), ...(s.config.disabled_tools ? { disabled_tools: s.config.disabled_tools } : {}), env: {
    CLAUDEOS_RELAY_CONFIG: JSON.stringify(s.config), CLAUDEOS_RELAY_SOURCE: s.source, CLAUDEOS_PORT: String(port), CLAUDEOS_TOKEN: token,
    CLAUDEOS_CHAT: chat || '', CLAUDEOS_WHO: who || '', CLAUDEOS_RELAY_APPROVAL: mode === 'bypassPermissions' ? '0' : '1' } }]));
}
