const { app, BrowserWindow, Menu, Tray, Notification, globalShortcut, shell, dialog, screen, session } = require('electron');
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { externalUrl, appNavigation, benchWatchUrl, chatWindowUrl, windowBounds, backendSpec, installerPath } = require('./policy.cjs');

const dataDir = path.resolve(process.env.CLAUDEOS_HOME || path.join(os.homedir(), '.claudeos'));
fs.mkdirSync(dataDir, { recursive: true });
app.setPath('userData', path.join(dataDir, 'desktop'));
const MAC = process.platform === 'darwin';
if (process.platform === 'win32') app.setAppUserModelId('com.claudeos.desktop');
app.setName('ClaudeOS');
const logFile = path.join(dataDir, 'desktop.log');
try {
  if (fs.statSync(logFile).size > 5 * 1024 * 1024) {
    fs.rmSync(`${logFile}.previous`, { force: true });
    fs.renameSync(logFile, `${logFile}.previous`);
  }
} catch {}
function log(message) { try { fs.appendFileSync(logFile, `${new Date().toISOString()} ${message}\n`); } catch {} }
let win, tray, backend, readyTimer, stopping = false, stopped = false, fatalShown = false, appUrl;
let settings = { hotkey: MAC ? 'Cmd+Option+O' : 'Ctrl+Alt+O', notify: true }, hotkeyOk = false;
let updater, updateState = { phase: 'idle', ready: null, pending: false };
const boundsFile = path.join(dataDir, 'desktop-window.json');
// Windows: the .ico everywhere. macOS: the app bundle's .icns is the Dock and window icon, and the menu
// bar gets a small PNG (trayIcon.png, with trayIcon@2x.png beside it for Retina screens).
const assets = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', 'assets');
const icon = MAC ? path.join(assets, 'trayIcon@2x.png') : path.join(assets, 'icon.ico');
const trayIcon = MAC ? path.join(assets, 'trayIcon.png') : icon;
const smokeFile = process.env.CLAUDEOS_DESKTOP_SMOKE;

