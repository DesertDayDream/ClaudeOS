// The Messenger look's live parts: display pictures, the "To:" line, "is typing…", nudges, winks,
// emoticons and the little toasts when someone on the team starts or finishes a job. All of it is
// on screen only: nothing here is sent to Claude or saved in the chat or the brain.
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const aside = () => document.querySelector('aside');

// ---------- display pictures: a glossy tile with the person's initial, coloured by who they are ----------
const hueOf = seed => { let h = 0; for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
export function dp(name, seed = name, extra = '') {
  const first = [...String(name || '?').trim()][0] || '?';
  return `<span class="dp ${extra}" style="--h:${hueOf(seed)}" aria-hidden="true">${esc(first.toUpperCase())}</span>`;
}
export const MANAGER_DP = '<span class="dp mgr" aria-hidden="true">✦</span>';
export const ME_DP = '<span class="dp me" aria-hidden="true">☺</span>';

// ---------- emoticons: typed smileys become pictures in the conversation (never inside code) ----------
const TYPED = [
  [':-)', '🙂'], [':)', '🙂'], [':-D', '😄'], [':D', '😄'], [';-)', '😉'], [';)', '😉'], [':-(', '🙁'], [':(', '🙁'],
  [':-P', '😛'], [':P', '😛'], [':p', '😛'], [':-O', '😮'], [':O', '😮'], [':o', '😮'], [":'(", '😢'], [':@', '😠'],
  [':S', '😕'], [':s', '😕'], [':|', '😐'], ['</3', '💔'], ['<3', '❤️'], ['(y)', '👍'], ['(Y)', '👍'], ['(n)', '👎'],
  ['(N)', '👎'], ['(h)', '😎'], ['(H)', '😎'], ['(*)', '⭐'], ['(l)', '❤️'], ['(L)', '❤️'], ['(co)', '☕'], ['(^)', '🎂'],
];
const TYPED_MAP = new Map(TYPED);
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// a smiley stands on its own: not glued to a word before it (C:Path, x<3) or after it (:Profile)
const SMILEY = new RegExp(`(?<![\\w:;/<])(${TYPED.map(([k]) => reEsc(k)).join('|')})(?![\\w])`, 'g');
export function smileys(el) {
  if (!el || !SMILEY.test(el.textContent)) return;
  SMILEY.lastIndex = 0;
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: n => n.parentElement.closest('pre, code, a, .emo, .macts, .tools, .usage, .err, .files, button') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  const hits = [];
  for (let n; (n = walk.nextNode());) { SMILEY.lastIndex = 0; if (SMILEY.test(n.data)) hits.push(n); }
  for (const n of hits) {
    const frag = document.createDocumentFragment();
    let at = 0;
    SMILEY.lastIndex = 0;
    for (const m of n.data.matchAll(SMILEY)) {
      if (m.index > at) frag.append(n.data.slice(at, m.index));
      const s = document.createElement('span');
      s.className = 'emo'; s.title = m[0]; s.textContent = TYPED_MAP.get(m[0]);
      frag.append(s);
      at = m.index + m[0].length;
    }
    if (at < n.data.length) frag.append(n.data.slice(at));
    n.replaceWith(frag);
  }
}

// ---------- the "To:" line and the status line under the typing box ----------
let contact = { name: '', note: '', dp: MANAGER_DP };
export function setContact(c) {
  contact = c;
  const head = document.getElementById('convHead');
  if (!head) return;
  head.querySelector('.cdp').innerHTML = c.dp;
  head.querySelector('.cname').textContent = c.name;
  head.querySelector('.cnote').textContent = c.note || '';
  showTitle();
}
// the title bar names what's open: the conversation, or the tab you're on (Team is your contact list)
function showTitle() {
  const bar = document.querySelector('#asideBar .wtitle b');
  if (!bar) return;
  const tab = document.querySelector('aside header button[aria-selected="true"]');
  const id = tab?.dataset.tab || 'chat';
  bar.textContent = id === 'chat' ? $t('{} - Conversation', contact.name) : id === 'team' ? $t('Contacts') : tab.textContent.trim();
}
document.querySelector('aside header')?.addEventListener('click', () => setTimeout(showTitle));
let typingWho = null, lastAt = 0, lastFrom = '';
export function setTyping(who) {
  typingWho = who || null;
  document.getElementById('convHead')?.classList.toggle('busy', !!who);
  const st = document.querySelector('#convHead .cstate');
  if (st) st.textContent = who ? $t('(Busy)') : $t('(Online)');
  showStatus();
}
export function received(ts, from) { if (ts && ts >= lastAt) { lastAt = ts; lastFrom = from || ''; showStatus(); } }
export function resetStatus() { lastAt = 0; lastFrom = ''; showStatus(); }
function showStatus() {
  const el = document.getElementById('convStatus');
  if (!el) return;
  el.classList.toggle('istyping', !!typingWho);
  if (typingWho) { el.innerHTML = `<i class="pen" aria-hidden="true">✎</i>${$t.h('{} is typing…', esc(typingWho))}`; return; }
  if (!lastAt) { el.textContent = ''; return; }
  const d = new Date(lastAt), today = new Date().toDateString() === d.toDateString();
  const time = d.toLocaleTimeString(I18N.lang === 'es' ? 'es-419' : undefined, { hour: 'numeric', minute: '2-digit' });
  el.textContent = today ? $t('Last message received at {}.', time) : $t('Last message received on {} at {}.', d.toLocaleDateString(I18N.lang === 'es' ? 'es-419' : undefined), time);
}

// ---------- lines only you see in the conversation (nudges, winks) ----------
function sysLine(html) {
  const log = document.getElementById('log');
  if (!log) return;
  const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
  log.insertAdjacentHTML('beforeend', `<div class="sysline">${html}</div>`);
  if (stick) log.scrollTop = log.scrollHeight;
}

// ---------- nudge: the window shakes ----------
let shaking = null;
export function shake() {
  const a = aside();
  if (!a || calm() || shaking) return;
  const k = [0, -9, 8, -7, 6, -5, 4, -2, 0].map((x, i) => ({ transform: `translate(${x}px, ${i % 2 ? 2 : -2}px)` }));
  k[0].transform = k.at(-1).transform = 'none';
  shaking = a.animate(k, { duration: 520, easing: 'ease-out' });
  shaking.onfinish = shaking.oncancel = () => { shaking = null; };
}
export function sendNudge() { shake(); sysLine($t.h('You have just sent a nudge.')); }
// Claude (or someone on the team) needs your answer: their card shakes the window once
export function attention(who) { shake(); sysLine($t.h('{} sent you a nudge: they need your answer.', esc(who || contact.name || 'Claude'))); }

// ---------- winks: a short animation over the conversation ----------
const WINKS = [
  { id: 'hearts', label: 'Hearts', emo: '💕', bits: ['💗', '💖', '💕', '❤️'] },
  { id: 'party', label: 'Party', emo: '🎉', bits: ['🎉', '🎊', '✨', '🥳'] },
  { id: 'thumbs', label: 'Thumbs up', emo: '👍', bits: ['👍'] },
  { id: 'laugh', label: 'Laugh', emo: '😂', bits: ['😂', '🤣', '😆'] },
  { id: 'sunny', label: 'Sunshine', emo: '🌞', bits: ['🌞', '🌈', '☁️'] },
];
export function playWink(id) {
  const w = WINKS.find(x => x.id === id) || WINKS[0];
  const host = document.getElementById('chat');
  if (!host) return;
  sysLine($t.h('You sent a wink: {}', `${w.emo} ${esc($t(w.label))}`));
  const layer = document.createElement('div');
  layer.className = 'winklayer';
  host.appendChild(layer);
  const H = host.clientHeight, W = host.clientWidth;
  if (calm() || w.bits.length === 1) {
    const s = document.createElement('span'); s.className = 'winkbig'; s.textContent = w.bits[0]; layer.append(s);
    s.animate(calm() ? [{ opacity: 0 }, { opacity: 1, offset: .2 }, { opacity: 1, offset: .8 }, { opacity: 0 }]
      : [{ transform: 'scale(.2) rotate(-20deg)', opacity: 0 }, { transform: 'scale(1.25) rotate(8deg)', opacity: 1, offset: .3 }, { transform: 'scale(1) rotate(0)', opacity: 1, offset: .75 }, { transform: 'scale(1.6)', opacity: 0 }],
    { duration: 1800, easing: 'ease-out' }).onfinish = () => layer.remove();
    return;
  }
  let left = 22;
  for (let i = 0; i < 22; i++) {
    const s = document.createElement('span');
    s.textContent = w.bits[i % w.bits.length];
    s.style.left = `${Math.random() * (W - 30)}px`;
    s.style.fontSize = `${18 + Math.random() * 22}px`;
    layer.append(s);
    const drift = (Math.random() - .5) * 80;
    s.animate([{ transform: `translate(0, ${H}px) rotate(0)`, opacity: 0 }, { opacity: 1, offset: .15 },
      { transform: `translate(${drift}px, ${-60}px) rotate(${drift}deg)`, opacity: 0 }],
    { duration: 1600 + Math.random() * 900, delay: Math.random() * 600, easing: 'cubic-bezier(.2,.6,.4,1)', fill: 'both' })
      .onfinish = () => { s.remove(); if (!--left) layer.remove(); };
  }
}

// ---------- the emoticon and wink pickers by the typing box ----------
const PICK = ['🙂', '😄', '😉', '😛', '😮', '😢', '😠', '😕', '😐', '😎', '😇', '🤔', '😴', '🥳', '🤩', '😅',
  '❤️', '💔', '👍', '👎', '👏', '🙏', '⭐', '☕', '🎉', '🔥', '🌈', '🌞', '🍕', '🎵', '💡', '✅'];
const typedFor = new Map(TYPED.filter(([k]) => !k.includes('-')).reverse().map(([k, v]) => [v, k]));
function insert(text) {
  const input = document.getElementById('input');
  if (!input) return;
  input.focus();
  const { selectionStart: a, selectionEnd: b, value } = input;
  const pad = a > 0 && !/\s$/.test(value.slice(0, a)) ? ' ' : '';
  input.setRangeText(pad + text, a, b, 'end');
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
function popup(btn, html, onPick) {
  document.querySelector('.mpop')?.remove();
  const pop = document.createElement('div');
  pop.className = 'mpop';
  pop.innerHTML = html;
  btn.closest('.fmtbar').appendChild(pop);
  const close = e => { if (e && (pop.contains(e.target) || btn.contains(e.target))) return; pop.remove(); document.removeEventListener('pointerdown', close, true); document.removeEventListener('keydown', key, true); };
  const key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); btn.focus(); } };
  pop.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; onPick(b.dataset.v); close(); });
  setTimeout(() => { document.addEventListener('pointerdown', close, true); document.addEventListener('keydown', key, true); });
  pop.querySelector('button')?.focus();
}
function initBar() {
  const bar = document.querySelector('.fmtbar');
  if (!bar) return;
  bar.addEventListener('click', e => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    if (b.dataset.m === 'nudge') return sendNudge();
    if (b.dataset.m === 'emo') return popup(b, `<div class="emogrid">${PICK.map(x => `<button type="button" data-v="${x}" title="${esc(typedFor.get(x) || '')}">${x}</button>`).join('')}</div>`, insert);
    if (b.dataset.m === 'wink') return popup(b, `<div class="winklist">${WINKS.map(w => `<button type="button" data-v="${w.id}"><span>${w.emo}</span>${esc($t(w.label))}</button>`).join('')}</div>`, playWink);
  });
}

