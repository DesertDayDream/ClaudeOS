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

// the page's lookup (i18n.js) with the Spanish catalog, outside a browser
const messages = JSON.parse(fs.readFileSync(new URL('../public/locales/es-419.json', import.meta.url), 'utf8'));
function pageT(lang) {
  const ctx = { window: { I18N_MESSAGES: lang === 'es' ? messages : undefined }, navigator: { languages: ['es-MX'] }, location: { reload() {} },
    document: { documentElement: { getAttribute: () => lang } } };
  vm.createContext(ctx);
  vm.runInContext(`(function (window) {${fs.readFileSync(new URL('../public/i18n.js', import.meta.url), 'utf8')}})(window)`, ctx);
  return ctx.window.$t;
}

test('$t looks strings up in the catalog and fills their parts', () => {
  const $t = pageT('es');
  assert.equal($t('{} min ago', 5), 'hace 5 min');
  assert.equal($t('New chat'), 'Nuevo chat');
  assert.equal($t('zzz qqq'), 'zzz qqq'); // not in the catalog: English
  assert.equal(pageT('en')('{} min ago', 5), '5 min ago');
  // HTML: the message is escaped, the parts are not (the code already escaped them)
  assert.equal(pageT('en').h('{} & more', '<b>x</b>'), '<b>x</b> &amp; more');
});

test('the page never watches or rewrites itself (the 0.3.57 translator froze the app)', () => {
  const src = fs.readFileSync(new URL('../public/i18n.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /MutationObserver|prototype\[|TreeWalker/);
});

test('every $t() string in the page has a Spanish entry', () => {
  const dir = new URL('../public/', import.meta.url);
  const missing = [];
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.js') && f !== 'i18n.js')) {
    const src = fs.readFileSync(new URL(f, dir), 'utf8');
    // $t(…) in the page, translate(…) in the 3D scene (desktop-scene.js)
    for (const m of src.matchAll(/(?:\$t(?:\.[ha])?|\btranslate)\('((?:[^'\\]|\\.)*)'/g)) {
      const key = m[1].replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c));
      if (!(key in messages)) missing.push(`${f}: ${key}`);
    }
  }
  assert.deepEqual(missing, []);
});

// the static page: every text and label the server would swap (i18n.mjs localizeHtml) needs an entry, so a new
// button can't ship in English only (names that stay the same are in the catalog as themselves)
test('every text and label in the static page has a Spanish entry', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'" };
  const decode = s => s.replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => ENT[e] ?? (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : m));
  const key = s => decode(s).replace(/\s+/g, ' ').trim();
  const missing = new Set();
  html.split(/(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)/i).forEach((part, i) => {
    if (i % 2) return;
    const texts = [...part.matchAll(/>([^<>]+)</g)].map(m => m[1])
      .concat([...part.matchAll(/\b(?:title|placeholder|aria-label|data-tip|alt)="([^"<>]*)"/g)].map(m => m[1]));
    for (const t of texts.map(key)) if (/[A-Za-z]/.test(t) && !(t in messages)) missing.add(t);
  });
  assert.deepEqual([...missing], []);
});

test('the server translates the static page once and hands over the catalog', async () => {
  const { localizeHtml, pageLanguage } = await import('../i18n.mjs');
  const html = '<html lang="en"><body><button title="Start a fresh conversation">New chat</button><script>var x = "New chat";</script><script src="/i18n.js"></script></body></html>';
  const out = pageLanguage(localizeHtml(html, messages), 'es', messages);
  assert.match(out, /<html lang="es-419" data-lang="es">/);
  assert.match(out, />Nuevo chat<\/button>/);
  assert.match(out, /var x = "New chat"/); // scripts untouched
  assert.match(out, /window\.I18N_MESSAGES = \{/);
  assert.equal(pageLanguage(localizeHtml(html, null), 'en', null), html.replace('lang="en"', 'lang="en" data-lang="en"'));
});
