import { events } from '/events.js';
import { markdown, highlight, langOf } from '/markdown.js';
import { preview, previewUrl, loadLocalImages } from '/preview.js';
import { enableReview } from '/review.js';
import { openWhiteboard } from '/whiteboard.js';
import * as mx from '/messenger.js';
// TerminalOS chat panel: send requests to Claude in the active brain's folder, stream replies,
// and answer tool approvals with Allow/Deny.
const TOKEN = window.CLAUDEOS_TOKEN;
const log = document.getElementById('log');
const input = document.getElementById('input');
const sendBtn = document.getElementById('send');
const stopBtn = document.getElementById('stop');
const newBtn = document.getElementById('newChat');
const wrapBtn = document.getElementById('wrapChat');
const form = document.getElementById('composer');
const meter = document.getElementById('meter');
const nudge = document.getElementById('nudge');
const engineSel = document.getElementById('chatEngine');
const modelSel = document.getElementById('chatModel');
const effortSel = document.getElementById('chatEffort');
const advisorSel = document.getElementById('chatAdvisor');
const modeSel = document.getElementById('chatMode');

// Every message resends the whole conversation. Past BIG tokens, or once the cache has expired on a
// chat of STALE tokens or more, wrapping up and starting fresh is cheaper than carrying on.
const BIG = 120000, STALE = 50000;
const messages = new Map(); // id -> { msg, el }
let busy = false;
let context = null;        // { tokens, base, window, ttl, at } from the server
const dismissed = new Set(); // nudges closed for this chat ("big" / "stale" + when)

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const kTok = n => n >= 1000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k` : String(n);
const mins = ms => ms >= 3600e3 ? `${Math.round(ms / 3600e3)} h` : `${Math.max(1, Math.round(ms / 60e3))} min`;

function usageLine(u) {
  // an agent that reports only what its session has cost so far
  if (u.sessionCost && !u.sent) return `<div class="usage" title="${esc($t('What {} says this conversation has cost so far', agentLabel(u.engine)))}">${$t.h('Session cost so far: {}', '$' + u.cost.toFixed(u.cost < 0.1 ? 3 : 2))}</div>`;
  const pct = u.sent ? Math.round((u.cached / u.sent) * 100) : 0;
  const cost = u.cost != null ? ` · ≈$${u.cost.toFixed(u.cost < 0.1 ? 3 : 2)} at API prices` : '';
  const tip = `${agentLabel(u.engine)} read ${u.sent.toLocaleString()} tokens over ${u.calls} step${u.calls === 1 ? '' : 's'}, ${u.cached.toLocaleString()} of them from cache (cheap), and wrote ${u.output.toLocaleString()}.` +
    (u.warm < 0.5 ? ' The cache had expired, so the conversation was sent again at full price.' : '');
  return `<div class="usage" title="${esc(tip)}">${$t.h('{} read · {}% from cache · {} written{}', kTok(u.sent), pct, kTok(u.output), cost)}</div>`;
}

function showContext() {
  if (!context) { meter.hidden = true; nudge.hidden = true; return; }
  const left = context.ttl - (Date.now() - context.at), warm = left > 0;
  meter.hidden = false;
  meter.classList.toggle('big', context.tokens >= BIG);
  meter.innerHTML = `<span class="bar"><i style="width:${Math.min(100, (context.tokens / BIG) * 100)}%"></i></span>
    <span class="txt">${$t.h('Each message resends {} tokens · {}', kTok(context.tokens), warm ? $t('cache warm for {}', mins(left)) : $t('cache expired'))}</span>`;
  meter.title = ($t('This conversation is {} tokens. Claude reads all of it again with every message.', context.tokens.toLocaleString()) + ' ') +
    ($t('Within {} of the last reply most of it comes from cache, which costs far less; after that it is sent at full price.', mins(context.ttl)) + ' ') +
    $t('A fresh chat in this brain starts at about {}.', kTok(context.base));
  const kind = context.tokens >= BIG ? 'big' : !warm && context.tokens >= STALE ? 'stale' : null;
  const key = kind && `${kind}:${kind === 'stale' ? context.at : ''}`;
  if (!kind || busy || dismissed.has(key)) { nudge.hidden = true; return; }
  nudge.hidden = false;
  nudge.innerHTML = (kind === 'big'
    ? $t.h('This chat is big: every message resends about {} tokens. Wrapping up saves what matters to the brain and starts over at about {}.', `<b>${kTok(context.tokens)}</b>`, kTok(context.base))
    : $t.h('The cache has expired, so your next message resends all {} tokens at full price. Wrapping up first is cheaper.', `<b>${kTok(context.tokens)}</b>`)) +
    `<div class="acts"><button type="button" class="btn primary" data-act="wrap">${$t.h('Wrap up & start fresh')}</button><button type="button" class="btn" data-act="keep">${$t.h('Keep going')}</button></div>`;
  nudge.onclick = e => {
    const act = e.target.closest('button')?.dataset.act;
    if (act === 'wrap') wrap();
    if (act === 'keep') { dismissed.add(key); nudge.hidden = true; }
  };
}
setInterval(showContext, 30000); // the cache countdown

function atBottom() { return log.scrollHeight - log.scrollTop - log.clientHeight < 60; }
function scrollDown(force) { if (force || atBottom()) log.scrollTop = log.scrollHeight; }

// While a whole chat is drawn at once (opening it), messages go into a fragment that joins the page in
// one step, and the layout reads (atBottom), crew and scroll run once at the end instead of per message:
// reading the layout after each append made the browser lay out the chat once per message.
let bulk = null; // DocumentFragment while load() draws a chat
function render(msg) {
  let entry = messages.get(msg.id);
  if (!entry) {
    const el = document.createElement('div');
    el.className = `msg ${msg.role}${msg.wrap ? ' wrap' : ''}${msg.carry ? ' carry' : ''}${msg.from ? ' from-' + msg.from : ''}`;
    (bulk || log).appendChild(el);
    entry = { msg, el };
    messages.set(msg.id, entry);
  }
  entry.msg = msg;
  if (entry.editing) return; // the message is open for editing; it's redrawn when that ends
  const stick = bulk ? false : atBottom();
  if (msg.role === 'user') {
    entry.el.textContent = msg.text;
    if (msg.files?.length) entry.el.prepend(sentFiles(msg.files));
    // in a chat where two agents work at once, your message says which one it went to
    if (!msg.from) entry.el.insertAdjacentHTML('afterbegin', `<div class="says">${msg.to !== undefined ? $t.h('You say to {}:', `<b>${esc(agentLabel(msg.to || 'claude'))}</b>`) : $t.h('You say:')}</div>`);
    mx.smileys(entry.el);
    // your own messages can be edited or sent again (rewinding the chat to them)
    if (!msg.wrap && !msg.from) entry.el.insertAdjacentHTML('beforeend', `<div class="macts"><button type="button" data-mact="edit" title="${$t.a('Edit this message and send it again: the chat goes back to here')}">${$t.h('Edit')}</button><button type="button" data-mact="retry" title="${$t.a('Send this message again from here')}">${$t.h('Retry')}</button></div>`);
  } else {
    entry.el.innerHTML =
      `<div class="says">${$t.h('{} says:', `<b>${esc(employee?.name || $t('Manager'))}</b>`)}</div>` +
      (msg.engine ? ('<div class="engine" title="' + $t.a('Answered by {}', esc(agentLabel(msg.engine))) + '">' + esc(agentLabel(msg.engine)) + '</div>') : '') +
      (msg.carry ? ('<div class="head">' + $t.h('Fresh start · handover from your last chat (the details are saved in the brain\'s memory)') + '</div>') : '') +
      (msg.thinking ? `<details class="think" data-k="${esc(msg.id)}:think"><summary>${msg.streaming && !msg.text ? $t('Thinking…') : $t('Thought')}</summary><div>${markdown(msg.thinking)}</div></details>`
        : msg.thinkTokens ? `<div class="think"><span title="${$t.a('Claude thought before answering (Claude Code reports its size, not the words)')}">${msg.streaming && !msg.text ? $t('Thinking…') : $t('Thought')} · ~${msg.thinkTokens >= 1000 ? (msg.thinkTokens / 1000).toFixed(1) + 'k' : msg.thinkTokens} tokens</span></div>` : '') +
      (msg.tools?.length ? `<div class="tools">${msg.tools.map((t, n) => toolRow(t, `${msg.id}:${n}`)).join('')}</div>` : '') +
      `<div class="body">${markdown(msg.text)}</div>` +
      (msg.streaming && !msg.text ? '<span class="typing"></span>' : '') +
      (msg.error ? `<div class="err">${esc(msg.error)}</div>` : '') +
      (msg.streaming ? '' : signInFix(msg)) +
      (msg.note ? `<div class="note">${esc(msg.note)}</div>` : '') +
      (msg.usage && !msg.streaming ? usageLine(msg.usage) : '') +
      (!msg.streaming && msg.text ? `<div class="macts"><button type="button" data-mact="copy" title="${$t.a('Copy this reply (Markdown)')}">${$t.h('Copy')}</button>${!msg.carry && askedBefore(msg.id) ? `<button type="button" data-mact="again" title="${$t.a('Ask again: the chat goes back to your message before this reply and sends it again')}">${$t.h('Retry')}</button>` : ''}</div>` : '');
    mx.smileys(entry.el.querySelector('.body'));
    if (!msg.streaming) { loadLocalImages(entry.el); mx.received(msg.ts); }
    else if (busy) mx.setTyping(typingName());
    // details you opened stay open while the reply streams in
    for (const d of entry.el.querySelectorAll('details[data-k]')) if (openDetails.has(d.dataset.k)) d.open = true;
  }
  if (msg.todos) showTodos(msg.todos);
  if (bulk) return;
  showCrew();
  scrollDown(stick);
}
// who has worked in this chat: each employee (and other skill) once, the latest one marked while busy
const crewEl = document.getElementById('crewon');
function showCrew() {
  const seen = new Map();
  let last = null;
  for (const { msg } of messages.values()) for (const t of msg.tools || []) {
    if (!t?.skill) continue;
    const k = t.skill.who || t.skill.name;
    seen.delete(k);
    seen.set(k, t.skill);
    last = k;
  }
  if (!seen.size) { crewEl.hidden = true; return; }
  crewEl.hidden = false;
  crewEl.innerHTML = `<span title="${$t.a('Employees and skills that worked in this chat')}">${$t.h('Working here:')}</span>` + [...seen].map(([k, s]) =>
    `<span class="who${s.who ? '' : ' sk'}${busy && k === last ? ' now' : ''}" title="${s.who ? $t('{}, the {} employee', esc(s.who), esc(s.role)) : $t('The {} skill', esc(s.name))}">${esc(s.who || s.name)}</span>`).join('');
}
const openDetails = new Set();
log.addEventListener('toggle', e => {
  const k = e.target.dataset?.k;
  if (k) e.target.open ? openDetails.add(k) : openDetails.delete(k);
}, true);
// the message of yours a reply answers (null for team reports and handovers)
function askedBefore(replyId) {
  const list = [...messages.values()].map(x => x.msg);
  const i = list.findIndex(m => m.id === replyId);
  for (let j = i - 1; j >= 0; j--) if (list[j].role === 'user') return list[j].wrap || list[j].from ? null : list[j];
  return null;
}

// ---------- what Claude did: tool lines, and file edits as diffs ----------
// Line diff by longest common subsequence; big inputs just show old as removed and new as added.
function diffLines(a, b) {
  // a file's final newline isn't a line of its own
  const x = a ? a.replace(/\n$/, '').split('\n') : [], y = b ? b.replace(/\n$/, '').split('\n') : [];
  if (x.length * y.length > 250000) return [...x.map(t => ['d', t]), ...y.map(t => ['a', t])];
  const L = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) { out.push([' ', x[i]]); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) out.push(['d', x[i++]]);
    else out.push(['a', y[j++]]);
  }
  while (i < x.length) out.push(['d', x[i++]]);
  while (j < y.length) out.push(['a', y[j++]]);
  return out;
}
// unchanged runs longer than 6 lines fold to 3 either side
function diffHtml(rows, lang = '') {
  const code = t => highlight(t, lang);
  let html = '';
  for (let k = 0; k < rows.length; k++) {
    if (rows[k][0] === ' ') {
      let e = k;
      while (e < rows.length && rows[e][0] === ' ') e++;
      const run = e - k, head = k === 0 ? 0 : 3, tail = e === rows.length ? 0 : 3;
      if (run > head + tail + 1) {
        for (let q = k; q < k + head; q++) html += `<div class="l">${code(rows[q][1])}</div>`;
        html += `<div class="gap">${$t.h('… {} unchanged line{}', run - head - tail, run - head - tail === 1 ? '' : 's')}</div>`;
        for (let q = e - tail; q < e; q++) html += `<div class="l">${code(rows[q][1])}</div>`;
        k = e - 1;
        continue;
      }
    }
    html += `<div class="l${rows[k][0] === ' ' ? '' : ' ' + rows[k][0]}">${code(rows[k][1])}</div>`;
  }
  return html;
}
const AGENT_STATE = { running: '◐', done: '✓', failed: '✕', stopped: '■' };
// A reply that failed because a sign-in expired (Claude, Codex, GitHub's gh, or an app connected to
// Claude) gets a button that starts that sign-in again, so nobody has to find the CLI's login command.
// The error field always counts; reply text only when it's short (the whole reply is the error), except
// GitHub's own messages, which Claude quotes inside longer answers.
const SIGN_IN = [
  { key: 'claude', title: 'Claude', engine: 'claude', re: /Failed to authenticate|OAuth (?:session|token)\b.*(?:expired|revoked|refreshed)|authentication_error|Invalid API key|invalid x-api-key|Please run \/login|Not logged in\b.*\/login|claude auth login/i },
  { key: 'codex', title: 'Codex', engine: 'codex', re: /401 Unauthorized|unauthori[sz]ed|(?:access|refresh) token\b.*(?:expired|refreshed|invalid|used)|not (?:logged|signed) in|(?:log|sign) ?(?:in|out) (?:again|and sign in)|codex login/i },
  { key: 'github', title: 'GitHub', re: /Authentication failed for '?https:\/\/github\.com|gh auth login|gh auth status|GH_TOKEN|github\.com.*(?:Bad credentials|401)|token.*github.*(?:expired|invalid)|could not read Username for 'https:\/\/github\.com/i, anyLength: true },
  { key: 'apps', title: $t('the app'), re: /(?:MCP server|connector|integration)\b.*(?:needs?|requires?) (?:authentication|sign-?in|re-?auth)|needs-auth|(?:authentication|sign-?in) (?:required|expired)\b.*(?:MCP|connector)/i },
];
function signInFix(msg) {
  if (msg.role === 'user' || msg.carry) return '';
  const short = (msg.text || '').length < 600 ? msg.text || '' : '';
  // another agent's sign-in: Accounts starts it and signs in the way it offers
  if (isAcp(msg.engine) && /auth|sign ?in|log ?in|credential|api key|unauthori[sz]ed|401|forbidden/i.test((msg.error || '') + '\n' + short)) {
    const name = agentLabel(msg.engine);
    return `<div class="signin-fix"><button type="button" class="btn mini primary" data-signin="${esc(msg.engine)}" title="${$t.a('Starts the {} sign-in: your browser opens, and Apps → Accounts shows how it goes', esc(name))}">${esc($t('Sign in to {} again', name))}</button><span>${$t.h('then send your message again')}</span></div>`;
  }
  const engine = msg.engine === 'codex' ? 'codex' : 'claude';
  for (const s of SIGN_IN) {
    if (s.engine && s.engine !== engine) continue;
    const hay = (msg.error || '') + '\n' + (s.anyLength ? msg.text || '' : short);
    if (!s.re.test(hay)) continue;
    const label = s.key === 'apps' ? 'Open Apps to sign in again' : `Sign in to ${s.title} again`;
    return `<div class="signin-fix"><button type="button" class="btn mini primary" data-signin="${s.key}" title="${s.key === 'apps' ? $t('Apps → Connected to Claude: press Sign in on the app that stopped working') : $t('Starts the {} sign-in: your browser opens, and Apps → Accounts shows how it goes', s.title)}">${label}</button>${s.key === 'apps' ? '' : ('<span>' + $t.h('then send your message again') + '</span>')}</div>`;
  }
  return '';
}

function toolRow(t, key) {
  if (typeof t === 'string') return `<div title="${esc(t)}">${esc(t)}</div>`;
  // an employee (or another skill) taking over this part of the work, in this same chat
  if (t.skill) {
    const s = t.skill;
    return s.who
      ? `<div class="skill" title="${$t.a('{} works here, in this chat, using the {} skill', esc(s.who), esc(s.name))}">${esc(s.who)} <span>${$t.h('· {} is working on this', esc(s.role))}</span></div>`
      : `<div class="skill plain" title="${esc(t.text || '')}">${$t.h('Using the {} skill', esc(s.name))}</div>`;
  }
  // a subagent, with the steps it took folded under it
  if (t.agent) {
    const a = t.agent;
    const label = a.state === 'running' ? (a.background ? 'working in the background' : 'working') : a.state;
    return `<details class="agent ${esc(a.state)}" data-k="${esc(key)}"><summary title="${esc(a.text)}"><i class="ag">${AGENT_STATE[a.state] || '◐'}</i>Agent · ${esc(a.type)}: ${esc(a.text)}<span class="n">${$t.h('{} step{} · {}', a.count || 0, a.count === 1 ? '' : 's', esc(label))}</span></summary>
      <div class="ag-steps">${a.steps?.length ? a.steps.map(s => `<div title="${esc(s)}">${esc(s)}</div>`).join('') : ('<div>' + $t.h('No steps yet.') + '</div>')}${a.count > (a.steps?.length || 0) ? `<div class="more">${$t.h('… {} earlier steps not shown', a.count - a.steps.length)}</div>` : ''}</div></details>`;
  }
  const rows = t.write != null ? diffLines('', t.write) : t.edits.flatMap((e, n) => [...(n ? [['gap', '']] : []), ...diffLines(e.old, e.new)]);
  const add = rows.filter(r => r[0] === 'a').length, del = rows.filter(r => r[0] === 'd').length;
  const body = rows.reduce((parts, r) => { if (r[0] === 'gap') parts.push([]); else parts.at(-1).push(r); return parts; }, [[]])
    .map(part => diffHtml(part, langOf(t.file))).join('<div class="gap">⋯</div>');
  const name = t.file.split(/[\\/]/).pop();
  return `<details data-k="${esc(key)}"><summary title="${esc(t.text)}">${esc(t.text.replace(t.file, name))}<span class="n"><span class="a">+${add}</span> <span class="d">-${del}</span></span></summary>
    <div class="diff" data-file="${esc(t.file)}" title="${$t.a('Click a line to comment on it for Claude')}"><div class="hd"><span>${esc(t.file)}</span><a class="file" href="#" data-edit="${esc(t.file)}">${$t.h('Open')}</a></div>${body}</div></details>`;
}
// Copy and Preview on code blocks; file links open the preview panel, diff headers the editor
log.addEventListener('click', async e => {
  const signin = e.target.closest('[data-signin]');
  if (signin) {
    const key = signin.dataset.signin;
    document.dispatchEvent(new CustomEvent('claudeos:open-apps'));
    if (key === 'apps') return;
    signin.disabled = true;
    signin.textContent = $t('Opening the sign-in…');
    const r = await api('/api/integrations/account', { key, act: 'login' });
    if (r.error) { alert(r.error); signin.disabled = false; signin.textContent = $t('Try signing in again'); }
    else signin.textContent = $t('Finish in your browser (Apps → Accounts)');
    return;
  }
  const mact = e.target.closest('[data-mact]');
  if (mact) {
    const id = mact.closest('.msg') && [...messages.values()].find(x => x.el === mact.closest('.msg'))?.msg.id;
    if (!id) return;
    if (mact.dataset.mact === 'edit') return editMessage(id);
    if (mact.dataset.mact === 'copy') {
      await navigator.clipboard.writeText(messages.get(id)?.msg.text || '').catch(() => {});
      mact.textContent = $t('Copied'); setTimeout(() => { mact.textContent = $t('Copy'); }, 1200);
      return;
    }
    const asked = mact.dataset.mact === 'again' ? askedBefore(id) : messages.get(id)?.msg;
    if (asked) return retry(asked.id);
    return;
  }
  // a local dev server opens beside the chat (Ctrl+click: in your browser)
  const web = e.target.closest('a[href^="http"]');
  if (web && !e.ctrlKey && !e.metaKey && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(web.href)) {
    e.preventDefault();
    return previewUrl(web.href.replace('0.0.0.0', 'localhost'));
  }
  const pv = e.target.closest('.code .pv');
  if (pv) return preview({ content: pv.parentElement.querySelector('code').textContent, type: pv.dataset.pv });
  const copy = e.target.closest('.code .copy');
  if (copy) {
    await navigator.clipboard.writeText(copy.parentElement.querySelector('code').textContent).catch(() => {});
    copy.textContent = $t('Copied'); copy.classList.add('done');
    setTimeout(() => { copy.textContent = $t('Copy'); copy.classList.remove('done'); }, 1200);
    return;
  }
  const file = e.target.closest('a[data-file]');
  if (file) { e.preventDefault(); return preview({ path: file.dataset.file }); }
  const edit = e.target.closest('a[data-edit]');
  if (edit) {
    e.preventDefault();
    const r = await api('/api/open-file', { path: edit.dataset.edit });
    if (r.error) alert(r.error);
  }
});

// ---------- rewind: edit or retry one of your messages ----------
// Did Claude change files after this message? Then going back can put them back too.
function editsAfter(id) {
  const list = [...messages.values()].map(x => x.msg);
  const i = list.findIndex(m => m.id === id);
  return list.slice(i + 1).some(m => m.tools?.some(t => t && typeof t === 'object' && t.file));
}
async function rewind(id, text, restoreFiles) {
  const r = await api('/api/chat/rewind', { id, ...(text != null ? { text } : {}), restoreFiles });
  if (r.error) { alert(r.error); return false; }
  return true;
}
// a small bar asking whether to put files back as well
function askFiles(el, verb) {
  return new Promise(resolve => {
    const bar = document.createElement('div');
    bar.className = 'rw-ask';
    bar.innerHTML = `<span>${$t.h('Claude changed files after this message.')}</span><button type="button" class="btn mini" data-r="keep">${$t.h('{}, keep files', verb)}</button><button type="button" class="btn mini primary" data-r="undo">${$t.h('{} and undo file changes', verb)}</button><button type="button" class="btn mini" data-r="cancel">${$t.h('Cancel')}</button>`;
    el.after(bar);
    bar.addEventListener('click', e => { const r = e.target.closest('[data-r]')?.dataset.r; if (!r) return; bar.remove(); resolve(r); });
  });
}
async function retry(id) {
  if (busy) return alert($t('Claude is still answering. Wait for it, or press Stop.'));
  const el = messages.get(id)?.el;
  let restore = false;
  if (editsAfter(id)) {
    const r = await askFiles(el, 'Retry');
    if (r === 'cancel') return;
    restore = r === 'undo';
  } else if (!confirm($t('Send this message again? The replies after it are replaced.'))) return;
  rewind(id, null, restore);
}
function editMessage(id) {
  if (busy) return alert($t('Claude is still answering. Wait for it, or press Stop.'));
  const entry = messages.get(id);
  if (!entry || entry.editing) return;
  entry.editing = true;
  const edits = editsAfter(id);
  entry.el.classList.add('editing');
  entry.el.innerHTML = `<textarea class="rw-text"></textarea>
    ${edits ? ('<label class="rw-files"><input type="checkbox"> ' + $t.h('Also undo the file changes Claude made after this message') + '</label>') : ''}
    <div class="rw-acts"><span>${$t.h('The chat goes back to here; the replies after it are replaced.')}</span><button type="button" class="btn mini" data-rw="cancel">${$t.h('Cancel')}</button><button type="button" class="btn mini primary" data-rw="send">${$t.h('Send')}</button></div>`;
  const ta = entry.el.querySelector('textarea');
  ta.value = entry.msg.text;
  ta.style.height = Math.min(ta.scrollHeight + 4, 260) + 'px';
  ta.focus();
  const on = e => {
    const a = e.target.closest('[data-rw]')?.dataset.rw;
    if (a === 'cancel') done(); else if (a === 'send') go();
  };
  const done = () => { entry.el.removeEventListener('click', on); entry.editing = false; entry.el.classList.remove('editing'); render(entry.msg); };
  let sending = false;
  const go = async () => {
    const text = ta.value.trim();
    if (sending || (!text && !entry.msg.files?.length)) return;
    sending = true;
    const ok = await rewind(id, text, !!entry.el.querySelector('.rw-files input')?.checked);
    sending = false;
    if (ok) done();
  };
  entry.el.addEventListener('click', on);
  ta.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); }
    if (e.key === 'Escape') done();
  });
}

function renderApproval(card) {
  if (document.getElementById('ap-' + card.id)) return;
  if (card.question) return renderQuestion(card);
  const el = document.createElement('div');
  el.className = 'approve';
  el.id = 'ap-' + card.id;
  // a chat you left can still ask; its card shows here, saying which chat it's from
  const elsewhere = card.chat && card.chat !== currentId ? `<span class="in">${$t.h('From the chat “{}”', esc(chatList.find(c => c.id === card.chat)?.title || 'another chat'))}</span>` : '';
  el.innerHTML = `${elsewhere}<b>${$t.h('{} wants to: {}', esc(card.who || card.agent || (card.engine === 'codex' ? 'Codex' : 'Claude')), esc(card.summary))}</b>
    <div class="what">${esc(JSON.stringify(card.input))}</div>
    ${card.engine === 'codex' ? (card.choices || []).map(choice => `<button class="btn ${choice === 'accept' ? 'primary' : ''}" data-decision="${esc(choice)}">${esc({ accept: 'Allow once', acceptForSession: 'Allow for session', decline: 'Deny', cancel: 'Cancel turn' }[choice] || choice)}</button>`).join(' ') : ('<button class="btn primary" data-allow="1">' + $t.h('Allow') + '</button> <button class="btn" data-allow="0">' + $t.h('Deny') + '</button>')}`;
  el.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    for (const x of el.querySelectorAll('button')) x.disabled = true;
    api('/api/approval/answer', { id: card.id, allow: b.dataset.allow === '1', ...(b.dataset.decision ? { decision: b.dataset.decision } : {}) })
      .then(result => { if (result.error) { alert(result.error); for (const x of el.querySelectorAll('button')) x.disabled = false; } })
      .catch(() => { for (const x of el.querySelectorAll('button')) x.disabled = false; });
  });
  log.appendChild(el);
  scrollDown(true);
  // an employee working a brief, or a chat you left, may ask while you're on another tab
  const tab = document.querySelector('aside header [data-tab="chat"]');
  if ((card.who || elsewhere) && tab.getAttribute('aria-selected') !== 'true') tab.classList.add('ping');
}
document.querySelector('aside header [data-tab="chat"]').addEventListener('click', e => e.currentTarget.classList.remove('ping'));

// Claude asks you something (mcp__claudeos__ask_user): pick an option per question, or type your own
function renderQuestion(card) {
  const el = document.createElement('div');
  el.className = 'approve ask';
  el.id = 'ap-' + card.id;
  const elsewhere = card.chat && card.chat !== currentId ? `<span class="in">${$t.h('From the chat “{}”', esc(chatList.find(c => c.id === card.chat)?.title || 'another chat'))}</span>` : '';
  el.innerHTML = `${elsewhere}<b>${$t.h('{} asks:', esc(card.who || 'Claude'))}</b>` + card.questions.map((q, i) => `
    <fieldset class="ask-q" data-q="${i}"><legend>${q.header ? `<span class="ask-h">${esc(q.header)}</span> ` : ''}${esc(q.question)}</legend>
      ${q.options.map(o => `<label class="ask-o"><input type="${q.multiSelect ? 'checkbox' : 'radio'}" name="q${card.id}-${i}" value="${esc(o.label)}"><span><b>${esc(o.label)}</b>${o.description ? `<small>${esc(o.description)}</small>` : ''}</span></label>`).join('')}
      <label class="ask-o"><input type="${q.multiSelect ? 'checkbox' : 'radio'}" name="q${card.id}-${i}" value="" data-other><span><b>${$t.h('Other')}</b><input type="text" class="ask-other" placeholder="${$t.a('Your own answer')}"></span></label>
    </fieldset>`).join('') + ('<div class="ask-acts"><button class="btn primary" data-ask="send">' + $t.h('Send answers') + '</button> <button class="btn" data-ask="skip">' + $t.h('Skip') + '</button></div>');
  // typing an answer of your own picks Other
  el.addEventListener('input', e => {
    if (!e.target.matches('.ask-other')) return;
    const other = e.target.closest('.ask-o').querySelector('[data-other]');
    if (e.target.value.trim()) other.checked = true;
  });
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-ask]');
    if (!b) return;
    const send = b.dataset.ask === 'send', answers = {};
    if (send) {
      for (const [i, q] of card.questions.entries()) {
        const fs = el.querySelector(`[data-q="${i}"]`);
        const picked = [...fs.querySelectorAll('input:checked')].map(x => x.dataset.other !== undefined ? fs.querySelector('.ask-other').value.trim() : x.value).filter(Boolean);
        if (!picked.length) { fs.classList.add('need'); fs.querySelector('input').focus(); return; }
        fs.classList.remove('need');
        answers[q.question] = picked.join(', ');
      }
    }
    for (const x of el.querySelectorAll('button')) x.disabled = true;
    const again = () => { for (const x of el.querySelectorAll('button')) x.disabled = false; };
    api('/api/approval/answer', { id: card.id, allow: send, ...(send ? { answers } : {}) })
      .then(result => { if (result.error) { alert(result.error); again(); } })
      .catch(again);
  });
  log.appendChild(el);
  scrollDown(true);
  el.querySelector('input')?.focus({ preventScroll: true });
  const tab = document.querySelector('aside header [data-tab="chat"]');
  if (tab.getAttribute('aria-selected') !== 'true') tab.classList.add('ping');
}

function approvalDone(id, allowed, answers) {
  const el = document.getElementById('ap-' + id);
  if (!el) return;
  if (el.classList.contains('ask')) {
    el.classList.add('done');
    el.querySelector('.ask-acts')?.remove();
    for (const x of el.querySelectorAll('input')) x.disabled = true;
    el.insertAdjacentHTML('beforeend', `<span class="note">${answers ? ($t('Answered:') + ' ') + esc(Object.values(answers).join(' · ')) : $t('Skipped')}</span>`);
    return;
  }
  el.classList.add('done');
  for (const x of el.querySelectorAll('button')) x.remove();
  el.insertAdjacentHTML('beforeend', `<span class="note">${allowed ? $t('Allowed') : $t('Denied')}</span>`);
}

// who the 'is typing…' line names: an employee the Manager handed this reply to while they work, else whoever this chat is with
function typingName() {
  const live = [...messages.values()].reverse().find(x => x.msg.role === 'assistant' && x.msg.streaming)?.msg;
  const t = [...(live?.tools || [])].reverse().find(x => x?.skill?.who);
  return t && (!t.state || t.state === 'running') ? t.skill.who : employee?.name || $t('Manager');
}
// working: the agents answering in this chat right now (two at once when another one has a lane in it)
let working = [];
function showSend() {
  // while the agent you're writing to answers, Send queues the message (it goes next; Send now interrupts for it);
  // another agent that's free takes it at once, beside the one working
  const waits = busy && (!working.length || working.includes(opts.engine || 'claude'));
  sendBtn.textContent = waits ? $t('Send next') : $t('Send');
  sendBtn.title = waits ? $t('Claude is still answering: this message goes right after. Press Send now on it to interrupt instead.')
    : busy ? $t('Another agent works in this chat: this one starts now, beside it, and sees what it did') : $t('Enter to send · Shift+Enter for a new line');
}
function setBusy(b, now) {
  busy = b;
  working = b ? now || working : [];
  mx.setTyping(b ? typingName() : null);
  showSend();
  stopBtn.hidden = !b;
  wrapBtn.disabled = b; // New chat stays: the busy one keeps working in the list
  showContext();
  if (todos) showTodos(todos);
  showCrew();
}

// the chat box shows the Manager's chat, or an employee's when their desk is open (s.employee)
const MANAGER_HINT = input.placeholder;
let employee = null;
function showEmpty() {
  if (log.children.length) return;
  if (employee) { log.innerHTML = `<div class="empty">${$t.h('Talk to {} directly. They work as the {} employee and file what they make in their file cabinet.', esc(employee.name), esc(employee.skill))}</div>`; return; }
  log.innerHTML = `<div class="empty">${$t.h('Ask anything. Claude works in this brain\'s folder with its shared brain and team, and you can watch the employees it hands work to. Anything not already allowed asks you first, right here.')}</div>`;
}

// a chat window of its own (⧉ New window, ?chat=<id>): every request is about that chat, whatever the
// main window has open
let soloChat = (location.search.match(/[?&]chat=([0-9a-f]{12})(?:&|$)/) || [])[1] || null;
const chatHeaders = () => soloChat ? { 'x-terminalos-chat': soloChat } : {};
function showSolo(id) {
  soloChat = id;
  history.replaceState(null, '', `${location.pathname}?chat=${id}`);
  load();
}
async function api(path, body) {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'x-claudeos-token': TOKEN, ...chatHeaders() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return res.json().catch(() => ({ error: `HTTP ${res.status}` }));
}

let settling = 0;
function settleBottom() {
  const run = ++settling;
  let last = -1, still = 0, frames = 0, top = -1;
  const step = () => {
    if (run !== settling || frames++ > 60) return; // a newer chat took over, or it's taking too long
    if (top >= 0 && log.scrollTop < top - 2) return; // the user scrolled up: leave them there
    log.scrollTop = log.scrollHeight;
    top = log.scrollTop;
    still = log.scrollHeight === last ? still + 1 : 0;
    last = log.scrollHeight;
    if (still < 2) requestAnimationFrame(step);
  };
  step();
}
let shownId; // the chat on screen, so a reload of the same chat doesn't fade
async function load() {
  const [s, l] = await Promise.all([api('/api/chat'), api('/api/chats')]);
  if (!l.error) showList(l);
  currentId = s.id || null;
  employee = s.employee || null;
  document.dispatchEvent(new CustomEvent('terminalos:chat', { detail: { id: currentId, employee: !!employee } }));
  document.getElementById('chat').classList.toggle('employee', !!employee);
  input.placeholder = employee ? $t('Message {} directly…', employee.name) : MANAGER_HINT;
  mx.setContact(employee ? { name: employee.name, note: employee.skill, dp: mx.dp(employee.name, employee.name) } : { name: $t('Manager'), note: $t('Briefs the team and splits the work'), dp: mx.MANAGER_DP });
  mx.resetStatus();
  titleEl.textContent = employee ? `${employee.name} · ${employee.skill}` : s.title || $t('New chat');
  if (soloChat) {
    document.title = `${titleEl.textContent} · TerminalOS`;
    // in a chat window inside TerminalOS: its title bar shows this chat's name
    if (parent !== window) parent.postMessage({ type: 'terminalos-chat-window', id: soloChat, title: titleEl.textContent }, location.origin);
  }
  log.innerHTML = '';
  messages.clear();
  dismissed.clear();
  commands = s.commands || commands;
  todos = null;
  todosEl.hidden = true;
  if (s.todos) showTodos(s.todos);
  bulk = document.createDocumentFragment();
  try { for (const m of s.messages || []) render(m); }
  finally { log.appendChild(bulk); bulk = null; }
  showCrew();
  // the chat fades in instead of popping (skipped when the system asks for less motion)
  if (s.id !== shownId && !matchMedia('(prefers-reduced-motion: reduce)').matches) log.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
  shownId = s.id;
  for (const c of s.approvals || []) renderApproval(c);
  context = s.context || null;
  folder = s.folder || null;
  project = s.project || null;
  started = (s.messages || []).some(m => m.role === 'user');
  showFolder();
  tools = s.tools || {};
  showTools();
  showOptions(s.options);
  showMode(s.mode);
  setBusy(!!s.busy, s.working);
  showWaiting(s.queued, s.held);
  showEmpty();
  scrollDown(true);
  // messages off screen are sized by estimate until they're drawn, so the bottom moves as the ones
  // scrolled into view get their real height: follow it for a few frames until it stops moving
  settleBottom();
  warmedAt = 0;
  if (document.activeElement === input) warm();
}

// streamed text arrives in many small pieces; the reply is redrawn once per frame, not once per piece
const soon = new Map();
function renderSoon(msg) {
  if (!soon.size) requestAnimationFrame(() => { const list = [...soon.values()]; soon.clear(); for (const m of list) if (messages.get(m.id)?.msg === m) render(m); });
  soon.set(msg.id, msg);
}
function onEvent(ev) {
  // events carry their chat; only the open one's reach the log (the list shows the others working)
  if (ev.chat && ev.chat !== currentId) return;
  if (ev.kind === 'message') {
    log.querySelector('.empty')?.remove();
    render(ev.message);
    if (ev.message.role === 'user' && !started) { started = true; showFolder(); }
  }
  else if (ev.kind === 'folder') { folder = ev.folder; showFolder(); }
  else if (ev.kind === 'project') { project = ev.project; showFolder(); }
  else if (ev.kind === 'tools') { tools = ev.tools || {}; showTools(); }
  else if (ev.kind === 'think') { const e = messages.get(ev.id); if (e) { e.msg.thinking = (e.msg.thinking || '') + ev.text; renderSoon(e.msg); } }
  else if (ev.kind === 'delta') { const e = messages.get(ev.id); if (e) { e.msg.text += ev.text; renderSoon(e.msg); } }
  else if (ev.kind === 'update') { const e = messages.get(ev.id); if (e) render({ ...e.msg, ...ev.fields }); }
  else if (ev.kind === 'busy') setBusy(ev.busy, ev.working);
  else if (ev.kind === 'approval') { const fresh = !document.getElementById('ap-' + ev.card.id); renderApproval(ev.card); if (fresh) mx.attention(ev.card.who || employee?.name || $t('Manager')); }
  else if (ev.kind === 'approval-done') approvalDone(ev.id, ev.allowed, ev.answers);
  else if (ev.kind === 'open') { if (!soloChat) { listEl.hidden = true; load(); } }
  else if (ev.kind === 'list') showList(ev);
  else if (ev.kind === 'context') { context = ev.context; showContext(); }
  else if (ev.kind === 'options') showOptions(ev.options);
  else if (ev.kind === 'mode') showMode(ev.mode);
  else if (ev.kind === 'reset') load();
  else if (ev.kind === 'commands') commands = ev.commands || [];
  else if (ev.kind === 'queued') showWaiting(ev.queued, ev.held);
  else if (ev.kind === 'error' && ev.error) alert(ev.error);
}

// Messages sent while Claude was answering: each goes out in turn, or Send now interrupts for it
const waitingEl = document.getElementById('waiting');
function showWaiting(list = [], held = false) {
  list = list || [];
  waitingEl.hidden = !list.length;
  if (!list.length) { waitingEl.innerHTML = ''; return; }
  const head = held ? `Stopped · ${list.length} waiting: press Send now to go on` : `Up next · ${list.length} waiting`;
  waitingEl.innerHTML = `<div class="wh">${head}</div>` + list.map(q => `<div class="wi" data-q="${esc(q.id)}"><span>${esc(q.text)}${q.files?.length ? ` <em>+ ${esc(q.files.join(', '))}</em>` : ''}</span>`
    + `<button type="button" class="btn mini primary" data-wq="now" title="${$t.a('Interrupt the answer in progress and send this now')}">${$t.h('Send now')}</button>`
    + `<button type="button" class="btn mini" data-wq="edit" title="${$t.a('Take it back into the message box')}">${$t.h('Edit')}</button>`
    + `<button type="button" class="btn mini" data-wq="drop" title="${$t.a('Remove it')}">✕</button></div>`).join('');
}
waitingEl.addEventListener('click', async e => {
  const b = e.target.closest('[data-wq]'), row = e.target.closest('[data-q]');
  if (!b || !row) return;
  const id = row.dataset.q, act = b.dataset.wq;
  if (act === 'now') { const r = await api('/api/chat/push', { id }); if (r.error) alert(r.error); return; }
  if (act === 'edit') {
    const text = row.querySelector('span').firstChild?.textContent || '';
    input.value = input.value ? `${text}\n${input.value}` : text;
    autosize(); input.focus();
  }
  await api('/api/chat/unqueue', { id });
});

// ---------- the brain's chats ----------
const listEl = document.getElementById('chatList');
const rowsEl = document.getElementById('chatRows');
const searchEl = document.getElementById('chatSearch');
const titleEl = document.getElementById('chatTitle');
const dotEl = document.getElementById('chatsDot');
let currentId = null;
let chatList = []; // every chat, newest first (the search results come from the server)
let query = '', searchTimer = 0;

function ago(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return new Date(ts).toLocaleDateString();
}
function showList(l) {
  if (!query) chatList = l.chats || [];
  const mine = chatList.find(c => c.id === currentId);
  if (mine) titleEl.textContent = mine.title;
  dotEl.classList.toggle('on', chatList.some(c => c.busy && c.id !== currentId));
  if (!listEl.hidden && !query) drawRows(chatList);
}
function drawRows(rows) {
  const mark = s => query ? esc(s).replace(new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), 'gi'), m => `<mark>${m}</mark>`) : esc(s);
  rowsEl.innerHTML = rows.length ? rows.map(c => `<div class="crow ${c.id === currentId ? 'on' : ''}" data-id="${c.id}">
      <div class="ct"><b>${mark(c.title)}</b><span>${c.project ? `<span class="sub">🎮 ${esc(c.project)} · </span>` : ''}${c.parent ? ('<span class="sub">' + $t.h('↳ side session ·') + ' </span>') : ''}${c.schedule ? ('<span class="sched">' + $t.h('⏰ scheduled ·') + ' </span>') : ''}${c.busy ? ('<span class="busy">' + $t.h('● working ·') + ' </span>') : ''}${ago(c.updated)} · ${c.count} messages</span>${c.snippet ? `<em>${mark(c.snippet)}</em>` : ''}</div>
      <div class="acts"><button type="button" class="btn mini" data-act="rename" title="${$t.a('Rename')}">✎</button><button type="button" class="btn mini" data-act="delete" title="${$t.a('Delete')}">×</button></div>
    </div>`).join('')
    : `<div class="empty">${query ? $t('No chat mentions that.') : $t('No saved chats yet. Your chats show up here once you send a message.')}</div>`;
}
async function search() {
  query = searchEl.value.trim();
  const l = await api('/api/chats' + (query ? `?q=${encodeURIComponent(query)}` : ''));
  if (l.error) return;
  if (!query) chatList = l.chats;
  drawRows(l.chats);
}
document.getElementById('chatsBtn').addEventListener('click', () => {
  listEl.hidden = !listEl.hidden;
  if (!listEl.hidden) { searchEl.value = ''; query = ''; search(); searchEl.focus(); }
});
searchEl.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(search, 200); });
searchEl.addEventListener('keydown', e => { if (e.key === 'Escape') listEl.hidden = true; });
async function rename(id, now) {
  const title = prompt($t('Name this chat'), now);
  if (title === null || !title.trim() || title === now) return;
  const r = await api('/api/chats/rename', { id, title });
  if (r.error) alert(r.error); else if (!listEl.hidden) search();
}
rowsEl.addEventListener('click', async e => {
  const row = e.target.closest('.crow');
  if (!row) return;
  const c = chatList.find(x => x.id === row.dataset.id) || { id: row.dataset.id, title: row.querySelector('b').textContent };
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'rename') return rename(c.id, c.title);
  if (act === 'delete') {
    if (!confirm($t('Delete “{}”? It goes to the brain\'s chat trash (~/.claudeos/chats). What Claude saved to the shared brain stays.', c.title))) return;
    const r = await api('/api/chats/delete', { id: c.id });
    if (r.error) alert(r.error); else search();
    return;
  }
  if (c.id === currentId) { listEl.hidden = true; return; }
  if (soloChat) { listEl.hidden = true; return showSolo(c.id); }
  const r = await api('/api/chats/open', { id: c.id });
  if (r.error) alert(r.error);
});
titleEl.addEventListener('dblclick', () => { if (chatList.some(c => c.id === currentId)) rename(currentId, titleEl.textContent); });

// The Manager's engine, model and effort, kept per brain; empty = the engine's own default.
// Claude's picks and Codex's are kept apart (model/effort and codexModel/codexEffort), and the model and
// effort lists show the ones of the engine picked.
const CLAUDE_MODELS = [['fable', 'Fable'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']];
const CLAUDE_EFFORTS = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['xhigh', 'Extra high'], ['max', 'Max']];
const EFFORT_NAMES = Object.fromEntries([...CLAUDE_EFFORTS, ['ultra', 'Ultra']]);
let opts = {};
// The other agents a chat can run on (Gemini, Copilot, Cursor… and ones you added), from /api/agents
let acpAgents = [];
const probed = new Set(); // agents asked for their model list this session
const isAcp = e => !!e && e !== 'codex' && e !== 'claude';
const agentLabel = e => e === 'codex' ? 'Codex' : !e || e === 'claude' ? 'Claude' : acpAgents.find(a => a.id === e)?.name || e;
function fillEngines() {
  const keep = opts.engine || '';
  engineSel.innerHTML = '<option value="">Claude</option><option value="codex">Codex</option>'
    + acpAgents.map(a => `<option value="${esc(a.id)}">${esc(a.name)}${a.installed ? '' : ' ' + esc($t('(install)'))}</option>`).join('')
    + `<option value="__add">${esc($t('+ More agents…'))}</option>`;
  if (keep && ![...engineSel.options].some(o => o.value === keep)) engineSel.insertAdjacentHTML('beforeend', `<option value="${esc(keep)}">${esc(keep)}</option>`);
  engineSel.value = keep;
}
async function loadAgents() {
  const r = await api('/api/agents').catch(() => null);
  if (r?.agents) { acpAgents = r.agents; fillEngines(); }
}
loadAgents();
events.addEventListener('accounts', () => loadAgents());
const openAccounts = () => document.dispatchEvent(new CustomEvent('claudeos:open-apps', { detail: { view: 'accounts' } }));
let codex = null; // { models, installed, signedIn, text } once asked
async function codexInfo(fresh = false) {
  if (!codex || fresh) codex = await api('/api/codex');
  return codex;
}
function fill(sel, first, list, value) {
  sel.innerHTML = `<option value="">${esc($t(first))}</option>` + list.map(([v, t]) => `<option value="${esc(v)}">${esc($t(t))}</option>`).join('');
  if (value && ![...sel.options].some(o => o.value === value)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(value)}">${esc(value)}</option>`);
  sel.value = value || '';
  sel.classList.toggle('set', !!value);
}
function showOptions(o = {}) {
  opts = o || {};
  if (typeof showSend === 'function') showSend();
  const cx = opts.engine === 'codex', other = isAcp(opts.engine);
  if (other && !acpAgents.some(a => a.id === opts.engine)) fillEngines();
  engineSel.value = opts.engine || '';
  engineSel.classList.toggle('set', cx || other);
  advisorSel.hidden = cx || other; // only Claude has an advisor
  modelSel.hidden = effortSel.hidden = false;
  const fb = document.getElementById('fastBtn');
  if (fb) { fb.hidden = cx || other; fb.classList.toggle('on', !!opts.fast); fb.title = opts.fast ? $t('Fast mode is on: faster replies on models that offer it, at a higher price. Click to turn it off.') : $t('Fast mode: faster replies on models that offer it (such as Opus 5.5), at a higher price.'); }
  if (other) {
    // the agent's own models and thought levels, as it listed them when it last started
    const a = acpAgents.find(x => x.id === opts.engine) || {}, pick = opts.agentPicks?.[opts.engine] || {};
    fill(modelSel, 'Default model', (a.models || []).map(x => [x.id, x.name]), pick.model);
    fill(effortSel, 'Default effort', (a.efforts || []).map(x => [x.id, x.name]), pick.effort);
    effortSel.hidden = !(a.efforts || []).length && !pick.effort;
    modelSel.title = (a.models || []).length ? $t('Model for {}', a.name || '') : $t('{} lists its models once it has started and signed in; send it a message first.', a.name || '');
    if (a.installed && !(a.models || []).length && !probed.has(opts.engine)) { probed.add(opts.engine); api('/api/agents', { act: 'probe', id: opts.engine }).then(r => { if (r.ok) loadAgents().then(() => showOptions(opts)); }); }
  } else if (!cx) {
    fill(modelSel, 'Default model', CLAUDE_MODELS, opts.model);
    fill(effortSel, 'Default effort', CLAUDE_EFFORTS, opts.effort);
    advisorSel.value = opts.advisor || '';
    advisorSel.classList.toggle('set', !!opts.advisor);
  } else {
    const models = codex?.models || [];
    const m = models.find(x => x.id === opts.codexModel);
    fill(modelSel, 'Default model', models.map(x => [x.id, x.name]), opts.codexModel);
    fill(effortSel, 'Default effort', (m?.efforts?.length ? m.efforts : ['low', 'medium', 'high', 'xhigh', 'max', 'ultra']).map(e => [e, EFFORT_NAMES[e] || e]), opts.codexEffort);
    if (!codex) codexInfo().then(() => { if (opts.engine === 'codex') showOptions(opts); });
  }
  modeSel.title = cx
    ? $t('Codex permissions: Ask first reviews untrusted commands; Accept edits and Auto ask when Codex requests approval; Plan only is read-only; Don\'t ask requests full access. Managed policy may still restrict actions.')
    : modeSel.dataset.claudeTitle || modeSel.title;
  if (typeof showLimits === 'function') try { showLimits(); } catch { /* meters not set up yet */ }
}
modeSel.dataset.claudeTitle = modeSel.title;
async function saveOptions(change) {
  const r = await api('/api/chat/options', { ...opts, ...change });
  if (r.error) alert(r.error);
  showOptions(r.options || opts);
}
engineSel.addEventListener('change', async () => {
  if (engineSel.value === '__add') { showOptions(opts); return openAccounts(); }
  const agent = acpAgents.find(a => a.id === engineSel.value);
  if (agent && !agent.installed) {
    if (agent.installer && confirm($t('{} isn\'t installed on this PC yet. Install it now? This runs its official installer and takes a minute or two; Apps → Accounts shows how it goes.', agent.name))) {
      const r = await api('/api/accounts', { key: agent.id, act: 'install' });
      if (r.error) alert(r.error); else openAccounts();
    } else if (!agent.installer) openAccounts();
    return showOptions(opts);
  }
  if (engineSel.value === 'codex') {
    const c = await codexInfo(true);
    if (!c.installed) {
      if (confirm($t('Codex isn\'t installed on this PC yet. Install it now? This runs OpenAI\'s official installer and takes a minute or two; Apps → Accounts shows how it goes, and you sign in there next.'))) {
        const r = await api('/api/accounts', { key: 'codex', act: 'install' });
        if (r.error) alert(r.error); else document.dispatchEvent(new CustomEvent('claudeos:open-apps'));
      }
      return showOptions(opts);
    }
    if (!c.signedIn) {
      if (!confirm($t('Codex isn\'t signed in yet. Sign in with your ChatGPT account now? A sign-in page opens in your browser.'))) return showOptions(opts);
      const r = await api('/api/codex/login', {});
      if (r.error) { alert(r.error); return showOptions(opts); }
      alert($t('Finish signing in on the page that opened, then press OK.'));
      if (!(await codexInfo(true)).signedIn) { alert($t('Codex still isn\'t signed in. Try again once the sign-in page says you\'re done.')); return showOptions(opts); }
    }
  }
  saveOptions({ engine: engineSel.value });
});
// another agent's picks are kept per agent: { agentPicks: { gemini: { model, effort } } }
const pickFor = (key, value) => ({ agentPicks: { ...opts.agentPicks, [opts.engine]: { ...opts.agentPicks?.[opts.engine], [key]: value } } });
modelSel.addEventListener('change', () => saveOptions(isAcp(opts.engine) ? pickFor('model', modelSel.value) : opts.engine === 'codex' ? { codexModel: modelSel.value } : { model: modelSel.value }));
effortSel.addEventListener('change', () => saveOptions(isAcp(opts.engine) ? pickFor('effort', effortSel.value) : opts.engine === 'codex' ? { codexEffort: effortSel.value } : { effort: effortSel.value }));
advisorSel.addEventListener('change', () => saveOptions({ advisor: advisorSel.value }));
// Fast mode (Claude Code's /fast): faster output on models that offer it, at its higher price
const fastBtn = document.getElementById('fastBtn');
fastBtn.addEventListener('click', () => saveOptions({ fast: !opts.fast }));

