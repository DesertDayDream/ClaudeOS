import { events } from '/events.js';
import { previewPage } from '/preview.js';
import { snapMenu, snapRect, isZone } from '/snap.js';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
// The Terminal tab (shell tabs you and Claude share) and the Artifacts tab (pages Claude published).
const TOKEN = window.CLAUDEOS_TOKEN;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function api(path, body) {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'x-claudeos-token': TOKEN },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return res.json().catch(() => ({ error: `HTTP ${res.status}` }));
}
const tabBtn = name => document.querySelector(`aside header [data-tab="${name}"]`);
const showing = name => tabBtn(name).getAttribute('aria-selected') === 'true';
for (const name of ['term', 'arts']) tabBtn(name).addEventListener('click', () => tabBtn(name).classList.remove('ping'));

// ---------- Panel width ----------
// the panel's left edge drags wider (handy for the terminal and diffs); remembered on this PC
const grip = document.getElementById('asideGrip');
const setWidth = w => { if (w) document.documentElement.style.setProperty('--aside-w', `${w}px`); else document.documentElement.style.removeProperty('--aside-w'); };
setWidth(Number(localStorage.getItem('claudeos.asideWidth')) || 0);
grip.addEventListener('pointerdown', e => {
  e.preventDefault();
  grip.setPointerCapture(e.pointerId);
  grip.classList.add('drag');
  const move = ev => setWidth(Math.round(Math.max(320, Math.min(innerWidth - 120, innerWidth - 16 - ev.clientX))));
  const up = () => {
    grip.classList.remove('drag');
    grip.removeEventListener('pointermove', move);
    localStorage.setItem('claudeos.asideWidth', parseInt(getComputedStyle(document.documentElement).getPropertyValue('--aside-w')) || '');
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', up, { once: true });
});
grip.addEventListener('dblclick', () => { setWidth(0); localStorage.removeItem('claudeos.asideWidth'); });

// ---------- Pop-out chat window ----------
// Press "Pop out" (or drag the bar on top of the panel) and the chat floats like a window: drag the bar to
// move it, any edge or corner to resize it, "Dock" to put it back. Where and how big is remembered on this PC.
const aside = grip.parentElement;
const root = document.documentElement;
const popBtn = document.getElementById('asidePop');
const bar = document.getElementById('asideBar');
const WIN_KEY = 'claudeos.chatWindow';
const MIN_W = 320, MIN_H = 260;
let win = null; // { x, y, w, h } while floating
try { win = JSON.parse(localStorage.getItem(WIN_KEY) || 'null'); } catch { win = null; }
// snapped (hover full screen, snap.js): a zone of the window; the panel lies flat there, even in the 3D view
const SNAP_KEY = 'claudeos.chatSnap';
var snap = null; // (var: applyView, below, already reads it through place3d)
try { snap = JSON.parse(localStorage.getItem(SNAP_KEY) || 'null'); } catch { snap = null; }
if (!isZone(snap) || root.classList.contains('solo-chat')) snap = null;
const saveSnap = () => { if (snap) localStorage.setItem(SNAP_KEY, JSON.stringify(snap)); else localStorage.removeItem(SNAP_KEY); };
const narrow = () => innerWidth <= 760;
function fit(r) {
  const w = Math.max(MIN_W, Math.min(r.w, innerWidth - 16));
  const h = Math.max(MIN_H, Math.min(r.h, innerHeight - 16));
  // keep at least the bar on screen so the window can always be grabbed again
  const x = Math.max(80 - w, Math.min(r.x, innerWidth - 80));
  const y = Math.max(0, Math.min(r.y, innerHeight - 30));
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}
function applyWin() {
  const on = !!win || !!snap;
  root.classList.toggle('chat-float', on);
  root.classList.toggle('chat-snap', !!snap);
  popBtn.textContent = on ? $t('⇥ Dock') : $t('⧉ Pop out');
  popBtn.title = on ? $t('Put the chat back on the side') : $t('Pop the chat out into a window you can move and resize');
  if (!on) return;
  const box = snap ? snapRect(snap) : (win = fit(win));
  for (const k of ['x', 'y', 'w', 'h']) root.style.setProperty(`--win-${k}`, `${box[k]}px`);
}
const saveWin = () => { if (win) localStorage.setItem(WIN_KEY, JSON.stringify(win)); else localStorage.removeItem(WIN_KEY); };
function popOut(at) {
  const r = aside.getBoundingClientRect();
  const w = Math.min(r.width || 420, 520), h = Math.min(r.height || 600, Math.max(MIN_H, innerHeight - 160));
  snap = null; saveSnap();
  win = at ? { x: at.x - w / 2, y: at.y - 10, w, h } : { x: (innerWidth - w) / 2, y: Math.max(16, (innerHeight - h) / 2), w, h };
  applyWin(); saveWin();
}
function dock() { win = null; snap = null; saveSnap(); applyWin(); saveWin(); place3d(); }
popBtn.addEventListener('click', () => (win ? dock() : popOut()));
// the bar's buttons are buttons, not a place to grab the window
document.getElementById('asideCtl').addEventListener('pointerdown', e => e.stopPropagation());
// dragging the bar moves the window; dragging it while docked tears the chat off into a window
bar.addEventListener('pointerdown', e => {
  if (e.button !== 0 || narrow() || in3d) return;
  e.preventDefault();
  bar.setPointerCapture(e.pointerId);
  const sx = e.clientX, sy = e.clientY;
  let start = win && !snap && { ...win };
  const move = ev => {
    if (!start) { // docked: pop out once the pointer has really moved
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      if (snap) { // snapped: it comes loose where it lies (in the 3D view, into the scene right there, facing
        // you as big as it looked, and the bar goes on dragging it there)
        const d3 = window.terminalosDesk3D;
        if (d3 && !root.classList.contains('solo-chat') && root.dataset.view === 'simple' && !narrow() && view !== 'max' && view !== 'closed') {
          const s = d3.fromScreen(snapRect(snap));
          localStorage.setItem('claudeos.chat3d', JSON.stringify(s.pos)); localStorage.setItem('claudeos.chat3dTurn', JSON.stringify(s.turn));
          if (view !== 'min') localStorage.setItem('claudeos.chat3dSize', JSON.stringify(s.size));
        }
        win = snapRect(snap); snap = null; saveSnap(); applyWin();
        place3d();
        if (in3d) { up(); d3.grab(aside, ev); return; }
        start = { ...win };
      } else {
        popOut({ x: ev.clientX, y: ev.clientY });
        start = { ...win, x: win.x - (ev.clientX - sx), y: win.y - (ev.clientY - sy) };
      }
    }
    bar.classList.add('drag');
    win = { ...start, x: start.x + ev.clientX - sx, y: start.y + ev.clientY - sy };
    applyWin();
  };
  const up = () => { bar.classList.remove('drag'); bar.removeEventListener('pointermove', move); saveWin(); };
  bar.addEventListener('pointermove', move);
  bar.addEventListener('pointerup', up, { once: true });
  bar.addEventListener('pointercancel', up, { once: true });
});
bar.addEventListener('dblclick', e => { if (!e.target.closest('#asideCtl') && !narrow() && !in3d) (win ? dock() : popOut()); });

// Minimize (title bar only), full screen (the chat fills the window) and close (💬 Chat brings it back),
// remembered on this PC
const STATE_KEY = 'claudeos.chatState';
const minBtn = document.getElementById('asideMin'), maxBtn = document.getElementById('asideMax');
const closeBtn = document.getElementById('asideClose'), reopenBtn = document.getElementById('chatReopen');
// a chat window of its own has the OS's own buttons, so it ignores these
let view = root.classList.contains('solo-chat') ? '' : localStorage.getItem(STATE_KEY) || '';
function applyView() {
  for (const k of ['min', 'max', 'closed']) root.classList.toggle(`chat-${k}`, view === k);
  minBtn.textContent = view === 'min' ? '▭' : '–';
  minBtn.title = view === 'min' ? $t('Restore the chat') : $t('Minimize: fold the chat down to its title bar');
  maxBtn.textContent = view === 'max' ? '❐' : '□';
  maxBtn.title = view === 'max' ? $t('Restore the chat to its size') : $t('Full screen: the chat fills the whole window');
  reopenBtn.hidden = view !== 'closed';
  place3d();
  if (root.classList.contains('solo-chat')) return;
  if (view) localStorage.setItem(STATE_KEY, view); else localStorage.removeItem(STATE_KEY);
}
const setView = v => { view = view === v ? '' : v; applyView(); };
minBtn.addEventListener('click', () => setView('min'));
maxBtn.addEventListener('click', () => { if (snap) { snap = null; saveSnap(); applyWin(); } setView('max'); });
// hovering full screen offers the snap layouts; a zone puts the chat there, flat, at that size
snapMenu(maxBtn, z => { snap = z; saveSnap(); view = ''; applyWin(); applyView(); }, () => !narrow() && !root.classList.contains('solo-chat'));
closeBtn.addEventListener('click', () => setView('closed'));
reopenBtn.addEventListener('click', () => { view = ''; applyView(); document.getElementById('input')?.focus(); });
// a minimized chat opens again from a click on its title bar
bar.addEventListener('click', e => { if (view === 'min' && !e.target.closest('#asideCtl')) { view = ''; applyView(); } });
applyView();
// edges and corners resize the floating window
for (const edge of aside.querySelectorAll('.win-edge')) {
  edge.addEventListener('pointerdown', e => {
    if (snap && e.button === 0) { win = snapRect(snap); snap = null; saveSnap(); applyWin(); }
    if (!win || e.button !== 0) return;
    e.preventDefault();
    edge.setPointerCapture(e.pointerId);
    const dir = edge.dataset.edge, sx = e.clientX, sy = e.clientY, s = { ...win };
    const move = ev => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      const r = { ...s };
      if (dir.includes('e')) r.w = s.w + dx;
      if (dir.includes('s')) r.h = s.h + dy;
      if (dir.includes('w')) { r.w = Math.max(MIN_W, s.w - dx); r.x = s.x + s.w - r.w; }
      if (dir.includes('n')) { r.h = Math.max(MIN_H, s.h - dy); r.y = s.y + s.h - r.h; }
      win = r; applyWin();
    };
    const up = () => { edge.removeEventListener('pointermove', move); saveWin(); };
    edge.addEventListener('pointermove', move);
    edge.addEventListener('pointerup', up, { once: true });
    edge.addEventListener('pointercancel', up, { once: true });
  });
}
addEventListener('resize', () => { if (win || snap) applyWin(); place3d(); });
applyWin();

