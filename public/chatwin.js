// ---------- Chat windows inside TerminalOS (⧉ New window) ----------
// Each one is a window like the chat panel, showing one chat of its own (the chat-only page, ?chat=<id>,
// in a frame), so two or more chats can be watched answering at once. Like the chat panel, it floats
// (drag the title bar to move it, the corner to resize it) or docks: docked windows stand as columns on
// the right, beside the docked chat panel. Minimize, full screen and close as well. Which chats are
// open, where, and whether docked is remembered on this PC. Hovering full screen offers snap layouts (snap.js):
// a snapped window lies flat over that part of the window, even in the 3D view, until it's dragged away.
import { snapMenu, snapRect, isZone } from '/snap.js';
const KEY = 'claudeos.chatWindows';
const MIN_W = 340, MIN_H = 260, GAP = 8;
const root = document.documentElement;
const wins = new Map(); // id -> { el, frame, rect, state: ''|'min'|'max', docked, dockedAt }
let top = 40;

const save = () => localStorage.setItem(KEY, JSON.stringify([...wins.entries()].map(([id, w]) => ({ id, ...w.rect, state: w.state, docked: !!w.docked, dockedAt: w.dockedAt || 0, pos3d: w.pos3d || null, size3d: w.size3d || null, turn3d: w.turn3d ?? null, snap: w.snap || null }))));
function fit(r) {
  const w = Math.max(MIN_W, Math.min(r.w, innerWidth - 16)), h = Math.max(MIN_H, Math.min(r.h, innerHeight - 16));
  return { x: Math.round(Math.max(80 - w, Math.min(r.x, innerWidth - 80))), y: Math.round(Math.max(0, Math.min(r.y, innerHeight - 30))), w: Math.round(w), h: Math.round(h) };
}
// in the 3D view (desktop-scene.js) every window but a full-screen one floats in the scene, tilted like the
// Team window, after the chat panel (which floats there too): no docking at the side there. Drag its bar to
// move it, the wheel over its bar to bring it nearer or push it back, its bottom-right corner to resize it,
// its top-left corner to turn and tilt it (all remembered). Small screens keep it flat on the page.
const SIZE_3D = { w: 480, h: 660 };
const desk3d = () => window.terminalosDesk3D && !root.classList.contains('solo-chat') && innerWidth > 760 ? window.terminalosDesk3D : null;
function place(w) {
  w.rect = fit(w.rect);
  const d3 = desk3d();
  if (d3 && w.state !== 'max' && !w.snap) {
    const floating = [...wins.values()].filter(x => x.state !== 'max' && !x.snap);
    d3.adopt(w.el, Math.max(0, floating.indexOf(w)) + (root.classList.contains('chat-3d') ? 1 : 0), w.pos3d, p => { w.pos3d = p; save(); }, { resized: s => { w.size3d = s; save(); }, turn: w.turn3d, turned: a => { w.turn3d = a; save(); } });
    w.in3d = true;
    const size = w.size3d || SIZE_3D;
    Object.assign(w.el.style, { left: '', top: '', width: size.w + 'px', height: w.state === 'min' ? '' : size.h + 'px' });
  } else if (w.in3d) {
    w.in3d = false;
    window.terminalosDesk3D?.release(w.el);
  }
  w.el.classList.toggle('in3d', !!w.in3d);
  const d = w.docked && !w.in3d && w.dock;
  const sr = w.snap && !w.in3d && snapRect(w.snap);
  if (sr) Object.assign(w.el.style, { left: sr.x + 'px', top: sr.y + 'px', width: sr.w + 'px', height: w.state === 'min' ? '' : sr.h + 'px' });
  else if (!w.in3d) Object.assign(w.el.style, d
    ? { left: d.x + 'px', top: '16px', width: d.w + 'px', height: w.state === 'min' ? '' : `${innerHeight - 32}px` }
    : { left: w.rect.x + 'px', top: w.rect.y + 'px', width: w.rect.w + 'px', height: w.state === 'min' ? '' : w.rect.h + 'px' });
  w.el.classList.toggle('min', w.state === 'min');
  w.el.classList.toggle('max', w.state === 'max');
  w.el.classList.toggle('docked', !!w.docked && !w.in3d);
  w.el.classList.toggle('snapped', !!sr);
  w.el.querySelector('[data-w="min"]').textContent = w.state === 'min' ? '▭' : '–';
  w.el.querySelector('[data-w="max"]').textContent = w.state === 'max' ? '❐' : '□';
  const dock = w.el.querySelector('[data-w="dock"]');
  dock.textContent = w.docked ? $t('⧉ Pop out') : $t('⇥ Dock');
  dock.title = w.docked ? $t('Pop the chat out into a window you can move and resize') : $t('Put the chat back on the side');
}
// docked windows: columns from the right, left of the chat panel when that's docked, as wide as it is
function layout() {
  const aside = document.querySelector('body > aside');
  const r = aside?.getBoundingClientRect();
  const panelDocked = !!r && r.width > 0 && getComputedStyle(aside).display !== 'none'
    && !['chat-float', 'chat-max', 'chat-closed', 'chat-3d'].some(c => root.classList.contains(c));
  const colW = Math.round(panelDocked ? r.width : 420);
  let right = panelDocked ? r.left - GAP : innerWidth - 16;
  for (const w of [...wins.values()].filter(x => x.docked).sort((a, b) => a.dockedAt - b.dockedAt)) {
    w.dock = { x: Math.round(right - colW), w: colW };
    right -= colW + GAP;
  }
  for (const w of wins.values()) place(w);
}
const raise = w => { w.el.style.zIndex = String(++top); };
function setDocked(w, on, at) {
  w.docked = on;
  w.snap = null;
  if (on) w.dockedAt = Date.now();
  else if (at) w.rect = { ...w.rect, x: at.x - w.rect.w / 2, y: at.y - 10 };
  layout(); save();
}