function send(type, value = {}, id) {
  if (backend?.connected) backend.send({ type, value, ...(id == null ? {} : { id }) }, error => { if (error) log(`IPC: ${error.message}`); });
}
function showWindow() {
  if (!win || win.isDestroyed()) return;
  if (MAC) app.dock?.show();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
function openExternal(url) {
  const safe = externalUrl(url);
  if (safe) shell.openExternal(safe).catch(error => log(`Opening external link failed: ${error.message}`));
}
function fatal(message) {
  log(message);
  if (fatalShown || stopping) return;
  fatalShown = true;
  if (smokeFile) fs.writeFileSync(smokeFile, JSON.stringify({ ok: false, error: message }));
  else dialog.showErrorBox('TerminalOS could not start', `${message}\n\nDetails: ${logFile}`);
  app.quit();
}
function configure(next) {
  settings = { ...settings, ...next };
  globalShortcut.unregisterAll();
  const accelerator = String(settings.hotkey || '').replace(/\bCtrl\b/g, 'Control').replace(/\bWin\b/g, 'Super');
  try { hotkeyOk = !!accelerator && globalShortcut.register(accelerator, showWindow); } catch { hotkeyOk = false; }
}
// macOS: a login item can't pass --background, so "Open at login" is a LaunchAgent of the user's that
// opens the app with it: TerminalOS starts in the menu bar only, with no window or Dock icon until asked.
// It shows in System Settings → General → Login Items under "Allow in the Background".
const launchAgent = path.join(os.homedir(), 'Library', 'LaunchAgents', 'com.claudeos.desktop.login.plist');
const appBundle = () => path.resolve(process.execPath, '..', '..', '..');
const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function setMacLogin(on) {
  if (!on) { fs.rmSync(launchAgent, { force: true }); return; }
  fs.mkdirSync(path.dirname(launchAgent), { recursive: true });
  fs.writeFileSync(launchAgent, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.claudeos.desktop.login</string>
  <key>ProgramArguments</key><array><string>/usr/bin/open</string><string>-a</string><string>${xml(appBundle())}</string><string>--args</string><string>--background</string></array>
  <key>RunAtLoad</key><true/>
  <key>AssociatedBundleIdentifiers</key><string>com.claudeos.desktop</string>
</dict></plist>
`);
}
const macLoginOn = () => { try { return fs.readFileSync(launchAgent, 'utf8').includes(xml(appBundle())); } catch { return false; } };
const loginOptions = () => ({ path: process.execPath, args: ['--background'] });
function desktopSettings() {
  return { desktop: true, appWindow: true, tray: !!tray, hotkeyOk, platform: process.platform,
    startAtLogin: app.isPackaged && (MAC ? macLoginOn() : app.getLoginItemSettings(loginOptions()).openAtLogin),
    canStartAtLogin: app.isPackaged && ['win32', 'darwin'].includes(process.platform) };
}
function saveWindow() {
  if (!win || win.isDestroyed()) return;
  try { fs.writeFileSync(boundsFile, JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch (error) { log(`Saving window: ${error.message}`); }
}
function createWindow() {
  let saved;
  try { saved = JSON.parse(fs.readFileSync(boundsFile, 'utf8')); } catch {}
  win = new BrowserWindow({ ...windowBounds(saved, screen.getAllDisplays()), minWidth: 900, minHeight: 640,
    title: 'TerminalOS', icon, show: false, backgroundColor: '#101019', autoHideMenuBar: true,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true,
      allowRunningInsecureContent: false, webviewTag: false, navigateOnDragDrop: false, spellcheck: true } });
  win.webContents.setWindowOpenHandler(({ url }) => {
    // a benchmark contestant's live view opens as its own window, on the left half of the screen
    if (benchWatchUrl(url, appUrl)) {
      const area = screen.getDisplayMatching(win.getBounds()).workArea;
      return { action: 'allow', overrideBrowserWindowOptions: { x: area.x, y: area.y, width: Math.floor(area.width / 2), height: area.height,
        title: 'TerminalOS benchmark', icon, backgroundColor: '#101019', autoHideMenuBar: true,
        webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, navigateOnDragDrop: false } } };
    }
    // a chat in a window of its own, on the right half of the screen, to watch beside the main window
    if (chatWindowUrl(url, appUrl)) {
      const area = screen.getDisplayMatching(win.getBounds()).workArea;
      return { action: 'allow', overrideBrowserWindowOptions: { x: area.x + Math.floor(area.width / 2), y: area.y, width: Math.floor(area.width / 2), height: area.height,
        minWidth: 420, minHeight: 480, title: 'TerminalOS chat', icon, backgroundColor: '#101019', autoHideMenuBar: true,
        webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, navigateOnDragDrop: false, spellcheck: true } } };
    }
    openExternal(url); return { action: 'deny' };
  });
  // a viewer window may not open further windows or leave its page
  win.webContents.on('did-create-window', child => {
    child.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
    child.webContents.on('will-navigate', (event, url) => { if (!benchWatchUrl(url, appUrl) && !chatWindowUrl(url, appUrl)) { event.preventDefault(); openExternal(url); } });
    child.webContents.on('will-attach-webview', event => event.preventDefault());
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (appNavigation(url, appUrl)) return;
    event.preventDefault(); openExternal(url);
  });
  win.webContents.on('will-redirect', (event, url, _inPlace, isMainFrame) => { if (isMainFrame !== false && !appNavigation(url, appUrl)) event.preventDefault(); });
  win.webContents.on('will-attach-webview', event => event.preventDefault());
  win.webContents.on('render-process-gone', (_event, details) => {
    log(`Window renderer stopped: ${details.reason}`);
    if (!stopping && details.reason !== 'clean-exit') {
      dialog.showMessageBox({ type: 'error', message: 'The TerminalOS window stopped responding.', detail: 'Agent sessions are still running. Reload the window to reconnect.', buttons: ['Reload', 'Quit'], defaultId: 0 })
        .then(({ response }) => response === 0 ? win?.reload() : app.quit());
    }
  });
  win.on('close', event => { saveWindow(); if (!stopping) { event.preventDefault(); win.hide(); } });
  win.once('ready-to-show', () => {
    if (saved?.maximized) win.maximize();
    if (!process.argv.includes('--background') && !process.env.CLAUDEOS_NO_OPEN) showWindow();
  });
  win.loadURL(appUrl).catch(error => fatal(error.message));
  if (smokeFile) win.webContents.once('did-finish-load', () => runSmoke().catch(error => {
    fs.writeFileSync(smokeFile, JSON.stringify({ ok: false, error: error.stack })); app.quit();
  }));
}
function pushUpdate(patch) { updateState = { ...updateState, ...patch }; send('desktop-update-state', updateState); }
// macOS: electron-updater's Mac support (Squirrel.Mac) only takes Apple-signed apps, so the Mac app has
// its own, with the same events and methods: the same GitHub releases, its own .dmg (and the .sha256
// beside it) for this Mac's architecture, checked before it counts as downloaded. Installing is
// installLocal(): swap the app bundle once TerminalOS has quit, reopen it, put the old one back if it fails.
const RELEASES = 'https://api.github.com/repos/DesertDayDream/ClaudeOS/releases/latest';
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
function macUpdater() {
  const { EventEmitter } = require('node:events');
  const u = new EventEmitter();
  const dir = path.join(dataDir, 'updates');
  let found = null, file = null;
  const get = async url => { const r = await fetch(url, { headers: { 'user-agent': 'TerminalOS', accept: 'application/vnd.github+json' } }); if (!r.ok) throw new Error(`GitHub answered ${r.status}`); return r; };
  u.checkForUpdates = async () => {
    u.emit('checking-for-update');
    const rel = await (await get(RELEASES)).json();
    const version = String(rel.tag_name || '').replace(/^v/, '');
    const name = `ClaudeOS-${version}-${process.arch}.dmg`;
    const dmg = rel.assets?.find(a => a.name === name), sum = rel.assets?.find(a => a.name === `${name}.sha256`);
    // a release without a Mac build (or not newer) leaves this Mac where it is
    if (!dmg || !sum || !newer(version, app.getVersion())) { u.emit('update-not-available'); return; }
    found = { version, name, url: dmg.browser_download_url, size: dmg.size, sumUrl: sum.browser_download_url };
    u.emit('update-available', { version, releaseNotes: rel.body || '' });
  };
  u.downloadUpdate = async () => {
    if (!found) throw new Error('No update to download.');
    const want = (await (await get(found.sumUrl)).text()).trim().split(/\s+/)[0];
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, found.name), part = `${target}.part`;
    const r = await get(found.url);
    const hash = require('node:crypto').createHash('sha256'), out = fs.createWriteStream(part);
    let got = 0, last = -1;
    for await (const chunk of r.body) {
      hash.update(chunk); got += chunk.length;
      if (!out.write(chunk)) await new Promise(ok => out.once('drain', ok));
      const percent = found.size ? (got / found.size) * 100 : 0;
      if (Math.floor(percent) !== last) { last = Math.floor(percent); u.emit('download-progress', { percent }); }
    }
    await new Promise((ok, fail) => out.end(err => err ? fail(err) : ok()));
    if (hash.digest('hex') !== want) { fs.rmSync(part, { force: true }); throw new Error('The download did not match its checksum. Try again.'); }
    fs.renameSync(part, target);
    file = target;
    u.emit('update-downloaded', { version: found.version, file });
  };
  u.quitAndInstall = () => { if (file) installLocal(file).then(() => app.quit(), error => pushUpdate({ phase: 'error', error: error.message, pending: false })); };
  return u;
}
function configureUpdates() {
  if (!app.isPackaged) { pushUpdate({ phase: 'development', canUpdate: false }); return; }
  const { autoUpdater } = MAC ? { autoUpdater: macUpdater() } : require('electron-updater');
  updater = autoUpdater;
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.logger = { info: log, warn: log, error: log, debug() {} };
  updater.on('checking-for-update', () => pushUpdate({ phase: 'checking', error: null }));
  updater.on('update-not-available', () => pushUpdate({ phase: 'current', error: null }));
  updater.on('error', error => pushUpdate({ phase: 'error', error: error.message, pending: false }));
  // the page shows the new version in its own card (public/settings.js), with the release notes;
  // while the window is in the tray, a notification says so too (once per version)
  updater.on('update-available', info => {
    pushUpdate({ phase: 'available', available: info.version, notes: releaseNotes(info.releaseNotes), error: null });
    if (announced !== info.version) { announced = info.version; notify({ title: `TerminalOS ${info.version} is available`, body: 'Open TerminalOS to see what is new and update.' }); }
  });
  updater.on('download-progress', progress => pushUpdate({ phase: 'downloading', percent: Math.round(progress.percent) }));
  updater.on('update-downloaded', info => pushUpdate({ phase: 'downloaded', ready: { build: info.version, built: Date.now(), ...(info.file ? { file: info.file } : {}) }, error: null }));
}
// manual: asked for (tray, ⚙), so the page shows even a version it was told to skip or show later
function checkUpdates(manual = false) {
  if (!updater || ['checking', 'downloading'].includes(updateState.phase) || updateState.ready) return;
  pushUpdate({ manual, checkedAt: Date.now() });
  updater.checkForUpdates().catch(error => pushUpdate({ phase: 'error', error: error.message }));
}
function downloadUpdate() {
  if (!updater || updateState.phase !== 'available') return;
  pushUpdate({ phase: 'downloading', percent: 0 });
  updater.downloadUpdate().catch(error => pushUpdate({ phase: 'error', error: error.message, pending: false }));
}
// on its own: half a minute after start, then every few hours
const FIRST_CHECK = 30e3, CHECK_EVERY = 4 * 3600e3;
let announced = null;
function scheduleUpdateChecks() {
  if (!updater) return;
  const next = delay => setTimeout(() => { checkUpdates(); next(CHECK_EVERY); }, delay).unref?.();
  next(FIRST_CHECK);
}
// release notes as plain text: electron-updater hands GitHub's as HTML (or a list of them), the Mac one as markdown
function releaseNotes(notes) {
  const text = Array.isArray(notes) ? notes.map(n => n?.note || '').join('\n\n') : String(notes || '');
  return text.replace(/<br\s*\/?>|<\/(p|li|h\d|div)>/gi, '\n').replace(/<li[^>]*>/gi, '• ').replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000);
}
// Installing a local build (update_app with an installer): once the backend has stopped and this
// process has quit, a hidden PowerShell ends anything still running from the install folder (a memory
// server another Claude session started holds its files), runs the installer silently over this install,
// and opens TerminalOS again. A failed install is marked in update.json, so the next start says so.
const INSTALL_SCRIPT = `
$ErrorActionPreference = 'Stop'
function Log($s) { Add-Content -Path $env:U_LOG -Value ("{0:HH:mm:ss} {1}" -f (Get-Date), $s) }
function Mark($status) { try { $m = Get-Content -Raw -LiteralPath $env:U_MARK | ConvertFrom-Json; $m.status = $status; $m | ConvertTo-Json | Set-Content -LiteralPath $env:U_MARK } catch { Log "could not mark: $_" } }
try {
  Log "installing $env:U_SETUP; waiting for TerminalOS (pid $env:U_PID) to quit"
  try { Wait-Process -Id ([int]$env:U_PID) -Timeout 30 -ErrorAction Stop } catch { Stop-Process -Id ([int]$env:U_PID) -Force -ErrorAction SilentlyContinue }
  $dir = $env:U_DIR.TrimEnd('\') + '\'
  Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($dir, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Log "ending $($_.Name) ($($_.Id))"; Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 500
  $p = Start-Process -FilePath $env:U_SETUP -ArgumentList '/S', '--updated' -PassThru -Wait
  if ($p.ExitCode -ne 0) { Log "the installer exited with $($p.ExitCode)"; Mark 'failed' } else { Log 'installed' }
} catch { Log ("install failed: " + $_); Mark 'failed' }
if (Test-Path -LiteralPath $env:U_EXE) { Start-Process -FilePath $env:U_EXE } else { Log "$env:U_EXE is missing; run the installer by hand: $env:U_SETUP" }
`;
// Started through WMI, so the runner belongs to no job of ours and outlives this process even when
// TerminalOS was started from a terminal or sandbox. WMI passes no environment: the script sets the
// settings this app was started with (data folder, port), so TerminalOS opens again with them.
// macOS: the same job as INSTALL_SCRIPT for a .dmg. Once this process has quit: copy the app out of the
// .dmg, check it is a whole TerminalOS (signature intact, our bundle id), swap it in for the running one,
// open it, and if its backend doesn't answer within a minute put the old app back and open that. A failed
// install is marked in update.json, so the next start says so.
const MAC_INSTALL_SCRIPT = `#!/bin/sh
log() { printf '%s %s\\n' "$(date +%H:%M:%S)" "$1" >> "$U_LOG"; }
mark() { /usr/bin/sed -i '' 's/"status":"[a-z]*"/"status":"'"$1"'"/' "$U_MARK" 2>/dev/null; }
fail() { log "install failed: $1"; mark failed; [ -n "$MNT" ] && /usr/bin/hdiutil detach -quiet "$MNT"; rm -rf "$STAGE"; /usr/bin/open "$U_APP"; exit 1; }
log "installing $U_SETUP over $U_APP; waiting for TerminalOS (pid $U_PID) to quit"
i=0; while kill -0 "$U_PID" 2>/dev/null; do i=$((i+1)); [ $i -gt 60 ] && kill -9 "$U_PID" 2>/dev/null; sleep 0.5; done
STAGE="$U_DATA/updates/stage"; OLD="$U_DATA/updates/ClaudeOS-previous.app"
rm -rf "$STAGE" "$OLD"; mkdir -p "$STAGE"
MNT=$(/usr/bin/mktemp -d "$STAGE/mnt.XXXXXX") || fail "no folder to open the dmg in"
/usr/bin/hdiutil attach -nobrowse -readonly -noverify -quiet -mountpoint "$MNT" "$U_SETUP" || fail "could not open $U_SETUP"
/usr/bin/ditto "$MNT/ClaudeOS.app" "$STAGE/ClaudeOS.app" || fail "could not copy the app out of the dmg"
/usr/bin/hdiutil detach -quiet "$MNT"; MNT=
/usr/bin/codesign --verify --deep --strict "$STAGE/ClaudeOS.app" || fail "the new app's signature is broken"
[ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$STAGE/ClaudeOS.app/Contents/Info.plist")" = com.claudeos.desktop ] || fail "not a TerminalOS app"
/bin/mv "$U_APP" "$OLD" || fail "could not move the running app aside"
/bin/mv "$STAGE/ClaudeOS.app" "$U_APP" || { /bin/mv "$OLD" "$U_APP"; fail "could not put the new app in place"; }
rm -rf "$STAGE"
log "installed; opening it"
/usr/bin/open "$U_APP"
i=0; until /usr/bin/curl -s -o /dev/null "http://localhost:$U_PORT/"; do i=$((i+1)); if [ $i -gt 60 ]; then
  log "the new version did not start; putting the old one back"; mark failed
  /usr/bin/pkill -f "$U_APP/Contents/" ; sleep 2; rm -rf "$U_APP"; /bin/mv "$OLD" "$U_APP"; /usr/bin/open "$U_APP"; exit 1
fi; sleep 1; done
rm -rf "$OLD"
log "done"
`;
function installMac(file) {
  const bundle = path.resolve(process.execPath, '..', '..', '..');
  const env = { ...process.env, U_PID: String(process.pid), U_SETUP: file, U_APP: bundle, U_DATA: dataDir, U_PORT: String(Number(process.env.PORT || 4747)),
    U_LOG: path.join(dataDir, 'update.log'), U_MARK: path.join(dataDir, 'update.json') };
  const script = path.join(dataDir, 'install.sh');
  fs.writeFileSync(script, MAC_INSTALL_SCRIPT, { mode: 0o755 });
  // its own session, so it outlives TerminalOS quitting
  spawn('/bin/sh', [script], { env, detached: true, stdio: 'ignore' }).unref();
  return Promise.resolve();
}
function installLocal(file) {
  if (MAC) return installMac(file);
  if (process.platform !== 'win32') return Promise.reject(new Error('Installing a build from TerminalOS works on Windows and macOS.'));
  const q = v => `'${String(v).replace(/'/g, "''")}'`;
  const keep = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(CLAUDEOS_|CLAUDE_CONFIG_DIR$|CODEX_HOME$|PORT$|ARTIFACT_PORT$)/.test(k) && k !== 'CLAUDEOS_DESKTOP' && k !== 'CLAUDEOS_NO_OPEN'));
  const env = { ...keep, U_PID: process.pid, U_SETUP: file, U_DIR: path.dirname(process.execPath), U_EXE: process.execPath,
    U_LOG: path.join(dataDir, 'update.log'), U_MARK: path.join(dataDir, 'update.json') };
  const script = path.join(dataDir, 'install.ps1');
  fs.writeFileSync(script, '﻿' + Object.entries(env).map(([k, v]) => `$env:${k} = ${q(v)}`).join('\n') + '\n' + INSTALL_SCRIPT);
  const cmd = `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "${script}"`;
  const launch = `$si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ${q(cmd)}; ProcessStartupInformation = $si }
if ($r.ReturnValue -ne 0) { exit 1 }`;
  return new Promise((resolve, reject) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(launch, 'utf16le').toString('base64')],
    { windowsHide: true }, error => error ? reject(error) : resolve()));
}
function createTray() {
  tray = new Tray(trayIcon);
  tray.setToolTip('TerminalOS');
  const menu = Menu.buildFromTemplate([
    { label: 'Open TerminalOS', click: showWindow },
    { label: 'Check for updates…', click: () => { showWindow(); checkUpdates(true); } },
    { type: 'separator' }, { label: 'Quit TerminalOS', click: () => app.quit() },
  ]);
  if (MAC) {
    // menu bar icon: a click brings the window back, a right-click (or Control-click) opens the menu.
    // (A context menu set with setContextMenu would open on every click on macOS.)
    tray.on('click', (event) => event.ctrlKey ? tray.popUpContextMenu(menu) : showWindow());
    tray.on('right-click', () => tray.popUpContextMenu(menu));
    return;
  }
  tray.setContextMenu(menu);
  tray.on('click', showWindow);
  tray.on('double-click', showWindow);
}
function notify(value) {
  if (!settings.notify || !Notification.isSupported() || (win?.isVisible() && win.isFocused())) return;
  const notification = new Notification({ title: String(value.title || 'TerminalOS'), body: String(value.body || ''), icon });
  notification.on('click', showWindow);
  notification.show();
}
// Windows voice typing (Win+H): free, built into Windows 10/11, types into the focused field.
// Electron's own speech recognition can't reach Google's speech service, so the 🎤 button uses this.
const VOICE_TYPING = 'Add-Type -Namespace W -Name K -MemberDefinition \'[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);\';'
  + '[W.K]::keybd_event(0x5B,0,0,[UIntPtr]::Zero);[W.K]::keybd_event(0x48,0,0,[UIntPtr]::Zero);'
  + '[W.K]::keybd_event(0x48,0,2,[UIntPtr]::Zero);[W.K]::keybd_event(0x5B,0,2,[UIntPtr]::Zero)';