// ---------- In the 3D view ----------
// In the simple view on a wide screen the chat panel is not docked at the side: it floats in the 3D scene
// (desktop-scene.js) like the Team window and the chat windows; drag its bar to move it, its bottom-right
// corner to resize it, its top-left corner to turn and tilt it, the wheel over its bar to bring it nearer or
// push it back (all remembered).
// Full screen still fills the window; closed, 💬 Chat brings it back into the scene.
var in3d = false; // (var: applyView, above, already calls place3d)
function place3d() {
  const POS_KEY = 'claudeos.chat3d', SIZE_KEY = 'claudeos.chat3dSize', TURN_KEY = 'claudeos.chat3dTurn';
  let turn = null;
  try { turn = JSON.parse(localStorage.getItem(TURN_KEY) || 'null'); } catch { turn = null; }
  let size = { w: 500, h: 680 };
  try { const s = JSON.parse(localStorage.getItem(SIZE_KEY) || 'null'); if (s && Number.isFinite(s.w) && Number.isFinite(s.h)) size = s; } catch { /* the default size */ }
  const d3 = window.terminalosDesk3D;
  const want = !!d3 && !root.classList.contains('solo-chat') && root.dataset.view === 'simple' && !narrow() && view !== 'max' && view !== 'closed' && !snap;
  if (want) {
    let pos = null;
    try { pos = JSON.parse(localStorage.getItem(POS_KEY) || 'null'); } catch { pos = null; }
    d3.adopt(aside, 0, pos, p => localStorage.setItem(POS_KEY, JSON.stringify(p)), { bar, selectable: true, resized: s => localStorage.setItem(SIZE_KEY, JSON.stringify(s)),
      turn, turned: a => localStorage.setItem(TURN_KEY, JSON.stringify(a)) });
    Object.assign(aside.style, { top: 'auto', left: 'auto', right: 'auto', bottom: 'auto', maxWidth: 'none', width: size.w + 'px', height: view === 'min' ? 'auto' : size.h + 'px' });
  } else if (in3d) {
    d3?.release(aside);
    for (const k of ['top', 'left', 'right', 'bottom', 'maxWidth', 'width', 'height']) aside.style[k] = '';
  }
  if (in3d !== want) { in3d = want; root.classList.toggle('chat-3d', want); }
}
document.addEventListener('terminalos:desk3d', place3d);
// ⟲ Reset view: the chat back to its default place, angle and size in the scene, unsnapped
document.addEventListener('terminalos:desk3d-reset', () => {
  for (const k of ['claudeos.chat3d', 'claudeos.chat3dTurn', 'claudeos.chat3dSize']) localStorage.removeItem(k);
  if (snap) { snap = null; saveSnap(); applyWin(); }
  if (view === 'max') view = '';
  applyView();
});
new MutationObserver(place3d).observe(root, { attributes: true, attributeFilter: ['data-view'] });
place3d();

