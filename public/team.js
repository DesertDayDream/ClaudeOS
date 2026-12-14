// The multi-agent workspace on the page:
// - "Who should handle this?": after Send, when more than one agent can work, a card asks which one
//   (each with its status: available, not signed in, out of usage, usage unknown), or Auto, a Team (a lead
//   splits the work across agents) or Compare (the same task on several agents, the best result kept).
// - The team panel: the open chat's side sessions (a team, a comparison) with their agent, state and
//   workspace, and Review (the diff), Merge and Discard for each.
import { events } from '/events.js';

const TOKEN = window.CLAUDEOS_TOKEN;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function api(url, body) {
  const r = await fetch(url, body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-claudeos-token': TOKEN }, body: JSON.stringify(body) } : { headers: { 'x-claudeos-token': TOKEN } });
  try { return await r.json(); } catch { return { error: `HTTP ${r.status}` }; }
}
const COLORS = { claude: '#d97757', codex: '#10a37f', gemini: '#4285f4', antigravity: '#8b6cf6', copilot: '#8957e5', cursor: '#b8bcc6', opencode: '#f5a524', qwen: '#615ced' };
const color = id => COLORS[id] || '#8a8fa8';
const ASK_KEY = 'terminalos.askWho';
const asking = () => localStorage.getItem(ASK_KEY) !== '0';
const when = ms => ms ? new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
function statusText(a) {
  if (a.status === 'out of usage') return a.until ? $t('out of usage until {}', when(a.until)) : $t('out of usage');
  if (a.status === 'available' && typeof a.used === 'number') return $t('available · {}% used', Math.round(a.used * 100));
  return $t(a.status);
}

const css = document.createElement('style');
css.textContent = `
#whoCard { border: 1px solid var(--line, rgba(255,255,255,.2)); border-radius: 12px; padding: 10px; margin-bottom: 6px; background: rgba(0,0,0,.18); font-size: 13px; }
#whoCard h4 { margin: 0 0 6px; font-size: 13px; }
#whoCard .who-q { color: var(--dim, #9aa); margin: 0 0 8px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#whoCard .who-grid { display: flex; flex-wrap: wrap; gap: 6px; }
#whoCard button.who { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; padding: 6px 10px; border-radius: 9px; border: 1px solid var(--line, rgba(255,255,255,.2)); background: rgba(255,255,255,.04); color: var(--text, inherit); cursor: pointer; font: inherit; min-width: 104px; }
#whoCard button.who:hover:not(:disabled), #whoCard button.who:focus-visible { border-color: var(--accent, #9fe3ff); }
#whoCard button.who:disabled { opacity: .45; cursor: not-allowed; }
#whoCard button.who b { display: flex; align-items: center; gap: 6px; }
#whoCard button.who i { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }
#whoCard button.who small { color: var(--dim, #9aa); font-size: 11px; }
#whoCard .who-modes { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; padding-top: 8px; border-top: 1px dashed var(--line, rgba(255,255,255,.2)); }
#whoCard .who-foot { display: flex; justify-content: space-between; align-items: center; margin-top: 8px; color: var(--dim, #9aa); font-size: 12px; }
#whoCard .who-pick { display: none; margin-top: 8px; }
#whoCard.picking .who-pick { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
#teamPanel { border: 1px solid var(--line, rgba(255,255,255,.2)); border-radius: 10px; margin: 0 0 6px; font-size: 12px; background: rgba(0,0,0,.14); }
#teamPanel[hidden] { display: none; }
#teamPanel .tp-h { width: 100%; text-align: left; background: none; border: 0; color: var(--text, inherit); font: inherit; padding: 6px 10px; cursor: pointer; }
#teamPanel .tp-list { display: none; padding: 0 8px 8px; max-height: 220px; overflow: auto; }
#teamPanel.open .tp-list { display: block; }
#teamPanel .tp-row { display: flex; align-items: center; gap: 8px; padding: 4px 0; border-top: 1px solid rgba(255,255,255,.06); }
#teamPanel .tp-row .tp-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#teamPanel .tp-tag { border-radius: 8px; padding: 1px 7px; color: #10131f; font-weight: 600; font-size: 11px; white-space: nowrap; }
#teamPanel .tp-st { color: var(--dim, #9aa); white-space: nowrap; }
#teamPanel .tp-st.wait { color: #f0a35e; }
#teamPanel .tp-row button { font-size: 11px; padding: 2px 7px; }
#diffView { position: fixed; inset: 6vh 6vw; z-index: 80; display: flex; flex-direction: column; background: #151826; color: var(--text, #e9ecff); border: 1px solid var(--line, rgba(255,255,255,.2)); border-radius: 12px; box-shadow: 0 20px 60px rgba(0,0,0,.5); }
[data-theme=light] #diffView { background: #f8fafd; color: #142235; }
[data-theme=light] #diffView pre .a { color: #17803d; } [data-theme=light] #diffView pre .d { color: #b42318; } [data-theme=light] #diffView pre .h { color: #1d5fa8; }
#diffView header { display: flex; gap: 8px; align-items: center; padding: 10px 12px; border-bottom: 1px solid var(--line, rgba(255,255,255,.15)); }
#diffView header b { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#diffView .dv-files { padding: 6px 12px; color: var(--dim, #9aa); font-size: 12px; border-bottom: 1px solid rgba(255,255,255,.08); max-height: 22vh; overflow: auto; }
#diffView pre { flex: 1; margin: 0; overflow: auto; padding: 10px 12px; font: 12px/1.45 ui-monospace, Consolas, monospace; white-space: pre; }
#diffView pre .a { color: #7be0a0; } #diffView pre .d { color: #ff8a8a; } #diffView pre .h { color: #9fe3ff; }
`;
document.head.appendChild(css);

// ---------- which agents can work ----------
let statusCache = { at: 0, list: [] };
async function agentStatus(fresh = false) {
  if (!fresh && Date.now() - statusCache.at < 15000) return statusCache.list;
  const r = await api('/api/agents/status');
  statusCache = { at: Date.now(), list: r.agents || [] };
  document.dispatchEvent(new CustomEvent('terminalos:agents', { detail: statusCache.list }));
  return statusCache.list;
}
events.addEventListener('accounts', () => { statusCache.at = 0; agentStatus(true); });
events.addEventListener('agent-status', () => { statusCache.at = 0; agentStatus(true); });
events.addEventListener('open', () => agentStatus(true));

// ---------- "Who should handle this?" ----------
// resolves { mode: 'skip' } (just send), null (cancelled), { mode: 'agent', agent }, or
// { mode: 'team' | 'compare', agents }
window.terminalosPickAgent = async function pickAgent(text, current = '') {
  if (!asking()) return { mode: 'skip' };
  const list = await agentStatus().catch(() => []);
  const ready = list.filter(a => a.available);
  if (ready.length < 2) return { mode: 'skip' };
  const composer = document.getElementById('composer');
  document.getElementById('whoCard')?.remove();
  const card = document.createElement('div');
  card.id = 'whoCard';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', $t('Who should handle this?'));
  const mine = current || 'claude';
  const shown = list.filter(a => a.status !== 'not installed');
  card.innerHTML = `<h4>${esc($t('Who should handle this?'))}</h4><p class="who-q" title="${esc(text)}">${esc(text)}</p>
    <div class="who-grid">${shown.map((a, i) => `<button type="button" class="who" data-agent="${esc(a.id)}" ${a.available ? '' : 'disabled'} title="${esc(a.reason || statusText(a))}">
      <b><i style="background:${color(a.id)}"></i>${esc(a.name)}${a.id === mine ? ` <small>· ${esc($t('this chat'))}</small>` : ''}</b><small>${i < 9 ? `${i + 1} · ` : ''}${esc(statusText(a))}</small></button>`).join('')}</div>
    <div class="who-modes">
      <button type="button" class="who" data-mode="auto"><b>✨ ${esc($t('Auto'))}</b><small>${esc($t('the best available pick'))}</small></button>
      <button type="button" class="who" data-mode="team"><b>👥 ${esc($t('Team'))}</b><small>${esc($t('a lead splits the work'))}</small></button>
      <button type="button" class="who" data-mode="compare"><b>⚖ ${esc($t('Compare'))}</b><small>${esc($t('several try, best one kept'))}</small></button>
    </div>
    <div class="who-pick"><span>${esc($t('Agents:'))}</span>${ready.map(a => `<label><input type="checkbox" value="${esc(a.id)}" checked> ${esc(a.name)}</label>`).join('')}<button type="button" class="btn primary" data-go>${esc($t('Start'))}</button></div>
    <div class="who-foot"><label><input type="checkbox" data-ask checked> ${esc($t('Ask every time'))}</label><button type="button" class="btn" data-cancel>${esc($t('Cancel'))}</button></div>`;
  composer.prepend(card);
  return new Promise(resolve => {
    let mode = null;
    const done = v => { document.removeEventListener('keydown', key, true); card.remove(); resolve(v); };
    const key = e => {
      if (e.key === 'Escape') { e.preventDefault(); done(null); }
      else if (/^[1-9]$/.test(e.key) && !mode && document.activeElement?.tagName !== 'TEXTAREA') {
        const b = card.querySelectorAll('.who-grid button.who')[+e.key - 1];
        if (b && !b.disabled) { e.preventDefault(); b.click(); }
      }
    };
    document.addEventListener('keydown', key, true);
    card.querySelector('[data-ask]').addEventListener('change', e => { localStorage.setItem(ASK_KEY, e.target.checked ? '1' : '0'); drawWhoBtn(); });
    card.querySelector('[data-cancel]').addEventListener('click', () => done(null));
    card.querySelectorAll('.who-grid button.who').forEach(b => b.addEventListener('click', () => done({ mode: 'agent', agent: b.dataset.agent })));
    card.querySelectorAll('.who-modes button.who').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.mode === 'auto') {
        // the chat's own agent when it can work, else the one with the most room left
        const own = ready.find(a => a.id === mine);
        const best = own || [...ready].sort((x, y) => (x.used ?? 0.5) - (y.used ?? 0.5))[0];
        return done({ mode: 'agent', agent: best.id, auto: true });
      }
      mode = b.dataset.mode;
      card.classList.add('picking');
      card.querySelector('[data-go]').textContent = mode === 'team' ? $t('Start the team') : $t('Start the comparison');
    }));
    card.querySelector('[data-go]').addEventListener('click', () => {
      const agents = [...card.querySelectorAll('.who-pick input:checked')].map(i => i.value);
      if (mode === 'compare' && agents.length < 2) return alert($t('Pick at least two agents to compare.'));
      if (!agents.length) return alert($t('Pick at least one agent.'));
      done({ mode, agents });
    });
    card.querySelector('.who-grid button.who:not(:disabled)')?.focus();
  });
};

