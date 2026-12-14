// Brain switcher: switch between brains, create a new one, or set up an existing folder as one.
// On first run (no brains yet) it opens the welcome screen instead, after the "Connect your AI" screen
// if no AI agent (Claude Code or Codex) is signed in on this PC yet.
import { events } from '/events.js';

const TOKEN = window.CLAUDEOS_TOKEN;
const btn = document.getElementById('brainBtn');
const menu = document.getElementById('brainMenu');
const nameEl = document.getElementById('brainName');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let current = null;
let list = [];

async function api(path, body) {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'x-claudeos-token': TOKEN },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return res.json().catch(() => ({ error: `HTTP ${res.status}` }));
}

function toast(title, detail) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `${esc(title)}${detail ? `<span>${esc(detail)}</span>` : ''}`;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 6000);
}

events.addEventListener('message', ev => {
  const s = JSON.parse(ev.data);
  current = s.brain && { ...s.brain, links: (s.brains || []).find(b => b.id === s.brain.id)?.links || [] };
  list = s.brains || [];
  btn.parentElement.hidden = !current;
  if (current) {
    nameEl.textContent = current.name;
    btn.title = current.path;
    document.title = `${current.name} · TerminalOS`;
    if (modal?.dataset.kind === 'welcome') closeModal();
  } else {
    document.title = 'TerminalOS';
    if (!modal) needsSignIn() ? signinDialog() : welcome();
  }
  if (!menu.hidden) renderMenu();
});

function renderMenu() {
  menu.innerHTML = list.map(b => `
    <div class="item" data-id="${esc(b.id)}" title="${esc(b.path)}">
      <span class="check">${b.id === current?.id ? '●' : ''}</span>
      <span class="nm">${esc(b.name)}${current?.links?.includes(b.id) ? ' <em class="lk">linked</em>' : ''}</span>
      ${current?.links?.includes(b.id) ? `<button class="btn mini" data-unlink="${esc(b.id)}" title="${$t.a('Unlink {} from {}', esc(b.name), esc(current.name))}">${$t.h('Unlink')}</button>` : ''}
      <button class="rm" data-rn="${esc(b.id)}" title="${$t.a('Rename this brain (its folder keeps its name)')}">✎</button>
      <button class="rm" data-rm="${esc(b.id)}" title="${$t.a('Remove from this list (the folder stays)')}">×</button>
      <span class="pt">${esc(b.path)}</span>
    </div>`).join('') + `
    <hr>
    <button class="act" data-act="new">${$t.h('+ New brain')}<span>${$t.h('Create a new folder with an empty cloud')}</span></button>
    <button class="act" data-act="add">${$t.h('Add existing folder')}<span>${$t.h('Turn a folder you already have into a brain')}</span></button>
    ${list.length > 1 ? `<button class="act" data-act="link">${$t.h('Manage brain links…')}<span>${$t.h('Link or unlink brains for {}', esc(current?.name || 'this brain'))}</span></button>` : ''}`;
}

function openMenu(open) {
  menu.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  if (open) renderMenu();
}
btn.addEventListener('click', e => { e.stopPropagation(); openMenu(menu.hidden); });
document.addEventListener('click', e => { if (!menu.hidden && !menu.contains(e.target)) openMenu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { openMenu(false); if (modal && modal.dataset.kind !== 'welcome') closeModal(); } });