// ---------- Terminal ----------
// Each tab is a real console on the server (ConPTY); here xterm.js draws it and sends your keys, so
// vim, less, htop, colours, Tab completion and Ctrl+C work as in any terminal.
const tabsEl = document.getElementById('termTabs');
const screensEl = document.getElementById('termScreens');
const stopEl = document.getElementById('termStop');
let tabs = [];           // { id, title, cwd, running, by, command, code, alive }
const terms = new Map(); // id -> { term, fit, el, seq, sending, queue }
let shown = null;
const loads = new Set(); // events that arrive while a snapshot loads wait here
let loadNo = 0;
const THEME = { background: '#0a0c16', foreground: '#e8eaf6', cursor: '#d97757', cursorAccent: '#0a0c16', selectionBackground: 'rgba(217,119,87,0.35)',
  black: '#1b1e2e', brightBlack: '#5a6080', red: '#ff6b81', brightRed: '#ff8fa0', green: '#5fd47a', brightGreen: '#8af0a0', yellow: '#ffc861', brightYellow: '#ffdb8f',
  blue: '#6ea8ff', brightBlue: '#9cc4ff', magenta: '#c9a7ff', brightMagenta: '#dcc6ff', cyan: '#5fd4ff', brightCyan: '#92e4ff', white: '#c8cbe0', brightWhite: '#ffffff' };