// how much this chat asks first (Claude Code's permission mode)
function showMode(m = '') {
  modeSel.value = m || '';
  modeSel.classList.toggle('set', !!m);
}
modeSel.addEventListener('change', async () => {
  if (modeSel.value === 'bypassPermissions' && !confirm($t('Don\'t ask: Claude runs every command and edits every file in this chat without asking first, including ones that can\'t be undone. Turn it on for this chat?'))) return load();
  const r = await api('/api/chat/mode', { mode: modeSel.value });
  if (r.error) { alert(r.error); return load(); }
  showMode(r.mode);
  warmedAt = 0;
});

async function wrap() {
  if (busy) return;
  nudge.hidden = true;
  const r = await api('/api/chat/wrap', {});
  if (r.error) alert(r.error);
}

// ---------- attachments ----------
// Pasted, dropped or picked files upload right away into the brain's attachments/ folder and wait
// as chips above the message box; Send takes them along (images are shown to Claude directly).
const attachEl = document.getElementById('attach');
const attachInput = document.getElementById('attachFiles');
const chatPane = document.getElementById('chat');
let pending = []; // { key, name, size, url?, file? (once uploaded), error? }
const kb = n => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
const extOf = name => (name.match(/\.([^.]+)$/)?.[1] || 'file').slice(0, 4);