menu.addEventListener('click', async e => {
  const unlink = e.target.closest('[data-unlink]');
  if (unlink) {
    e.stopPropagation();
    const source = current;
    const target = list.find(b => b.id === unlink.dataset.unlink);
    if (!source || !target) return;
    unlink.disabled = true;
    try {
      const r = await api('/api/brains/links', { id: source.id, links: source.links.filter(id => id !== target.id) });
      if (r.error) { alert(r.error); return; }
      if (current?.id === source.id) current.links = r.links;
      renderMenu();
      toast($t('Unlinked {} from {}', target.name, source.name), $t('Both brains and their files stay in place.'));
    } catch (err) { alert($t('Could not unlink brain: {}', err.message)); }
    finally { unlink.disabled = false; }
    return;
  }
  const rn = e.target.closest('[data-rn]');
  if (rn) {
    e.stopPropagation();
    const b = list.find(x => x.id === rn.dataset.rn);
    const name = b && prompt($t('New name for "{}" (its folder keeps its name):', b.name), b.name);
    if (!name || name.trim() === b.name) return;
    const r = await api('/api/brains/rename', { id: b.id, name });
    if (r.error) alert(r.error);
    return;
  }
  const rm = e.target.closest('[data-rm]');
  if (rm) {
    e.stopPropagation();
    const b = list.find(x => x.id === rm.dataset.rm);
    if (!b || !confirm($t('Remove "{}" from your brains? Only the list changes. The folder and everything in it stay on your PC, and you can add it back any time.', b.name))) return;
    const r = await api('/api/brains/remove', { id: b.id });
    if (r.error) alert(r.error);
    return;
  }
  const act = e.target.closest('[data-act]');
  if (act) { openMenu(false); return act.dataset.act === 'new' ? newDialog() : act.dataset.act === 'link' ? linkDialog() : addDialog(); }
  const item = e.target.closest('.item');
  if (item && item.dataset.id !== current?.id) {
    openMenu(false);
    const r = await api('/api/brains/switch', { id: item.dataset.id });
    if (r.error) alert(r.error);
  }
});

// ---------- dialogs ----------
let modal = null;
function closeModal() {
  if (modal?.dataset.kind === 'signin') signinSkipped = true;
  modal?.remove(); modal = null;
  if (!current && list.length === 0) welcome();
}
function showModal(html, kind) {
  modal?.remove();
  modal = document.createElement('div');
  modal.className = 'modal';
  modal.dataset.kind = kind;
  modal.innerHTML = `<div class="dialog" role="dialog" aria-modal="true">${html}</div>`;
  if (kind !== 'welcome' && kind !== 'signin') modal.addEventListener('mousedown', e => { if (e.target === modal) closeModal(); });
  document.body.appendChild(modal);
  return modal.querySelector('.dialog');
}

// A folder browser inside a dialog; calls onChange(dir) whenever the shown folder changes.
function folderBrowser(host, start, onChange) {
  host.innerHTML = `<div class="browser"><div class="where"><button type="button" class="btn" data-up>${$t.h('Up')}</button><code></code></div><div class="list"></div></div>`;
  const where = host.querySelector('code');
  const listEl = host.querySelector('.list');
  const up = host.querySelector('[data-up]');
  let parent = null;
  async function go(dir) {
    const r = await api('/api/fs?dir=' + encodeURIComponent(dir || ''));
    if (r.error) { listEl.innerHTML = `<div class="none">${esc(r.error)}</div>`; return; }
    parent = r.parent;
    up.disabled = r.parent === null;
    where.textContent = r.dir || $t('Places');
    where.title = r.dir;
    listEl.innerHTML = r.folders.length ? r.folders.map(f => `<div class="f" data-path="${esc(f.path)}">${esc(f.name)}</div>`).join('')
      : ('<div class="none">' + $t.h('No folders inside.') + '</div>');
    onChange(r.dir, r);
  }
  listEl.addEventListener('click', e => { const f = e.target.closest('.f'); if (f) go(f.dataset.path); });
  up.addEventListener('click', () => go(parent));
  go(start);
}

async function desktopPath() {
  const r = await api('/api/fs?dir=');
  return r.folders?.find(f => f.name === 'Desktop')?.path || r.folders?.[0]?.path || '';
}

const SUGGESTED = 'Brain';