function open(id, saved = null) {
  if (!/^[0-9a-f]{12}$/.test(id)) return;
  if (wins.has(id)) { const w = wins.get(id); if (w.state === 'min') { w.state = ''; place(w); } raise(w); return; }
  const n = wins.size;
  const el = document.createElement('section');
  el.className = 'cwin';
  // the same title bar as the chat panel's
  el.innerHTML = `<div class="cwin-bar"><span class="wicon" aria-hidden="true"></span><b>${$t.h('Manager - Conversation')}</b><span class="cwin-ctl">`
    + `<button type="button" data-w="new" aria-label="${$t.a('New window')}" title="${$t.a('New window: open a new chat in a window of its own inside TerminalOS, to watch two chats answer at the same time')}">+</button>`
    + `<button type="button" data-w="dock"></button>`
    + `<button type="button" class="wc" data-w="min" title="${$t.a('Minimize: fold the chat down to its title bar')}">–</button>`
    + `<button type="button" class="wc" data-w="max" title="${$t.a('Full screen: the chat fills the whole window')}">□</button>`
    + `<button type="button" class="wc close" data-w="close" title="${$t.a('Close this window (the chat stays in Chats)')}">✕</button></span></div>`
    + `<iframe src="/?chat=${id}" title="${$t.a('Chat')}"></iframe><div class="cwin-grip" title="${$t.a('Drag to resize')}"></div>`;
  document.body.appendChild(el);
  const w = { el, frame: el.querySelector('iframe'), state: ['min', 'max'].includes(saved?.state) ? saved.state : '', docked: !!saved?.docked, dockedAt: Number(saved?.dockedAt) || 0, pos3d: Array.isArray(saved?.pos3d) ? saved.pos3d : null,
    snap: isZone(saved?.snap) ? saved.snap : null,
    turn3d: Number.isFinite(saved?.turn3d) || (Array.isArray(saved?.turn3d) && saved.turn3d.length === 2 && saved.turn3d.every(Number.isFinite)) ? saved.turn3d : null,
    size3d: Number.isFinite(saved?.size3d?.w) && Number.isFinite(saved?.size3d?.h) ? { w: saved.size3d.w, h: saved.size3d.h } : null,
    rect: saved && Number.isFinite(saved.x) ? { x: saved.x, y: saved.y, w: saved.w, h: saved.h } : { x: innerWidth - 980 + n * 28, y: 70 + n * 28, w: 520, h: Math.min(680, innerHeight - 120) } };
  wins.set(id, w);
  w.id = id;
  layout(); raise(w); save();
  el.addEventListener('pointerdown', () => raise(w), true);
  el.querySelector('.cwin-ctl').addEventListener('pointerdown', e => e.stopPropagation());
  el.querySelector('.cwin-ctl').addEventListener('click', e => {
    const b = e.target.closest('[data-w]');
    if (!b) return;
    if (b.dataset.w === 'close') { if (w.in3d) window.terminalosDesk3D?.release(el); el.remove(); wins.delete(w.id); layout(); return save(); }
    if (b.dataset.w === 'new') return document.getElementById('newWindow')?.click();
    if (b.dataset.w === 'dock') return setDocked(w, !w.docked);
    if (b.dataset.w === 'max') w.snap = null;
    w.state = w.state === b.dataset.w ? '' : b.dataset.w;
    place(w); save();
  });
  // drag the bar to move (a docked window tears off into a floating one, like the chat panel), the corner
  // to resize; the frame ignores the pointer meanwhile, or it would swallow it
  const drag = (handle, apply) => handle.addEventListener('pointerdown', e => {
    if (e.button !== 0 || w.state === 'max' || w.in3d) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add('cwin-dragging');
    const sx = e.clientX, sy = e.clientY;
    let start = w.docked || w.snap ? null : { ...w.rect };
    const move = ev => {
      if (!start) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
        if (w.snap) { // a snapped window comes loose where it lies (in the 3D view, into the scene right there,
          // facing you as big as it looked, and the bar goes on dragging it there)
          w.rect = snapRect(w.snap); w.snap = null;
          const d3 = desk3d();
          if (d3) {
            const s = d3.fromScreen(w.rect);
            w.pos3d = s.pos; w.turn3d = s.turn; if (w.state !== 'min') w.size3d = s.size;
            up(); layout();
            if (handle.classList.contains('cwin-bar')) d3.grab(el, ev);
            return;
          }
          start = { ...w.rect };
        } else {
          setDocked(w, false, { x: ev.clientX, y: ev.clientY });
          start = { ...w.rect, x: w.rect.x - (ev.clientX - sx), y: w.rect.y - (ev.clientY - sy) };
        }
      }
      apply(start, ev.clientX - sx, ev.clientY - sy); place(w);
    };
    const up = () => { document.body.classList.remove('cwin-dragging'); handle.removeEventListener('pointermove', move); save(); };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up, { once: true });
    handle.addEventListener('pointercancel', up, { once: true });
  });
  drag(el.querySelector('.cwin-bar'), (s, dx, dy) => { w.rect = { ...s, x: s.x + dx, y: s.y + dy }; });
  drag(el.querySelector('.cwin-grip'), (s, dx, dy) => { w.rect = { ...s, w: s.w + dx, h: s.h + dy }; });
  snapMenu(el.querySelector('[data-w="max"]'), z => { w.snap = z; w.state = ''; w.docked = false; layout(); raise(w); save(); });
  // double-click the bar: dock or pop out, as on the chat panel
  el.querySelector('.cwin-bar').addEventListener('dblclick', e => { if (!e.target.closest('.cwin-ctl') && !w.in3d) setDocked(w, !w.docked); });
}

