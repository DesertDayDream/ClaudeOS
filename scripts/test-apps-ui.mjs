// The Apps page in a lab copy (PORT 4800, its own CLAUDEOS_HOME): the directory (search, categories,
// cards), an app's page, the custom app form, Connected and Accounts, in the light and dark looks.
// Screenshots go to the lab folder it prints. Run: node scripts/test-apps-ui.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const root = path.resolve(import.meta.dirname, '..');
const require = createRequire(path.join(process.argv[2] || root, 'benchmark/package.json'));
const { chromium } = require('playwright-core');
const { CATALOG } = await import('../integrations.mjs');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'claudeos-apps-ui-'));
const data = path.join(home, 'data'), brain = path.join(home, 'brain');
fs.mkdirSync(data); fs.mkdirSync(path.join(brain, '.claude/skills/writer'), { recursive: true });
fs.writeFileSync(path.join(brain, '.claude/skills/writer/SKILL.md'), '---\nname: writer\ndescription: Writes notes\n---\nKeep notes in Notion.');
fs.writeFileSync(path.join(data, 'brains.json'), JSON.stringify({ active: 'lab', brains: [{ id: 'lab', name: 'Apps lab', path: brain }] }));
const child = spawn(process.execPath, ['server.mjs'], { cwd: root, windowsHide: true, env: { ...process.env, PORT: '4800', ARTIFACT_PORT: '4810', CLAUDEOS_HOME: data, CLAUDE_CONFIG_DIR: path.join(home, 'claude'), CODEX_HOME: path.join(home, 'codex'), CLAUDEOS_NO_OPEN: '1' } });
let logs = ''; child.stdout.on('data', d => logs += d); child.stderr.on('data', d => logs += d);
let browser;
try {
  for (let i = 0; i < 100; i++) { try { const r = await fetch('http://localhost:4800/api/state'); if (r.ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('http://localhost:4800');
  await page.evaluate(async () => { const r = await fetch('/api/brains/switch', { method: 'POST', headers: { 'content-type': 'application/json', 'x-claudeos-token': window.CLAUDEOS_TOKEN }, body: JSON.stringify({ id: 'lab' }) }); if (!r.ok) throw Error('switch failed'); });
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await page.locator('aside header [data-tab="apps"]').click();
  await page.waitForSelector('.apx-card');
  // the directory: every catalog app as a card, plus the custom one; the panel widens
  assert.equal(await page.locator('.apx-card').count(), CATALOG.length + 1);
  assert.ok((await page.locator('aside').boundingBox()).width >= 760);
  await page.screenshot({ path: path.join(home, 'apps-browse-light.png') });
  // search narrows the cards and keeps the typing focus
  await page.locator('#apSearch').fill('stripe');
  await page.waitForFunction(() => document.querySelectorAll('.apx-card:not(.custom)').length === 1);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'apSearch');
  await page.locator('#apSearch').fill('zzzz-no-such-app');
  await page.waitForSelector('.apx-empty');
  await page.locator('#apSearch').fill('');
  // a category shows only its apps
  await page.locator('.apx-chip[data-cat="Travel"]').click();
  const travel = CATALOG.filter(c => c.cats.includes('Travel')).length;
  assert.equal(await page.locator('.apx-card:not(.custom)').count(), travel);
  await page.locator('.apx-chip[data-cat="All"]').click();
  // an app's page: what it does, how it connects, its address, who uses it, Connect
  await page.locator('.apx-card[data-key="notion"]').click();
  await page.waitForSelector('.apx-hero');
  assert.match(await page.locator('.apx-hero h4').textContent(), /Notion/);
  assert.match(await page.locator('.apx-dl').textContent(), /mcp\.notion\.com/);
  assert.match(await page.locator('[data-ap="add"]').textContent(), /Connect/);
  await page.screenshot({ path: path.join(home, 'apps-detail-light.png') });
  await page.locator('[data-ap="back"]').click();
  // a claude.ai app sends you to claude.ai
  await page.locator('.apx-card[data-key="gmail"]').click();
  assert.equal(await page.locator('a.btn.primary', { hasText: 'Open claude.ai connectors' }).count(), 1);
  await page.locator('[data-ap="back"]').click();
  // the custom app form
  await page.locator('.apx-card.custom').click();
  for (const id of ['#apName', '#apTarget', '#apExtra']) assert.equal(await page.locator(id).isVisible(), true, id);
  // Connected and Accounts
  await page.locator('.apx-tab[data-view="connected"]').click();
  await page.waitForSelector('.apx-conn');
  await page.locator('.apx-tab[data-view="accounts"]').click();
  await page.waitForSelector('.apx-sub');
  await page.locator('.apx-tab[data-view="browse"]').click();
  await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(home, 'apps-browse-dark.png') });
  // leaving Apps gives the panel its normal width back
  await page.locator('aside header [data-tab="chat"]').click();
  assert.ok((await page.locator('aside').boundingBox()).width < 500);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ ok: true, home, cards: CATALOG.length + 1 }));
} catch (e) { console.error(logs.slice(-2000)); throw e; } finally { await browser?.close(); child.kill(); }