// "New brain" dialog; with first: true it is the welcome screen a new install opens with.
async function newDialog({ first = false } = {}) {
  const d = showModal(`
    ${first
      ? `<h2>${$t.h('Welcome to TerminalOS')}</h2>
         <p class="sub">${$t.h('TerminalOS gives Claude a brain you can see: a cloud that fills with what it remembers, and a team of skills you can watch work. Start by making your first brain, a folder that holds its memory, its team and your chats.')}</p>
         <div class="note warn" id="nbHealth" hidden></div>`
      : `<h2>${$t.h('New brain')}</h2><p class="sub">${$t.h('A new folder with its own empty cloud, team and chat.')}</p>`}
    <label for="nbName">${$t.h('Name your {}brain', first ? 'first ' : '')}</label>
    <input type="text" id="nbName" placeholder="${SUGGESTED}" maxlength="80" autocomplete="off">
    <label>${$t.h('Start with')}</label>
    <label class="choice"><input type="radio" name="tpl" value="blank" checked><div><b>${$t.h('Empty')}</b><span>${$t.h('A blank cloud and no team of its own yet. Hire employees by asking Claude to write skills.')}</span></div></label>
    <label class="choice"><input type="radio" name="tpl" value="creative"><div><b>${$t.h('Creative team')}</b><span>${$t.h('Six video skills (reel, pixel, quill, radar, relay, pulse) and starter brand rules. Video editing needs ffmpeg and Python.')}</span></div></label>
    <label>${$t.h('Create it inside')}</label>
    <div id="nbWhere"></div>
    <div class="note" id="nbPreview"></div>
    <div class="actions">
      <span class="msg-err" id="nbErr"></span>
      ${first ? ('<button class="btn" data-existing>' + $t.h('Use a folder I already have') + '</button>') : ('<button class="btn" data-cancel>' + $t.h('Cancel') + '</button>')}
      <button class="btn primary" id="nbGo">${first ? $t('Create my first brain') : $t('Create brain')}</button>
    </div>`, first ? 'welcome' : 'new');
  const nameIn = d.querySelector('#nbName');
  const preview = d.querySelector('#nbPreview');
  let parent = '';
  const name = () => nameIn.value.trim() || SUGGESTED;
  const update = () => { preview.textContent = parent ? `New folder: ${parent.replace(/[\\/]$/, '')}${parent.includes('/') && !parent.includes('\\') ? '/' : '\\'}${name()}` : ''; };
  nameIn.addEventListener('input', update);
  folderBrowser(d.querySelector('#nbWhere'), await desktopPath(), dir => { parent = dir; update(); });
  nameIn.focus();
  d.querySelector('[data-cancel]')?.addEventListener('click', closeModal);
  d.querySelector('[data-existing]')?.addEventListener('click', () => addDialog({ back: true }));
  if (first) {
    api('/api/health').then(h => {
      if (h.claude) return;
      const w = d.querySelector('#nbHealth');
      w.hidden = false;
      w.innerHTML = ('Claude Code isn\'t installed or isn\'t on your PATH, so the chat won\'t work yet. Install it from <a href="https://claude.com/claude-code" target="_blank" rel="noopener">claude.com/claude-code</a>' + $t.h(', run') + ' <code>claude</code> once to log in, then reload this page. You can still set up your brain now.');
    });
  }
  d.querySelector('#nbGo').onclick = async () => {
    const err = d.querySelector('#nbErr');
    if (!parent) { err.textContent = $t('Open the folder to create it in first.'); return; }
    const r = await api('/api/brains/create', { name: name(), parent, template: d.querySelector('input[name=tpl]:checked').value });
    if (r.error) { err.textContent = r.error; return; }
    modal?.remove(); modal = null;
    toast(first ? $t('Your first brain is ready: {}', r.brain.name) : $t('Switched to {}', r.brain.name), $t('Created {}', r.brain.path));
  };
}
const welcome = () => newDialog({ first: true });

// ---------- connect an AI ----------
// Every chat runs on an AI agent on this PC: Claude Code or Codex. A PC with neither signed in gets this
// screen first (on a new install before the welcome screen, and on any later start): each agent can be
// installed with its maker's own installer and signed in from here. "Skip for now" lasts until TerminalOS
// is opened again.
let agents = null; // { claude, codex, others: [ACP agents] } from /api/accounts
let signinSkipped = sessionStorage.getItem('claudeos.signinSkipped') === '1';
const connected = () => !!agents && (['claude', 'codex'].some(k => agents[k]?.state === 'signed-in') || agents.others.some(a => ['ready', 'signed-in'].includes(a.state)));
const needsSignIn = () => !signinSkipped && !!agents?.claude && !!agents?.codex
  && !['claude', 'codex'].some(k => ['signed-in', 'checking'].includes(agents[k].state)) && !agents.others.some(a => ['ready', 'signed-in'].includes(a.state));

function setAccounts(accounts) {
  const by = Object.fromEntries((accounts || []).map(a => [a.key, a]));
  agents = { claude: by.claude || null, codex: by.codex || null, others: (accounts || []).filter(a => a.acp) };
  if (modal?.dataset.kind === 'signin') signinDialog();
  else if ((!modal || modal.dataset.kind === 'welcome') && needsSignIn()) signinDialog();
}
api('/api/accounts').then(r => setAccounts(r.accounts));
events.addEventListener('accounts', e => setAccounts(JSON.parse(e.data)));