// the chat in a window says which chat it shows when you switch it from there
addEventListener('message', e => {
  if (e.origin !== location.origin || e.data?.type !== 'terminalos-chat-window') return;
  const w = [...wins.values()].find(x => x.frame.contentWindow === e.source);
  if (!w) return;
  if (e.data.id && e.data.id !== w.id && /^[0-9a-f]{12}$/.test(e.data.id)) { wins.delete(w.id); w.id = e.data.id; wins.set(w.id, w); save(); }
});
document.addEventListener('terminalos:chat-window', e => open(e.detail.id));
document.addEventListener('terminalos:desk3d', () => layout());
// ⟲ Reset view: back to the default place, angle and size in the scene, unsnapped
document.addEventListener('terminalos:desk3d-reset', () => {
  for (const w of wins.values()) { w.pos3d = null; w.turn3d = null; w.size3d = null; w.snap = null; if (w.state === 'max') w.state = ''; }
  layout(); save();
});

if (!root.classList.contains('solo-chat')) {
  // docked windows follow the chat panel: its width, popping out, docking, closing, and the window's size
  addEventListener('resize', layout);
  const aside = document.querySelector('body > aside');
  if (aside) new ResizeObserver(() => layout()).observe(aside);
  new MutationObserver(() => layout()).observe(root, { attributes: true, attributeFilter: ['class', 'data-view'] });
  new MutationObserver(() => layout()).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  // the windows that were open last time
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { saved = []; }
  for (const s of Array.isArray(saved) ? saved.slice(0, 8) : []) open(String(s.id), s);
  // the first time, the 3D view gets a real chat window: the latest chat other than the panel's, or a new one
  if (!wins.size && !localStorage.getItem('claudeos.desk3dSeeded')) {
    localStorage.setItem('claudeos.desk3dSeeded', '1');
    seed();
  }
}
async function seed() {
  const get = async (p, body) => (await fetch(p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-claudeos-token': window.CLAUDEOS_TOKEN }, body: body && JSON.stringify(body) })).json().catch(() => ({}));
  const [cur, list] = await Promise.all([get('/api/chat'), get('/api/chats')]);
  let id = (list.chats || []).map(c => c.id).find(x => x && x !== cur.id);
  if (!id) id = (await get('/api/chat/create', {})).id;
  if (id && !wins.size) open(String(id));
}