function termFor(id, size = {}) {
  let x = terms.get(id);
  if (x) return x;
  const el = document.createElement('div');
  el.className = 'termscreen';
  el.hidden = id !== shown;
  screensEl.append(el);
  const term = new Terminal({ cols: size.cols || 100, rows: size.rows || 30, scrollback: 5000, cursorBlink: true, allowProposedApi: true,
    fontFamily: '"Cascadia Mono", "Cascadia Code", Consolas, ui-monospace, monospace', fontSize: 12.5, lineHeight: 1.15, theme: THEME });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new WebLinksAddon((e, uri) => window.open(uri, '_blank', 'noopener')));
  term.open(el);
  x = { term, fit, el, seq: 0, sending: Promise.resolve(), queue: '' };
  terms.set(id, x);
  // Ctrl+C copies when something is selected (else it's Ctrl+C for the program); Ctrl+V pastes
  term.attachCustomKeyEventHandler(e => {
    if (e.type !== 'keydown' || !e.ctrlKey || e.altKey) return true;
    const k = e.key.toLowerCase();
    if (k === 'c' && term.hasSelection()) { navigator.clipboard.writeText(term.getSelection()); term.clearSelection(); return false; }
    if (k === 'v' && !e.shiftKey) return false; // the browser's paste event reaches the terminal
    return true;
  });
  // keys go to the server in order; what's typed while one send is on its way goes in the next
  term.onData(d => {
    x.queue += d;
    x.sending = x.sending.then(() => {
      if (!x.queue) return;
      const data = x.queue; x.queue = '';
      return api('/api/terminal/input', { tab: id, data });
    });
  });
  let resizing;
  term.onResize(({ cols, rows }) => { clearTimeout(resizing); resizing = setTimeout(() => api('/api/terminal/resize', { tab: id, cols, rows }), 80); });
  return x;
}
function dropTerm(id) {
  const x = terms.get(id);
  if (!x) return;
  x.term.dispose(); x.el.remove(); terms.delete(id);
}
function fitShown() {
  const x = shown && terms.get(shown);
  if (x && !x.el.hidden && screensEl.clientWidth > 0) { try { x.fit.fit(); } catch { /* not laid out yet */ } }
}
new ResizeObserver(() => fitShown()).observe(screensEl);