// thumbnails need the token, so they come through fetch, not a plain <img src>
const blobs = new Map(); // path -> object URL
async function thumb(img, p) {
  if (!blobs.has(p)) {
    const res = await fetch(`/api/chat/file?path=${encodeURIComponent(p)}`, { headers: { 'x-claudeos-token': TOKEN, ...chatHeaders() } }).catch(() => null);
    if (!res?.ok) return;
    blobs.set(p, URL.createObjectURL(await res.blob()));
  }
  img.src = blobs.get(p);
}
function sentFiles(files) {
  const box = document.createElement('div');
  box.className = 'files';
  for (const f of files) {
    const a = document.createElement('a');
    a.className = `att${f.image ? ' pic' : ''}`;
    a.title = `${f.path} · ${kb(f.size)}`;
    if (f.image) {
      const img = document.createElement('img');
      img.alt = f.name;
      thumb(img, f.path);
      a.href = '#';
      a.addEventListener('click', e => { e.preventDefault(); if (img.src) window.open(img.src, '_blank'); });
      a.appendChild(img);
    } else a.innerHTML = `<span class="ic">${esc(extOf(f.name))}</span><span>${esc(f.name)}</span>`;
    box.appendChild(a);
  }
  return box;
}
function drawPending() {
  attachEl.innerHTML = pending.map(p => `<div class="att${p.file ? '' : p.error ? ' bad' : ' up'}" data-key="${p.key}" title="${esc(p.error || `${p.name} · ${kb(p.size)}${p.file ? '' : (' ' + $t('· uploading…'))}`)}">
      ${p.url ? `<img src="${p.url}" alt="">` : `<span class="ic">${esc(extOf(p.name))}</span>`}<span>${esc(p.error || p.name)}</span><button type="button" title="${$t.a('Remove')}">×</button></div>`).join('');
}
attachEl.addEventListener('click', e => {
  const key = e.target.closest('button') && e.target.closest('.att')?.dataset.key;
  if (!key) return;
  const p = pending.find(x => x.key === key);
  if (p?.url) URL.revokeObjectURL(p.url);
  pending = pending.filter(x => x.key !== key);
  drawPending();
});
async function attach(files) {
  for (const f of files) {
    // a pasted screenshot is always "image.png"; give it a name worth keeping
    const name = /^image\.(png|jpe?g|gif|webp)$/i.test(f.name) ? `screenshot-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.${f.name.split('.').pop()}` : f.name;
    const p = { key: Math.random().toString(36).slice(2), name, size: f.size, url: f.type.startsWith('image/') ? URL.createObjectURL(f) : null };
    pending.push(p);
    drawPending();
    const r = await fetch(`/api/chat/upload?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'x-claudeos-token': TOKEN, ...chatHeaders() }, body: f })
      .then(res => res.json()).catch(err => ({ error: err.message }));
    if (!pending.includes(p)) continue; // removed while uploading
    if (r.error) p.error = r.error; else p.file = r.file;
    drawPending();
  }
  warm();
}
document.getElementById('boardBtn').addEventListener('click', () => openWhiteboard(file => { attach([file]); input.focus(); }));
attachInput.addEventListener('change', () => { attach([...attachInput.files]); attachInput.value = ''; });
input.addEventListener('paste', e => {
  const files = [...(e.clipboardData?.files || [])];
  if (!files.length) return; // plain text pastes as usual
  e.preventDefault();
  attach(files);
});
let dragDepth = 0;
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
chatPane.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; chatPane.classList.add('drop'); });
chatPane.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
chatPane.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; chatPane.classList.remove('drop'); } });
chatPane.addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  chatPane.classList.remove('drop');
  attach([...e.dataTransfer.files]);
  input.focus();
});

// ---------- the folder a chat works in ----------
const folderBtn = document.getElementById('chatFolder');
let folder = null, started = false, project = null;
function showFolder() {
  folderBtn.classList.toggle('project', !!project);
  if (project) {
    folderBtn.textContent = `🎮 ${project}`;
    folderBtn.classList.remove('set');
    folderBtn.title = $t('This chat works on the {} project: its project sheet and folder are part of the chat. Use a project button beside the team to start another project\'s chat.', project);
    return;
  }
  folderBtn.textContent = folder ? `📁 ${folder.split(/[\\/]/).filter(Boolean).pop()}` : $t('Brain folder');
  folderBtn.classList.toggle('set', !!folder);
  folderBtn.title = (folder ? $t('This chat works in {}, like a Claude Desktop session there.', folder) : $t('This chat works in the brain\'s own folder.')) +
    (started ? (' ' + $t('Start a new chat to work in another folder.')) : (' ' + $t('Click to pick a project folder (its CLAUDE.md, settings, MCP servers and Claude Code memory apply). Set it before the first message.')));
}
folderBtn.addEventListener('click', async () => {
  if (project) return alert($t('This chat works on {}. Pick another project from the Projects buttons beside the team.', project));
  if (started) return alert($t('This chat works in {}. Start a new chat to work in another folder.', folder || 'the brain folder'));
  let recent = [];
  try { recent = JSON.parse(localStorage.getItem('claudeos.folders') || '[]'); } catch { /* none yet */ }
  const pick = prompt(`Folder for this chat (full path). Leave empty for the brain's own folder.${recent.length ? `\n\nRecent:\n${recent.join('\n')}` : ''}`, folder || recent[0] || '');
  if (pick === null) return;
  const r = await api('/api/chat/folder', { folder: pick.trim().replace(/^"|"$/g, '') });
  if (r.error) return alert(r.error);
  folder = r.folder;
  if (folder) try { localStorage.setItem('claudeos.folders', JSON.stringify([folder, ...recent.filter(x => x !== folder)].slice(0, 6))); } catch { /* fine */ }
  showFolder();
  warm();
});

// ---------- this chat's tools: browser, Claude in Chrome, computer use ----------
const toolsBtn = document.getElementById('chatTools');
const toolsMenu = document.getElementById('toolsMenu');
const TOOL_LABEL = { browser: 'Browser', chrome: 'Chrome', computer: 'Computer' };
let tools = {};
function showTools() {
  const on = Object.keys(TOOL_LABEL).filter(t => tools[t]);
  toolsBtn.textContent = on.length ? `Tools: ${on.map(t => TOOL_LABEL[t]).join(', ')}` : $t('Tools');
  toolsBtn.classList.toggle('set', on.length > 0);
  for (const box of toolsMenu.querySelectorAll('input')) box.checked = !!tools[box.dataset.tool];
}
toolsBtn.addEventListener('click', e => { e.stopPropagation(); toolsMenu.hidden = !toolsMenu.hidden; });
document.addEventListener('click', e => { if (!toolsMenu.hidden && !toolsMenu.contains(e.target)) toolsMenu.hidden = true; });
toolsMenu.addEventListener('change', async () => {
  const want = Object.fromEntries([...toolsMenu.querySelectorAll('input')].map(b => [b.dataset.tool, b.checked]));
  const r = await api('/api/chat/tools', { tools: want });
  if (r.error) alert(r.error); else tools = r.tools;
  showTools();
  warmedAt = 0;
});

// a chat's Claude starts ahead of the first message, so the reply doesn't wait for it
let warmedAt = 0;
function warm() {
  if (busy || Date.now() - warmedAt < 60e3) return;
  warmedAt = Date.now();
  api('/api/chat/warm', {});
}
input.addEventListener('focus', warm);

async function send() {
  const text = input.value.trim();
  hideSuggest();
  if (!pending.length && await builtin(text)) { input.value = ''; autosize(); return; }
  if (pending.some(p => !p.file && !p.error)) return; // still uploading
  const ready = pending.filter(p => p.file);
  if (!text && !ready.length) return;
  const keep = pending;
  input.value = '';
  pending = [];
  drawPending();
  autosize();
  // who handles it (team.js): when more than one agent can work, ask which one, a team or a comparison.
  // Not for a message typed ahead while the chat answers, a /command, or an employee's own desk.
  let team = null;
  if (!busy && !employee && !text.startsWith('/') && window.terminalosPickAgent) {
    const pick = await window.terminalosPickAgent(text, opts.engine || '');
    if (!pick) { input.value = text; pending = keep; drawPending(); autosize(); input.focus(); return; }
    const eng = pick.agent === 'claude' ? '' : pick.agent;
    if (pick.mode === 'agent' && eng !== (opts.engine || '')) await saveOptions({ engine: eng });
    if (pick.mode === 'team' || pick.mode === 'compare') team = { mode: pick.mode, agents: pick.agents };
  }
  // queue: if Claude is still answering, the message waits its turn (like typing ahead in Claude Code)
  const r = await api('/api/chat', { text, files: ready.map(p => ({ path: p.file.path, name: p.file.name })), queue: true, ...(team ? { team } : {}) });
  if (r.error) { input.value = text; pending = keep; drawPending(); alert(r.error); }
  else for (const p of keep) if (p.url) URL.revokeObjectURL(p.url);
}

// Queue: keep this request (and its attachments) for the team instead of sending it now
document.getElementById('queueBtn').addEventListener('click', async () => {
  const text = input.value.trim();
  if (pending.some(p => !p.file && !p.error)) return; // still uploading
  const ready = pending.filter(p => p.file);
  if (!text && !ready.length) return input.focus();
  const r = await api('/api/inbox/add', { text, files: ready.map(p => p.file.path) });
  if (r.error) return alert(r.error);
  for (const p of pending) if (p.url) URL.revokeObjectURL(p.url);
  input.value = '';
  pending = [];
  drawPending();
  autosize();
  input.focus();
});

function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 160) + 'px'; }
input.addEventListener('input', autosize);
// ↑/↓ in the message box bring back what you sent before (like Claude Code's prompt history)
let hist = null; // { list, i, draft } while browsing
function recall(dir) {
  if (!hist) {
    const list = [...messages.values()].map(x => x.msg).filter(m => m.role === 'user' && !m.from && !m.wrap && m.text).map(m => m.text);
    if (!list.length) return false;
    hist = { list, i: list.length, draft: input.value };
  }
  const i = hist.i + dir;
  if (i < 0 || i > hist.list.length) return true;
  hist.i = i;
  input.value = i === hist.list.length ? hist.draft : hist.list[i];
  autosize();
  input.setSelectionRange(input.value.length, input.value.length);
  if (i === hist.list.length) hist = null;
  return true;
}
input.addEventListener('input', () => { hist = null; });
input.addEventListener('keydown', e => {
  if (suggestKeys(e)) return;
  // Esc stops the reply in progress, as in Claude Code
  if (e.key === 'Escape' && busy) { e.preventDefault(); stopBtn.click(); return; }
  const atStart = input.selectionStart === 0 && input.selectionEnd === 0, atEnd = input.selectionStart === input.value.length;
  if (e.key === 'ArrowUp' && !e.shiftKey && (atStart || hist || !input.value) && recall(-1)) { e.preventDefault(); return; }
  if (e.key === 'ArrowDown' && !e.shiftKey && hist && atEnd && recall(1)) { e.preventDefault(); return; }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
});
form.addEventListener('submit', e => { e.preventDefault(); send(); });
stopBtn.addEventListener('click', () => api('/api/chat/stop', {}));
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !busy || e.defaultPrevented || e.target !== document.body) return;
  if (document.getElementById('chat')?.offsetParent) stopBtn.click();
});
wrapBtn.addEventListener('click', wrap);
// this chat stays in the Chats list; the new one starts with only the shared brain
newBtn.addEventListener('click', async () => {
  if (soloChat) {
    const r = await api('/api/chat/create', {});
    if (r.error) alert(r.error); else showSolo(r.id);
    return input.focus();
  }
  const r = await api('/api/chat/new', {});
  if (r.error) alert(r.error);
  input.focus();
});
// ⧉ New window: a fresh chat in a window of its own, so two chats can be watched answering at once
document.getElementById('newWindow')?.addEventListener('click', async () => {
  const r = await api('/api/chat/create', {});
  if (r.error) return alert(r.error);
  // a floating window inside TerminalOS, like the popped-out chat (chatwin.js)
  document.dispatchEvent(new CustomEvent('terminalos:chat-window', { detail: { id: r.id } }));
});

