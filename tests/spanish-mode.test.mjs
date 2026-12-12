import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createChat } from '../chat.mjs';
import { langOf } from '../desktop.mjs';

// what Claude is told at the start of a chat: its arguments and its first message (the claudeos-context)
function launchText(language) {
  const lab = fs.mkdtempSync(path.join(os.tmpdir(), 'spanish-mode-'));
  const launches = [], written = [];
  const chat = createChat({ cwd: lab, dir: path.join(lab, 'chats'), memoryFile: path.join(lab, 'memory.jsonl'), globalClaudeDir: path.join(lab, 'home-claude'),
    activityFile: path.join(lab, 'activity.jsonl'), helper: () => ({ command: 'test' }), memoryServer: () => ({ command: 'test' }),
    broadcast: () => {}, team: () => [], language: () => language, spawnProcess: (cmd, args) => {
      launches.push(args);
      const proc = new EventEmitter();
      proc.stdout = new PassThrough(); proc.stderr = new PassThrough();
      proc.stdin = new Writable({ write(chunk, enc, cb) { written.push(String(chunk)); cb(); } });
      proc.kill = () => {};
      return proc;
    } });
  chat.setOptions({ engine: 'claude' });
  chat.send('Hola');
  return [...launches.flat().map(String), ...written].join('\n');
}

test('Spanish mode tells Claude to answer in Latin American Spanish; English does not', () => {
  assert.match(launchText('es'), /Latin American Spanish/);
  assert.doesNotMatch(launchText('en'), /Latin American Spanish/);
});

test('the system language picks Spanish only for Spanish', () => {
  assert.equal(langOf('es-MX'), 'es');
  assert.equal(langOf('es'), 'es');
  assert.equal(langOf('en-US'), 'en');
  assert.equal(langOf('pt-BR'), 'en');
  assert.equal(langOf(''), 'en');
});

// the page's translator (i18n.js) in Spanish, outside a browser
function spanishT() {
  const ctx = { window: {}, navigator: { languages: ['es-MX'] }, localStorage: { getItem: () => 'es', setItem() {} },
    document: { documentElement: {}, body: null, addEventListener() {} }, location: { reload() {} },
    CanvasRenderingContext2D: { prototype: { fillText() {}, strokeText() {}, measureText() {} } } };
  ctx.window.alert = ctx.window.confirm = ctx.window.prompt = () => {};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../public/i18n-es.js', import.meta.url), 'utf8'), ctx);
  vm.runInContext(`(function (window) {${fs.readFileSync(new URL('../public/i18n.js', import.meta.url), 'utf8')}})(window)`, ctx);
  return ctx.window.t;
}

test('the translator fills patterns and leaves unknown text alone', () => {
  const t = spanishT();
  assert.equal(t('5 min ago'), 'hace 5 min');
  assert.equal(t('3 words · 2 sections · 1 examples · 4 files'), '3 palabras · 2 secciones · 1 ejemplos · 4 archivos');
  assert.equal(t('zzz qqq'), 'zzz qqq');
});

test('a long line translates at once (0.3.57 froze the page backtracking through patterns)', () => {
  const t = spanishT();
  const line = 'Running tool · done (ok) of 3 runs: '.repeat(600) + 'z';
  const start = Date.now();
  t(line);
  assert.ok(Date.now() - start < 500, `took ${Date.now() - start} ms`);
});
