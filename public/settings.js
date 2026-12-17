// The ⚙ menu (own window, hotkey, notifications, start with Windows / open at login on a Mac, installing a new build) and the notifications
// themselves: the server sends 'notify' when an answer lands or Claude needs a yes, and the page
// shows it only while you are looking elsewhere. With no page open, the tray shows it instead.
import { events } from '/events.js';

const TOKEN = window.CLAUDEOS_TOKEN;
const btn = document.getElementById('settingsBtn');
const menu = document.getElementById('settingsMenu');
let settings = null, update = null;

async function api(path, body) {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'x-claudeos-token': TOKEN },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return res.json().catch(() => ({ error: `HTTP ${res.status}` }));
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const desktopShell = document.documentElement.dataset.desktop === 'true';
const canNotify = !desktopShell && 'Notification' in window;
const langName = l => (l === 'es' ? 'Español' : 'English');

function draw() {
  const s = settings;
  if (!s) return;
  const mac = s.platform === 'darwin';
  const os = mac ? 'macOS' : 'Windows', tray = mac ? 'menu bar' : 'tray';
  const perm = canNotify ? Notification.permission : 'denied';
  const notifyNote = !s.notify ? 'Off'
    : s.desktop ? 'Native desktop notifications while TerminalOS is in the background'
    : perm === 'granted' ? 'When an answer lands or Claude needs your OK while you are elsewhere'
    : perm === 'default' ? `<button type="button" class="btn mini" data-act="allow">${$t.h('Allow in this window')}</button> (otherwise only the ${tray} shows them)`
    : `Blocked by the browser: only the ${tray} shows them`;
  const hk = !s.hotkey ? 'Off'
    : !s.tray ? (mac ? 'Works in the TerminalOS app (the menu bar icon listens for it)' : 'Works in ClaudeOS.exe (the tray listens for it)')
    : s.hotkeyOk === false ? `<b class="bad">${$t.h('Another app already uses {}.', esc(s.hotkey))}</b> Pick another.`
    : s.hotkeyOk ? `Press ${esc(s.hotkey)} anywhere to bring TerminalOS back` : 'Setting up…';
  menu.innerHTML = `
    ${s.desktop ? `<div class="row"><b>TerminalOS Desktop</b><span>${$t.h('Dedicated app window · close to {} · Quit from the {} menu{}', tray, tray, mac ? ' or ⌘Q' : '')}</span></div>` : `<label><input type="checkbox" data-set="appWindow" ${s.appWindow ? 'checked' : ''}> <b>${$t.h('Open in its own window')}</b><span>${$t.h('An app window ({}) instead of a browser tab', mac ? 'Chrome, Edge or Brave' : 'Edge or Chrome')}</span></label>`}
    <label><input type="checkbox" data-set="notify" ${s.notify ? 'checked' : ''}> <b>${$t.h('Notifications')}</b><span>${notifyNote}</span></label>
    <div class="row"><b>${$t.h('Look')}</b><select id="themePick" title="${$t.a('Light (Aero) or dark')}">${['system', 'light', 'dark'].map(t => `<option value="${t}"${theme() === t ? ' selected' : ''}>${{ dark: 'Dark', light: 'Light', system: `Same as ${os}` }[t]}</option>`).join('')}</select><span>${$t.h('Light sky and glass, or dark night sky')}</span></div>
    <div class="row"><b>${$t.h('Language')}</b><select id="langPick" title="${$t.a('The interface and Claude\'s answers')}">${[['auto', `Same as ${os} (${langName(window.I18N?.system)})`], ['en', 'English'], ['es', 'Español']].map(([v, l]) => `<option value="${v}"${(s.lang || 'auto') === v ? ' selected' : ''}>${l}</option>`).join('')}</select><span>${$t.h('The interface and Claude\'s answers. Español is Latin American Spanish')}</span></div>
    <div class="row"><b>${$t.h('View')}</b><select id="viewPick" title="${$t.a('Simple: the brain and the chat. Advanced: also the operations panels, live log, Activity, Terminal, Git and Benchmark')}">${['simple', 'advanced'].map(v => `<option value="${v}"${view() === v ? ' selected' : ''}>${{ simple: 'Simple', advanced: 'Advanced' }[v]}</option>`).join('')}</select><span>${view() === 'simple' ? $t('The brain and the chat. Advanced adds the team panels, live log, Terminal and Git') : $t('Everything: team panels, live log, Activity, Terminal, Git and Benchmark')}</span></div>
    <div class="row"><b>${$t.h('Hotkey')}</b><input type="text" id="hotkeyInput" value="${esc(s.hotkey)}" placeholder="${$t.a('Off')}" spellcheck="false" title="${$t.a('Like {}. Empty turns it off. Click it and press the keys.', mac ? 'Cmd+Option+O or Cmd+Shift+K' : 'Ctrl+Alt+O or Ctrl+Shift+K')}"><span>${hk}</span></div>
    ${updateRow()}
    <label class="${s.canStartAtLogin ? '' : 'off'}"><input type="checkbox" data-set="startAtLogin" ${s.startAtLogin ? 'checked' : ''} ${s.canStartAtLogin ? '' : 'disabled'}> <b>${mac ? $t('Open at login') : $t('Start with Windows')}</b><span>${s.canStartAtLogin ? (mac ? $t('Starts in the menu bar when you log in (System Settings → General → Login Items)') : $t('In the tray when you sign in, no window until you ask')) : mac ? $t('Works in the TerminalOS app') : $t('Works in ClaudeOS.exe')}</span></label>`;
}