// ---------- Claude's plan: the checklist from TodoWrite / TaskCreate ----------
const todosEl = document.getElementById('todos');
let todos = null, todosOpen = localStorage.getItem('claudeos.todosOpen') !== '0';
const TODO_ICON = { completed: '✓', in_progress: '◐', pending: '○' };
function showTodos(list) {
  todos = list?.length ? list : null;
  if (!todos) { todosEl.hidden = true; return; }
  const done = todos.filter(t => t.status === 'completed').length;
  const now = todos.find(t => t.status === 'in_progress');
  // a finished plan stays as a folded "all done" line until the next plan starts (click to unfold)
  const finished = done === todos.length && !busy;
  const open = finished ? todosOpen === 'all' : !!todosOpen;
  todosEl.hidden = false;
  todosEl.classList.toggle('open', open);
  todosEl.classList.toggle('finished', finished);
  todosEl.innerHTML = `<button type="button" class="td-h" title="${$t.a('Claude\'s plan for this task')}">${open ? '▾' : '▸'} ${finished ? $t('✓ Plan · all {} done', todos.length) : $t('Plan · {} of {} done', done, todos.length)}${now ? ` · <span>${esc(now.active || now.text)}</span>` : ''}</button>
    <ul>${todos.map(t => `<li class="${esc(t.status)}"><i>${TODO_ICON[t.status] || '○'}</i>${esc(t.status === 'in_progress' && t.active ? t.active : t.text)}</li>`).join('')}</ul>`;
}
todosEl.addEventListener('click', e => {
  if (!e.target.closest('.td-h')) return;
  // a finished plan unfolds just for now; a running one remembers the choice
  if (todosEl.classList.contains('finished')) todosOpen = todosOpen === 'all' ? true : 'all';
  else { todosOpen = !todosOpen; localStorage.setItem('claudeos.todosOpen', todosOpen ? '1' : '0'); }
  showTodos(todos);
});

