// The preview panel beside the chat: a file Claude made or linked, or a code block it wrote, shown
// rendered (pages and SVGs in a sandboxed frame, PDFs, images, video, Markdown, CSV as a table,
// code as text). It reloads by itself when Claude changes the file.
import { events } from '/events.js';
import { markdown } from '/markdown.js';

const TOKEN = window.CLAUDEOS_TOKEN;
const panel = document.getElementById('preview');
const nameEl = document.getElementById('pvName');
const bodyEl = document.getElementById('pvBody');
const dockBtn = document.getElementById('pvDockBtn');
let shown = null; // { req, res } a file, { url } a running app, { page } a published page

// ---------- the window: docked left of the chat, popped out, or minimized ----------
// Docked it sits beside the chat (like Claude Desktop's artifact panel). Pop out (⧉, or drag the title bar)
// floats it: drag the bar to move it, any edge or corner to resize it; where and how big is remembered on this PC.
// Minimize (–) tucks it into a button at the bottom of the screen; ✕ closes it.
const root = document.documentElement;
const bar = document.getElementById('pvBar');
const WIN_KEY = 'claudeos.previewWindow', MIN_W = 360, MIN_H = 240;
let win = null; // { x, y, w, h } while floating
try { win = JSON.parse(localStorage.getItem(WIN_KEY) || 'null'); } catch { win = null; }
let minimized = false;
const narrow = () => innerWidth <= 900;
function fit(r) {
  const w = Math.max(MIN_W, Math.min(r.w, innerWidth - 16)), h = Math.max(MIN_H, Math.min(r.h, innerHeight - 16));
  const x = Math.max(80 - w, Math.min(r.x, innerWidth - 80)), y = Math.max(0, Math.min(r.y, innerHeight - 30));
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}
function applyWin() {
  const on = !!win && !narrow();
  panel.classList.toggle('float', on);
  const pop = panel.querySelector('[data-pv-act="pop"]');
  pop.textContent = win ? '⇥' : '⧉';
  pop.title = win ? $t('Dock it beside the chat') : $t('Pop out into a window you can move and resize');
  pop.setAttribute('aria-label', win ? $t('Dock') : $t('Pop out'));
  if (!on) return placeDocked();
  panel.style.right = panel.style.width = '';
  win = fit(win);
  for (const k of ['x', 'y', 'w', 'h']) panel.style.setProperty(`--pv-${k}`, `${win[k]}px`);
}
// docked: right up against the chat panel's left edge, measured (its width changes when you drag it)
const chatPanel = document.querySelector('aside');
function placeDocked() {
  const r = chatPanel?.getBoundingClientRect();
  const beside = r && r.width && !narrow() && !root.classList.contains('chat-float') && !root.classList.contains('chat-3d') && getComputedStyle(chatPanel).display !== 'none' && r.left > 360;
  panel.style.right = beside ? `${Math.round(innerWidth - r.left + 16)}px` : '';
  panel.style.width = beside ? `${Math.round(Math.min(820, r.left - 32))}px` : '';
}
if (chatPanel) new ResizeObserver(() => { if (!panel.hidden && !panel.classList.contains('float')) placeDocked(); }).observe(chatPanel);
new MutationObserver(() => { if (!panel.hidden && !panel.classList.contains('float')) placeDocked(); }).observe(root, { attributes: true, attributeFilter: ['class', 'data-view'] });
const saveWin = () => { if (win) localStorage.setItem(WIN_KEY, JSON.stringify(win)); else localStorage.removeItem(WIN_KEY); };
function popOut(at) {
  const r = panel.getBoundingClientRect();
  const w = Math.min(r.width || 720, 900), h = Math.min(r.height || 560, innerHeight - 120);
  win = at ? { x: at.x - w / 2, y: at.y - 12, w, h } : { x: Math.max(16, r.left + 40), y: Math.max(16, r.top + 40), w, h };
  applyWin(); saveWin();
}
function dock() { win = null; applyWin(); saveWin(); }
// shows the window (restoring it if it was minimized); every way of opening a preview goes through here
function show() {
  minimized = false;
  panel.hidden = false;
  dockBtn.hidden = true;
  document.body.classList.add('previewing');
  applyWin();
}
function minimize() {
  minimized = true;
  panel.hidden = true;
  dockBtn.hidden = false;
  dockBtn.querySelector('b').textContent = nameEl.textContent;
  dockBtn.querySelector('b').title = nameEl.title;
  document.body.classList.remove('previewing');
}
bar.addEventListener('pointerdown', e => {
  if (e.button !== 0 || narrow() || e.target.closest('button, input')) return;
  e.preventDefault();
  bar.setPointerCapture(e.pointerId);
  const sx = e.clientX, sy = e.clientY;
  let start = win && { ...win };
  // the page in the frame would swallow the pointer while dragging over it
  panel.classList.add('moving');
  const move = ev => {
    if (!start) { // docked: pop out once the pointer has really moved
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      popOut({ x: ev.clientX, y: ev.clientY });
      start = { ...win, x: win.x - (ev.clientX - sx), y: win.y - (ev.clientY - sy) };
    }
    win = { ...start, x: start.x + ev.clientX - sx, y: start.y + ev.clientY - sy };
    applyWin();
  };
  const up = () => { panel.classList.remove('moving'); bar.removeEventListener('pointermove', move); saveWin(); };
  bar.addEventListener('pointermove', move);
  bar.addEventListener('pointerup', up, { once: true });
  bar.addEventListener('pointercancel', up, { once: true });
});
bar.addEventListener('dblclick', e => { if (!e.target.closest('button') && !narrow()) (win ? dock() : popOut()); });
for (const edge of panel.querySelectorAll('.pv-edge')) {
  edge.addEventListener('pointerdown', e => {
    if (!win || e.button !== 0) return;
    e.preventDefault();
    edge.setPointerCapture(e.pointerId);
    panel.classList.add('moving');
    const dir = edge.dataset.edge, sx = e.clientX, sy = e.clientY, s = { ...win };
    const move = ev => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy, r = { ...s };
      if (dir.includes('e')) r.w = Math.max(MIN_W, s.w + dx);
      if (dir.includes('s')) r.h = Math.max(MIN_H, s.h + dy);
      if (dir.includes('w')) { r.w = Math.max(MIN_W, s.w - dx); r.x = s.x + s.w - r.w; }
      if (dir.includes('n')) { r.h = Math.max(MIN_H, s.h - dy); r.y = s.y + s.h - r.h; }
      win = r; applyWin();
    };
    const up = () => { panel.classList.remove('moving'); edge.removeEventListener('pointermove', move); saveWin(); };
    edge.addEventListener('pointermove', move);
    edge.addEventListener('pointerup', up, { once: true });
    edge.addEventListener('pointercancel', up, { once: true });
  });
}
addEventListener('resize', () => { if (!panel.hidden) applyWin(); });

