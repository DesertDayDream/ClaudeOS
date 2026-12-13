// Living on the desktop like Claude Desktop does: the page in its own window, a hotkey that brings
// it back, notifications, and starting when Windows (or your Mac) does. Settings live in <data>/settings.json.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { IS_EXE } from './runtime.mjs';
import { IS_DESKTOP, desktopRequest } from './desktop-bridge.mjs';

const MAC = process.platform === 'darwin';
export const DEFAULT_HOTKEY = MAC ? 'Cmd+Option+O' : 'Ctrl+Alt+O';
const DEFAULTS = { appWindow: true, notify: true, hotkey: DEFAULT_HOTKEY, lang: 'auto' };
export const LANGS = ['en', 'es'];
// 'es-MX' -> 'es'; anything TerminalOS has no translation for is English
export const langOf = tag => LANGS.find(l => String(tag || '').toLowerCase().startsWith(l)) || 'en';
// the language Windows (or macOS) shows, for Auto before the page has told us (Node reports the user's locale)
const osLang = () => { try { return langOf(Intl.DateTimeFormat().resolvedOptions().locale); } catch { return 'en'; } };
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const RUN_NAME = process.env.CLAUDEOS_RUN_NAME || 'ClaudeOS'; // tests use another name

export function createDesktop({ dataDir }) {
  const file = path.join(dataDir, 'settings.json');
  let settings = { ...DEFAULTS };
  try { settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* first run */ }
  // settings copied from a Windows PC: its default hotkey becomes the Mac one
  if (MAC && settings.hotkey === 'Ctrl+Alt+O') settings.hotkey = DEFAULT_HOTKEY;
  const save = () => fs.writeFileSync(file, JSON.stringify(settings, null, 2));

  // Windows starts ClaudeOS.exe at sign-in, in the tray only (no page until you ask for it)
  const runCommand = () => `"${process.execPath}" --background`;
  function loginEntry() {
    return new Promise(resolve => {
      if (process.platform !== 'win32') return resolve(null);
      execFile('reg', ['query', RUN_KEY, '/v', RUN_NAME], { windowsHide: true }, (err, out) => {
        const m = !err && String(out).match(/REG_SZ\s+(.+)/);
        resolve(m ? m[1].trim() : null);
      });
    });
  }
  function setLogin(on) {
    return new Promise(resolve => {
      const args = on ? ['add', RUN_KEY, '/v', RUN_NAME, '/t', 'REG_SZ', '/d', runCommand(), '/f'] : ['delete', RUN_KEY, '/v', RUN_NAME, '/f'];
      execFile('reg', args, { windowsHide: true }, err => resolve(!err || !on));
    });
  }

  // the language in use: the one picked in ⚙, or the system's
  const language = () => LANGS.includes(settings.lang) ? settings.lang : (settings.systemLang || osLang());
  async function get() {
    const platform = process.platform;
    if (IS_DESKTOP) return { ...settings, language: language(), ...(await desktopRequest('desktop-settings')), desktop: true, appWindow: true, isExe: IS_EXE, platform };
    const entry = await loginEntry();
    return { ...settings, language: language(), startAtLogin: !!entry, canStartAtLogin: IS_EXE && process.platform === 'win32', isExe: IS_EXE, platform };
  }
  async function set(patch = {}) {
    if (typeof patch.appWindow === 'boolean') settings.appWindow = patch.appWindow;
    if (typeof patch.notify === 'boolean') settings.notify = patch.notify;
    // Language: Auto follows the system; the page reports what the system shows it (navigator.languages)
    if (patch.lang === 'auto' || LANGS.includes(patch.lang)) settings.lang = patch.lang;
    if (typeof patch.systemLang === 'string') settings.systemLang = langOf(patch.systemLang);
    if (typeof patch.hotkey === 'string') {
      const h = patch.hotkey.trim();
      if (h && !parseHotkey(h)) return { error: `"${h}" is not a hotkey TerminalOS understands. Try ${DEFAULT_HOTKEY}.` };
      settings.hotkey = h;
    }
    if (typeof patch.startAtLogin === 'boolean') {
      if (IS_DESKTOP) {
        const result = await desktopRequest('desktop-login', { enabled: patch.startAtLogin });
        if (result.error) return result;
      } else {
        if (patch.startAtLogin && MAC) return { error: 'Open at login works in the TerminalOS app (npm run build:desktop).' };
        if (patch.startAtLogin && !IS_EXE) return { error: 'Start at login works in ClaudeOS.exe.' };
        if (!await setLogin(patch.startAtLogin)) return { error: 'Windows did not accept the startup entry.' };
      }
    }
    save();
    return get();
  }
  // a moved exe fixes its own startup entry, like the brains' hooks
  async function repairLogin() {
    if (IS_DESKTOP) return; // Electron owns its startup entry, never point it at the backend.
    if (!IS_EXE) return;
    const entry = await loginEntry();
    if (entry && entry !== runCommand()) await setLogin(true);
  }

  return { get, set, repairLogin, language, settings: () => settings };
}

