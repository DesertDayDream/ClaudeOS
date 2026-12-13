// Build an independent desktop package. The live legacy exe is never overwritten.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'desktop', 'package.json'));
// Windows x64: an NSIS installer. macOS: ClaudeOS.app and a .dmg for this Mac's architecture (arm64 on
// Apple Silicon, x64 on Intel), with the backend built for it. The backend is always built on the
// machine it is for (it is Node itself plus the app), so there is no cross-building.
const MAC = process.platform === 'darwin';
if (!MAC && (process.platform !== 'win32' || process.arch !== 'x64')) throw new Error('The desktop app builds on Windows x64 and on macOS. Other platforms need their own backend build.');
let builder, electronVersion;
try { builder = require('electron-builder'); electronVersion = require('electron/package.json').version; require.resolve('electron-updater'); }
catch { throw new Error('Run npm run desktop:setup before building the desktop installer.'); }
const stage = path.join(root, 'dist', 'desktop-app');
const backendDir = path.join(root, '.devdata', 'desktop-build');
// These are fixed build directories inside this repo, never a user-supplied path.
for (const dir of [stage, backendDir]) {
  if (!path.resolve(dir).startsWith(root + path.sep)) throw new Error('Build directory escapes the workspace');
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
}
const backend = path.join(backendDir, MAC ? 'ClaudeOS-backend' : 'ClaudeOS-backend.exe');
// the Mac's app icon (.icns) and menu bar icon, drawn from the same source as icon.ico
if (MAC) execFileSync(process.execPath, [path.join(root, 'scripts', 'make-icon.mjs'), '--mac'], { cwd: root, stdio: 'inherit' });
execFileSync(process.execPath, [path.join(root, 'scripts', 'build-exe.mjs'), backend], { cwd: root, stdio: 'inherit' });
await build({ entryPoints: [path.join(root, 'desktop', 'main.cjs')], outfile: path.join(stage, 'main.cjs'),
  bundle: true, platform: 'node', format: 'cjs', target: 'node24', external: ['electron', './policy.cjs'], logLevel: 'info' });
fs.copyFileSync(path.join(root, 'desktop', 'policy.cjs'), path.join(stage, 'policy.cjs'));
const meta = JSON.parse(fs.readFileSync(path.join(root, 'desktop', 'package.json'), 'utf8'));
fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ name: meta.name, version: meta.version, description: meta.description, author: meta.author, main: 'main.cjs' }, null, 2));
const dirOnly = process.argv.includes('--dir');
const assets = path.join(root, 'assets');
const platformConfig = MAC ? {
  extraResources: [{ from: backend, to: 'backend/ClaudeOS-backend' },
    { from: path.join(assets, 'trayIcon.png'), to: 'trayIcon.png' }, { from: path.join(assets, 'trayIcon@2x.png'), to: 'trayIcon@2x.png' }],
  // Not signed with a Developer ID (there is none here): signed ad hoc after the build instead, so it
  // runs on this Mac. Another Mac's Gatekeeper asks once (System Settings → Privacy & Security → Open Anyway).
  mac: { icon: path.join(assets, 'icon.icns'), category: 'public.app-category.productivity', identity: null, hardenedRuntime: false,
    target: dirOnly ? ['dir'] : ['dmg'], artifactName: 'ClaudeOS-${version}-${arch}.${ext}',
    extendInfo: { NSMicrophoneUsageDescription: 'TerminalOS uses the microphone for voice dictation in the chat.', LSApplicationCategoryType: 'public.app-category.productivity' } },
  dmg: { title: 'TerminalOS ${version}', artifactName: 'ClaudeOS-${version}-${arch}.${ext}' },
  publish: null,
} : {
  extraResources: [{ from: backend, to: 'backend/ClaudeOS-backend.exe' }, { from: path.join(root, 'assets', 'icon.ico'), to: 'icon.ico' }],
  win: { icon: path.join(root, 'assets', 'icon.ico'), artifactName: 'ClaudeOS-Setup-${version}.${ext}' },
  nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true, createStartMenuShortcut: true, shortcutName: 'TerminalOS', deleteAppDataOnUninstall: false },
  publish: [{ provider: 'github', owner: 'DesertDayDream', repo: 'ClaudeOS', releaseType: 'release' }],
};
const arch = MAC ? (process.arch === 'arm64' ? builder.Arch.arm64 : builder.Arch.x64) : builder.Arch.x64;
const platform = MAC ? builder.Platform.MAC : builder.Platform.WINDOWS;
// macOS: the dmg is made from the app as signed here, so build the app first, sign it, then the dmg
const out = path.join(root, 'dist', 'desktop');
const appDir = path.join(out, process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'ClaudeOS.app');
await builder.build({ targets: platform.createTarget(MAC ? ['dir'] : dirOnly ? ['dir'] : ['nsis'], arch),
  publish: 'never', config: {
    appId: 'com.claudeos.desktop', productName: 'ClaudeOS', electronVersion,
    directories: { app: stage, output: path.join(root, 'dist', 'desktop') },
    files: ['main.cjs', 'policy.cjs', 'package.json'], asar: true, npmRebuild: false,
    ...platformConfig,
  },
});
if (MAC) {
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appDir], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', appDir], { stdio: 'inherit' });
  console.log(`Built ${appDir}`);
  if (!dirOnly) {
    const { version } = JSON.parse(fs.readFileSync(path.join(root, 'desktop', 'package.json'), 'utf8'));
    const dmg = path.join(out, `ClaudeOS-${version}-${process.arch}.dmg`);
    const dmgDir = path.join(root, '.devdata', 'dmg');
    fs.rmSync(dmgDir, { recursive: true, force: true }); fs.mkdirSync(dmgDir, { recursive: true });
    // the app beside a link to /Applications, as Mac apps come; ditto keeps the signature intact
    execFileSync('ditto', [appDir, path.join(dmgDir, 'ClaudeOS.app')]);
    fs.symlinkSync('/Applications', path.join(dmgDir, 'Applications'));
    fs.rmSync(dmg, { force: true });
    execFileSync('hdiutil', ['create', '-volname', `TerminalOS ${version}`, '-srcfolder', dmgDir, '-ov', '-format', 'UDZO', dmg], { stdio: 'inherit' });
    fs.rmSync(dmgDir, { recursive: true, force: true });
    console.log(`Built ${dmg}`);
  }
}