// a new build beside ClaudeOS.exe (Claude makes it with npm run build:exe -- dist/ClaudeOS.new.exe),
// and the build before this one (TerminalOS.old.exe), to go back to
function updateRow() {
  const u = update;
  if (!u) return '';
  if (u.phase === 'disabled' || u.disabled) return `<div class="row"><b>${$t.h('Updates')}</b><span>${u.version ? ($t('Running {}.', esc(u.version)) + ' ') : ''}${esc(u.note || $t('In-app updates are off on macOS. To update: git pull in the TerminalOS folder, then npm run build:desktop and copy the new app to Applications.'))}</span></div>`;
  if (u.desktop) {
    const note = u.pending ? 'Waiting for working chats to finish before restarting…'
      : u.phase === 'checking' ? 'Checking for a new release…'
      : u.phase === 'downloading' ? `Downloading… ${Number(u.percent) || 0}%`
      : u.ready ? `Version ${esc(u.ready.build)} is ready.`
      : u.phase === 'available' && u.available ? $t('Version {} is available.', esc(u.available))
      : u.error ? `Could not check for updates: ${esc(u.error)}`
      : u.phase === 'development' ? 'Development build. Install a packaged release to receive updates.'
      : u.phase === 'current' ? 'You have the latest published release.'
      : 'Updates come from TerminalOS releases on GitHub.';
    const busy = ['checking', 'downloading', 'development'].includes(u.phase);
    const pending = u.pending === 'rollback' ? ' Going back as soon as every chat is done…' : u.pending ? ' Installing as soon as every chat is done…' : '';
    const back = u.previous && !u.pending ? `<div class="row"><b>${$t.h('Roll back')}</b><span>${$t.h('Go back to {}. {}', esc(u.previous.version), u.version ? $t('{} is kept, so updating again brings it back.', esc(u.version)) : '')} <button type="button" class="btn mini" data-act="rollback">${$t.h('Roll back')}</button></span></div>` : '';
    return `<div class="row"><b>${$t.h('Desktop updates')}</b><span>${u.version ? ($t('Running {}.', esc(u.version)) + ' ') : ''}${note}${pending} <button type="button" class="btn mini" data-act="update" ${busy || u.pending ? 'disabled' : ''}>${u.ready ? $t('Restart to update') : u.phase === 'available' && u.available ? $t('Update to {}', esc(u.available)) : $t('Check for updates')}</button>${u.pending ? (' <button type="button" class="btn mini" data-act="update-cancel">' + $t.h('Cancel') + '</button>') : ''}</span></div>${back}`;
  }
  const when = t => { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
  const name = f => f.build ? `build ${esc(f.build)}` : `the build from ${when(f.built)}`;
  if (!u.canUpdate) return `<div class="row"><b>${$t.h('Update')}</b><span>${$t.h('ClaudeOS.exe installs new builds of itself and can roll back; from the app folder, restart node server.mjs')}</span></div>`;
  const now = `Running build ${esc(u.build)}.`;
  const note = u.pending ? `${now} ${u.pending === 'rollback' ? 'Rolling back' : 'Restarting to update'} as soon as every chat is done… <button type="button" class="btn mini" data-act="update-cancel">${$t.h('Cancel')}</button>`
    : u.ready ? `${now} A new build is ready (${name(u.ready)}). <button type="button" class="btn mini primary" data-act="update">${$t.h('Restart to update')}</button>`
    : `${now} Up to date. <button type="button" class="btn mini" data-act="update" disabled title="${$t.a('No new build beside ClaudeOS.exe yet. Ask Claude to build one.')}">${$t.h('Restart to update')}</button>`;
  const back = !u.previous || u.pending ? ''
    : `<div class="row"><b>${$t.h('Roll back')}</b><span>${$t.h('Go back to {}. This build is kept, so Restart to update brings it back.', name(u.previous))} <button type="button" class="btn mini" data-act="rollback" ${u.ready ? 'disabled title="Install or delete the waiting new build first"' : ''}>${$t.h('Roll back')}</button></span></div>`;
  return `<div class="row"><b>${$t.h('Update')}</b><span>${note}</span></div>${back}`;
}
// the server keeps the language (Claude answers in it too); Auto needs the language this system shows
function language(s) {
  if (!s || s.error || !window.I18N) return;
  if (s.systemLang !== window.I18N.system) api('/api/settings', { systemLang: window.I18N.system });
  window.I18N.sync(s.language);
}
async function load() {
  [settings, update] = await Promise.all([api('/api/settings'), api('/api/update')]);
  language(settings);
  btn.classList.toggle('ping', !!update?.ready);
  draw();
}
async function change(patch) {
  const r = await api('/api/settings', patch);
  if (r.error) { alert(r.error); return load(); }
  settings = r; draw();
}

btn.addEventListener('click', e => { e.stopPropagation(); menu.hidden = !menu.hidden; if (!menu.hidden) load(); });
document.addEventListener('click', e => { if (!menu.hidden && !menu.contains(e.target) && e.target !== btn) menu.hidden = true; });
menu.addEventListener('change', e => {
  if (e.target.id === 'themePick') { setTheme(e.target.value); return; }
  if (e.target.id === 'langPick') { api('/api/settings', { lang: e.target.value }).then(r => { if (r.error) return alert(r.error); settings = r; language(r); }); return; }
  if (e.target.id === 'viewPick') { setView(e.target.value); draw(); return; }
  const k = e.target.dataset.set;
  if (!k) return;
  change({ [k]: e.target.checked });
  if (!settings?.desktop && k === 'notify' && e.target.checked && canNotify && Notification.permission === 'default') Notification.requestPermission().then(draw);
});
menu.addEventListener('click', e => {
  if (e.target.dataset.act === 'allow') Notification.requestPermission().then(draw);
  if (e.target.dataset.act === 'update') api('/api/update', {}).then(r => { if (r.error) alert(r.error); load(); });
  if (e.target.dataset.act === 'rollback' && confirm(update?.desktop && update.previous ? $t('Go back to TerminalOS {}? TerminalOS closes, installs it and opens again. Chats that are working finish their turn first.', update.previous.version) : $t('Restart TerminalOS into the previous build? Chats that are working finish their turn first.'))) api('/api/update', { rollback: true }).then(r => { if (r.error) alert(r.error); load(); });
  if (e.target.dataset.act === 'update-cancel') api('/api/update', { cancel: true }).then(load);
});
// the hotkey box records the keys you press, so you don't have to spell them
menu.addEventListener('keydown', e => {
  if (e.target.id !== 'hotkeyInput') return;
  if (e.key === 'Tab') return;
  e.preventDefault();
  if (e.key === 'Escape') { menu.hidden = true; return; }
  if (e.key === 'Backspace' || e.key === 'Delete') { e.target.value = ''; return change({ hotkey: '' }); }
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;
  const key = e.code === 'Space' ? 'Space' : /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : /^Digit\d$/.test(e.code) ? e.code.slice(5) : /^F\d+$/.test(e.code) ? e.code : '';
  const mac = settings?.platform === 'darwin';
  const mods = mac ? [e.ctrlKey && 'Ctrl', e.metaKey && 'Cmd', e.altKey && 'Option', e.shiftKey && 'Shift'].filter(Boolean)
    : [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Win'].filter(Boolean);
  if (!key || !mods.length) return;
  e.target.value = [...mods, key].join('+');
  change({ hotkey: e.target.value });
});
events.addEventListener('settings', () => { if (!menu.hidden) load(); });

// ---------- notifications ----------
// the browser asks once, on your first click, so they work without visiting the menu
document.addEventListener('pointerdown', function ask() {
  document.removeEventListener('pointerdown', ask);
  if (settings?.desktop) return;
  if (canNotify && Notification.permission === 'default') Notification.requestPermission();
});
// Load desktop capabilities before the first interaction, including native notification ownership.
api('/api/settings').then(s => { settings = s; language(s); }).catch(() => {});
events.addEventListener('notify', e => {
  const n = JSON.parse(e.data);
  if (!document.hidden && document.hasFocus()) return; // you are looking at it already
  if (!canNotify || Notification.permission !== 'granted') return;
  const note = new Notification(n.title, { body: n.body, icon: '/favicon.png', tag: n.chat || 'claudeos' });
  note.onclick = () => {
    window.focus();
    note.close();
    if (n.chat && !n.chat.startsWith('emp-')) api('/api/chats/open', { id: n.chat });
  };
});

// ---------- restarts and updates ----------
// The server says which start it is. A page from an earlier start reloads (its token no longer
// works), which is also how the page follows TerminalOS into a new build.
let boot = null;
events.addEventListener('hello', e => {
  const h = JSON.parse(e.data);
  if (boot && h.boot !== boot) { location.reload(); return; }
  boot = h.boot;
  const u = h.updated;
  if (!u) return;
  const key = 'claudeos-updated-' + u.at;
  try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch { /* show it anyway */ }
  const t = document.createElement('div');
  t.className = 'toast';
  const back = u.kind === 'rollback';
  t.textContent = u.ok ? (back ? (u.version ? $t('TerminalOS went back to {} (build {})', u.version, u.to) : $t('TerminalOS rolled back to build {} (Restart to update in ⚙ brings {} back)', u.to, u.from)) : `TerminalOS updated to ${u.version ? `${u.version} (build ${u.to})` : $t('build {}', u.to)}`)
    : u.kind === 'install' || u.version ? $t('The installer failed, so TerminalOS stayed on build {} (see update.log in your TerminalOS data folder)', u.to)
    : $t('The {} build didn\'t start, so TerminalOS stayed on build {} (see update.log in your TerminalOS data folder)', back ? 'previous' : 'new', u.to);
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 8000);
});
// a build Claude just made shows as a dot on ⚙; a newer release opens the card below
function seen(u) {
  if (!u || u.error) return;
  update = u;
  btn.classList.toggle('ping', !!u.ready || u.phase === 'available');
  if (!menu.hidden) draw();
  offerUpdate(u);
}
setInterval(async () => {
  if (document.hidden) return;
  seen(await api('/api/update').catch(() => null));
}, 20000);
api('/api/update').then(seen, () => {});

// ---------- a newer release ----------
// The desktop app checks GitHub on its own (desktop/main.cjs); a newer release opens this card with
// its notes. Later: not again until TerminalOS starts again. Skip this version: not for this version
// at all. Check for updates (⚙ or the tray) shows it again either way.
const SKIP = 'claudeos.update.skip', LATER = 'claudeos.update.later', ASKED = 'claudeos.update.asked';
const kept = (store, key) => { try { return store.getItem(key); } catch { return null; } };
const keep = (store, key, value) => { try { store.setItem(key, value); } catch { /* shown again next time */ } };
let card = null;
function offerUpdate(u) {
  if (!u.desktop || u.phase !== 'available' || !u.available || u.pending || u.downloadThenInstall) { if (card && u.phase !== 'available') closeCard(); return; }
  if (card) return;
  const asked = u.manual && u.checkedAt && String(u.checkedAt) !== kept(sessionStorage, ASKED);
  if (!asked && (kept(localStorage, SKIP) === u.available || kept(sessionStorage, LATER) === u.available)) return;
  if (asked) keep(sessionStorage, ASKED, String(u.checkedAt));
  card = document.createElement('div');
  card.className = 'modal update-offer';
  card.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="updTitle">
    <h2 id="updTitle">${$t.h('TerminalOS {} is available', esc(u.available))}</h2>
    <p class="sub">${u.version ? $t.h('You have {}.', esc(u.version)) + ' ' : ''}${$t.h('Updating closes TerminalOS once every chat is done, installs the new version and opens it again.')}</p>
    ${u.notes ? `<div class="upd-notes"><b>${$t.h('What\'s new')}</b><div class="upd-text"></div></div>` : ''}
    <div class="actions"><button type="button" class="btn" data-upd="skip">${$t.h('Skip this version')}</button><button type="button" class="btn" data-upd="later">${$t.h('Later')}</button><button type="button" class="btn primary" data-upd="now">${$t.h('Update now')}</button></div>
  </div>`;
  if (u.notes) card.querySelector('.upd-text').textContent = u.notes;
  card.addEventListener('click', e => {
    const act = e.target.closest('[data-upd]')?.dataset.upd || (e.target === card ? 'later' : '');
    if (act) answer(act, u.available);
  });
  card.addEventListener('keydown', e => { if (e.key === 'Escape') answer('later', u.available); });
  document.body.appendChild(card);
  card.querySelector('[data-upd="now"]').focus();
}
function closeCard() { card?.remove(); card = null; }
async function answer(act, version) {
  closeCard();
  if (act === 'skip') return keep(localStorage, SKIP, version);
  if (act === 'later') return keep(sessionStorage, LATER, version);
  const r = await api('/api/update', {}).catch(error => ({ error: error.message }));
  if (r.error) { alert(r.error); return; }
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = $t('Downloading TerminalOS {}. It installs and opens again once every chat is done.', version);
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 8000);
  seen(await api('/api/update').catch(() => null));
}

// ---------- theme ----------
// kept in this window's storage; the page sets it before it draws (index.html), so it never flashes
function theme() { try { return localStorage.getItem('claudeos.theme') || 'system'; } catch { return 'system'; } }
const systemLight = matchMedia('(prefers-color-scheme: light)');
function applyTheme() {
  const t = theme();
  document.documentElement.dataset.theme = t === 'system' ? (systemLight.matches ? 'light' : 'dark') : t;
}
function setTheme(t) {
  try { localStorage.setItem('claudeos.theme', t); } catch { /* this time only */ }
  applyTheme();
}
systemLight.addEventListener('change', applyTheme);

// ---------- view ----------
// Simple (the default): the brain and the chat. Advanced: the operations layout with every panel and tab.
function view() { try { return localStorage.getItem('claudeos.view') || 'simple'; } catch { return 'simple'; } }
function setView(v) {
  try { localStorage.setItem('claudeos.view', v); } catch { /* this time only */ }
  document.documentElement.dataset.view = v;
  // leave the advanced layout's chat overlay, and come back from a tab Simple doesn't show
  document.body.classList.remove('ops-chat');
  const toggle = document.getElementById('opsChatToggle');
  if (toggle) { toggle.setAttribute('aria-expanded', 'false'); toggle.textContent = $t('Open chat'); }
  const open = document.querySelector('aside header button[aria-selected="true"]');
  if (v === 'simple' && open && getComputedStyle(open).display === 'none') document.querySelector('aside header [data-tab="chat"]').click();
}