// ---------- / commands and @ files ----------
// Typing / at the start lists TerminalOS's own commands, Claude Code's commands and the skills; @ lists
// the files in the chat's folder. Up/Down picks, Enter or Tab takes it, Esc closes.
const suggestEl = document.getElementById('suggest');
let commands = [];
const MODE_WORDS = { ask: '', 'ask-first': '', edits: 'acceptEdits', accept: 'acceptEdits', acceptedits: 'acceptEdits', auto: 'auto', plan: 'plan', dontask: 'bypassPermissions', bypass: 'bypassPermissions', 'dont-ask': 'bypassPermissions' };
function pick(sel, word, map) {
  word = String(word || '').toLowerCase().trim();
  const value = map ? map[word] : [...sel.options].find(o => o.value && (o.value === word || o.textContent.toLowerCase().startsWith(word)))?.value;
  if (value === undefined || (!word && !map)) { alert($t('Pick one of: {}', [...sel.options].map(o => o.textContent).join(', '))); return; }
  sel.value = value;
  sel.dispatchEvent(new Event('change'));
}
const BUILTIN = [
  { name: 'new', hint: $t('Start a new chat'), run: () => newBtn.click() },
  { name: 'clear', hint: $t('Start a new chat (this one stays in Chats)'), run: () => newBtn.click() },
  { name: 'wrap', hint: $t('Save what matters to the brain and start fresh'), run: () => wrap() },
  { name: 'engine', arg: 'claude · codex · gemini · copilot · …', hint: $t('Which agent answers'), run: a => (String(a || '').trim().toLowerCase() === 'claude' ? pick(engineSel, a, { claude: '' }) : pick(engineSel, a)) },
  { name: 'model', arg: 'fable · opus · sonnet · haiku (or a Codex model)', hint: $t('Model for the next replies'), run: a => pick(modelSel, a) },
  { name: 'effort', arg: 'low · medium · high · xhigh · max', hint: $t('Effort for the next replies'), run: a => pick(effortSel, a) },
  { name: 'mode', arg: 'ask · edits · auto · plan · dontask', hint: $t('How much Claude asks first'), run: a => pick(modeSel, a, MODE_WORDS) },
  { name: 'usage', hint: $t('Your plan usage: the 5-hour and weekly limits'), run: () => showUsage() },
  { name: 'schedule', hint: $t('Run a prompt on a schedule'), run: a => document.dispatchEvent(new CustomEvent('claudeos:schedule', { detail: { prompt: a } })) },
  { name: 'plugins', hint: $t('Browse and install Claude Code plugins'), run: () => document.dispatchEvent(new CustomEvent('claudeos:plugins')) },
  { name: 'fast', arg: 'on · off', hint: $t('Fast mode: faster replies on models that offer it, at a higher price'), run: a => saveOptions({ fast: a ? /^(on|1|yes|true)$/i.test(a) : !opts.fast }) },
  { name: 'btw', arg: 'question', hint: $t('A quick side question, even while Claude works; not kept in the chat'), run: a => sideQuestion(a) },
  { name: 'fork', hint: $t('Carry on from here in a new chat (this one stays as it is)'), run: () => forkChat() },
  { name: 'branch', hint: $t('Same as /fork'), run: () => forkChat() },
  { name: 'export', hint: $t('Save this chat as a Markdown file'), run: () => exportChat() },
  { name: 'rename', arg: 'name', hint: $t('Name this chat'), run: a => a ? api('/api/chats/rename', { id: currentId, title: a }).then(r => r.error ? alert(r.error) : (titleEl.textContent = a)) : rename(currentId, titleEl.textContent) },
  { name: 'memory', hint: $t('Open this folder\'s CLAUDE.md (Claude Code\'s project instructions)'), run: () => api('/api/open-file', { path: 'CLAUDE.md' }).then(r => r.error && alert(r.error)) },
  { name: 'add-dir', arg: 'folder · clear', hint: $t('Let Claude work in another folder too, in this chat'), run: a => addDir(a) },
];
// /btw: the answer shows in a card that goes away when closed; it never enters the conversation
async function sideQuestion(q) {
  if (!q) return alert($t('Type your side question after /btw, for example: /btw what did we name that file?'));
  const card = document.createElement('div');
  card.className = 'btw';
  card.innerHTML = `<div class="bq"><b>${$t.h('Side question')}</b> ${esc(q)}<button type="button" class="x" title="${$t.a('Close')}">✕</button></div><div class="ba"><span class="typing"></span></div>`;
  card.querySelector('.x').onclick = () => card.remove();
  log.querySelector('.empty')?.remove();
  log.appendChild(card);
  scrollDown(true);
  const r = await api('/api/chat/btw', { text: q });
  const a = card.querySelector('.ba');
  if (r.error) { a.innerHTML = `<div class="err">${esc(r.error)}</div>`; return; }
  a.innerHTML = markdown(r.answer) + `<div class="note">Not kept in the chat${r.cost != null ? ` · $${Number(r.cost).toFixed(3)}` : ''}</div>`;
  scrollDown();
}
async function forkChat() {
  if (busy) return alert($t('Claude is still answering. Wait for it, or press Stop.'));
  const r = await api('/api/chat/fork', {});
  if (r.error) alert(r.error);
}
function exportChat() {
  const list = [...messages.values()].map(x => x.msg).filter(m => (m.text || '').trim());
  if (!list.length) return alert($t('Nothing to export yet.'));
  const title = titleEl.textContent || 'Chat';
  const who = m => m.role === 'user' ? (m.from ? m.from[0].toUpperCase() + m.from.slice(1) : 'You') : agentLabel(m.engine);
  const md = [`# ${title}`, `_Exported from TerminalOS ${new Date().toLocaleString()}_`, ...list.map(m => `## ${who(m)}\n\n${m.text.trim()}`)].join('\n\n') + '\n';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
  a.download = title.replace(/[\/:*?"<>|]+/g, ' ').trim().slice(0, 80) + '.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function addDir(a) {
  if (!a) {
    const s = await api('/api/chat');
    return alert(s.addDirs?.length ? $t('Extra folders in this chat: {} /add-dir clear removes them.', s.addDirs.join('\n')) : $t('No extra folders yet. Type /add-dir followed by a folder path.'));
  }
  const r = await api('/api/chat/add-dir', a === 'clear' ? { clear: true } : { dir: a.replace(/^"|"$/g, '') });
  if (r.error) return alert(r.error);
  alert(a === 'clear' ? $t('Extra folders removed from this chat.') : $t('Claude can now work in {} too, from your next message.', a));
}
async function builtin(text) {
  const m = text.match(/^\/([\w:-]+)(?:\s+([\s\S]*))?$/);
  const b = m && BUILTIN.find(x => x.name === m[1].toLowerCase());
  if (!b) return false;
  await b.run((m[2] || '').trim());
  return true;
}
let sug = { items: [], i: 0, t: null }, fileReq = 0, fileTimer = 0;
function token() {
  const pos = input.selectionStart;
  if (pos !== input.selectionEnd) return null;
  const before = input.value.slice(0, pos);
  let m = before.match(/^\/([\w:-]*)$/);
  if (m) return { kind: 'cmd', q: m[1], start: 0, end: pos };
  m = before.match(/(?:^|\s)@([^\s@"]*)$/);
  if (m) return { kind: 'file', q: m[1], start: pos - m[1].length - 1, end: pos };
  return null;
}
function hideSuggest() { suggestEl.hidden = true; sug = { items: [], i: 0, t: null }; }
function drawSuggest() {
  if (!sug.items.length) {
    if (sug.t?.kind === 'file') { suggestEl.hidden = false; suggestEl.innerHTML = `<div class="sg-none">${sug.loading ? $t('Looking…') : $t('No file matches.')}</div>`; return; }
    return hideSuggest();
  }
  suggestEl.hidden = false;
  suggestEl.innerHTML = sug.items.map((x, n) => x.file
    ? `<div class="sg${n === sug.i ? ' on' : ''}" data-n="${n}"><b>${esc(x.name.split('/').pop())}</b><span>${esc(x.name)}</span></div>`
    : `<div class="sg${n === sug.i ? ' on' : ''}" data-n="${n}"><b>/${esc(x.name)}</b>${x.arg ? `<em>${esc(x.arg)}</em>` : ''}<span>${esc(x.hint || '')}</span><i>${esc(x.tag)}</i></div>`).join('');
  suggestEl.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}
function updateSuggest() {
  const t = token();
  if (!t) return hideSuggest();
  sug.t = t;
  if (t.kind === 'cmd') {
    const q = t.q.toLowerCase(), seen = new Set();
    const all = [...BUILTIN.map(b => ({ name: b.name, hint: b.hint, arg: b.arg, tag: 'TerminalOS' })),
      ...commands.map(c => ({ name: c.name, hint: c.kind === 'skill' ? $t('Use this skill') : $t('Claude Code command'), tag: c.kind }))]
      .filter(x => !seen.has(x.name) && seen.add(x.name) && x.name.toLowerCase().includes(q));
    sug.items = all.sort((a, b) => (b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q))).slice(0, 14);
    sug.i = Math.min(sug.i, Math.max(0, sug.items.length - 1));
    return drawSuggest();
  }
  sug.loading = true;
  if (!sug.items.length) drawSuggest();
  clearTimeout(fileTimer);
  fileTimer = setTimeout(async () => {
    const no = ++fileReq;
    const r = await api('/api/chat/files?q=' + encodeURIComponent(t.q));
    if (no !== fileReq || sug.t !== t && token()?.q !== t.q) return;
    sug.loading = false;
    sug.items = (r.files || []).map(f => ({ name: f, file: true }));
    sug.i = 0;
    drawSuggest();
  }, 100);
}
function takeSuggest(n = sug.i) {
  const x = sug.items[n], t = sug.t;
  if (!x || !t) return;
  const after = input.value.slice(t.end);
  const ins = x.file ? `@${/\s/.test(x.name) ? `"${x.name}"` : x.name} ` : `/${x.name} `;
  input.value = input.value.slice(0, t.start) + ins + after.replace(/^\s+/, '');
  const at = t.start + ins.length;
  input.setSelectionRange(at, at);
  hideSuggest();
  autosize();
  input.focus();
}
function suggestKeys(e) {
  if (suggestEl.hidden || !sug.items.length) { if (e.key === 'Escape' && !suggestEl.hidden) { hideSuggest(); return true; } return false; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sug.i = (sug.i + (e.key === 'ArrowDown' ? 1 : -1) + sug.items.length) % sug.items.length; drawSuggest(); return true; }
  // Enter on a full command with nothing to add sends it as it is
  if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
    const x = sug.items[sug.i];
    if (e.key === 'Enter' && !x.file && sug.t?.q === x.name) { hideSuggest(); return false; }
    e.preventDefault(); takeSuggest(); return true;
  }
  if (e.key === 'Escape') { e.preventDefault(); hideSuggest(); return true; }
  return false;
}
input.addEventListener('input', updateSuggest);
input.addEventListener('click', updateSuggest);
input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) hideSuggest(); }, 150));
suggestEl.addEventListener('mousedown', e => { const n = e.target.closest('[data-n]')?.dataset.n; if (n != null) { e.preventDefault(); takeSuggest(Number(n)); } });