// the composer's "Who" button: turns the question back on (or off)
function drawWhoBtn() {
  const b = document.getElementById('whoBtn');
  if (!b) return;
  b.classList.toggle('on', asking());
  b.title = asking() ? $t('Who handles each message: TerminalOS asks when more than one agent can work. Click to stop asking.') : $t('Who handles each message: not asking (this chat\'s agent answers). Click to ask again.');
}
(() => {
  const row = document.querySelector('#composer .row'), send = document.getElementById('send');
  if (!row || !send) return;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn'; b.id = 'whoBtn'; b.textContent = '👥';
  b.addEventListener('click', () => { localStorage.setItem(ASK_KEY, asking() ? '0' : '1'); drawWhoBtn(); });
  row.insertBefore(b, send);
  drawWhoBtn();
})();

// ---------- the team panel ----------
let chatId = null, open = localStorage.getItem('terminalos.teamOpen') !== '0';
const panel = document.createElement('div');
panel.id = 'teamPanel';
panel.hidden = true;
(document.getElementById('log')?.parentNode || document.body).insertBefore(panel, document.getElementById('log'));
document.addEventListener('terminalos:chat', e => { chatId = e.detail?.id || null; refresh(); });
let timer = null;
const soon = () => { clearTimeout(timer); timer = setTimeout(refresh, 400); };
events.addEventListener('chat', e => { const ev = JSON.parse(e.data); if (['list', 'busy', 'done', 'approval', 'update'].includes(ev.kind) || ev.kind === undefined) soon(); });
setInterval(() => { if (!panel.hidden) refresh(); }, 15000);