const AGENT_INFO = {
  claude: { name: 'Claude', by: 'Claude Code, by Anthropic', plan: 'a Claude Pro, Max, Team or Enterprise plan' },
  codex: { name: 'Codex', by: 'Codex, by OpenAI', plan: 'a ChatGPT plan' },
};
function agentRow(key) {
  const a = agents?.[key] || { state: 'checking' };
  const info = AGENT_INFO[key], f = a.flow, inst = a.installer || {};
  let status, body = '';
  if (a.state === 'checking') status = ('<em>' + $t.h('checking…') + '</em>');
  else if (a.state === 'signed-in') status = `<em class="connected">✓ ${esc(a.user)}</em>`;
  else if (a.state === 'missing' && inst.running) {
    status = ('<em>' + $t.h('installing…') + '</em>');
    body = `<div class="note">Installing ${esc(info.by)}. This takes a minute or two.${inst.log ? `<pre class="si-log">${esc(inst.log)}</pre>` : ''}</div>`;
  } else if (a.state === 'missing') {
    status = `<button class="btn primary" data-k="${key}" data-a="install">${$t.h('Install')}</button>`;
    body = `<div class="note">${$t.h('Not on this PC yet. Install runs {}\'s official installer (no admin rights needed):', esc(info.name))}
      <code class="si-cmd">${esc(inst.command || '')}</code></div>${inst.error ? `<div class="note warn">${esc(inst.error)}</div>` : ''}`;
  } else if (f) {
    status = `<button class="btn" data-k="${key}" data-a="cancel">${$t.h('Cancel')}</button>`;
    body = f.url ? `<div class="note">${$t.h('Finish signing in in your browser. This moves on by itself once you\'re in.')}
        <div class="code-line"><a class="btn mini" href="${esc(f.url)}" target="_blank" rel="noopener">${$t.h('Open the sign-in page again')}</a></div></div>
      ${f.paste ? `<label for="siCode">${$t.h('If the page shows a code instead, paste it here')}</label>
      <div class="code-line"><input type="text" id="siCode" placeholder="${$t.a('Code from the sign-in page')}" autocomplete="off" spellcheck="false"><button class="btn primary" id="siSend" data-k="${key}">${$t.h('Continue')}</button></div>` : ''}`
      : `<div class="note">${$t.h('Opening the {} sign-in page in your browser…', esc(info.name))}</div>`;
  } else {
    status = `<button class="btn primary" data-k="${key}" data-a="login">${$t.h('Sign in')}</button>`;
    body = `<div class="note">${$t.h('Installed. Sign in with {}; the page opens in your browser and TerminalOS never sees your password.', esc(info.plan))}</div>`;
  }
  return `<div class="si-agent"><div class="si-head"><div><b>${esc(info.name)}</b><span>${esc(info.by)}</span></div><div>${status}</div></div>${body}</div>`;
}

function signinDialog() {
  // a redraw (an install or sign-in moving on) keeps a half-pasted code
  const old = modal?.dataset.kind === 'signin' && modal.querySelector('#siCode');
  const typed = old?.value || '', focused = old && document.activeElement === old;
  const ready = connected();
  const d = showModal(`
    <h2>${$t.h('Connect your AI')}</h2>
    <p class="sub">${$t.h('TerminalOS runs on the AI agents on this PC: Claude, Codex, Gemini, GitHub Copilot, Cursor and more. Install and sign in to one to start. The others are in Apps → Accounts.')}</p>
    ${agentRow('claude')}${agentRow('codex')}
    <div class="actions"><span class="msg-err" id="siErr"></span>${ready ? '' : ('<button class="btn" data-skip>' + $t.h('Skip for now') + '</button>')}
      <button class="btn ${ready ? 'primary' : ''}" id="siDone" ${ready ? '' : 'disabled'}>${$t.h('Continue')}</button></div>`, 'signin');
  const err = d.querySelector('#siErr');
  const act = async (key, what, extra) => {
    err.textContent = '';
    const r = await api('/api/accounts', { key, act: what, ...extra });
    if (r.error) err.textContent = r.error;
    return r;
  };
  d.querySelector('[data-skip]')?.addEventListener('click', () => { sessionStorage.setItem('claudeos.signinSkipped', '1'); closeModal(); });
  d.querySelector('#siDone').onclick = () => { modal.remove(); modal = null; if (!current && list.length === 0) welcome(); };
  for (const b of d.querySelectorAll('[data-a]')) b.onclick = () => { b.disabled = true; act(b.dataset.k, b.dataset.a).then(r => { if (r.error) b.disabled = false; }); };
  const code = d.querySelector('#siCode');
  if (code) {
    code.value = typed;
    if (focused) code.focus();
    const send = async () => {
      const b = d.querySelector('#siSend');
      const r = await act(b.dataset.k, 'code', { code: code.value });
      if (!r.error) { b.textContent = $t('Checking…'); b.disabled = true; }
    };
    d.querySelector('#siSend').onclick = send;
    code.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
  }
}

