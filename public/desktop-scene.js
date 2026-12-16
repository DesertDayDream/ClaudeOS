import * as THREE from 'three';
import { CSS3DRenderer, CSS3DObject } from 'three/addons/renderers/CSS3DRenderer.js';
import { snapMenu, snapRect, isZone } from '/snap.js';

export function createDesktopScene({ scene, canvas, camera, onSelect }) {
  const style = document.createElement('style');
  style.textContent = `
    /* the floating windows wear the chat panel's Messenger look: its colours (index.html shares the
       --mf-* variables with .desktop-card), title bar, contact rows and status line */
    .desktop-space { position:fixed; inset:0; pointer-events:none; overflow:hidden; }
    .solo-chat .desktop-space { display:none; }
    .desktop-space .cwin.in3d { box-shadow:0 22px 55px rgba(4,25,47,.35); }
    .desktop-space .cwin.in3d .cwin-grip, .desktop-space .cwin.in3d [data-w=dock], .desktop-space .cwin.min .d3-grip { display:none; }
    /* ◎ (face the camera) in the title bar: only in the scene */
    .d3-face { display:none; }
    .desktop-space .d3-face { display:inline-block; }
    .desktop-card .dc-bar .d3-face { height:18px; padding:0 6px; border:0; border-radius:5px; background:none; color:inherit; font:13px/18px "Segoe UI Symbol", "Segoe UI", sans-serif; cursor:pointer; }
    .desktop-space .d3-face:hover { background:rgba(42,167,232,.22); }
    /* the corner that turns a window in the scene (top left, over the title bar's icon) */
    .d3-turn { display:none; }
    .desktop-space .d3-turn { display:grid; place-items:center; position:absolute; left:0; top:0; width:22px; height:22px; z-index:8; cursor:grab; touch-action:none;
      font:15px/1 "Segoe UI Symbol", "Segoe UI", sans-serif; color:#0b5d99; background:radial-gradient(circle at 35% 30%, #fff 0%, #bfe2f7 100%);
      border:1px solid rgba(40,110,170,.45); border-radius:9px 0 9px 0; box-shadow:0 1px 3px rgba(10,40,80,.2); }
    .desktop-space .d3-turn:hover, .desktop-space .d3-turn.drag { background:radial-gradient(circle at 35% 30%, #fff 0%, #8fd0f4 100%); }
    .desktop-space .d3-turn.drag { cursor:grabbing; }
    /* keep the title bar's icon clear of the corner (bars have 10px left padding, the corner is 22px) */
    .desktop-space .wicon { margin-left:16px; }
    /* the corner that resizes a window in the scene */
    .desktop-space .d3-grip { position:absolute; right:0; bottom:0; width:18px; height:18px; z-index:7; cursor:nwse-resize; touch-action:none;
      background:linear-gradient(135deg, transparent 50%, rgba(40,90,150,.45) 50%, rgba(40,90,150,.45) 58%, transparent 58%, transparent 70%, rgba(40,90,150,.45) 70%, rgba(40,90,150,.45) 78%, transparent 78%); }
    .desktop-space .d3-grip:hover { background-color:rgba(42,167,232,.18); border-radius:0 0 8px 0; }
    .desktop-space > div > aside { box-shadow:0 22px 55px rgba(4,25,47,.35); }
    .desktop-card { width:350px; height:490px; display:flex; flex-direction:column; overflow:hidden; pointer-events:auto;
      border-radius:9px; color:var(--mf-ink, var(--text)); font:13px/1.4 "Segoe UI", Tahoma, system-ui, sans-serif; backface-visibility:hidden; }
    .desktop-card .dc-bar { flex:none; display:flex; align-items:center; gap:7px; height:28px; padding:0 10px; font-size:12px;
      background:var(--mf-bar); border-bottom:1px solid var(--mf-line); color:var(--mf-ink); }
    .desktop-card .dc-bar b { flex:1; min-width:0; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .desktop-card .dc-ctl { display:flex; gap:2px; }
    .desktop-card .dc-ctl button { height:18px; min-width:22px; padding:0 5px; border:0; border-radius:5px; background:none; color:inherit; opacity:.8; font:12px/18px "Segoe UI Symbol", "Segoe UI", sans-serif; cursor:pointer; }
    .desktop-card .dc-ctl button:hover { opacity:1; background:rgba(42,167,232,.22); }
    .desktop-card .dc-ctl button.close:hover { color:#fff; background:#d9443a; }
    /* the Team window minimized (its bar only), full screen (out of the scene, filling the page) or closed (👥 Team brings it back) */
    .desktop-card.min { height:auto !important; }
    .desktop-card.min > :not(.dc-bar) { display:none !important; }
    .desktop-card.max { position:fixed !important; inset:0 !important; width:auto !important; height:auto !important; transform:none !important; z-index:25; border-radius:0; }
    .desktop-card.snapped { position:fixed !important; left:var(--sx) !important; top:var(--sy) !important; width:var(--sw) !important; height:var(--sh) !important; transform:none !important; z-index:25; }
    .desktop-card.snapped.min { height:auto !important; }
    .desktop-card.closed { display:none !important; }
    #teamReopen { position:fixed; right:18px; bottom:18px; z-index:30; padding:9px 16px; border-radius:22px; border:1px solid var(--line); background:var(--panel); color:var(--text);
      font:600 13px/1 inherit; font-family:inherit; cursor:pointer; box-shadow:0 8px 24px rgba(0,0,0,.35); }
    #teamReopen:hover { border-color:#d97757; }
    :root:not([data-view="simple"]) #teamReopen, .solo-chat #teamReopen { display:none !important; }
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
    const ctl = document.createElement('span'); ctl.className = 'dc-ctl';
    for (const [w, text, tip] of [['min', '–', translate('Minimize: fold the window down to its title bar')], ['max', '□', translate('Full screen: the window fills the whole screen')], ['close', '✕', translate('Close this window')]]) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'wc' + (w === 'close' ? ' close' : ''); b.dataset.w = w; b.textContent = text; b.title = tip;
      ctl.append(b);
    }
    bar.append(icon, name, ctl); element.append(bar);
    const object = new CSS3DObject(element);
    object.scale.setScalar(0.012);
    object.position.set(...position); object.rotation.y = angle;
    panels.add(object);
    return { element, object, baseY: position[1] };
  };
  const TEAM_KEY = 'claudeos.team3d';
  const right = new THREE.Vector3(), up = new THREE.Vector3();
  // where a pixel of pointer movement takes a window at its distance: across the view, following the pointer
  function dragTo(object, start, dx, dy) {
    camera.updateMatrixWorld();
    right.setFromMatrixColumn(camera.matrixWorld, 0); up.setFromMatrixColumn(camera.matrixWorld, 1);
    const k = 2 * camera.position.distanceTo(start) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.max(1, canvas.clientHeight);
    object.position.copy(start).addScaledVector(right, dx * k).addScaledVector(up, -dy * k);
    return object.position.toArray().map(n => +n.toFixed(3));
  }
  // drag a window by its bar (not its buttons); done(position) when let go (the wheel over it too, see pushBy). Its top-left corner turns it
  // about its upright axis (Y), up to ±80°, and tilts it back or forward (X), up to ±70°; turned([y, x]) once
  // it settles. Windows turn first, then tilt (Euler order YXZ).
  const TURN_MAX = 1.4, TILT_MAX = 1.2;
  // a saved angle: a number (an older turn, Y only) or [y, x]
  function setTurn(object, turn) {
    if (Number.isFinite(turn)) object.rotation.y = turn;
    else if (Array.isArray(turn) && turn.length === 2 && turn.every(Number.isFinite)) { object.rotation.y = turn[0]; object.rotation.x = turn[1]; }
    else return false;
    return true;
  }
  // the wheel over a window's title bar moves it nearer or farther (5 to 70 from the camera), by a factor of
  // e^k in distance; the spot under the pointer stays under it: moving the window by (s - 1) × (that point -
  // camera) keeps that point on the same line of sight, s times as far
  const toward = new THREE.Vector3(), normal = new THREE.Vector3(), hit = new THREE.Vector3();
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(), ndc = new THREE.Vector2();
  function pushBy(object, k, x, y) {
    camera.updateMatrixWorld();
    const d = object.position.distanceTo(camera.position), next = Math.max(5, Math.min(70, d * Math.exp(k)));
    const r = canvas.getBoundingClientRect();
    ndc.set((x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1);
    ray.setFromCamera(ndc, camera);
    plane.setFromNormalAndCoplanarPoint(normal.set(0, 0, 1).applyQuaternion(object.quaternion), object.position);
    if (!ray.ray.intersectPlane(plane, hit)) hit.copy(object.position);
    toward.copy(hit).sub(camera.position);
    object.position.addScaledVector(toward, next / d - 1);
  }
  // turn about the upright axis ('y') or tilt ('x'), within the limits
  function turnBy(object, axis, step) {
    const max = axis === 'x' ? TILT_MAX : TURN_MAX;
    object.rotation[axis] = Math.max(-max, Math.min(max, object.rotation[axis] + step));
  }
  function draggable(bar, object, done, active = () => true, turned = null) {
    bar.style.cursor = 'grab'; bar.style.touchAction = 'none';
    let settle = 0;
    // tell the owner once the window has settled (the Team window's bob waits meanwhile; not the page-wide
    // dragging flag, which re-lays out the chat windows)
    // (what changed is kept until then: a turn then a move in quick succession saves both)
    let pending = new Set();
    const commit = kind => {
      clearTimeout(settle); object.userData.settling = true;
      if (kind === 'all') { pending.add('turn'); pending.add('move'); } else pending.add(kind);
      settle = setTimeout(() => {
        object.userData.settling = false;
        const now = pending; pending = new Set();
        if (now.has('turn')) turned?.([+object.rotation.y.toFixed(3), +object.rotation.x.toFixed(3)]);
        if (now.has('move')) done(object.position.toArray().map(n => +n.toFixed(3)));
      }, 250);
    };
    object.userData.commit = commit; object.userData.canTurn = !!turned;
    if (turned) { turnCorner(object, active); faceButton(bar, object, active); }
    bar.addEventListener('wheel', e => {
      if (!active()) return;
      e.preventDefault(); e.stopPropagation();
      pushBy(object, Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 120) / 120 * 0.2, e.clientX, e.clientY);
      commit('move');
    }, { passive: false });
    bar.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('button') || !active()) return;
      grab(e);
    });
    // (also called to carry on a drag that began on the page: a snapped window coming loose, see grab below)
    const grab = e => {
      // a window just back from the page goes into the scene's layer now, not at the next frame: moving it
      // there drops the pointer capture, and the pointer would then talk to whatever lies over the bar
      const layer = domRenderer.domElement.firstChild;
      if (layer && object.parent === panels && object.element.parentNode !== layer) layer.appendChild(object.element);
      e.preventDefault?.(); try { bar.setPointerCapture(e.pointerId); } catch { /* the pointer is already up */ }
      document.body.classList.add('cwin-dragging');
      const sx = e.clientX, sy = e.clientY, start = object.position.clone();
      let at = null;
      const move = ev => { at = dragTo(object, start, ev.clientX - sx, ev.clientY - sy); };
      // the whole page listens until it is let go, so the drag goes on even if the capture is lost
      const up = () => {
        document.body.classList.remove('cwin-dragging');
        removeEventListener('pointermove', move, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true);
        if (at) done(at);
      };
      addEventListener('pointermove', move, true);
      addEventListener('pointerup', up, true);
      addEventListener('pointercancel', up, true);
    };
    object.userData.grab = grab;
  }
  // where a window lying flat on the page at rect (page pixels) goes in the scene to look the same there: facing
  // the camera squarely, at the depth where one of its pixels is one pixel on screen, under the same spot.
  // { pos, turn: [y, x], size: { w, h } }, as adopt takes them
  const fwd = new THREE.Vector3(), seen = new THREE.Vector3(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
  function fromScreen(rect) {
    camera.updateMatrixWorld();
    const box = canvas.getBoundingClientRect();
    const d = 0.012 * Math.max(1, box.height) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    seen.set((rect.x + rect.w / 2 - box.left) / box.width * 2 - 1, -(rect.y + rect.h / 2 - box.top) / box.height * 2 + 1, 0.5).unproject(camera).sub(camera.position);
    camera.getWorldDirection(fwd);
    seen.multiplyScalar(d / Math.max(1e-6, seen.dot(fwd))).add(camera.position);
    euler.setFromQuaternion(camera.quaternion, 'YXZ');
    const r3 = n => +n.toFixed(3);
    return { pos: seen.toArray().map(r3), turn: [r3(Math.max(-TURN_MAX, Math.min(TURN_MAX, euler.y))), r3(Math.max(-TILT_MAX, Math.min(TILT_MAX, euler.x)))],
      size: { w: Math.round(rect.w), h: Math.round(rect.h) } };
  }
  // drag a window's corner to resize it (in its own pixels, so the corner follows the pointer: it grows to the
  // right and down while the top-left stays put); done(size, position) when let go
  const MIN = { w: 300, h: 240 }, axisX = new THREE.Vector3(), axisY = new THREE.Vector3();
  function resizable(el, object, done, active = () => true) {
    const grip = document.createElement('div'); grip.className = 'd3-grip'; grip.title = translate('Drag to resize'); el.append(grip);
    grip.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !active()) return;
      e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId);
      document.body.classList.add('cwin-dragging');
      camera.updateMatrixWorld();
      // element pixels per screen pixel at the window's distance
      const f = 2 * camera.position.distanceTo(object.position) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.max(1, canvas.clientHeight) / object.scale.x;
      axisX.set(1, 0, 0).applyQuaternion(object.quaternion); axisY.set(0, 1, 0).applyQuaternion(object.quaternion);
      const sw = el.offsetWidth, sh = el.offsetHeight, sx = e.clientX, sy = e.clientY, start = object.position.clone();
      let size = null;
      const move = ev => {
        size = { w: Math.round(Math.max(MIN.w, Math.min(1600, sw + (ev.clientX - sx) * f))), h: Math.round(Math.max(MIN.h, Math.min(1200, sh + (ev.clientY - sy) * f))) };
        el.style.width = size.w + 'px'; el.style.height = size.h + 'px';
        // the element is centred on its position: shift it by half the growth so the top-left corner stays
        object.position.copy(start).addScaledVector(axisX, (size.w - sw) / 2 * object.scale.x).addScaledVector(axisY, -(size.h - sh) / 2 * object.scale.y);
      };
      const up = () => { document.body.classList.remove('cwin-dragging'); grip.removeEventListener('pointermove', move); if (size) done(size, object.position.toArray().map(n => +n.toFixed(3))); };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up, { once: true });
      grip.addEventListener('pointercancel', up, { once: true });
    });
  }
  // the top-left corner turns the window, as the bottom-right one resizes it: drag sideways to turn it,
  // up or down to tilt it
  function turnCorner(object, active) {
    const grip = document.createElement('div'); grip.className = 'd3-turn'; grip.title = translate('Drag to turn and tilt');
    grip.textContent = '⟲'; object.element.append(grip);
    grip.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !active()) return;
      e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId);
      grip.classList.add('drag');
      let lx = e.clientX, ly = e.clientY;
      const move = m => {
        turnBy(object, 'y', (m.clientX - lx) * 0.01); turnBy(object, 'x', (m.clientY - ly) * 0.01);
        lx = m.clientX; ly = m.clientY;
        object.userData.commit('turn');
      };
      const up = () => { grip.classList.remove('drag'); grip.removeEventListener('pointermove', move); };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up, { once: true });
      grip.addEventListener('pointercancel', up, { once: true });
    });
  }
  // ◎ in the title bar turns the window to face the camera head on (it eases there, then is remembered).
  // A window facing +Z turned by y then tilted by x (YXZ) faces (cos x sin y, -sin x, cos x cos y)
  const look = new THREE.Vector3();
  function faceCamera(object) {
    look.copy(camera.position).sub(object.position);
    const y = Math.max(-TURN_MAX, Math.min(TURN_MAX, Math.atan2(look.x, look.z)));
    const x = Math.max(-TILT_MAX, Math.min(TILT_MAX, -Math.atan2(look.y, Math.hypot(look.x, look.z))));
    const y0 = object.rotation.y, x0 = object.rotation.x, t0 = performance.now(), ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 350;
    const step = now => {
      const t = ms ? Math.min(1, (now - t0) / ms) : 1, e = 1 - (1 - t) ** 3;
      object.rotation.y = y0 + (y - y0) * e; object.rotation.x = x0 + (x - x0) * e;
      object.userData.commit('turn');
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function faceButton(bar, object, active) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'd3-face'; b.textContent = '◎';
    b.title = translate('Face me: turn the window straight toward you'); b.setAttribute('aria-label', translate('Face me'));
    b.addEventListener('pointerdown', e => e.stopPropagation());
    b.addEventListener('click', e => { e.stopPropagation(); if (active()) faceCamera(object); });
    // first among the bar's buttons (the Team window's are drawn, so before those)
    bar.querySelector('.cwin-ctl, #asideCtl, .dc-ctl')?.prepend(b);
  }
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
  try { const p = JSON.parse(localStorage.getItem(TEAM_KEY) || 'null'); if (Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)) { team.object.position.fromArray(p); team.baseY = p[1]; } } catch { /* the default place */ }
  const TEAM_TURN_KEY = 'claudeos.team3dTurn';
  team.object.rotation.order = 'YXZ'; team.object.userData.home = { pos: [-3.1, 3.5, -0.7], turn: 0.16 };
  try { setTurn(team.object, JSON.parse(localStorage.getItem(TEAM_TURN_KEY) || 'null')); } catch { /* the default angle */ }
  draggable(team.element.querySelector('.dc-bar'), team.object, p => { team.baseY = p[1]; localStorage.setItem(TEAM_KEY, JSON.stringify(p)); }, () => !teamOut, a => localStorage.setItem(TEAM_TURN_KEY, JSON.stringify(a)));
  const TEAM_SIZE_KEY = 'claudeos.team3dSize';
  try { const s = JSON.parse(localStorage.getItem(TEAM_SIZE_KEY) || 'null'); if (s && Number.isFinite(s.w) && Number.isFinite(s.h)) Object.assign(team.element.style, { width: s.w + 'px', height: s.h + 'px' }); } catch { /* the default size */ }
  resizable(team.element, team.object, (s, p) => { team.baseY = p[1]; localStorage.setItem(TEAM_SIZE_KEY, JSON.stringify(s)); localStorage.setItem(TEAM_KEY, JSON.stringify(p)); }, () => !teamOut);
  // the bar moves the window: the bob must not fight the drag
  team.dragging = () => document.body.classList.contains('cwin-dragging') || !!team.object.userData.settling;
  // its title bar's buttons, as on the chat panel: minimize, full screen (it leaves the scene for the page, as
  // the chat does) and close, then 👥 Team in the bottom right (left of 💬 Chat when that shows) brings it back;
  // remembered on this PC. A minimized window opens again from a click on its bar.
  const TEAM_STATE_KEY = 'claudeos.team3dState';
  let teamView = ['min', 'max', 'closed'].includes(localStorage.getItem(TEAM_STATE_KEY)) ? localStorage.getItem(TEAM_STATE_KEY) : '';
  const teamReopen = document.createElement('button'); teamReopen.type = 'button'; teamReopen.id = 'teamReopen'; teamReopen.hidden = true;
  teamReopen.textContent = '👥 ' + translate('Team'); teamReopen.title = translate('Open the Team window again');
  document.body.append(teamReopen);
  const chatReopen = document.getElementById('chatReopen');
  const placeReopen = () => { teamReopen.style.right = chatReopen && !chatReopen.hidden ? `${18 + chatReopen.offsetWidth + 10}px` : ''; };
  if (chatReopen) new MutationObserver(placeReopen).observe(chatReopen, { attributes: true, attributeFilter: ['hidden'] });
  let teamOut = false; // out of the scene, on the page (full screen or snapped)
  const TEAM_SNAP_KEY = 'claudeos.team3dSnap';
  let teamSnap = null;
  try { teamSnap = JSON.parse(localStorage.getItem(TEAM_SNAP_KEY) || 'null'); } catch { teamSnap = null; }
  if (!isZone(teamSnap)) teamSnap = null;
  function applyTeamView() {
    const el = team.element, snapped = !!teamSnap && teamView !== 'max', out = teamView === 'max' || snapped;
    for (const k of ['min', 'max', 'closed']) el.classList.toggle(k, teamView === k);
    el.classList.toggle('snapped', snapped);
    if (snapped) { const r = snapRect(teamSnap); for (const [k, v] of Object.entries({ x: r.x, y: r.y, w: r.w, h: r.h })) el.style.setProperty('--s' + k, v + 'px'); }
    if (teamSnap) localStorage.setItem(TEAM_SNAP_KEY, JSON.stringify(teamSnap)); else localStorage.removeItem(TEAM_SNAP_KEY);
    el.querySelector('[data-w="min"]').textContent = teamView === 'min' ? '▭' : '–';
    el.querySelector('[data-w="max"]').textContent = teamView === 'max' ? '❐' : '□';
    if (out && !teamOut) { team.object.userData.transform = el.style.transform; panels.remove(team.object); document.body.append(el); }
    else if (!out && teamOut) { el.style.transform = team.object.userData.transform || ''; panels.add(team.object); }
    teamOut = out;
    teamReopen.hidden = teamView !== 'closed'; placeReopen();
    if (teamView) localStorage.setItem(TEAM_STATE_KEY, teamView); else localStorage.removeItem(TEAM_STATE_KEY);
  }
  const teamBar = team.element.querySelector('.dc-bar');
  teamBar.querySelector('.dc-ctl').addEventListener('pointerdown', e => e.stopPropagation());
  teamBar.querySelector('.dc-ctl').addEventListener('click', e => {
    const b = e.target.closest('[data-w]');
    if (!b) return;
    const v = b.dataset.w === 'close' ? 'closed' : b.dataset.w;
    if (v === 'max') teamSnap = null;
    teamView = teamView === v ? '' : v; applyTeamView();
  });
  // hovering full screen offers the snap layouts (snap.js), as on the chat windows: a zone lays the window flat
  // there on the page; dragging its bar puts it back in the scene where it was
  snapMenu(teamBar.querySelector('[data-w="max"]'), z => { teamSnap = z; teamView = ''; applyTeamView(); }, () => innerWidth > 760);
  // dragged while snapped, it comes loose into the scene right where it lies (facing you, as big as it looked)
  // and goes on following the pointer from there
  teamBar.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !teamSnap || teamView === 'max' || e.target.closest('.dc-ctl')) return;
    const sx = e.clientX, sy = e.clientY;
    const move = ev => {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      stop();
      const s = fromScreen(snapRect(teamSnap));
      team.object.position.fromArray(s.pos); team.baseY = s.pos[1]; setTurn(team.object, s.turn);
      if (teamView !== 'min') Object.assign(team.element.style, { width: s.size.w + 'px', height: s.size.h + 'px' });
      localStorage.setItem(TEAM_KEY, JSON.stringify(s.pos)); localStorage.setItem(TEAM_TURN_KEY, JSON.stringify(s.turn));
      if (teamView !== 'min') localStorage.setItem(TEAM_SIZE_KEY, JSON.stringify(s.size));
      teamSnap = null; applyTeamView();
      team.object.userData.grab(ev);
    };
    const stop = () => { teamBar.removeEventListener('pointermove', move); teamBar.removeEventListener('pointerup', stop); };
    teamBar.setPointerCapture(e.pointerId);
    teamBar.addEventListener('pointermove', move);
    teamBar.addEventListener('pointerup', stop);
  });
  addEventListener('resize', () => { if (teamSnap) applyTeamView(); });
  teamBar.addEventListener('click', e => { if (teamView === 'min' && !e.target.closest('.dc-ctl')) { teamView = ''; applyTeamView(); } });
  teamReopen.addEventListener('click', () => { teamView = ''; applyTeamView(); });
  applyTeamView();
  // ---- real chat windows in the scene ----
  // The chat panel (desk.js) and the chat windows (chatwin.js) float here, tilted like the Team window; full
  // screen they go back to the page. Slot 0 is the chat panel's, the chat windows take the next ones.
  const SLOTS = [[2.6, 4.3, -1.0, -0.14], [9.6, 4.3, -2.6, -0.34], [-9.4, 4.3, -2.6, 0.36], [14.2, 4.3, -4.8, -0.5]];
  const held = new Map(); // window element -> its CSS3DObject, while it is in the scene
  const objects = new WeakMap();
  // i: the window's turn among those in the scene (its default place); pos: where it was moved to, if it was;
  // moved(pos) is told where it is let go
  // bar: what drags it (a chat window's title bar unless told); selectable: its text can be selected (the chat panel);
  // resized(size): told its new size when its corner is let go (its place is told to moved as well);
  // turn: the angle it was turned to, if it was ([y, x], or a number for y alone), and turned([y, x]) is told a new one
  function adopt(el, i, pos, moved, { bar = el.querySelector('.cwin-bar'), selectable = false, resized = null, turn = null, turned = null } = {}) {
    // one 3D object per window, made once (so its bar gets one drag handler, live only while in the scene)
    let object = objects.get(el);
    if (!object) {
      object = new CSS3DObject(el); object.scale.setScalar(0.012); object.rotation.order = 'YXZ'; objects.set(el, object);
      draggable(bar, object, p => object.userData.moved?.(p), () => held.get(el) === object, a => object.userData.turned?.(a));
      resizable(el, object, (s, p) => { object.userData.resized?.(s); object.userData.moved?.(p); }, () => held.get(el) === object);
    }
    object.userData.resized = resized; object.userData.turned = turned;
    // back in the scene: the renderer only rewrites a transform that changed, so put back the one it last set
    if (!held.has(el)) { Object.assign(el.style, { position: 'absolute', pointerEvents: 'auto', userSelect: selectable ? '' : 'none', transform: object.userData.transform || '' }); panels.add(object); held.set(el, object); }
    else if (selectable) el.style.userSelect = '';
    object.userData.moved = moved;
    const [x, y, z, r] = SLOTS[Math.min(i, SLOTS.length - 1)];
    const extra = Math.max(0, i - SLOTS.length + 1);
    object.userData.home = { pos: [x + extra * 5.8, y, z - extra * 1.8], turn: r };
    if (Array.isArray(pos) && pos.length === 3 && pos.every(Number.isFinite)) object.position.fromArray(pos);
    else object.position.fromArray(object.userData.home.pos);
    if (!setTurn(object, turn)) object.rotation.set(0, r, 0);
  }
  function release(el) {
    const object = held.get(el);
    if (!object) return;
    held.delete(el);
    object.userData.transform = el.style.transform;
    panels.remove(object); // (this takes the element out of the scene)
    Object.assign(el.style, { position: '', transform: '', pointerEvents: '', userSelect: '' });
    document.body.appendChild(el);
  }
  // carry on a drag begun on the page (pointer event ev) in the scene, for a window that just came into it
  const grab = (el, ev) => held.get(el)?.userData.grab?.(ev);
  // every window back to its default place, angle and size: the Team window here, the others where they live
  function reset() {
    team.object.position.fromArray(team.object.userData.home.pos); team.baseY = team.object.userData.home.pos[1];
    team.object.rotation.set(0, team.object.userData.home.turn, 0);
    team.element.style.width = ''; team.element.style.height = '';
    for (const k of [TEAM_KEY, TEAM_TURN_KEY, TEAM_SIZE_KEY]) localStorage.removeItem(k);
    teamSnap = null; if (teamView !== 'closed') teamView = ''; applyTeamView();
    document.dispatchEvent(new Event('terminalos:desk3d-reset'));
  }
  window.terminalosDesk3D = { adopt, release, fromScreen, grab, reset };
  document.dispatchEvent(new Event('terminalos:desk3d'));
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
  let lastTheme, lastKey = '', lastUpdate = 0;
  // a display picture's colour, the same for a name every time
  const hue = name => { let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
  function update(data, time) {
    const light = document.documentElement.dataset.theme === 'light';
    if (light !== lastTheme) {
      lastTheme = light;
      hills.forEach((hill, index) => hill.material.color.setHex(light ? (index % 2 ? 0x65b34c : 0x86cb5c) : (index % 2 ? 0x163b43 : 0x254e55)));
      ground.material.color.setHex(light ? 0x78bb5f : 0x17323c);
    }
    for (const panel of [team]) if (!panel.dragging()) panel.object.position.y = panel.baseY + (reducedMotion.matches ? 0 : Math.sin(time * 0.7 + panel.baseY) * 0.035);
    if (time - lastUpdate < 0.2) return;
    lastUpdate = time;
    const key = JSON.stringify([data.name, data.people, data.agents, data.selected, data.managerBusy]);
    if (key !== lastKey) {
      lastKey = key; brainName.textContent = data.name || 'TerminalOS';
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
  }
  return { update, resize: (width, height) => domRenderer.setSize(width, height), render: () => domRenderer.render(panels, camera) };
}