function stateOf(s) {
  if (s.discarded) return [$t('discarded'), ''];
  if (s.merged) return [$t('merged'), ''];
  if (s.waiting) return [$t('waiting for you'), 'wait'];
  if (s.busy) return [$t('working'), ''];
  if (s.error) return [$t('failed'), 'wait'];
  return [$t('done'), ''];
}
async function refresh() {
  if (!chatId) { panel.hidden = true; return; }
  const r = await api(`/api/sessions?chat=${encodeURIComponent(chatId)}`);
  const list = r.sessions || [];
  panel.hidden = !list.length;
  if (!list.length) return;
  const names = Object.fromEntries((statusCache.list || []).map(a => [a.id, a.name]));
  const working = list.filter(s => s.busy).length, waiting = list.filter(s => s.waiting).length;
  panel.classList.toggle('open', open);
  panel.innerHTML = `<button type="button" class="tp-h">${open ? '▾' : '▸'} 👥 ${esc($t('Team · {} session(s)', list.length))}${working ? ` · ${esc($t('{} working', working))}` : ''}${waiting ? ` · <span style="color:#f0a35e">${esc($t('{} waiting for you', waiting))}</span>` : ''}</button>
    <div class="tp-list">${list.map(s => {
      const [st, cls] = stateOf(s), ws = s.workspace, live = ws && ws.status === 'active';
      return `<div class="tp-row" data-id="${esc(s.id)}"><span class="tp-tag" style="background:${color(s.agent)}">${esc(names[s.agent] || s.agent)}</span>
        <span class="tp-name" title="${esc(s.title)}${ws ? ` · ${esc(ws.branch)} · ports ${ws.port}-${ws.port + 9}` : ''}">${s.role ? `<b>${esc(s.role)}</b> · ` : ''}${esc(s.title)}</span>
        <span class="tp-st ${cls}">${esc(st)}${ws?.setup === 'failed' ? ' · ' + esc($t('setup failed')) : ''}</span>
        <button type="button" class="btn" data-act="open">${esc($t('Open'))}</button>
        ${live ? `<button type="button" class="btn" data-act="review">${esc($t('Review'))}</button>${s.busy ? '' : `<button type="button" class="btn" data-act="merge">${esc($t('Merge'))}</button>`}<button type="button" class="btn" data-act="discard">${esc($t('Discard'))}</button>` : ''}</div>`;
    }).join('')}</div>`;
  panel.querySelector('.tp-h').addEventListener('click', () => { open = !open; localStorage.setItem('terminalos.teamOpen', open ? '1' : '0'); refresh(); });
  panel.querySelectorAll('.tp-row button').forEach(b => b.addEventListener('click', () => act(b.closest('.tp-row').dataset.id, b.dataset.act, list.find(s => s.id === b.closest('.tp-row').dataset.id))));
}
async function act(id, what, s) {
  if (what === 'open') return api('/api/chats/open', { id }).then(() => document.dispatchEvent(new CustomEvent('terminalos:reload-chat')));
  if (what === 'review') return review(id, s);
  if (what === 'merge') {
    if (!confirm($t('Merge “{}” into the project? Its commits are applied to your current branch.', s.title))) return;
    const r = await api('/api/sessions/merge', { id });
    alert(r.error || r.text);
  }
  if (what === 'discard') {
    if (!confirm($t('Discard “{}”? Its worktree and branch are deleted (your project is not touched).', s.title))) return;
    const r = await api('/api/sessions/discard', { id });
    if (r.error) alert(r.error);
  }
  refresh();
}
async function review(id, s) {
  document.getElementById('diffView')?.remove();
  const r = await api(`/api/sessions/review?id=${encodeURIComponent(id)}`);
  if (r.error) return alert(r.error);
  const v = document.createElement('div');
  v.id = 'diffView';
  v.setAttribute('role', 'dialog');
  const lines = String(r.patch || '').split('\n').map(l => `<span class="${l.startsWith('+++') || l.startsWith('---') || l.startsWith('diff ') || l.startsWith('@@') ? 'h' : l.startsWith('+') ? 'a' : l.startsWith('-') ? 'd' : ''}">${esc(l)}</span>`).join('\n');
  v.innerHTML = `<header><b>${esc($t('Review'))}: ${esc(s?.title || id)} · ${esc(r.branch || '')}</b>
      ${r.busy ? '' : `<button type="button" class="btn primary" data-act="merge">${esc($t('Merge'))}</button>`}<button type="button" class="btn" data-act="discard">${esc($t('Discard'))}</button><button type="button" class="btn" data-act="close">✕</button></header>
    <div class="dv-files">${r.projectMoved ? `<div>${esc($t('Your project has new commits since this session started.'))}</div>` : ''}
      ${r.commits?.length ? `<div>${esc($t('Commits'))}: ${r.commits.map(esc).join(' · ')}</div>` : ''}
      ${(r.files || []).map(f => `<div>${esc(f.file)} <span style="color:#7be0a0">+${f.added ?? '?'}</span> <span style="color:#ff8a8a">-${f.removed ?? '?'}</span></div>`).join('') || esc($t('No changed files.'))}</div>
    <pre>${lines}${r.clipped ? '\n…' : ''}</pre>`;
  document.body.appendChild(v);
  const close = () => { v.remove(); document.removeEventListener('keydown', k, true); };
  const k = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', k, true);
  v.querySelectorAll('header button').forEach(b => b.addEventListener('click', async () => {
    if (b.dataset.act === 'close') return close();
    close();
    await act(id, b.dataset.act, s);
  }));
}
