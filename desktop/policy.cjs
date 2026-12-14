const path = require('node:path');

function externalUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:', 'mailto:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
function appNavigation(value, appUrl) {
  try {
    const url = new URL(value), app = new URL(appUrl);
    return url.origin === app.origin && url.pathname === '/';
  } catch { return false; }
}
// the benchmark's viewer windows: the app's own /benchmark/watch page, opened beside the main window
function benchWatchUrl(value, appUrl) {
  try {
    const url = new URL(value), app = new URL(appUrl);
    return url.origin === app.origin && url.pathname === '/benchmark/watch';
  } catch { return false; }
}
// a chat in a window of its own (⧉ New window): the app's page with ?chat=<id>
function chatWindowUrl(value, appUrl) {
  try {
    const url = new URL(value), app = new URL(appUrl);
    return url.origin === app.origin && url.pathname === '/' && /^\?chat=[0-9a-f]{12}$/.test(url.search);
  } catch { return false; }
}
function windowBounds(saved, displays) {
  const width = Math.min(2400, Math.max(900, Number(saved?.width) || 1400));
  const height = Math.min(1800, Math.max(640, Number(saved?.height) || 900));
  const { x, y } = saved || {};
  const visible = Number.isFinite(x) && Number.isFinite(y) && displays.some(({ workArea: a }) =>
    x + 80 <= a.x + a.width && x + width - 80 >= a.x && y >= a.y && y + 80 <= a.y + a.height);
  return { width, height, ...(visible ? { x, y } : {}) };
}
function backendSpec({ packaged, resources, root, node, platform }) {
  if (packaged) return { command: path.join(resources, 'backend', platform === 'win32' ? 'ClaudeOS-backend.exe' : 'ClaudeOS-backend'), args: [] };
  return { command: node || 'node', args: [path.join(root, 'server.mjs')] };
}
// A local installer TerminalOS may run on itself: only a file named like the ones the desktop build makes
// (Windows: ClaudeOS-Setup-<version>.exe; macOS: ClaudeOS-<version>-<arch>.dmg), as a full path, that exists.
const INSTALLERS = { win32: /^(?:ClaudeOS|TerminalOS)-Setup-(\d+\.\d+\.\d+)\.exe$/i, darwin: /^(?:ClaudeOS|TerminalOS)-(\d+\.\d+\.\d+)-(?:arm64|x64)\.dmg$/i };
const installerRe = platform => INSTALLERS[platform] || INSTALLERS.win32;
function installerPath(value, fs = require('node:fs'), platform = process.platform) {
  if (typeof value !== 'string' || !path.isAbsolute(value)) return null;
  const file = path.resolve(value);
  if (!installerRe(platform).test(path.basename(file))) return null;
  try { return fs.statSync(file).isFile() ? file : null; } catch { return null; }
}
function installerVersion(file, platform = process.platform) { return installerRe(platform).exec(path.basename(file || ''))?.[1] || null; }
module.exports = { externalUrl, appNavigation, benchWatchUrl, chatWindowUrl, windowBounds, backendSpec, installerPath, installerVersion };
