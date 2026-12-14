// Which agents can work right now, for the "who should handle this?" picker, a team, a comparison and the
// office's buildings: available, not installed, not signed in, out of usage (until when, if known) or usage
// unknown. Usage comes from what each agent reports (Claude's and Codex's limit windows); for an agent that
// reports none, a run that ended on a usage/rate limit marks it out of usage until a run works again (or
// for five hours). Never guessed: an agent with no numbers is "usage unknown", not "available".
import fs from 'node:fs';
import path from 'node:path';

export const LIMIT_RE = /usage limit|rate[ _-]?limit|quota|exceeded your|too many requests|\b429\b|out of credits|insufficient credits|limit reached|resource[_ ]exhausted/i;
const HOLD_MS = 5 * 60 * 60 * 1000;

export function createAgentUsage({ dataDir, now = () => Date.now() }) {
  const file = path.join(dataDir, 'agent-usage.json');
  let marks = {};
  try { marks = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { marks = {}; }
  const save = () => { try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(marks, null, 1)); } catch { /* status only */ } };
  // a run ended: a limit error marks the agent out of usage, a good run clears it
  function noteRun(agent, error) {
    agent = String(agent || 'claude');
    if (error && LIMIT_RE.test(String(error))) { marks[agent] = { at: now(), until: now() + HOLD_MS, error: String(error).slice(0, 300) }; save(); return true; }
    if (!error && marks[agent]) { delete marks[agent]; save(); }
    return false;
  }
  const mark = agent => { const m = marks[agent]; return m && m.until > now() ? m : null; };
  return { noteRun, mark };
}

// One agent's status line. info: { id, name, installed, signedIn (true/false/undefined), window: { used (0..1),
// resetsAt (ms) } | null, mark: { until, error } | null, models }
export function statusOf(info, now = Date.now()) {
  const out = { id: info.id, name: info.name, models: info.models || [] };
  if (!info.installed) return { ...out, status: 'not installed', available: false };
  if (info.signedIn === false) return { ...out, status: 'not signed in', available: false };
  if (info.window && info.window.used >= 1 && (!info.window.resetsAt || info.window.resetsAt > now)) {
    return { ...out, status: 'out of usage', available: false, until: info.window.resetsAt || null };
  }
  if (info.mark) return { ...out, status: 'out of usage', available: false, until: info.mark.until, reason: info.mark.error };
  if (info.window) return { ...out, status: 'available', available: true, used: Math.round(info.window.used * 100) / 100, resetsAt: info.window.resetsAt || null };
  return { ...out, status: 'usage unknown', available: true };
}

// Claude's limits as Claude Code reports them (limits.json): the fullest of its windows
export function claudeWindow(limits) {
  if (!limits) return null;
  const wins = Object.values(limits.unifiedWindows || {}).filter(w => w && typeof w.utilization === 'number');
  if (limits.status === 'rejected' && !wins.length) return { used: 1, resetsAt: limits.resetsAt ? limits.resetsAt * 1000 : null };
  if (!wins.length) return null;
  const top = wins.reduce((a, b) => (b.status === 'rejected' ? 1 : b.utilization) > (a.status === 'rejected' ? 1 : a.utilization) ? b : a);
  return { used: top.status === 'rejected' ? 1 : top.utilization, resetsAt: top.resetsAt ? top.resetsAt * 1000 : null };
}
// Codex's limits (codexLimits(): primary/secondary windows with used_percent and resets_at in seconds)
export function codexWindow(l) {
  if (!l) return null;
  const wins = [l.primary, l.secondary].filter(Boolean);
  if (!wins.length) return null;
  const top = wins.reduce((a, b) => (Number(b.used_percent) || 0) > (Number(a.used_percent) || 0) ? b : a);
  const used = l.reached ? 1 : (Number(top.used_percent) || 0) / 100;
  const reset = top.resets_at ? top.resets_at * 1000 : null;
  return { used, resetsAt: reset };
}