// ---------- plan usage: the 5-hour and weekly limits ----------
// The meters follow the chat's engine. Claude Code reports Claude's with every reply (rate_limit_event);
// Codex's come from its own session logs (the server reads the newest). No numbers = "unavailable".
const limitsEl = document.getElementById('limits');
let limits = null, codexLim = null;
const WINDOW_NAME = { five_hour: '5-hour', seven_day: 'Week', seven_day_opus: 'Week · Opus', seven_day_sonnet: 'Week · Sonnet' };
const isCodex = () => opts.engine === 'codex';
function resetText(sec) {
  const d = new Date(sec * 1000), now = new Date();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return time;
  return `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`;
}
function codexWindowName(min) {
  if (!min) return $t('Limit');
  if (min === 300) return $t('5-hour');
  if (min === 10080) return $t('Week');
  return min % 1440 === 0 ? $t('{}-day', min / 1440) : min % 60 === 0 ? $t('{}-hour', min / 60) : $t('{}-min', min);
}
function windows() {
  if (isCodex()) {
    if (!codexLim) return [];
    return [['primary', codexLim.primary], ['secondary', codexLim.secondary]].filter(([, v]) => v && v.used_percent != null).map(([k, v]) => {
      const over = v.resets_at && Date.now() > v.resets_at * 1000;
      return { name: codexWindowName(v.window_minutes), pct: over ? 0 : Math.round(v.used_percent), resets: v.resets_at, over,
        status: codexLim.reached && (codexLim.reached === k || codexLim.reached === 'both') && !over ? 'rejected' : '' };
    });
  }
  if (!limits) return [];
  const w = limits.unifiedWindows || (limits.rateLimitType ? { [limits.rateLimitType]: { utilization: limits.utilization, resetsAt: limits.resetsAt, status: limits.status } } : {});
  return Object.entries(w).filter(([, v]) => v && v.utilization != null).map(([k, v]) => {
    const over = v.resetsAt && Date.now() > v.resetsAt * 1000; // that window has started over since
    return { name: WINDOW_NAME[k] ? $t(WINDOW_NAME[k]) : k.replace(/_/g, ' '), pct: over ? 0 : Math.round(v.utilization * 100), resets: v.resetsAt, over, status: v.status };
  });
}
function showLimits() {
  // other agents have no standard way to report plan limits, so the meter says so (their own app shows them)
  if (isAcp(opts.engine)) {
    limitsEl.hidden = false;
    limitsEl.title = $t('{} doesn\'t report its plan limits to other apps. Check them in {}\'s own app or website.', agentLabel(opts.engine), agentLabel(opts.engine));
    limitsEl.innerHTML = `<span class="lim na">${$t.h('{} limits: see its own app', esc(agentLabel(opts.engine)))}</span>`;
    return;
  }
  const ws = windows(), who = isCodex() ? 'Codex' : 'Claude', src = isCodex() ? codexLim : limits;
  limitsEl.hidden = false;
  limitsEl.title = $t('Your {} plan usage (click for details)', who);
  if (!ws.length) { limitsEl.innerHTML = `<span class="lim na">${$t.h('{} usage unavailable', who)}</span>`; return; }
  const old = Date.now() - src.at > 3 * 3600e3;
  limitsEl.innerHTML = `<span class="lim who">${who}</span>` + ws.map(w => `<span class="lim${w.pct >= 90 || w.status === 'rejected' ? ' hot' : w.pct >= 75 ? ' warm' : ''}" title="${who} ${esc(w.name)} limit: ${w.over ? 'has reset since the last reply' : `${w.pct}% used, resets ${resetText(w.resets)}`}${old ? ` (as of ${new Date(src.at).toLocaleString()})` : ''}">
    <b>${esc(w.name)}</b><span class="bar"><i style="width:${w.pct}%"></i></span>${w.over ? 'reset' : `${w.pct}%`}</span>`).join('') +
    (!isCodex() && limits.status === 'rejected' ? `<span class="lim hot">${$t.h('Limit reached{}', limits.resetsAt ? (' ' + $t('· back {}', resetText(limits.resetsAt))) : '')}</span>` : '') +
    (isCodex() && ws.some(w => w.status === 'rejected') ? ('<span class="lim hot">' + $t.h('Limit reached') + '</span>') : '');
}
function showUsage() {
  const ws = windows(), who = isCodex() ? 'Codex' : 'Claude', src = isCodex() ? codexLim : limits;
  if (!ws.length) return alert(isCodex()
    ? $t('Codex usage is unavailable: no Codex session has logged its limits yet (they\'re read from ~/.codex/sessions). Send Codex a message first.')
    : $t('Claude usage is unavailable: Claude Code reports it with each reply, so send a message first.'));
  alert(`Your ${who} plan usage${isCodex() && codexLim.plan ? ` (${codexLim.plan})` : ''}${Date.now() - src.at > 600e3 ? (' ' + $t('as of {}', new Date(src.at).toLocaleString())) : ''}:\n\n` +
    ws.map(w => `${w.name}: ${w.over ? 'reset since then' : `${w.pct}% used · resets ${resetText(w.resets)}`}`).join('\n') +
    (!isCodex() && limits.isUsingOverage ? ('\n\n' + $t('You are using extra usage now.')) : ''));
}
limitsEl.addEventListener('click', showUsage);
const loadLimits = () => api('/api/limits').then(r => { limits = r.limits || null; codexLim = r.codex || null; showLimits(); }).catch(() => showLimits());
loadLimits();
events.addEventListener('limits', e => { limits = JSON.parse(e.data); showLimits(); });
events.addEventListener('codexLimits', e => { codexLim = JSON.parse(e.data); showLimits(); });
setInterval(() => (isCodex() ? loadLimits() : showLimits()), 60000);

