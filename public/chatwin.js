// ---------- Chat windows inside TerminalOS (⧉ New window) ----------
// Each one is a floating window like the popped-out chat panel, showing one chat of its own (the
// chat-only page, ?chat=<id>, in a frame), so two or more chats can be watched answering at once.
// Drag the title bar to move it, the corner to resize it; minimize, full screen and close like the
// chat panel. Which chats are open and where is remembered on this PC.
const KEY = 'claudeos.chatWindows';
const MIN_W = 340, MIN_H = 260;
const wins = new Map(); // id -> { el, frame, rect, state }
let top = 40;

const save = () => localStorage.setItem(KEY, JSON.stringify([...wins.entries()].map(([id, w]) => ({ id, ...w.rect, state: w.state }))));
function fit(r) {
  const w = Math.max(MIN_W, Math.min(r.w, innerWidth - 16)), h = Math.max(MIN_H, Math.min(r.h, innerHeight - 16));
  return { x: Math.round(Math.max(80 - w, Math.min(r.x, innerWidth - 80))), y: Math.round(Math.max(0, Math.min(r.y, innerHeight - 30))), w: Math.round(w), h: Math.round(h) };
}
function place(w) {
  w.rect = fit(w.rect);
  Object.assign(w.el.style, { left: w.rect.x + 'px', top: w.rect.y + 'px', width: w.rect.w + 'px', height: w.state === 'min' ? '' : w.rect.h + 'px' });
  w.el.classList.toggle('min', w.state === 'min');
  w.el.classList.toggle('max', w.state === 'max');
  w.el.querySelector('[data-w="min"]').textContent = w.state === 'min' ? '▭' : '–';
  w.el.querySelector('[data-w="max"]').textContent = w.state === 'max' ? '❐' : '□';
}
const raise = w => { w.el.style.zIndex = String(++top); };

function open(id, rect, state = '') {
  if (!/^[0-9a-f]{12}$/.test(id)) return;
  if (wins.has(id)) { const w = wins.get(id); if (w.state === 'min') { w.state = ''; place(w); } raise(w); return; }
  const n = wins.size;
  const el = document.createElement('section');
  el.className = 'cwin';
  el.innerHTML = `<div class="cwin-bar"><span class="wicon" aria-hidden="true"></span><b>${$t.h('Chat')}</b><span class="cwin-ctl">`
    + `<button type="button" data-w="min" title="${$t.a('Minimize: fold the chat down to its title bar')}">–</button>`
    + `<button type="button" data-w="max" title="${$t.a('Full screen: the chat fills the whole window')}">□</button>`
    + `<button type="button" data-w="close" class="close" title="${$t.a('Close this window (the chat stays in Chats)')}">✕</button></span></div>`
    + `<iframe src="/?chat=${id}" title="${$t.a('Chat')}"></iframe><div class="cwin-grip" title="${$t.a('Drag to resize')}"></div>`;
  document.body.appendChild(el);
  const w = { el, frame: el.querySelector('iframe'), state, rect: rect || { x: innerWidth - 980 + n * 28, y: 70 + n * 28, w: 520, h: Math.min(680, innerHeight - 120) } };
  wins.set(id, w);
  w.id = id;
  place(w); raise(w); save();
  el.addEventListener('pointerdown', () => raise(w), true);
  el.querySelector('.cwin-ctl').addEventListener('pointerdown', e => e.stopPropagation());
  el.querySelector('.cwin-ctl').addEventListener('click', e => {
    const b = e.target.closest('[data-w]');
    if (!b) return;
    if (b.dataset.w === 'close') { el.remove(); wins.delete(w.id); return save(); }
    w.state = w.state === b.dataset.w ? '' : b.dataset.w;
    place(w); save();
  });
  // drag the bar to move, the corner to resize (the frame ignores the pointer meanwhile, or it would swallow it)
  const drag = (handle, apply) => handle.addEventListener('pointerdown', e => {
    if (e.button !== 0 || w.state === 'max') return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add('cwin-dragging');
    const sx = e.clientX, sy = e.clientY, start = { ...w.rect };
    const move = ev => { apply(start, ev.clientX - sx, ev.clientY - sy); place(w); };
    const up = () => { document.body.classList.remove('cwin-dragging'); handle.removeEventListener('pointermove', move); save(); };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up, { once: true });
    handle.addEventListener('pointercancel', up, { once: true });
  });
  drag(el.querySelector('.cwin-bar'), (s, dx, dy) => { w.rect = { ...s, x: s.x + dx, y: s.y + dy }; });
  drag(el.querySelector('.cwin-grip'), (s, dx, dy) => { w.rect = { ...s, w: s.w + dx, h: s.h + dy }; });
  el.querySelector('.cwin-bar').addEventListener('dblclick', e => { if (!e.target.closest('.cwin-ctl')) { w.state = w.state === 'max' ? '' : 'max'; place(w); save(); } });
}

// the chat in a window tells its title, and which chat it shows when you switch it from there
addEventListener('message', e => {
  if (e.origin !== location.origin || e.data?.type !== 'terminalos-chat-window') return;
  const w = [...wins.values()].find(x => x.frame.contentWindow === e.source);
  if (!w) return;
  w.el.querySelector('.cwin-bar b').textContent = e.data.title || $t('Chat');
  if (e.data.id && e.data.id !== w.id && /^[0-9a-f]{12}$/.test(e.data.id)) { wins.delete(w.id); w.id = e.data.id; wins.set(w.id, w); save(); }
});
addEventListener('resize', () => { for (const w of wins.values()) place(w); });
document.addEventListener('terminalos:chat-window', e => open(e.detail.id));

// the windows that were open last time
if (!document.documentElement.classList.contains('solo-chat')) {
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { saved = []; }
  for (const s of Array.isArray(saved) ? saved.slice(0, 8) : []) open(String(s.id), { x: s.x, y: s.y, w: s.w, h: s.h }, ['min', 'max'].includes(s.state) ? s.state : '');
}