// ---------- toasts: someone on the team starts or finishes a job ----------
export function toast(name, seed, text) {
  let box = document.getElementById('mtoasts');
  if (!box) { box = document.createElement('div'); box.id = 'mtoasts'; document.body.appendChild(box); }
  // beside the chat panel when it's docked on the right, so the toast never covers the conversation
  const r = aside()?.getBoundingClientRect();
  box.style.right = r && r.width && r.right > innerWidth - 40 && r.left > 300 ? `${innerWidth - r.left + 16}px` : '';
  const t = document.createElement('div');
  t.className = 'mtoast';
  t.setAttribute('role', 'status');
  t.innerHTML = `<div class="tbar">TerminalOS<button type="button" aria-label="${esc($t('Close'))}">✕</button></div><div class="tbody">${dp(name, seed)}<div><b>${esc(name)}</b><span>${esc(text)}</span></div></div>`;
  box.appendChild(t);
  while (box.children.length > 3) box.firstElementChild.remove();
  if (!calm()) t.animate([{ transform: 'translateY(40px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.8,.3,1)' });
  const bye = () => {
    if (!t.isConnected) return;
    if (calm()) return t.remove();
    t.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(20px)' }], { duration: 220, easing: 'ease-in' }).onfinish = () => t.remove();
  };
  t.querySelector('button').onclick = bye;
  let timer = setTimeout(bye, 6000);
  t.onmouseenter = () => clearTimeout(timer);
  t.onmouseleave = () => { timer = setTimeout(bye, 2500); };
}

// ---------- the "Manager" contact at the top of the team list opens the chat ----------
document.getElementById('teamList')?.addEventListener('click', e => {
  if (!e.target.closest('.mgr-row')) return;
  e.stopPropagation();
  document.querySelector('aside header [data-tab="chat"]')?.click();
}, true);

initBar();
setContact({ name: $t('Manager'), note: $t('Briefs the team and splits the work'), dp: MANAGER_DP });