// ---------- voice: dictate into the message box ----------
const micBtn = document.getElementById('micBtn');
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
// The desktop app can't use the browser's speech service (it needs Google's keys), so on Windows
// the button opens the system's free voice typing (Win+H), which types into the focused message box.
const WIN_DESKTOP = /Electron\//.test(navigator.userAgent) && /Windows/.test(navigator.userAgent);
if (!Speech && !WIN_DESKTOP) micBtn.hidden = true;
micBtn.addEventListener('click', async () => {
  if (rec) { rec.stop(); return; }
  if (WIN_DESKTOP) {
    input.focus();
    const r = await api('/api/voice-typing', {}).catch(() => ({ error: 'offline' }));
    if (!r.error) return;
    if (!Speech) return alert($t('Windows voice typing did not start. Click in the message box and press Win + H.'));
  }
  rec = new Speech();
  rec.continuous = true;
  rec.interimResults = true;
  rec.lang = navigator.language || 'en-US';
  const base = input.value.trim() ? input.value.replace(/\s*$/, ' ') : '';
  let said = '';
  rec.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) said += r[0].transcript; else interim += r[0].transcript;
    }
    input.value = base + said + interim;
    autosize();
  };
  rec.onerror = e => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') alert($t('TerminalOS can\'t use the microphone. Allow it for this page (the icon at the right of the address bar, or Windows Settings → Privacy → Microphone).'));
    else if (e.error === 'network') alert($t('Dictation could not reach the speech service. Use your system\'s dictation instead: Win + H on Windows, or press Fn twice (Edit → Start Dictation) on a Mac.'));
  };
  rec.onend = () => { rec = null; micBtn.classList.remove('on'); micBtn.title = $t('Dictate (click again to stop)'); input.focus(); };
  rec.start();
  micBtn.classList.add('on');
  micBtn.title = $t('Listening… click to stop');
  input.focus();
});

// ---------- review comments on diffs ----------
enableReview(log);

events.addEventListener('chat', e => onEvent(JSON.parse(e.data)));
events.addEventListener('open', () => load()); // also re-syncs after a reconnect
events.addEventListener('brain', () => load()); // each brain has its own conversation