function voiceTyping() {
  if (process.platform !== 'win32') return { error: 'Voice typing (Win+H) is a Windows feature.' };
  if (!win || win.isDestroyed()) return { error: 'The TerminalOS window is not open.' };
  win.focus();
  return new Promise(resolve => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', VOICE_TYPING],
    { windowsHide: true, timeout: 15000 }, error => resolve(error ? { error: 'Could not start Windows voice typing.' } : { ok: true })));
}
async function onMessage(message) {
  if (!message || typeof message.type !== 'string') return;
  const value = message.value || {};
  const reply = result => send('desktop-reply', result, message.id);
  try {
    switch (message.type) {
      case 'desktop-ready':
        if (appUrl) return;
        clearTimeout(readyTimer);
        // Accept only the loopback URL we instructed this child to bind.
        if (value.url !== `http://localhost:${Number(process.env.PORT || 4747)}`) return fatal('The backend returned an unexpected address.');
        appUrl = value.url; configure(value.settings); createTray(); createWindow(); configureUpdates(); scheduleUpdateChecks(); break;
      case 'desktop-error': fatal(value.message || 'Backend startup failed.'); break;
      case 'desktop-show': showWindow(); break;
      case 'desktop-configure': configure(value); break;
      case 'desktop-notify': notify(value); break;
      case 'desktop-settings': reply(desktopSettings()); break;
      case 'desktop-login':
        if (!app.isPackaged || !['win32', 'darwin'].includes(process.platform)) return reply({ error: 'Start at login is available in the installed desktop app.' });
        if (MAC) setMacLogin(!!value.enabled);
        else app.setLoginItemSettings({ openAtLogin: !!value.enabled, name: 'ClaudeOS', path: process.execPath, args: ['--background'] });
        reply({ ok: true }); break;
      case 'desktop-voice-typing': reply(await voiceTyping()); break;
      case 'desktop-update-check': checkUpdates(value.manual !== false); break;
      case 'desktop-update-download': downloadUpdate(); break;
      case 'desktop-update-install':
        if (value.installer) {
          // The backend has checked the file and waited for all agent turns.
          const file = installerPath(value.installer);
          if (!file || !app.isPackaged) { log(`Refused installer ${value.installer}`); return pushUpdate({ pending: false, phase: 'error', error: app.isPackaged ? 'Not a TerminalOS installer.' : 'Only the installed app can install a build.' }); }
          log(`Installing ${file}`);
          try { await installLocal(file); } catch (error) {
            log(`Could not start the installer: ${error.message}`); fs.rmSync(path.join(dataDir, 'update.json'), { force: true });
            return pushUpdate({ pending: false, phase: 'error', error: 'Could not start the installer.' });
          }
          // the runner waits for this process to end before it installs
          await stopBackend(); app.quit(); break;
        }
        if (!updater || !updateState.ready) return pushUpdate({ pending: false });
        // The backend has waited for all agent turns before requesting installation.
        await stopBackend(); updater.quitAndInstall(false, true); break;
    }
  } catch (error) {
    log(error.stack);
    if (message.type === 'desktop-ready') fatal(`Desktop initialization failed: ${error.message}`);
    else if (message.id != null) reply({ error: error.message });
  }
}
function startBackend() {
  const spec = backendSpec({ packaged: app.isPackaged, resources: process.resourcesPath,
    root: path.join(__dirname, '..'), node: process.env.CLAUDEOS_NODE, platform: process.platform });
  backend = spawn(spec.command, spec.args, { cwd: app.isPackaged ? path.dirname(spec.command) : path.join(__dirname, '..'),
    env: { ...process.env, CLAUDEOS_DESKTOP: '1', CLAUDEOS_HOME: dataDir, CLAUDEOS_NO_OPEN: '1' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true });
  backend.stdout.on('data', data => log(`Backend: ${data.toString().trim()}`));
  backend.stderr.on('data', data => log(`Backend: ${data.toString().trim()}`));
  backend.on('message', onMessage);
  backend.on('error', error => fatal(`Could not launch the backend: ${error.message}`));
  backend.on('exit', (code, signal) => {
    clearTimeout(readyTimer); stopped = true;
    if (!stopping) fatal(`The backend stopped (code ${code}, signal ${signal}).`);
  });
  readyTimer = setTimeout(() => fatal('The backend did not become ready within 45 seconds.'), 45000);
}
let stopPromise;
function stopBackend() {
  if (stopPromise) return stopPromise;
  stopping = true; clearTimeout(readyTimer); saveWindow();
  globalShortcut.unregisterAll();
  stopPromise = new Promise(resolve => {
    if (!backend || stopped) return resolve();
    let timer;
    const done = () => { clearTimeout(timer); resolve(); };
    backend.once('exit', done);
    timer = setTimeout(() => {
      log('Backend shutdown timed out; terminating the owned process.');
      backend.kill(); done();
    }, 8000);
    send('desktop-quit');
  });
  return stopPromise;
}
async function runSmoke() {
  const prefs = win.webContents.getLastWebPreferences();
  if (prefs.nodeIntegration || !prefs.contextIsolation || !prefs.sandbox) throw new Error('Unsafe renderer preferences');
  const result = await win.webContents.executeJavaScript(`(async () => {
    const token = window.CLAUDEOS_TOKEN;
    const api = async (url, body) => (await fetch(url, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', 'x-claudeos-token': token }, body: body === undefined ? undefined : JSON.stringify(body) })).json();
    const benchState = await api('/benchmark/api/state');
    const benchHtml = await (await fetch('/benchmark/')).text();
    const benchmarkVerified = Array.isArray(benchState.tasks) && benchState.tasks.includes('bill-splitter') && Array.isArray(benchState.contestants) && benchState.contestants.some(c => c.via === 'claudeos') && benchHtml.includes('Compare two of your real setups');
    const settings = await api('/api/settings');
    const update = await api('/api/update');
    const terminal = await api('/api/terminal/run', { command: 'echo CLAUDEOS_DESKTOP_SMOKE_OK' });
    let consoleVerified = false;
    for (let i = 0; i < 100 && terminal.tab?.id; i++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      const output = await api('/api/terminals');
      const tab = output.tabs?.find(tab => tab.id === terminal.tab.id);
      if (tab && !tab.running && tab.code === 0 && tab.screen.includes('CLAUDEOS_DESKTOP_SMOKE_OK')) { consoleVerified = true; break; }
    }
    return { benchmarkVerified, tokenPresent: !!token, nodeUnavailable: typeof require === 'undefined' && typeof process === 'undefined', settings, update, terminal, consoleVerified };
  })()`);
  if (!result.benchmarkVerified || !result.tokenPresent || !result.nodeUnavailable || !result.settings.desktop || result.terminal.error || !result.consoleVerified) throw new Error(JSON.stringify(result));
  win.close();
  const closeToTray = !win.isDestroyed() && !win.isVisible();
  showWindow();
  fs.writeFileSync(smokeFile, JSON.stringify({ ok: closeToTray, closeToTray, rendererSandboxed: true, ...result }, null, 2));
  app.quit();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showWindow);
  app.on('activate', showWindow);
  app.on('window-all-closed', () => {});
  app.on('before-quit', event => {
    if (stopped || !backend) { stopping = true; return; }
    event.preventDefault(); stopBackend().then(() => { stopped = true; app.quit(); });
  });
  app.whenReady().then(() => {
    // started at login: menu bar only, no Dock icon until the window is opened
    if (MAC && process.argv.includes('--background')) app.dock?.hide();
    // an app moved since "Open at login" was turned on: point the login entry at where it is now
    if (MAC && app.isPackaged && fs.existsSync(launchAgent) && !macLoginOn()) setMacLogin(true);
    const view = { label: 'View', submenu: [{ role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] };
    Menu.setApplicationMenu(Menu.buildFromTemplate(MAC ? [
      { label: 'TerminalOS', submenu: [{ role: 'about' }, { label: 'Check for updates…', click: checkUpdates }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] },
      { role: 'editMenu' }, view, { role: 'windowMenu' },
    ] : [
      { label: 'TerminalOS', submenu: [{ label: 'Check for updates…', click: checkUpdates }, { type: 'separator' }, { role: 'quit' }] },
      { role: 'editMenu' }, view,
    ]));
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
      callback(contents === win?.webContents && details.isMainFrame === true && appNavigation(details.requestingUrl, appUrl) && permission === 'media');
    });
    session.defaultSession.setPermissionCheckHandler((contents, permission, origin, details) =>
      contents === win?.webContents && details.isMainFrame === true && origin === new URL(appUrl).origin && permission === 'media');
    startBackend();
  }).catch(error => fatal(error.stack || error.message));
}
