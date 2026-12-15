import * as THREE from 'three';
import { CSS3DRenderer, CSS3DObject } from 'three/addons/renderers/CSS3DRenderer.js';

export function createDesktopScene({ scene, canvas, camera, onSelect }) {
  const style = document.createElement('style');
  style.textContent = `
    .desktop-space { position:fixed; inset:0; pointer-events:none; overflow:hidden; }
    .solo-chat .desktop-space { display:none; }
    .desktop-card { width:350px; height:490px; display:flex; flex-direction:column; overflow:hidden; pointer-events:auto;
      border:1px solid #6584b0; border-radius:14px; background:var(--panel); color:var(--text);
      box-shadow:0 22px 55px #04192f55, inset 0 0 0 1px #ffffff35; font:15px/1.45 'Segoe UI',sans-serif; backface-visibility:hidden; }
    .desktop-card .desktop-bar { flex:none; padding:12px 16px; color:white; font-weight:600; text-shadow:0 1px 2px #12406b;
      background:linear-gradient(#b1dafa,#5b9dd6 48%,#3778b3 49%,#6aa6d7); border-bottom:1px solid #376a9a; }
    .desktop-card .desktop-intro { padding:16px; background:linear-gradient(120deg,#7da6d822,transparent); border-bottom:1px solid var(--line); }
    .desktop-card .desktop-intro strong { display:block; font-size:22px; }
    .desktop-card .desktop-intro small { color:var(--dim); }
    .desktop-card .desktop-list { overflow:auto; flex:1; min-height:0; padding:8px; scrollbar-width:thin; }
    .desktop-card h3 { font:600 12px 'Segoe UI',sans-serif; color:var(--dim); margin:14px 10px 6px; text-transform:uppercase; letter-spacing:1px; }
    .desktop-card .desktop-row { width:100%; display:flex; gap:12px; align-items:center; padding:11px 10px; border:1px solid transparent;
      background:transparent; color:inherit; text-align:left; font:inherit; border-radius:8px; cursor:pointer; }
    .desktop-card .desktop-row:hover,.desktop-card .desktop-row:focus-visible { background:#7bacdf25; border-color:#76a7d4; outline:none; }
    .desktop-card .desktop-row[aria-current=true] { background:#7bacdf30; }
    .desktop-card .desktop-person { flex:none; width:35px; height:35px; border-radius:10px; background:linear-gradient(#b2e9ff,#388ccb);
      color:#fff; display:grid; place-items:center; box-shadow:inset 0 1px 2px #ffffffbb; font-weight:700; position:relative; }
    .desktop-card .desktop-person::after { content:''; position:absolute; width:9px; height:9px; border:2px solid var(--panel); border-radius:50%; right:-3px; bottom:-3px; background:#42bc6b; }
    .desktop-card .desktop-row[data-status=busy] .desktop-person::after { background:#f0bc44; }
    .desktop-card .desktop-row[data-status=away] .desktop-person::after { background:#8c99ac; }
    .desktop-card .desktop-row[data-cached=true] .desktop-person { box-shadow:0 0 0 2px #00bcd4, inset 0 1px 2px #ffffffbb; }
    .desktop-card .desktop-row[data-evolved=true] .desktop-person { background:linear-gradient(#ffe3a3,#b87916); }
    .desktop-card .desktop-copy { min-width:0; flex:1; }
    .desktop-card .desktop-copy b,.desktop-card .desktop-copy small { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .desktop-card .desktop-copy small { font-size:12px; color:var(--dim); }
    .desktop-card .desktop-assignment { padding-left:26px; }
    .desktop-card .desktop-footer { flex:none; padding:10px 16px; border-top:1px solid var(--line); font-size:12px; color:var(--dim); }
    .desktop-card button.desktop-footer { font-family:inherit; text-align:left; background:transparent; border:0; border-top:1px solid var(--line); cursor:pointer; }
    .desktop-card button.desktop-footer:hover { color:var(--text); background:#7bacdf25; }
    :root[data-theme=light] .desktop-card { background:rgba(246,252,255,.93); }
    .desktop-card.desktop-conversation { width:430px; height:350px; }
    .desktop-card .desktop-message { flex:1; min-height:0; margin:18px; padding:16px; overflow:auto; border:1px solid var(--line);
      border-radius:12px; background:#87c0f014; white-space:pre-wrap; overflow-wrap:anywhere; }
    .desktop-card .desktop-actions { display:flex; align-items:center; gap:12px; padding:0 18px 16px; }
    .desktop-card .desktop-actions small { flex:1; color:var(--dim); }
    .desktop-card .desktop-actions button { padding:8px 14px; font:inherit; border:1px solid #548abd; border-radius:7px;
      background:linear-gradient(#e5f4ff,#a5d2f3); color:#174a70; cursor:pointer; }
    :root:not([data-theme=light]) .desktop-card .desktop-bar { background:linear-gradient(#465a7e,#293b60 48%,#1b2b4d 49%,#354d76); }
  `;
  document.head.append(style);
  const domRenderer = new CSS3DRenderer();
  domRenderer.domElement.className = 'desktop-space';
  canvas.after(domRenderer.domElement);
  const panels = new THREE.Scene();
  const translate = text => window.$t ? window.$t(text) : text;
  const makePanel = (className, title, position, angle) => {
    const element = document.createElement('section');
    element.className = `desktop-card ${className}`;
    element.setAttribute('aria-label', translate(title));
    const bar = document.createElement('div');
    bar.className = 'desktop-bar'; bar.textContent = translate(title); element.append(bar);
    const object = new CSS3DObject(element);
    object.scale.setScalar(0.012);
    object.position.set(...position); object.rotation.y = angle;
    panels.add(object);
    return { element, object, baseY: position[1] };
  };
  const team = makePanel('desktop-team', 'Team', [-3.1, 3.5, -0.7], 0.16);
  const intro = document.createElement('div'); intro.className = 'desktop-intro';
  const brainName = document.createElement('strong');
  const subtitle = document.createElement('small'); subtitle.textContent = translate('Your team, together');
  intro.append(brainName, subtitle);
  const list = document.createElement('div'); list.className = 'desktop-list';
  const footer = document.createElement('button'); footer.type = 'button'; footer.className = 'desktop-footer'; footer.textContent = translate('Brain timeline');
  footer.onclick = () => onSelect({ kind:'brain' });
  team.element.append(intro, list, footer);
  const conversation = makePanel('desktop-conversation', 'Conversation', [2.1, 3.8, -1.5], -0.12);
  const message = document.createElement('div'); message.className = 'desktop-message';
  const actions = document.createElement('div'); actions.className = 'desktop-actions';
  const typing = document.createElement('small');
  const continueButton = document.createElement('button'); continueButton.type = 'button'; continueButton.textContent = translate('Continue conversation');
  continueButton.onclick = () => onSelect({ kind: 'conversation' });
  actions.append(typing, continueButton); conversation.element.append(message, actions);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const landscape = new THREE.Group(); scene.add(landscape);
  landscape.add(new THREE.HemisphereLight(0xf2f8ff, 0x638755, 1.5));
  const hills = [];
  for (const [x, z, radius] of [[-22, -36, 23], [18, -42, 29], [0, -52, 34], [40, -55, 32]]) {
    const hill = new THREE.Mesh(new THREE.SphereGeometry(radius, 40, 24), new THREE.MeshStandardMaterial({ color: 0x69b75d, roughness: 0.95 }));
    hill.scale.set(1.3, 0.35, 1); hill.position.set(x, -radius * 0.23, z); landscape.add(hill); hills.push(hill);
  }
  const desk = new THREE.Mesh(new THREE.BoxGeometry(14, 0.22, 6), new THREE.MeshPhysicalMaterial({ color: 0xc5dfef, roughness:0.22, metalness:0.15, clearcoat:1 }));
  desk.position.set(0, -0.2, 0); landscape.add(desk);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.MeshStandardMaterial({ color:0x78bb5f, roughness:1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -4.2; landscape.add(ground);
  const legMaterial = new THREE.MeshStandardMaterial({ color: 0x87a8bf, metalness:0.5, roughness:0.3 });
  for (const x of [-5.5, 5.5]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 4, 16), legMaterial);
    leg.position.set(x, -2.2, 0.8); landscape.add(leg);
  }
  let lastTheme, lastKey = '', lastChat = '', lastUpdate = 0, chatDirty = true;
  new MutationObserver(() => { chatDirty = true; }).observe(document.getElementById('log'), { childList:true, subtree:true, characterData:true });
  function update(data, time) {
    const light = document.documentElement.dataset.theme === 'light';
    if (light !== lastTheme) {
      lastTheme = light;
      hills.forEach((hill, index) => hill.material.color.setHex(light ? (index % 2 ? 0x65b34c : 0x86cb5c) : (index % 2 ? 0x163b43 : 0x254e55)));
      desk.material.color.setHex(light ? 0xc5dfef : 0x263b58);
      ground.material.color.setHex(light ? 0x78bb5f : 0x17323c);
    }
    for (const panel of [team, conversation]) panel.object.position.y = panel.baseY + (reducedMotion.matches ? 0 : Math.sin(time * 0.7 + panel.baseY) * 0.035);
    if (time - lastUpdate < 0.2) return;
    lastUpdate = time;
    const key = JSON.stringify([data.name, data.people, data.agents, data.selected, data.managerBusy]);
    if (key !== lastKey) {
      lastKey = key; brainName.textContent = data.name || 'TerminalOS';
      const rows = [];
      const heading = text => { const title = document.createElement('h3'); title.textContent = translate(text); rows.push(title); };
      const row = (name, note, status, selection, nested = false, feedback = {}) => {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'desktop-row' + (nested ? ' desktop-assignment' : '');
        button.dataset.status = status; button.title = `${name} · ${note}`;
        button.dataset.contact = selection.kind + ':' + (selection.id || '');
        button.dataset.cached = String(!!feedback.cached); button.dataset.evolved = String(!!feedback.evolved);
        button.setAttribute('aria-current', String(selection.id != null && selection.id === data.selected));
        const icon = document.createElement('span'); icon.className = 'desktop-person'; icon.textContent = name.slice(0, 1);
        const copy = document.createElement('span'); copy.className = 'desktop-copy';
        const title = document.createElement('b'); title.textContent = name;
        const detail = document.createElement('small'); detail.textContent = note;
        copy.append(title, detail); button.append(icon, copy); button.onclick = () => onSelect(selection); rows.push(button);
      };
      heading('Team');
      row(translate('Manager'), data.managerBusy ? translate('Working') : translate('Ready'), data.managerBusy ? 'busy' : 'ready', { kind:'manager' });
      for (const person of data.people.filter(person => !person.agent)) row(person.name, person.note, person.busy ? 'busy' : 'ready', { kind:'employee', id:person.id }, false, person);
      heading('Agents');
      for (const agent of data.agents) {
        const assigned = data.people.filter(person => person.agent === agent.id);
        row(agent.name, assigned.length ? translate('Working') : translate(agent.status || 'Unknown'), assigned.length ? 'busy' : agent.status === 'ready' ? 'ready' : 'away', { kind:'agent', id:agent.id });
        for (const person of assigned) row(person.name, person.note, 'busy', { kind:'employee', id:person.id }, true, person);
      }
      const focused = list.contains(document.activeElement) ? document.activeElement.dataset.contact : null;
      const scrollTop = list.scrollTop; list.replaceChildren(...rows); list.scrollTop = scrollTop;
      if (focused) [...list.querySelectorAll('button')].find(button => button.dataset.contact === focused)?.focus({ preventScroll:true });
    }
    if (chatDirty) {
      chatDirty = false;
      const lastReply = [...document.querySelectorAll('#log .msg.assistant .body')].at(-1)?.textContent?.trim() || translate('Start a conversation with your team.');
      const excerpt = lastReply.length > 1200 ? lastReply.slice(0, 1200) + '…' : lastReply;
      if (excerpt !== lastChat) { lastChat = excerpt; message.textContent = excerpt; }
    }
    typing.textContent = data.managerBusy ? translate('A chat is working…') : translate('Ready when you are');
  }
  return { update, resize: (width, height) => domRenderer.setSize(width, height), render: () => domRenderer.render(panels, camera) };
}
