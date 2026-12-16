import * as THREE from 'three';
import { CSS3DRenderer, CSS3DObject } from 'three/addons/renderers/CSS3DRenderer.js';

export function createDesktopScene({ scene, canvas, camera, onSelect }) {
  const style = document.createElement('style');
  style.textContent = `
    /* the floating windows wear the chat panel's Messenger look: its colours (index.html shares the
       --mf-* variables with .desktop-card), title bar, contact rows and status line */
    .desktop-space { position:fixed; inset:0; pointer-events:none; overflow:hidden; }
    .solo-chat .desktop-space { display:none; }
    .desktop-space .cwin.in3d { box-shadow:0 22px 55px rgba(4,25,47,.35); }
    .desktop-space .cwin.in3d .cwin-grip, .desktop-space .cwin.in3d [data-w=dock], .desktop-space .cwin.min .d3-grip { display:none; }
    /* ⇄ in the title bar and its panel: only in the scene */
    .d3-place { display:none; }
    .desktop-space .d3-place { display:inline-block; }
    .desktop-space .dc-bar .d3-place { height:18px; padding:0 6px; border:0; border-radius:5px; background:none; color:inherit; font:12px/18px inherit; font-family:inherit; cursor:pointer; }
    .desktop-space .d3-place:hover { background:var(--mf-hot, rgba(255,255,255,.12)); }
    /* the gyroscope pops up flat on the screen beside its button, so it doesn't turn with the window it turns */
    .d3-place-panel { display:flex; flex-direction:column; align-items:stretch; gap:6px; position:fixed; z-index:40; width:190px; padding:8px;
      background:var(--mf-pane, var(--panel)); color:var(--mf-ink, var(--text)); border:1px solid var(--mf-line, var(--line)); border-radius:6px;
      box-shadow:0 8px 24px rgba(10,40,80,.25); font:12px/1.3 "Segoe UI", Tahoma, system-ui, sans-serif; cursor:default; user-select:none; }
    .d3-place-panel .gyro { width:140px; height:140px; align-self:center; cursor:grab; touch-action:none; }
    .d3-place-panel .gyro.drag { cursor:grabbing; }
    .gyro .g-ball { fill:url(#gyroShade); stroke:rgba(40,110,170,.45); stroke-width:1.5; }
    .gyro .g-card { fill:rgba(42,167,232,.28); stroke:#1b8fd8; stroke-width:1.5; stroke-linejoin:round; }
    .gyro .g-card.back { fill:rgba(120,140,160,.18); stroke-dasharray:4 3; }
    .gyro .g-top { stroke:#0b5d99; stroke-width:4; stroke-linecap:round; }
    .gyro .g-ring .hit { fill:none; stroke:transparent; stroke-width:12; }
    .gyro .g-ring .line { fill:none; stroke-width:2.5; pointer-events:none; }
    .gyro .g-turn .line { stroke:#2c9c4c; } .gyro .g-tilt .line { stroke:#d0487a; }
    .gyro .g-ring:hover .line, .gyro[data-only=y] .g-turn .line, .gyro[data-only=x] .g-tilt .line { stroke-width:4.5; }
    .d3-place-panel .g-dist { display:flex; align-items:center; gap:6px; font-size:11px; color:var(--mf-soft, var(--dim)); }
    .d3-place-panel .g-dist input { flex:1; min-width:0; }
    .d3-place-panel button { padding:5px 6px; border:1px solid var(--mf-line, var(--line)); border-radius:4px; background:var(--mf-strip, transparent);
      color:inherit; font:inherit; text-align:center; cursor:pointer; }
    .d3-place-panel button:hover { background:var(--mf-hot, rgba(255,255,255,.1)); border-color:var(--mf-hotline, var(--line)); }
    .d3-place-panel small { color:var(--mf-soft, var(--dim)); font-size:11px; }
    /* the corner that turns a window in the scene (top left, over the title bar's icon) */
    .d3-turn { display:none; }
    .desktop-space .d3-turn { display:grid; place-items:center; position:absolute; left:0; top:0; width:22px; height:22px; z-index:8; cursor:grab; touch-action:none;
      font:15px/1 "Segoe UI Symbol", "Segoe UI", sans-serif; color:#0b5d99; background:radial-gradient(circle at 35% 30%, #fff 0%, #bfe2f7 100%);
      border:1px solid rgba(40,110,170,.45); border-radius:9px 0 9px 0; box-shadow:0 1px 3px rgba(10,40,80,.2); }
    .desktop-space .d3-turn:hover, .desktop-space .d3-turn.drag { background:radial-gradient(circle at 35% 30%, #fff 0%, #8fd0f4 100%); }
    .desktop-space .d3-turn.drag { cursor:grabbing; }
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
  // drag a window by its bar (not its buttons); done(position) when let go. The wheel over the bar moves it
  // nearer or farther from the camera, the spot under the pointer staying under it; done once it settles.
  const toward = new THREE.Vector3(), normal = new THREE.Vector3(), hit = new THREE.Vector3();
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(), ndc = new THREE.Vector2();
  // Shift + wheel turns it about its upright axis (Y) instead, up to ±80°, and Ctrl + wheel tilts it back or
  // forward (X), up to ±70°; turned([y, x]) once it settles. Windows turn first, then tilt (Euler order YXZ).
  const TURN_MAX = 1.4, TILT_MAX = 1.2;
  // a saved angle: a number (an older turn, Y only) or [y, x]
  function setTurn(object, turn) {
    if (Number.isFinite(turn)) object.rotation.y = turn;
    else if (Array.isArray(turn) && turn.length === 2 && turn.every(Number.isFinite)) { object.rotation.y = turn[0]; object.rotation.x = turn[1]; }
    else return false;
    return true;
  }
  // nearer (k < 0) or farther (k > 0), by a factor of e^k in distance; the spot at (x, y) on screen (the
  // window's centre if not given) stays put: moving the window by (s - 1) × (that point - camera) keeps that
  // point on the same line of sight, s times as far
  function pushBy(object, k, x, y) {
    camera.updateMatrixWorld();
    const d = object.position.distanceTo(camera.position), next = Math.max(5, Math.min(70, d * Math.exp(k)));
    hit.copy(object.position);
    if (x !== undefined) {
      const r = canvas.getBoundingClientRect();
      ndc.set((x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1);
      ray.setFromCamera(ndc, camera);
      plane.setFromNormalAndCoplanarPoint(normal.set(0, 0, 1).applyQuaternion(object.quaternion), object.position);
      if (!ray.ray.intersectPlane(plane, hit)) hit.copy(object.position);
    }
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
      clearTimeout(settle); object.userData.wheeling = true;
      if (kind === 'all') { pending.add('turn'); pending.add('move'); } else pending.add(kind);
      settle = setTimeout(() => {
        object.userData.wheeling = false;
        const now = pending; pending = new Set();
        if (now.has('turn')) turned?.([+object.rotation.y.toFixed(3), +object.rotation.x.toFixed(3)]);
        if (now.has('move')) done(object.position.toArray().map(n => +n.toFixed(3)));
      }, 250);
    };
    object.userData.commit = commit; object.userData.canTurn = !!turned;
    bar.addEventListener('wheel', e => {
      if (!active()) return;
      // (this also stops Ctrl + wheel zooming the page)
      e.preventDefault(); e.stopPropagation();
      // (with Shift held, Windows may report the wheel as sideways scrolling)
      const delta = e.deltaY || e.deltaX, notch = Math.sign(delta) * Math.min(Math.abs(delta), 120) / 120;
      if ((e.shiftKey || e.ctrlKey) && turned) { turnBy(object, e.ctrlKey ? 'x' : 'y', notch * 0.06); return commit('turn'); }
      pushBy(object, notch * 0.2, e.clientX, e.clientY);
      commit('move');
    }, { passive: false });
    placeButton(bar, object, active);
    if (turned) turnCorner(object, active);
    bar.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('button') || !active()) return;
      e.preventDefault(); bar.setPointerCapture(e.pointerId);
      document.body.classList.add('cwin-dragging');
      const sx = e.clientX, sy = e.clientY, start = object.position.clone();
      let at = null;
      const move = ev => { at = dragTo(object, start, ev.clientX - sx, ev.clientY - sy); };
      const up = () => { document.body.classList.remove('cwin-dragging'); bar.removeEventListener('pointermove', move); if (at) done(at); };
      bar.addEventListener('pointermove', move);
      bar.addEventListener('pointerup', up, { once: true });
      bar.addEventListener('pointercancel', up, { once: true });
    });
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
  // ⇄ in a window's title bar opens a gyroscope: drag the ball to turn and tilt the window freely, or drag one
  // of its rings to do only that (the level ring turns, the upright ring tilts); the little card inside shows
  // the window's angle as you go. Below it a slider sets how far away it stands, and Back to start puts it
  // where it first stood. The wheel shortcuts over the title bar still work.
  const SVG = 'http://www.w3.org/2000/svg';
  const svg = (name, attrs = {}) => { const n = document.createElementNS(SVG, name); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const NEAR = 5, FAR = 70, card = new THREE.Vector3(), angle = new THREE.Euler(0, 0, 0, 'YXZ');
  let openPanel = null;
  const closePanel = () => { openPanel?.remove(); openPanel = null; };
  addEventListener('pointerdown', e => { if (openPanel && !openPanel.contains(e.target) && !e.target.closest('.d3-place')) closePanel(); }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape') closePanel(); });
  function placeButton(bar, object, active) {
    const el = object.element;
    const button = document.createElement('button'); button.type = 'button'; button.className = 'd3-place';
    button.textContent = '⇄'; button.title = translate('Gyroscope: turn, tilt and move this window nearer or farther');
    // with the window's other buttons (they keep a press from starting a drag), else before the bar's fake ones
    const ctl = bar.querySelector('#asideCtl, .cwin-ctl');
    if (ctl) ctl.prepend(button); else bar.insertBefore(button, bar.querySelector('i'));
    button.addEventListener('click', e => {
      e.stopPropagation();
      if (openPanel?.owner === object) return closePanel();
      closePanel();
      if (!active()) return;
      const panel = document.createElement('div'); panel.className = 'd3-place-panel'; panel.owner = object;
      // the ball: its outline, the level ring (turn), the upright ring (tilt) and the window's card
      const C = 70, R = 58;
      const ball = svg('svg', { viewBox: '0 0 140 140', class: 'gyro', role: 'img', 'aria-label': translate('Gyroscope') });
      const defs = svg('defs'), grad = svg('radialGradient', { id: 'gyroShade', cx: '38%', cy: '32%', r: '75%' });
      grad.append(svg('stop', { offset: '0%', 'stop-color': '#ffffff' }), svg('stop', { offset: '100%', 'stop-color': '#bfe2f7' }));
      defs.append(grad);
      const sphere = svg('circle', { cx: C, cy: C, r: R, class: 'g-ball' });
      const cardFace = svg('polygon', { class: 'g-card' }), cardTop = svg('line', { class: 'g-top' });
      const ring = (cls, rx, ry) => { const g = svg('g', { class: 'g-ring ' + cls }); g.append(svg('ellipse', { cx: C, cy: C, rx, ry, class: 'hit' }), svg('ellipse', { cx: C, cy: C, rx, ry, class: 'line' })); return g; };
      const turnRing = ring('g-turn', R, 15), tiltRing = ring('g-tilt', 15, R);
      ball.append(defs, sphere, cardFace, cardTop, turnRing, tiltRing);
      const draw = () => {
        angle.set(object.rotation.x, object.rotation.y, 0, 'YXZ');
        const pts = [[-30, 21], [30, 21], [30, -21], [-30, -21]].map(([x, y]) => { card.set(x, y, 0).applyEuler(angle); return [C + card.x, C - card.y]; });
        cardFace.setAttribute('points', pts.map(p => p.map(n => n.toFixed(1)).join(',')).join(' '));
        // the card's top edge is drawn thicker, so you can tell back from forward; its back shows dashed
        cardTop.setAttribute('x1', pts[3][0].toFixed(1)); cardTop.setAttribute('y1', pts[3][1].toFixed(1));
        cardTop.setAttribute('x2', pts[2][0].toFixed(1)); cardTop.setAttribute('y2', pts[2][1].toFixed(1));
        card.set(0, 0, 1).applyEuler(angle);
        cardFace.classList.toggle('back', card.z < 0);
      };
      // drag: right turns the window to face right, down leans its top toward you; a ring does just its own
      ball.addEventListener('pointerdown', ev => {
        if (ev.button !== 0) return;
        ev.preventDefault(); ev.stopPropagation(); ball.setPointerCapture(ev.pointerId);
        const only = ev.target.closest('.g-turn') ? 'y' : ev.target.closest('.g-tilt') ? 'x' : '';
        ball.dataset.only = only; ball.classList.add('drag');
        let lx = ev.clientX, ly = ev.clientY;
        const move = m => {
          const dx = m.clientX - lx, dy = m.clientY - ly; lx = m.clientX; ly = m.clientY;
          if (only !== 'x') turnBy(object, 'y', dx * 0.012);
          if (only !== 'y') turnBy(object, 'x', dy * 0.012);
          draw(); object.userData.commit('turn');
        };
        const up = () => { ball.classList.remove('drag'); delete ball.dataset.only; ball.removeEventListener('pointermove', move); };
        ball.addEventListener('pointermove', move);
        ball.addEventListener('pointerup', up, { once: true });
        ball.addEventListener('pointercancel', up, { once: true });
      });
      // how far away: a slider (even steps feel even: it moves on a log scale)
      const distance = document.createElement('label'); distance.className = 'g-dist';
      const near = document.createElement('span'); near.textContent = translate('Nearer');
      const far = document.createElement('span'); far.textContent = translate('Farther');
      const slider = document.createElement('input'); slider.type = 'range'; slider.min = '0'; slider.max = '1000'; slider.dataset.place = 'distance';
      slider.setAttribute('aria-label', translate('Distance'));
      const toSlider = () => { const d = object.position.distanceTo(camera.position); slider.value = String(Math.round(1000 * Math.log(Math.max(NEAR, Math.min(FAR, d)) / NEAR) / Math.log(FAR / NEAR))); };
      slider.addEventListener('input', () => {
        const want = NEAR * Math.exp(Number(slider.value) / 1000 * Math.log(FAR / NEAR));
        pushBy(object, Math.log(want / object.position.distanceTo(camera.position)));
        object.userData.commit('move');
      });
      distance.append(near, slider, far);
      // the wheel over the ball moves it nearer or farther too
      ball.addEventListener('wheel', ev => { ev.preventDefault(); ev.stopPropagation(); pushBy(object, Math.sign(ev.deltaY) * 0.12); object.userData.commit('move'); toSlider(); }, { passive: false });
      const reset = document.createElement('button'); reset.type = 'button'; reset.className = 'wide'; reset.dataset.place = 'reset';
      reset.textContent = '↺ ' + translate('Back to start');
      reset.addEventListener('click', ev => {
        ev.stopPropagation();
        const home = object.userData.home;
        if (!home) return;
        object.position.fromArray(home.pos); object.rotation.set(0, home.turn, 0);
        object.userData.commit('all'); draw(); toSlider();
      });
      const tip = document.createElement('small');
      tip.textContent = translate('Drag the ball to turn and tilt, or a ring to do only one. Over the title bar: scroll for nearer or farther, Shift + scroll to turn, Ctrl + scroll to tilt.');
      if (object.userData.canTurn) panel.append(ball);
      panel.append(distance, reset, tip);
      panel.addEventListener('pointerdown', ev => ev.stopPropagation());
      panel.addEventListener('wheel', ev => ev.stopPropagation());
      draw(); toSlider();
      // below the button, kept on screen
      document.body.append(panel); openPanel = panel;
      const at = button.getBoundingClientRect(), w = panel.offsetWidth, h = panel.offsetHeight;
      panel.style.left = Math.round(Math.max(8, Math.min(innerWidth - w - 8, at.right - w))) + 'px';
      panel.style.top = Math.round(Math.max(8, Math.min(innerHeight - h - 8, at.bottom + 6))) + 'px';
    });
  }
  // the top-left corner turns the window, as the bottom-right one resizes it: drag sideways to turn it,
  // up or down to tilt it (like dragging the gyroscope's ball)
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
  draggable(team.element.querySelector('.dc-bar'), team.object, p => { team.baseY = p[1]; localStorage.setItem(TEAM_KEY, JSON.stringify(p)); }, undefined, a => localStorage.setItem(TEAM_TURN_KEY, JSON.stringify(a)));
  const TEAM_SIZE_KEY = 'claudeos.team3dSize';
  try { const s = JSON.parse(localStorage.getItem(TEAM_SIZE_KEY) || 'null'); if (s && Number.isFinite(s.w) && Number.isFinite(s.h)) Object.assign(team.element.style, { width: s.w + 'px', height: s.h + 'px' }); } catch { /* the default size */ }
  resizable(team.element, team.object, (s, p) => { team.baseY = p[1]; localStorage.setItem(TEAM_SIZE_KEY, JSON.stringify(s)); localStorage.setItem(TEAM_KEY, JSON.stringify(p)); });
  // the bar moves the window: the bob must not fight the drag
  team.dragging = () => document.body.classList.contains('cwin-dragging') || !!team.object.userData.wheeling;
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
  window.terminalosDesk3D = { adopt, release };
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