// Which other brains the current one is linked to. A link goes one way: this brain gets to use the other.
function linkDialog() {
  const others = list.filter(b => b.id !== current.id);
  const d = showModal(`
    <h2>${$t.h('Manage links for {}', esc(current.name))}</h2>
    <p class="sub">${$t.h('Check a brain to link it, or uncheck it to unlink, then save. Unlinking keeps both brains and all their files. Links go one way; any link back from the other brain stays.')}</p>
    <p class="sub">${$t.h('A linked brain stays its own folder. {} can:', esc(current.name))}</p>
    <ul class="sub">
      <li><b>${$t.h('read its memory')}</b>: Claude here can search it, but never changes it. Its dots float beside this cloud.</li>
      <li><b>${$t.h('hand its team work')}</b>: the task runs in that brain, with its memory and skills, and the answer comes back to this chat.</li>
      <li><b>${$t.h('copy its skills')}</b>: from the Team tab, to hire the same employee here.</li>
    </ul>
    ${others.map(b => `<label class="choice"><input type="checkbox" value="${esc(b.id)}" ${current.links.includes(b.id) ? 'checked' : ''}><div><b>${esc(b.name)}</b><span>${esc(b.path)}</span></div></label>`).join('')}
    <div class="actions"><span class="msg-err" id="lkErr"></span><button class="btn" data-cancel>${$t.h('Cancel')}</button><button class="btn primary" id="lkGo">${$t.h('Save links')}</button></div>`, 'link');
  d.querySelector('[data-cancel]').onclick = closeModal;
  d.querySelector('#lkGo').onclick = async () => {
    const links = [...d.querySelectorAll('input:checked')].map(i => i.value);
    const r = await api('/api/brains/links', { id: current.id, links });
    if (r.error) { d.querySelector('#lkErr').textContent = r.error; return; }
    closeModal();
    toast(links.length ? $t('{} is linked to {} brain{}', current.name, links.length, links.length > 1 ? 's' : '') : $t('{} has no links now', current.name),
      links.length ? $t('Claude can use them from your next message.') : '');
  };
}

async function addDialog({ back = false } = {}) {
  const d = showModal(`
    <h2>${$t.h('Add existing folder')}</h2>
    <p class="sub">${$t.h('Open the folder you want, then press "Use this folder". TerminalOS adds only what\'s missing (')}<code>brain/memory.jsonl</code>, <code>.mcp.json</code>, <code>CLAUDE.md</code>, <code>AGENTS.md</code>${$t.h(', hooks in')} <code>.claude/settings.json</code>${$t.h(') and never overwrites or deletes your files.')}</p>
    <div id="afWhere"></div>
    <div class="note" id="afNote"></div>
    <div class="actions"><span class="msg-err" id="afErr"></span><button class="btn" data-cancel>${back ? $t('Back') : $t('Cancel')}</button><button class="btn primary" id="afGo" disabled>${$t.h('Use this folder')}</button></div>`, 'add');
  let dir = '';
  const go = d.querySelector('#afGo');
  folderBrowser(d.querySelector('#afWhere'), await desktopPath(), (p, r) => {
    dir = p;
    go.disabled = !p;
    d.querySelector('#afNote').textContent = !p ? '' : r.isBrain ? $t('This folder already has a brain. Adding it keeps its memory as it is.') : $t('This folder will become a brain with an empty cloud.');
  });
  d.querySelector('[data-cancel]').onclick = closeModal;
  go.onclick = async () => {
    const r = await api('/api/brains/add', { folder: dir });
    if (r.error) { d.querySelector('#afErr').textContent = r.error; return; }
    modal?.remove(); modal = null;
    toast($t('Switched to {}', r.brain.name), r.created?.length ? `Added: ${r.created.join(', ')}` : $t('Nothing needed adding.'));
  };
}