// "Ctrl+Alt+Space" -> RegisterHotKey's modifiers and virtual key, or null
export function parseHotkey(text) {
  // Cmd / Option are the Mac names (Electron's accelerators take both spellings)
  const MODS = { ctrl: 2, control: 2, alt: 1, option: 1, shift: 4, win: 8, super: 8, meta: 8, cmd: 8, command: 8, commandorcontrol: 2, cmdorctrl: 2 };
  let mods = 0, vk = 0;
  for (const raw of String(text).split('+')) {
    const k = raw.trim().toLowerCase();
    if (MODS[k]) { mods |= MODS[k]; continue; }
    if (vk) return null;
    if (/^[a-z0-9]$/.test(k)) vk = k.toUpperCase().charCodeAt(0);
    else if (/^f([1-9]|1[0-2])$/.test(k)) vk = 0x6f + Number(k.slice(1));
    else vk = { space: 0x20, enter: 0x0d, tab: 0x09, backquote: 0xc0, '`': 0xc0 }[k] || 0;
    if (!vk) return null;
  }
  return mods && vk ? { mods, vk } : null;
}

// Finds the TerminalOS page (its own window or a browser tab in front) and brings it forward.
// The Alt tap lets a background process take the foreground, which Windows otherwise refuses.
export const WIN_CS = `
using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
public static class ClaudeOSWin {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  static readonly Regex Title = new Regex(@"(^|\\u00b7 )(TerminalOS|ClaudeOS)( - |$)");
  static readonly Regex Browser = new Regex(@"^(msedge|chrome|brave|firefox|opera|vivaldi)$", RegexOptions.IgnoreCase);
  public static bool Show() {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(512);
      GetWindowText(h, sb, 512);
      if (!Title.IsMatch(sb.ToString())) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      try { if (!Browser.IsMatch(System.Diagnostics.Process.GetProcessById((int)pid).ProcessName)) return true; } catch { return true; }
      found = h; return false;
    }, IntPtr.Zero);
    if (found == IntPtr.Zero) return false;
    if (IsIconic(found)) ShowWindow(found, 9);
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
    SetForegroundWindow(found);
    return true;
  }
}`;

// The page in a window of its own (Edge or Chrome app mode), else the default browser.
function appBrowser() {
  const pf = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  for (const base of pf) for (const rel of ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe']) {
    const exe = path.join(base, rel);
    if (fs.existsSync(exe)) return exe;
  }
  return null;
}
// macOS: Chrome, Edge or Brave as an app window (--app), through `open` so an open browser takes it
function macAppBrowser() {
  for (const name of ['Google Chrome', 'Microsoft Edge', 'Brave Browser']) {
    for (const root of ['/Applications', path.join(process.env.HOME || '', 'Applications')]) if (fs.existsSync(path.join(root, `${name}.app`))) return name;
  }
  return null;
}
export function openPage(url, { appWindow = true } = {}) {
  const mac = MAC && appWindow && macAppBrowser();
  if (mac) { spawn('open', ['-na', mac, '--args', `--app=${url}`, '--window-size=1400,900'], { detached: true, stdio: 'ignore' }).unref(); return; }
  const app = appWindow && process.platform === 'win32' && appBrowser();
  const [cmd, args] = app ? [app, [`--app=${url}`, '--window-size=1400,900']]
    : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: !app }).unref();
}
// Bring the page back if it is open anywhere; open it if not. done() runs once either has happened.
export function showPage(url, opts, done = () => {}) {
  if (process.platform !== 'win32') { openPage(url, opts); return done(); }
  const script = `Add-Type -TypeDefinition @'\n${WIN_CS}\n'@\nif ([ClaudeOSWin]::Show()) { exit 0 } else { exit 1 }`;
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true },
    err => { if (err) openPage(url, opts); done(); });
}