function drawTabs() {
  if (shown && !tabs.some(t => t.id === shown)) shown = null;
  shown ||= tabs.at(-1)?.id || null;
  for (const id of [...terms.keys()]) if (!tabs.some(t => t.id === id)) dropTerm(id);
  tabsEl.innerHTML = tabs.map(t => `<button type="button" data-id="${t.id}" class="${t.id === shown ? 'on' : ''}" title="${esc(`${t.cwd}${t.command ? `\n${t.running ? $t('Running') : $t('Last')}: ${t.command}` : ''}${t.code ? ('\n' + $t('Exited with code {}', t.code)) : ''}${t.by === 'Claude' ? ('\n' + $t('Started by Claude')) : ''}`)}">
    <i class="${t.running ? 'busy' : t.code ? 'fail' : ''}"></i>${esc(t.title)}<em data-close="${t.id}" title="${$t.a('Close')}">×</em></button>`).join('');
  screensEl.classList.toggle('none', !tabs.length);
  for (const [id, x] of terms) x.el.hidden = id !== shown;
  stopEl.disabled = !tabs.find(x => x.id === shown)?.running;
  const x = shown && terms.get(shown);
  if (x) { fitShown(); if (showing('term')) x.term.focus(); }
}
async function loadTerminals() {
  const no = ++loadNo, waiting = [];
  loads.add(waiting);
  const s = await api('/api/terminals');
  loads.delete(waiting);
  if (s.error || no !== loadNo) return; // a newer load (after a reconnect) has it
  for (const id of [...terms.keys()]) dropTerm(id);
  tabs = s.tabs.map(({ screen, seq, cols, rows, ...t }) => t);
  for (const t of s.tabs) { const x = termFor(t.id, t); x.term.write(t.screen); x.seq = t.seq; }
  for (const ev of waiting) onOut(ev);
  drawTabs();
}
function onOut(ev) {
  const x = termFor(ev.id);
  if (ev.seq <= x.seq) return; // already in the snapshot
  x.seq = ev.seq;
  x.term.write(ev.data);
}
async function newTab() {
  const x = shown && terms.get(shown);
  const r = await api('/api/terminal/open', x ? { cols: x.term.cols, rows: x.term.rows } : {});
  if (r.error) return alert(r.error);
  shown = r.tab.id;
  drawTabs();
}
tabsEl.addEventListener('click', async e => {
  const close = e.target.closest('[data-close]')?.dataset.close;
  if (close) { e.stopPropagation(); return api('/api/terminal/close', { tab: close }); }
  const id = e.target.closest('button')?.dataset.id;
  if (id) { shown = id; drawTabs(); }
});
document.getElementById('termNew').addEventListener('click', newTab);
screensEl.addEventListener('click', () => { if (!tabs.length) newTab(); });
stopEl.addEventListener('click', () => shown && api('/api/terminal/stop', { tab: shown }));
// the Terminal tab opened: its screen has a size now, and takes the keys
tabBtn('term').addEventListener('click', () => requestAnimationFrame(() => { fitShown(); terms.get(shown)?.term.focus(); }));
events.addEventListener('terminal', e => {
  const ev = JSON.parse(e.data);
  if (ev.kind === 'out') { if (loads.size) for (const w of loads) w.push(ev); else onOut(ev); return; }
  if (ev.kind === 'tabs') {
    const fresh = ev.tabs.find(t => !tabs.some(x => x.id === t.id));
    tabs = ev.tabs;
    // a new tab: show it, and mark the Terminal tab if Claude opened it while you're elsewhere
    if (fresh) { shown = fresh.id; termFor(fresh.id); if (fresh.by === 'Claude' && !showing('term')) tabBtn('term').classList.add('ping'); }
    drawTabs();
  }
});

// ---------- Artifacts ----------
const artsEl = document.getElementById('arts');
let arts = [];
function ago(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString();
}
function drawArts() {
  artsEl.innerHTML = arts.length ? arts.map(a => `<div class="art">
      <iframe src="${esc(a.url)}" title="${esc(a.title)}"></iframe>
      <div class="meta"><div><b>${esc(a.title)}</b><span>${esc(a.description || '')}${a.description ? ' · ' : ''}${ago(a.updated)}${a.version > 1 ? ` · v${a.version}` : ''}</span></div>
        <a class="btn mini" href="${esc(a.url)}" target="_blank" rel="noopener" data-art-open="${esc(a.id)}" title="${$t.a('Open it in the preview window beside the chat (Ctrl+click: your browser)')}">${$t.h('Open')}</a><button type="button" class="btn mini" data-del="${a.id}" title="${$t.a('Delete (goes to ~/.claudeos/artifacts/trash)')}">×</button></div>
    </div>`).join('')
    : ('<div class="empty">' + $t.h('No artifacts yet. When a page is clearer than chat text (a report, a dashboard, a mock-up, a small tool), Claude publishes it here. You can also just ask: “make that an artifact”.') + '</div>');
}
async function loadArts() {
  const r = await api('/api/artifacts');
  if (r.error) return;
  arts = r.list;
  drawArts();
}
artsEl.addEventListener('click', async e => {
  const open = e.target.closest('[data-art-open]');
  if (open && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); const a = arts.find(x => x.id === open.dataset.artOpen); if (a) previewPage(a); return; }
  const id = e.target.closest('[data-del]')?.dataset.del;
  if (!id || !confirm($t('Delete “{}”?', arts.find(a => a.id === id)?.title))) return;
  const r = await api('/api/artifacts/delete', { id });
  if (r.error) alert(r.error);
});
events.addEventListener('artifacts', e => {
  const ev = JSON.parse(e.data);
  arts = ev.list;
  drawArts();
  if (ev.id && !showing('arts')) tabBtn('arts').classList.add('ping');
});

events.addEventListener('open', () => { loadTerminals(); loadArts(); }); // also after a reconnect
loadTerminals();
loadArts();
