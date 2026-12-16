import * as THREE from 'three';
import { CSS3DRenderer, CSS3DObject } from 'three/addons/renderers/CSS3DRenderer.js';

export function createDesktopScene({ scene, canvas, camera, onSelect }) {
  const style = document.createElement('style');
  style.textContent = `
    /* the floating windows wear the chat panel's Messenger look: its colours (index.html shares the
       --mf-* variables with .desktop-card), title bar, contact rows, "To:" line, message pane and status line */
    .desktop-space { position:fixed; inset:0; pointer-events:none; overflow:hidden; }
    .solo-chat .desktop-space { display:none; }
    .desktop-card { width:350px; height:490px; display:flex; flex-direction:column; overflow:hidden; pointer-events:auto;
      border-radius:9px; color:var(--mf-ink, var(--text)); font:13px/1.4 "Segoe UI", Tahoma, system-ui, sans-serif; backface-visibility:hidden; }
    .desktop-card .dc-bar { flex:none; display:flex; align-items:center; gap:7px; height:28px; padding:0 10px; font-size:12px;
      background:var(--mf-bar); border-bottom:1px solid var(--mf-line); color:var(--mf-ink); }
    .desktop-card .dc-bar b { flex:1; min-width:0; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .desktop-card .dc-bar i { font-style:normal; opacity:.75; letter-spacing:6px; }
    .desktop-card .me-card { margin:8px 8px 4px; }
    .desktop-card .desktop-list { overflow:auto; flex:1; min-height:0; margin:0 8px; padding:4px; background:var(--mf-pane);
      border:1px solid var(--mf-line); border-radius:4px; scrollbar-width:thin; }
    .desktop-card h3 { font:600 12px "Segoe UI", sans-serif; color:var(--mf-name); margin:8px 6px 4px; }
    .desktop-card .mgr-row { width:100%; margin:0 0 2px; font:inherit; text-align:left; background:none; }
    .desktop-card .mgr-row[aria-current=true] { background:var(--mf-hot); border-color:var(--mf-hotline); }
    .desktop-card .mgr-row b { font-weight:600; }
    .desktop-card .desktop-assignment { padding-left:30px; }
    .desktop-card .dp { position:relative; }
    .desktop-card .dp .pres { position:absolute; right:-4px; bottom:-4px; width:10px; height:10px; border-radius:50%; background:#42bc6b; box-shadow:0 0 0 2px var(--mf-pane); }
    .desktop-card [data-status=busy] .pres { background:#f0a030; }
    .desktop-card [data-status=away] .pres { background:#9aa6b6; }
    .desktop-card [data-cached=true] .dp { box-shadow:0 0 0 2px #fff, 0 0 0 4px #00bcd4; }
    .desktop-card .dc-status { flex:none; display:flex; align-items:center; gap:8px; min-height:22px; margin-top:8px; padding:3px 10px; font-size:11px;
      color:var(--mf-soft); background:var(--mf-strip); border-top:1px solid var(--mf-line); }
    .desktop-card .dc-status small { flex:1; min-width:0; font-size:11px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .desktop-card button.dc-status { width:100%; font-family:inherit; text-align:left; border:0; border-top:1px solid var(--mf-line); cursor:pointer; }
    .desktop-card button.dc-status:hover { background:var(--mf-hot); color:var(--mf-ink); }
    .desktop-card.desktop-conversation { width:430px; height:350px; }
    .desktop-card .dc-to { flex:none; display:flex; align-items:center; gap:10px; padding:4px 12px; font-size:12px; line-height:1.35;
      background:var(--mf-strip); border-bottom:1px solid var(--mf-line); }
    .desktop-card .dc-to .dp { width:30px; height:30px; font-size:15px; }
    .desktop-card .dc-to span { color:var(--mf-soft); }
    .desktop-card .dc-to em { display:block; font-size:11.5px; color:var(--mf-soft); }
    .desktop-card .desktop-message { flex:1; min-height:0; margin:8px 10px 0; padding:10px 12px; overflow:auto; background:var(--mf-pane);
      border:1px solid var(--mf-line); border-radius:4px; box-shadow:inset 0 1px 2px rgba(30,60,110,.08); color:var(--text);
      white-space:pre-wrap; overflow-wrap:anywhere; }
    .desktop-card .desktop-message .says { display:block; margin-bottom:2px; color:var(--mf-soft); font-size:12px; white-space:normal; }
    .desktop-card .desktop-message .says b { color:var(--mf-name); font-weight:600; }
    .desktop-card .dc-status button { padding:2px 12px; font:600 11px "Segoe UI", sans-serif; color:var(--mf-ink); border:1px solid var(--mf-frame); border-radius:4px;
      background:linear-gradient(180deg, #ffffff 0%, #e4effb 48%, #cfe0f4 52%, #e6f0fb 100%); cursor:pointer; }
    .desktop-card .dc-status button:hover { background:var(--mf-hot); border-color:var(--mf-hotline); }
    :root[data-theme=dark] .desktop-card .dc-status button { color:var(--mf-ink); background:var(--mf-bar); }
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
    bar.className = 'dc-bar';
    const icon = document.createElement('span'); icon.className = 'wicon'; icon.setAttribute('aria-hidden', 'true');
    const name = document.createElement('b'); name.textContent = translate(title);
    const ctl = document.createElement('i'); ctl.setAttribute('aria-hidden', 'true'); ctl.textContent = '– □ ✕';
    bar.append(icon, name, ctl); element.append(bar);
    const object = new CSS3DObject(element);
    object.scale.setScalar(0.012);
    object.position.set(...position); object.rotation.y = angle;
    panels.add(object);
    return { element, object, baseY: position[1] };
  };
  const team = makePanel('desktop-team', 'Team - Contacts', [-3.1, 3.5, -0.7], 0.16);
  // the top: who you are and the brain, like the Team tab's card
  const intro = document.createElement('div'); intro.className = 'me-card';
  const meTile = document.createElement('i'); meTile.className = 'dp me'; meTile.textContent = '🧠';
  const introText = document.createElement('div');
  const brainName = document.createElement('b');
  const subtitle = document.createElement('small'); subtitle.textContent = translate('Your team, together');
  introText.append(brainName, subtitle); intro.append(meTile, introText);
  const list = document.createElement('div'); list.className = 'desktop-list';
  const footer = document.createElement('button'); footer.type = 'button'; footer.className = 'dc-status'; footer.textContent = '🧠 ' + translate('Brain timeline');
  footer.onclick = () => onSelect({ kind:'brain' });
  team.element.append(intro, list, footer);
  const conversation = makePanel('desktop-conversation', 'Manager - Conversation', [2.1, 3.8, -1.5], -0.12);
  // the "To:" line, the message pane and the status line, as in the chat panel
  const to = document.createElement('div'); to.className = 'dc-to';
  const mgrTile = document.createElement('i'); mgrTile.className = 'dp mgr'; mgrTile.textContent = '✦';
  const toText = document.createElement('div');
  const toLine = document.createElement('div');
  const toNote = document.createElement('em'); toNote.textContent = translate('Briefs the team and splits the work');
  toText.append(toLine, toNote); to.append(mgrTile, toText);
  const message = document.createElement('div'); message.className = 'desktop-message';
  const actions = document.createElement('div'); actions.className = 'dc-status';
  const typing = document.createElement('small');
  const continueButton = document.createElement('button'); continueButton.type = 'button'; continueButton.textContent = translate('Continue conversation');
  continueButton.onclick = () => onSelect({ kind: 'conversation' });
  actions.append(typing, continueButton); conversation.element.append(to, message, actions);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const landscape = new THREE.Group(); scene.add(landscape);
  landscape.add(new THREE.HemisphereLight(0xf2f8ff, 0x638755, 1.5));
  const hills = [];
  for (const [x, z, radius] of [[-22, -36, 23], [18, -42, 29], [0, -52, 34], [40, -55, 32]]) {
    const hill = new THREE.Mesh(new THREE.SphereGeometry(radius, 40, 24), new THREE.MeshStandardMaterial({ color: 0x69b75d, roughness: 0.95 }));
    hill.scale.set(1.3, 0.35, 1); hill.position.set(x, -radius * 0.23, z); landscape.add(hill); hills.push(hill);
  }
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.MeshStandardMaterial({ color:0x78bb5f, roughness:1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -4.2; landscape.add(ground);
  let lastTheme, lastKey = '', lastChat = '', lastUpdate = 0, chatDirty = true;
  new MutationObserver(() => { chatDirty = true; }).observe(document.getElementById('log'), { childList:true, subtree:true, characterData:true });
  // a display picture's colour, the same for a name every time
  const hue = name => { let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
  function update(data, time) {
    const light = document.documentElement.dataset.theme === 'light';
    if (light !== lastTheme) {
      lastTheme = light;
      hills.forEach((hill, index) => hill.material.color.setHex(light ? (index % 2 ? 0x65b34c : 0x86cb5c) : (index % 2 ? 0x163b43 : 0x254e55)));
      ground.material.color.setHex(light ? 0x78bb5f : 0x17323c);
    }
    for (const panel of [team, conversation]) panel.object.position.y = panel.baseY + (reducedMotion.matches ? 0 : Math.sin(time * 0.7 + panel.baseY) * 0.035);
    if (time - lastUpdate < 0.2) return;
    lastUpdate = time;
    const key = JSON.stringify([data.name, data.people, data.agents, data.selected, data.managerBusy]);
    if (key !== lastKey) {
      lastKey = key; brainName.textContent = data.name || 'TerminalOS';
      const who = document.createElement('b'); who.textContent = translate('Manager');
      const state = document.createElement('span'); state.textContent = ' (' + translate(data.managerBusy ? 'Busy' : 'Online') + ')';
      toLine.replaceChildren(translate('To:') + ' ', who, state);
      const rows = [];
      const heading = (text, n) => { const title = document.createElement('h3'); title.textContent = `▾ ${translate(text)} (${n})`; rows.push(title); };
      const row = (name, note, status, selection, nested = false, feedback = {}, tile = null) => {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'mgr-row' + (nested ? ' desktop-assignment' : '');
        button.dataset.status = status; button.title = `${name} · ${note}`;
        button.dataset.contact = selection.kind + ':' + (selection.id || '');
        button.dataset.cached = String(!!feedback.cached); button.dataset.evolved = String(!!feedback.evolved);
        button.setAttribute('aria-current', String(selection.id != null && selection.id === data.selected));
        const icon = document.createElement('i'); icon.className = 'dp' + (tile ? ' mgr' : ''); icon.textContent = tile || name.slice(0, 1);
        if (!tile) icon.style.setProperty('--h', hue(name));
        const pres = document.createElement('span'); pres.className = 'pres'; icon.append(pres);
        const copy = document.createElement('div');
        const title = document.createElement('b'); title.textContent = name;
        const st = document.createElement('span'); st.className = 'st';
        st.textContent = ' (' + translate(status === 'busy' ? 'Busy' : status === 'away' ? 'Away' : 'Online') + ')';
        const detail = document.createElement('small'); detail.textContent = note;
        copy.append(title, st, detail); button.append(icon, copy); button.onclick = () => onSelect(selection); rows.push(button);
      };
      const free = data.people.filter(person => !person.agent);
      heading('Team', free.length + 1);
      row(translate('Manager'), data.managerBusy ? translate('Working') : translate('Briefs the team and splits the work'), data.managerBusy ? 'busy' : 'ready', { kind:'manager' }, false, {}, '✦');
      for (const person of free) row(person.name, person.note, person.busy ? 'busy' : 'ready', { kind:'employee', id:person.id }, false, person);
      heading('Agents', data.agents.length);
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
      const lastReply = [...document.querySelectorAll('#log .msg.assistant .body')].at(-1)?.textContent?.trim();
      const excerpt = !lastReply ? '' : lastReply.length > 1200 ? lastReply.slice(0, 1200) + '…' : lastReply;
      if (excerpt !== lastChat || !message.firstChild) {
        lastChat = excerpt;
        if (excerpt) {
          const says = document.createElement('span'); says.className = 'says';
          const name = document.createElement('b'); name.textContent = translate('Manager');
          says.append(name, ' ' + translate('says:'));
          message.replaceChildren(says, excerpt);
        } else message.textContent = translate('Start a conversation with your team.');
      }
    }
    typing.textContent = data.managerBusy ? translate('Manager is typing…') : translate('Ready when you are');
  }
  return { update, resize: (width, height) => domRenderer.setSize(width, height), render: () => domRenderer.render(panels, camera) };
}