async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-claudeos-token': TOKEN }, body: JSON.stringify(body) });
  return res.json().catch(() => ({ error: `HTTP ${res.status}` }));
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// "a,b\n1,2" -> rows of cells (quotes and "" inside them)
function parseCsv(text, sep) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function draw(r, keepScroll) {
  const scroll = keepScroll ? bodyEl.scrollTop : 0;
  nameEl.textContent = r.name || $t('Preview');
  nameEl.title = r.file || '';
  panel.querySelector('[data-pv-act="editor"]').hidden = !r.file;
  const bust = `${r.url && r.url.includes('?') ? '&' : '?'}t=${Date.now()}`;
  if (r.kind === 'frame') bodyEl.innerHTML = `<iframe src="${esc(r.url + bust)}" title="${esc(r.name)}"></iframe>`;
  else if (r.kind === 'image') bodyEl.innerHTML = `<div class="pv-img"><img src="${esc(r.url + bust)}" alt="${esc(r.name)}"></div>`;
  else if (r.kind === 'video') bodyEl.innerHTML = `<div class="pv-img"><video src="${esc(r.url)}" controls></video></div>`;
  else if (r.kind === 'audio') bodyEl.innerHTML = `<div class="pv-img"><audio src="${esc(r.url)}" controls></audio></div>`;
  else if (r.kind === 'markdown') bodyEl.innerHTML = `<div class="msg assistant pv-doc"><div class="body">${markdown(r.text)}</div></div>`;
  else if (r.kind === 'table') {
    const rows = parseCsv(r.text, r.lang === 'tsv' ? '\t' : ',').slice(0, 2000);
    const [head = [], ...rest] = rows;
    bodyEl.innerHTML = `<div class="pv-table"><table><thead><tr>${head.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rest.map(row => `<tr>${row.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  } else bodyEl.innerHTML = `<pre class="pv-text">${esc(r.text)}</pre>`;
  bodyEl.scrollTop = scroll;
}

// what: { path } or { content, type }. Files with nothing to render open in the editor instead.
export async function preview(what) {
  const r = await api('/api/preview', what);
  if (r.error) { alert(r.error); return; }
  if (r.kind === 'none') {
    const o = await api('/api/open-file', { path: r.file || what.path });
    if (o.error) alert(o.error);
    return;
  }
  shown = { req: what, res: r };
  bodyEl.classList.remove('url');
  show();
  draw(r);
}
// A running web app (a dev server on localhost) beside the chat, with an address bar. It is its own
// site in the frame, so it can't reach TerminalOS; most dev servers reload it themselves on changes.
export function previewUrl(url) {
  url = String(url || '').trim();
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  shown = { url };
  show();
  nameEl.textContent = url.replace(/^https?:\/\//, '');
  nameEl.title = url;
  panel.querySelector('[data-pv-act="editor"]').hidden = true;
  bodyEl.classList.add('url');
  bodyEl.innerHTML = `<form class="pv-url"><input value="${esc(url)}" spellcheck="false" aria-label="${$t.a('Address')}"><button type="button" class="btn mini" data-pv-act="browser" title="${$t.a('Open it in your browser')}">${$t.h('Browser')}</button></form>
    <iframe src="${esc(url)}" title="${esc(url)}" allow="clipboard-read; clipboard-write; fullscreen; microphone; camera; geolocation"></iframe>`;
  bodyEl.querySelector('form').addEventListener('submit', e => { e.preventDefault(); previewUrl(e.target.querySelector('input').value); });
}
export function closePreview() {
  shown = null;
  minimized = false;
  panel.hidden = true;
  dockBtn.hidden = true;
  bodyEl.innerHTML = '';
  document.body.classList.remove('previewing');
}
// A page Claude published (publish_artifact): it opens in the window by itself, and a new version reloads it
export function previewPage(page) {
  shown = { page };
  show();
  nameEl.textContent = page.title || $t('Preview');
  nameEl.title = page.description || page.title || '';
  panel.querySelector('[data-pv-act="editor"]').hidden = true;
  bodyEl.classList.remove('url');
  bodyEl.innerHTML = `<iframe src="${esc(page.url + (page.url.includes('?') ? '&' : '?') + 't=' + Date.now())}" title="${esc(page.title)}"></iframe>`;
}
events.addEventListener('artifacts', e => {
  const ev = JSON.parse(e.data);
  const page = ev.id && ev.list?.find(a => a.id === ev.id);
  if (!page) { if (shown?.page && !ev.list?.some(a => a.id === shown.page.id)) closePreview(); return; }
  // a new version of the page that's open reloads where it is, even minimized; a new page opens the window
  if (shown?.page?.id === page.id && minimized) { shown.page = page; return; }
  previewPage(page);
});
// a local image in a reply: ask the server for its URL on the preview port
export async function loadLocalImages(root) {
  for (const img of root.querySelectorAll('img.md-img[data-local]:not([src])')) {
    const r = await api('/api/preview', { path: img.dataset.local });
    if (r.kind === 'image') { img.src = r.url; img.addEventListener('click', () => preview({ path: img.dataset.local })); }
    else img.replaceWith(Object.assign(document.createElement('span'), { textContent: img.alt || img.dataset.local, className: 'md-img-missing' }));
  }
}

panel.addEventListener('click', async e => {
  const act = e.target.closest('[data-pv-act]')?.dataset.pvAct;
  if (act === 'close') closePreview();
  else if (act === 'min') minimize();
  else if (act === 'pop') (win ? dock() : popOut());
  else if (act === 'reload' && shown?.page) previewPage(shown.page);
  else if (act === 'reload' && shown?.url) { const f = bodyEl.querySelector('iframe'); if (f) f.src = f.src; }
  else if (act === 'browser' && shown?.url) window.open(shown.url, '_blank', 'noopener');
  else if (act === 'reload' && shown) preview(shown.req);
  else if (act === 'editor' && shown?.res.file) { const o = await api('/api/open-file', { path: shown.res.file }); if (o.error) alert(o.error); }
});
dockBtn.addEventListener('click', e => {
  const act = e.target.closest('[data-pv-act]')?.dataset.pvAct;
  if (act === 'close') closePreview();
  else if (act === 'restore') { if (shown?.page) previewPage(shown.page); else show(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden && !e.target.closest('input, textarea')) closePreview(); });
// Claude changed the file: show the new version where you were
events.addEventListener('preview-changed', async e => {
  const { token } = JSON.parse(e.data);
  if (!shown?.res || shown.res.token !== token) return;
  const r = await api('/api/preview', shown.req);
  if (r.error || r.kind === 'none') return;
  shown.res = r;
  draw(r, true);
});
// Claude asked to show a running app (the show_preview desk tool)
events.addEventListener('preview-url', e => previewUrl(JSON.parse(e.data).url));
