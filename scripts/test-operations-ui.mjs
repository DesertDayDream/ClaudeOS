import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const root=path.resolve(import.meta.dirname,'..');
const require=createRequire(path.join(process.argv[2] || root,'benchmark/package.json'));
const {chromium}=require('playwright-core');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'claudeos-operations-ui-'));
const data=path.join(home,'data'),brain=path.join(home,'brain');
fs.mkdirSync(data); fs.mkdirSync(path.join(brain,'.claude/skills/builder'),{recursive:true});
fs.writeFileSync(path.join(brain,'CLAUDE.md'),'# Studio foundations\nMaster operations lab.');
fs.writeFileSync(path.join(brain,'.claude/skills/builder/SKILL.md'),'---\nname: builder\ndescription: Build interfaces\n---\nYou must not skip validation; run the relevant checks.');
fs.writeFileSync(path.join(data,'brains.json'),JSON.stringify({active:'lab',brains:[{id:'lab',name:'Operations lab',path:brain}]}));
const child=spawn(process.execPath,['server.mjs'],{cwd:root,windowsHide:true,env:{...process.env,PORT:'4800',ARTIFACT_PORT:'4810',CLAUDEOS_HOME:data,CLAUDE_CONFIG_DIR:path.join(home,'claude'),CODEX_HOME:path.join(home,'codex'),CLAUDEOS_NO_OPEN:'1'}});
let logs='';child.stdout.on('data',d=>logs+=d);child.stderr.on('data',d=>logs+=d);
let browser;
try {
 for(let i=0;i<100;i++){try{const r=await fetch('http://localhost:4800/api/state');if(r.ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://localhost:4800');
 await page.evaluate(async()=>{const r=await fetch('/api/brains/switch',{method:'POST',headers:{'content-type':'application/json','x-claudeos-token':window.CLAUDEOS_TOKEN},body:JSON.stringify({id:'lab'})});if(!r.ok)throw Error('switch failed');});
 await page.getByRole('button',{name:'Skip for now'}).click();
 await page.waitForFunction(()=>document.querySelector('#opsRoster').textContent.includes('builder'));
 // Simple view is the default: the 3D brain fills the window, the chat is open beside it, the ops panels and technical tabs wait behind ⚙
 assert.equal(await page.evaluate(()=>document.documentElement.dataset.view),'simple');
 const full=await page.locator('#scene').boundingBox(); assert.equal(full.x,0); assert.equal(full.width,1440);
 assert.equal(await page.locator('aside').isVisible(),true);
 for(const id of ['#opsLeft','#opsRight','#opsStream','#opsChatToggle']) assert.equal(await page.locator(id).isVisible(),false,id);
 for(const t of ['term','git','benchmark','feed']) assert.equal(await page.locator(`aside header [data-tab="${t}"]`).isVisible(),false,t);
 for(const t of ['chat','memory','team','apps']) assert.equal(await page.locator(`aside header [data-tab="${t}"]`).isVisible(),true,t);
 // the theme follows the OS: a light OS gets the Aero look (light glass panel, day sky), a dark one the night look
 await page.emulateMedia({colorScheme:'light'}); await page.waitForTimeout(300);
 assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'light');
 const lum=c=>{const [r,g,b]=c.match(/[\d.]+/g).map(Number);return (r+g+b)/3;};
 assert.ok(lum(await page.evaluate(()=>getComputedStyle(document.querySelector('#input')).backgroundColor))>200,'light input');
 assert.ok(lum(await page.evaluate(()=>getComputedStyle(document.body).color))<90,'dark text on light');
 await page.screenshot({path:path.join(home,'simple-light.png')});
 await page.emulateMedia({colorScheme:'dark'}); await page.waitForTimeout(300);
 assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'dark');
 await page.screenshot({path:path.join(home,'simple-dark.png')});
 // the chat panel resizes from its left edge, pops out into a window you move by its bar and resize by its edges, and docks back
 const box=()=>page.locator('aside').boundingBox();
 let a=await box(); await page.mouse.move(a.x+2,a.y+300); await page.mouse.down(); await page.mouse.move(a.x-150,a.y+300,{steps:5}); await page.mouse.up();
 assert.ok(Math.abs((await box()).width-(a.width+152))<4,'docked chat widens');
 await page.locator('#asidePop').click();
 assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('chat-float')),true);
 assert.equal(await page.locator('#asidePop').textContent(),'⇥ Dock');
 a=await box(); await page.mouse.move(a.x+a.width/2,a.y+8); await page.mouse.down(); await page.mouse.move(400,150,{steps:6}); await page.mouse.up();
 let b=await box(); assert.ok(Math.abs(b.x+b.width/2-400)<4 && Math.abs(b.y+8-150)<4,'window moves with the bar');
 await page.mouse.move(b.x+b.width-7,b.y+b.height-7); await page.mouse.down(); await page.mouse.move(b.x+b.width+93,b.y+b.height-107,{steps:6}); await page.mouse.up();
 let c=await box(); assert.ok(Math.abs(c.width-b.width-100)<4 && Math.abs(c.height-b.height+100)<4,'window resizes from the corner');
 await page.mouse.move(c.x+2,c.y+c.height/2); await page.mouse.down(); await page.mouse.move(c.x-48,c.y+c.height/2,{steps:4}); await page.mouse.up();
 let d=await box(); assert.ok(Math.abs(d.x-c.x+50)<4 && Math.abs(d.width-c.width-50)<4,'window resizes from the left edge');
 await page.locator('#input').fill('still typing in a window'); assert.equal(await page.locator('#input').inputValue(),'still typing in a window');
 await page.screenshot({path:path.join(home,'chat-window.png')});
 await page.reload(); await page.waitForFunction(()=>document.documentElement.classList.contains('chat-float'));
 const e=await box(); assert.ok(Math.abs(e.x-d.x)<2 && Math.abs(e.width-d.width)<2,'window remembered after reload');
 await page.locator('#asidePop').click();
 assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('chat-float')),false);
 a=await box(); assert.ok(Math.abs(a.x+a.width-1424)<2,'docked back on the right');
 await page.locator('#asideGrip').dblclick();
 await page.locator('#input').fill('');
 // ⚙ → View → Advanced brings the operations layout back
 await page.locator('#settingsBtn').click(); await page.locator('#viewPick').selectOption('advanced');
 await page.keyboard.press('Escape'); await page.locator('h1').click({force:true}); // close the menu without touching the 3D view
 assert.equal(await page.evaluate(()=>document.documentElement.dataset.view),'advanced');
 assert.match(await page.locator('#opsFoundations').textContent(),/Master operations lab/);
 assert.match(await page.locator('#opsRoster').textContent(),/must not skip validation/);
 fs.appendFileSync(path.join(brain,'CLAUDE.md'),'\nUpdated master instructions.');
 await page.waitForFunction(()=>document.querySelector('#opsFoundations').textContent.includes('Updated master instructions.'));
 fs.appendFileSync(path.join(brain,'.claude/skills/builder/SKILL.md'),'\nNever ignore module boundaries; use small components.');
 await page.waitForFunction(()=>document.querySelector('#opsRoster').textContent.includes('Never ignore module boundaries')); 
 const bounds=await page.locator('#scene').boundingBox(); assert.equal(bounds.x,265); assert.equal(bounds.width,890);
 await page.locator('#opsChatToggle').click(); assert.equal(await page.locator('aside').isVisible(),true);
 await page.locator('#opsChatToggle').click(); assert.equal(await page.locator('aside').isVisible(),false);
 await page.evaluate(async()=>{
   const {events}=await import('/events.js');
   events.dispatchEvent(new MessageEvent('chat',{data:JSON.stringify({kind:'stdout',skillId:'builder',text:'Fixture headless output',ts:Date.now()})}));
   events.dispatchEvent(new MessageEvent('manager',{data:JSON.stringify({inbox:[],files:[],briefs:[{id:'test',title:'Lab brief',tasks:[{id:'test',employee:'builder',name:'Builder',task:'Validate interface',status:'working',after:[]}]}]})}));
 });
 await page.waitForFunction(()=>document.querySelector('#opsTicker').textContent.includes('Fixture headless output'));
 assert.match(await page.locator('#opsQueue').textContent(),/Validate interface/);
 await page.screenshot({path:path.join(home,'operations-desktop.png')});
 await page.emulateMedia({colorScheme:'light'}); await page.waitForTimeout(300); await page.screenshot({path:path.join(home,'operations-light.png')}); await page.emulateMedia({colorScheme:'dark'});
 await page.setViewportSize({width:390,height:844});
 await page.waitForTimeout(200); const mobile=await page.locator('#scene').boundingBox();assert.equal(mobile.width,390);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.screenshot({path:path.join(home,'operations-mobile.png'),fullPage:true});
 assert.deepEqual(errors,[]);console.log(JSON.stringify({ok:true,home,desktop:bounds,mobile,errors}));
}finally{await browser?.close();child.kill();}

