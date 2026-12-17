// TerminalOS front end: the Messenger desktop, brain orb, and live team.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { events } from '/events.js';
import { createDesktopScene } from './desktop-scene.js';
import { SphereStatus } from './sphere-status.js';
import { APPS, appForServer, normServer } from './apps.js';
import * as office from './office.js';
import * as mx from '/messenger.js'; // one shared copy with chat.js (the build leaves it out of app.js)
import { modelTier, effortLevel, rating, modelFamily, runQuality, needsWork, weakRun } from './minds.js';

const TOKEN = window.CLAUDEOS_TOKEN;
async function api(path, body) {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'x-claudeos-token': TOKEN },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return res.json().catch(() => ({ error: `HTTP ${res.status}` }));
}

const TYPE_COLORS = { brain: 0xc9a7ff, user: 0xffc861, feedback: 0xff7aa8, project: 0x5fd4ff, reference: 0x7dff9e };
const SOURCE_COLORS = { personal: 0xd97757, plugin: 0x7b8cff, project: 0x4fd1a5, contractor: 0x8a8fa8 };
const FIRST_NAMES = ['Ada', 'Bram', 'Cleo', 'Dax', 'Esme', 'Finn', 'Gia', 'Hugo', 'Iris', 'Jude', 'Kai', 'Lena',
  'Milo', 'Nova', 'Otto', 'Pia', 'Quinn', 'Rhea', 'Sol', 'Tess', 'Uma', 'Vik', 'Wren', 'Xan', 'Yara', 'Zed'];
const BUSY_WINDOW_MS = 30 * 60 * 1000;   // a session with no Stop for 30 min counts as finished

// ---------- helpers ----------
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let s = seed || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hex = n => '#' + n.toString(16).padStart(6, '0');
const easeOutBack = t => { const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
function ago(ts) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString();
}

// ---------- scene ----------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05060d);
scene.fog = new THREE.FogExp2(0x05060d, 0.018);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
camera.position.set(0, 5, 17);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.autoRotate = false;
controls.minDistance = 8;
controls.maxDistance = 80;
controls.minPolarAngle = Math.PI * 0.3;
controls.maxPolarAngle = Math.PI * 0.53;
controls.minAzimuthAngle = -0.55;
controls.maxAzimuthAngle = 0.55;
// right-drag moves the camera up, down and sideways (OrbitControls pans with the right button, across the
// screen); the point it looks at stays within reach of the scene, and ⟲ Reset view brings it back
controls.enablePan = true;
controls.screenSpacePanning = true;
const PAN_MIN = new THREE.Vector3(-30, -3, -20), PAN_MAX = new THREE.Vector3(30, 18, 20), panShift = new THREE.Vector3();
controls.addEventListener('change', () => {
  panShift.copy(controls.target).clamp(PAN_MIN, PAN_MAX).sub(controls.target);
  if (panShift.lengthSq()) { controls.target.add(panShift); camera.position.add(panShift); }
});
controls.target.set(0, 2.7, 0);
let userMoved = false, previousAvailable = 0;
const desktopScene = createDesktopScene({ scene, canvas, camera, onSelect: selectDesktopContact });

scene.add(new THREE.AmbientLight(0x8890c0, 0.55));
const key = new THREE.DirectionalLight(0xffffff, 1.6);
key.position.set(6, 12, 10);
scene.add(key);
const brainLight = new THREE.PointLight(0x9fb4ff, 30, 40, 1.6);
scene.add(brainLight);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const labels = new Set(); // the name tags over the team, brighter on the day sky
const dayLabel = o => document.documentElement.dataset.theme === 'light' ? Math.min(1, o + 0.4) : o;
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.7, 0.5, 0.6);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function resize() {
  const { width: w, height: h } = canvas.getBoundingClientRect();
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  const aside = document.querySelector('aside');
  const docked = [...document.querySelectorAll('.cwin.docked:not(.min):not(.max)')];
  if (!['chat-float', 'chat-max', 'chat-closed', 'chat-3d'].some(name => document.documentElement.classList.contains(name))) docked.push(aside);
  const left = Math.min(w, ...docked.filter(element => element && getComputedStyle(element).display !== 'none')
    .map(element => element.getBoundingClientRect()).filter(rect => rect.width > 0).map(rect => Math.max(0, rect.left)));
  const available = Math.max(300, left);
  const covered = w - Math.min(w, available);
  if (covered) camera.setViewOffset(w, h, covered / 2, 0, w, h); else camera.clearViewOffset();
  if (!userMoved || Math.abs(available - previousAvailable) > 10) {
    const distance = Math.max(15, 12 * h / available);
    camera.position.set(0, 2.7 + distance * 0.14, distance);
    controls.target.set(0, 2.7, 0);
  }
  previousAvailable = available;
  desktopScene.resize(w, h);
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
new ResizeObserver(resize).observe(canvas);
new ResizeObserver(resize).observe(document.querySelector('aside'));
new MutationObserver(resize).observe(document.documentElement, { attributes: true, attributeFilter: ['data-view', 'class'] });
const dockObserver = new MutationObserver(resize);
new MutationObserver(() => {
  dockObserver.disconnect();
  for (const window of document.querySelectorAll('.cwin')) dockObserver.observe(window, { attributes: true, attributeFilter: ['style', 'class'] });
  resize();
}).observe(document.body, { childList: true });
resize();

// ---------- textures ----------
function radialTexture(stops, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) grad.addColorStop(o, col);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const puffTex = radialTexture([[0, 'rgba(255,255,255,0.9)'], [0.35, 'rgba(255,255,255,0.45)'], [1, 'rgba(255,255,255,0)']]);
const glowTex = radialTexture([[0, 'rgba(255,255,255,1)'], [0.2, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']]);
const ringTex = radialTexture([[0, 'rgba(255,255,255,0)'], [0.7, 'rgba(255,255,255,0)'], [0.85, 'rgba(255,255,255,0.9)'], [1, 'rgba(255,255,255,0)']]);

// ---------- stars ----------
{
  const r = rng(7), pts = [];
  for (let i = 0; i < 1400; i++) {
    const v = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(90 + r() * 120);
    pts.push(v.x, v.y, v.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0x6670a0, size: 0.6, sizeAttenuation: true, fog: false }));
  scene.add(stars);
  // the light theme turns the night sky into a day sky: no stars, softer glow
  const night = scene.background, day = (() => {
    const c = document.createElement('canvas'); c.width = 2; c.height = 256;
    const g = c.getContext('2d'), grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#6cc3f0'); grad.addColorStop(0.6, '#d3f0fc'); grad.addColorStop(1, '#e4f6dc');
    g.fillStyle = grad; g.fillRect(0, 0, 2, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const sky = () => {
    const light = document.documentElement.dataset.theme === 'light';
    scene.background = light ? day : night;
    scene.fog.color.setHex(light ? 0xd3f0fc : 0x05060d);
    scene.fog.density = light ? 0.006 : 0.018;
    stars.visible = !light;
    bloom.strength = light ? 0.3 : 0.25;
    bloom.threshold = light ? 0.98 : 0.85; // the day sky is bright: only real highlights glow
    for (const l of labels) { if (!l.parent) { labels.delete(l); continue; } l.userData.paint?.(light); }
  };
  new MutationObserver(sky).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  sky();
}

// ---------- the brain cloud ----------
const cloud = new THREE.Group();
scene.add(cloud);
const puffs = []; // the old cloud of puffs; memories now sit on a timeline (below)
const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x7f95ff, transparent: true, opacity: 0.12,
  depthWrite: false, blending: THREE.AdditiveBlending }));
core.scale.setScalar(9);
core.visible = false;
cloud.add(core);

// ---------- memory dots ----------
const dotGeo = new THREE.SphereGeometry(0.075, 12, 12);
const memories = new Map(); // id -> { mesh, halo, data, born, flash }
const memoryGroup = new THREE.Group();
cloud.add(memoryGroup);
function addMemory(m, delay, big) {
  const color = TYPE_COLORS[m.type] ?? TYPE_COLORS.project;
  const mesh = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color }));
  mesh.scale.setScalar(0.0001);
  mesh.userData.kind = 'memory';
  mesh.userData.id = m.id;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity: 0.55,
    depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.setScalar(0.0001);
  mesh.add(halo);
  const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, color, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending }));
  mesh.add(ring);
  memoryGroup.add(mesh);
  memories.set(m.id, { mesh, halo, ring, data: m, born: performance.now() + delay, big, twinkle: Math.random() * 6 });
}

function removeMemory(id) {
  const e = memories.get(id);
  if (!e) return;
  memoryGroup.remove(e.mesh);
  e.mesh.material.dispose();
  memories.delete(id);
}

// ---------- the brain orb ----------
// The brain sits on the desktop as a glass orb on a pedestal: every memory is a dot
// drifting inside it. Clicking the orb opens the timeline window (all memories by day, newest first).
// `cloud` (the group everything hangs from) sits at TL, which layoutEmployees sets.
const TL = new THREE.Vector3(0, 2.6, -6);
const TL_SCALE = 0.7, ORB_R = 1.45, ORB_Y = 1.6;
const orbGroup = new THREE.Group();
cloud.add(orbGroup);
memoryGroup.position.y = ORB_Y;
const orbShell = new THREE.Mesh(new THREE.SphereGeometry(ORB_R, 48, 32),
  new THREE.MeshPhysicalMaterial({ color: 0x9fd8ff, roughness: 0.05, metalness: 0, clearcoat: 1, transparent: true, opacity: 0.38, depthWrite: false }));
orbShell.position.y = ORB_Y;
orbShell.userData.kind = 'brain'; orbShell.renderOrder = -1; // the glass first, so the memory dots show through it
const orbRim = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, color: 0x4aa6f0, transparent: true, opacity: 0.85, depthWrite: false }));
orbRim.scale.setScalar(ORB_R * 2.25); orbRim.position.y = ORB_Y;
const orbGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0x7fd0ff, transparent: true, opacity: 0.35,
  depthWrite: false, blending: THREE.AdditiveBlending }));
orbGlow.scale.setScalar(ORB_R * 3.4); orbGlow.position.y = ORB_Y;
orbGroup.add(orbGlow, orbShell, orbRim); // no stand: the orb floats
let brainLabel = null;
function paintBrainLabel() {
  if (brainLabel) { orbGroup.remove(brainLabel); disposeTree(brainLabel); }
  brainLabel = dateSprite($t('Brain · {} memories', memories.size), 512);
  brainLabel.scale.set(5, 0.65, 1);
  brainLabel.position.set(0, ORB_Y - ORB_R - 0.4, 0);
  brainLabel.userData.kind = 'brain';
  orbGroup.add(brainLabel);
}
// a memory's place inside the orb: the same spot every time (from its id), never outside the glass
function orbSpot(id) {
  const r = rng(hash(String(id)));
  const u = r() * 2 - 1, a = r() * Math.PI * 2, d = Math.cbrt(0.08 + r() * 0.92) * ORB_R * 0.78;
  const s = Math.sqrt(1 - u * u);
  return new THREE.Vector3(d * s * Math.cos(a), d * u, d * s * Math.sin(a));
}
const dayKey = t => t > 946684800000 ? new Date(t).toDateString() : 'earlier';
function dateSprite(text, w = 256) {
  const c = document.createElement('canvas');
  c.width = w; c.height = 64;
  const g = c.getContext('2d');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const paint = light => {
    g.clearRect(0, 0, w, 64);
    g.textAlign = 'center'; g.font = '600 30px system-ui, Segoe UI, sans-serif';
    g.fillStyle = light ? '#2d5574' : '#aab2dc';
    g.fillText(text, w / 2, 42);
    t.needsUpdate = true;
  };
  paint(document.documentElement.dataset.theme === 'light');
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  s.userData.paint = paint;
  labels.add(s);
  s.scale.set(1.6, 0.4, 1);
  return s;
}
let brainCount = -1;
function layoutTimeline() {
  cloud.position.copy(TL);
  cloud.scale.setScalar(TL_SCALE);
  for (const e of memories.values()) if (!e.target) { e.target = orbSpot(e.data.id); e.mesh.position.copy(e.target); }
  if (brainCount !== memories.size) { brainCount = memories.size; paintBrainLabel(); }
}

// ---------- the timeline window ----------
const tlWin = document.getElementById('brainTimeline');
const tlState = { hidden: new Set(), q: '' };
const TYPE_NAMES = { brain: 'Brain', user: 'About you', feedback: 'Preferences', project: 'Projects', reference: 'References' };
const kindOf = m => TYPE_COLORS[m.type] ? m.type : 'project';
function renderBrainTimeline() {
  const all = [...memories.values()].map(e => e.data).sort((a, b) => (b.created || 0) - (a.created || 0));
  const kinds = [...new Set(all.map(kindOf))];
  document.getElementById('btlKinds').innerHTML = kinds.map(k => `<button class="chip ${tlState.hidden.has(k) ? 'off' : ''}" data-kind="${k}">
    <i style="background:${hex(TYPE_COLORS[k])}"></i>${$t.h(TYPE_NAMES[k] || k)} <span>${all.filter(m => kindOf(m) === k).length}</span></button>`).join('');
  const q = tlState.q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = all.filter(m => !tlState.hidden.has(kindOf(m)) &&
    q.every(w => `${m.name} ${m.description} ${m.projectLabel || ''}`.toLowerCase().includes(w)));
  let html = '', day = null;
  for (const m of shown) {
    const k = dayKey(m.created || 0);
    if (k !== day) {
      if (day !== null) html += '</div>';
      day = k;
      const label = k === 'earlier' ? $t('Earlier') : new Date(m.created).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
      html += `<div class="btl-day"><h4>${esc(label)}<span>${shown.filter(x => dayKey(x.created || 0) === k).length}</span></h4>`;
    }
    html += `<button class="btl-fact" data-id="${esc(m.id)}"><i style="background:${hex(TYPE_COLORS[kindOf(m)])}"></i>
      <span><b>${esc(m.name)}</b><em>${esc(m.description || '')}</em></span></button>`;
  }
  if (day !== null) html += '</div>';
  document.getElementById('btlList').innerHTML = html || `<div class="btl-empty">${all.length ? $t.h('No memory matches that.') : $t.h('No memories yet. Everything Claude saves in this brain shows up here.')}</div>`;
  document.getElementById('btlCount').textContent = $t('{} of {} memories', shown.length, all.length);
}
function openBrainTimeline() {
  renderBrainTimeline();
  document.body.classList.add('btl-open');
  tlWin.setAttribute('aria-hidden', 'false');
  document.getElementById('btlSearch').focus({ preventScroll: true });
}
function closeBrainTimeline() {
  document.body.classList.remove('btl-open');
  tlWin.setAttribute('aria-hidden', 'true');
}
document.getElementById('btlClose').addEventListener('click', closeBrainTimeline);
document.getElementById('btlScrim').addEventListener('click', closeBrainTimeline);
addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('btl-open')) { e.stopPropagation(); closeBrainTimeline(); } }, true);
document.getElementById('btlSearch').addEventListener('input', e => { tlState.q = e.target.value; renderBrainTimeline(); });
document.getElementById('btlKinds').addEventListener('click', e => {
  const b = e.target.closest('[data-kind]'); if (!b) return;
  const k = b.dataset.kind; tlState.hidden.has(k) ? tlState.hidden.delete(k) : tlState.hidden.add(k);
  renderBrainTimeline();
});
// a memory in the timeline opens in the side panel, like clicking its dot used to
document.getElementById('btlList').addEventListener('click', e => {
  const row = e.target.closest('.btl-fact'); if (!row || !memories.has(row.dataset.id)) return;
  closeBrainTimeline();
  selectDesktopContact({ kind: 'memory', id: row.dataset.id });
});

// ---------- linked brains: small satellite clouds beside this one ----------
const satellites = new Map(); // brain id -> { group, glow, beam, dots: Map(memory id -> mesh), data }
const satDotGeo = new THREE.SphereGeometry(0.1, 10, 10);
const SAT_COLOR = 0xc9a7ff;
function syncSatellites(linked) {
  const keep = new Set();
  linked.forEach((b, i) => {
    keep.add(b.id);
    let sat = satellites.get(b.id);
    if (!sat) {
      const group = new THREE.Group();
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: 0x8f86d8, transparent: true, opacity: 0.12, depthWrite: false }));
      glow.scale.setScalar(4.2);
      group.add(glow);
      const label = labelSprite(b.name, 'linked brain', SAT_COLOR);
      label.position.y = 2;
      group.add(label);
      const beam = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
        new THREE.LineBasicMaterial({ color: SAT_COLOR, transparent: true, opacity: 0, depthWrite: false }));
      scene.add(beam, group);
      sat = { group, glow, label, beam, dots: new Map(), phase: Math.random() * 6 };
      satellites.set(b.id, sat);
    }
    sat.data = b;
    // in a row above the timeline (sat.home is relative to it)
    sat.home = new THREE.Vector3((i - (linked.length - 1) / 2) * 6, 4.2 + (i % 2) * 1.2, -1.5);
    const ids = new Set(b.memories.map(m => m.id));
    for (const [id, mesh] of sat.dots) if (!ids.has(id)) { sat.group.remove(mesh); sat.dots.delete(id); }
    for (const m of b.memories) {
      if (sat.dots.has(m.id)) { sat.dots.get(m.id).userData.memory = m; continue; }
      const r = rng(hash(m.id));
      const mesh = new THREE.Mesh(satDotGeo, new THREE.MeshBasicMaterial({ color: SAT_COLOR, transparent: true, opacity: 0.55 }));
      mesh.position.set((r() - 0.5) * 2.6, (r() - 0.5) * 1.8, (r() - 0.5) * 2.6);
      mesh.userData = { kind: 'linked', id: `linked:${b.id}|${m.id}`, brain: b, memory: m };
      sat.group.add(mesh);
      sat.dots.set(m.id, mesh);
    }
  });
  for (const [id, sat] of satellites) {
    if (keep.has(id)) continue;
    scene.remove(sat.group, sat.beam);
    satellites.delete(id);
  }
}
function linkedDot(sel) {
  if (!sel?.startsWith('linked:')) return null;
  const [brainId, memId] = sel.slice(7).split('|');
  return satellites.get(brainId)?.dots.get(memId) || null;
}

// ---------- employees (skills) ----------
const sphereStatus = new SphereStatus(scene, () => matchMedia('(prefers-reduced-motion: reduce)').matches);
const employees = new Map();
const names = new Map();
function assignNames(skills) {
  const used = new Set(skills.filter(s => names.has(s.id)).map(s => names.get(s.id)));
  for (const s of [...skills].sort((a, b) => (a.created || 0) - (b.created || 0) || a.id.localeCompare(b.id))) {
    if (names.has(s.id)) continue;
    let i = hash(s.id) % FIRST_NAMES.length, n = 0, name;
    do { name = FIRST_NAMES[(i + n) % FIRST_NAMES.length] + (n >= FIRST_NAMES.length ? ' ' + (Math.floor(n / FIRST_NAMES.length) + 1) : ''); n++; }
    while (used.has(name));
    used.add(name);
    names.set(s.id, name);
  }
}
function employeeName(skill) {
  return names.get(skill.id) || FIRST_NAMES[hash(skill.id) % FIRST_NAMES.length];
}

function labelSprite(first, role, color) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  const roleText = role.length > 26 ? role.slice(0, 25) + '…' : role;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  // light text on the night sky; dark text with a white edge on the day sky (the light theme)
  const paint = light => {
    g.clearRect(0, 0, 512, 128);
    g.textAlign = 'center'; g.lineJoin = 'round';
    g.lineWidth = light ? 9 : 0; g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.font = '600 46px system-ui, Segoe UI, sans-serif';
    if (light) g.strokeText(first, 256, 52);
    g.fillStyle = light ? '#123049' : '#e9ecff';
    g.fillText(first, 256, 52);
    g.font = '30px system-ui, Segoe UI, sans-serif';
    if (light) g.strokeText(roleText, 256, 98);
    g.fillStyle = light ? '#2d5574' : hex(color);
    g.fillText(roleText, 256, 98);
    t.needsUpdate = true;
  };
  const light = document.documentElement.dataset.theme === 'light';
  paint(light);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, opacity: dayLabel(0.62) }));
  s.userData.paint = paint;
  labels.add(s);
  s.scale.set(3.2, 0.8, 1);
  s.position.y = 1.55;
  return s;
}

// The task a busy employee is on, floating over its head.
const MODEL_NAMES = { fable: 'Fable', opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };
function mindOf(s) {
  const m = state.minds?.[s.id] || { engine: 'claude', model: '', effort: '', from: 'manager' };
  const fam = modelFamily(m.model);
  const from = (k) => m[k + 'From'] === 'skill' ? 'set in their SKILL.md' : m[k + 'From'] === 'settings' ? 'your Claude settings'
    : m.from === 'own' ? 'their own pick' : "the Manager's pick";
  const runs = work.runs.get(s.id) || [], since = state.coaching?.[s.id]?.at || 0;
  const r = rating(runs);
  return {
    size: modelTier(m), brightness: effortLevel(m.effort), meter: s.craft ? s.craft.score : null, record: r,
    // needs work: judged on their work since the last coaching, the same way the coach decides to step in
    fresh: since ? rating(runs.filter(x => (x.end || x.last) > since)) : r,
    rating: r.runs ? Math.round(r.score * 100) : null, // null: no runs yet, a new hire
    modelText: `${m.engine === 'codex' ? `Codex ${m.model || 'default model'}` : fam ? MODEL_NAMES[fam] : m.model || 'Claude Code default model'} (${from('model')})`,
    effortText: `${m.effort ? m.effort[0].toUpperCase() + m.effort.slice(1) : 'Default'} effort (${from('effort')})`,
  };
}
const ratingColor = n => n == null ? '#9aa3c7' : n >= 75 ? '#7ee0a8' : n >= 50 ? '#f2c14e' : '#f08a7e';
const ratingText = n => n == null ? 'new' : String(n);
const NEEDS_BADGE = ('<span class="needs" title="' + $t.a('Their graded work keeps coming back weak. The coach rewrites their instructions automatically (within a minute, when no chat is working).') + '">' + $t.h('needs work') + '</span>');
// how many of their finished runs since the last coaching are graded weak (what the coach learns from)
const weakCount = s => { const since = state.coaching?.[s.id]?.at || 0; return (work.runs.get(s.id) || []).filter(r => r.status === 'done' && r.end > since && weakRun(r.grade)).length; };
function skillText(c) {
  return c ? `${c.words.toLocaleString()} words · ${c.sections} sections · ${c.examples} examples · ${c.files} files` : 'no SKILL.md on this PC';
}
function mindTip(s) {
  const i = mindOf(s);
  return `Rating: ${i.rating == null ? 'new, no runs yet' : `${i.rating}/100 (${i.record.done} of ${i.record.runs} runs done${i.record.quality == null ? '' : `, work quality ${Math.round(i.record.quality * 100)}/100 over ${i.record.graded} graded`})`}`
    + `\n• Size, model: ${i.modelText}\n• Brightness, effort: ${i.effortText}\n• Filled, SKILL.md: ${i.meter == null ? '–' : Math.round(i.meter * 100) + '/100'}, ${skillText(s.craft)}`;
}
// ---------- apps an employee is connected to ----------
// From its SKILL.md (integration tools it calls, or apps it names) and from the integrations
// (MCP servers) it really used in its runs. Each is matched to the integrations Claude has here.
const OWN_SERVERS = /^(memory|claudeos|brain_\d+)$/;
function appsOf(s) {
  const by = new Map();
  for (const a of s.apps || []) if (!OWN_SERVERS.test(a.key.replace(/^mcp:/, ''))) by.set(a.key, { key: a.key, why: a.why, runs: 0 });
  for (const r of work.runs.get(s.id) || []) {
    for (const server of r.bySkill[r.calledAs[s.id]]?.mcp || []) {
      if (OWN_SERVERS.test(server)) continue;
      const key = appForServer(server) || 'mcp:' + server;
      const a = by.get(key) || { key, why: 'used', runs: 0 };
      a.runs++;
      by.set(key, a);
    }
  }
  return [...by.values()].map(a => {
    const server = a.key.startsWith('mcp:') ? a.key.slice(4) : null;
    const integ = (state.integrations || []).find(i => server ? normServer(i.server) === normServer(server) : i.key === a.key);
    const app = APPS[a.key];
    return { ...a, title: app?.title || integ?.server || server || a.key, hex: app?.hex || '8a8fa8', path: app?.path || null,
      status: integ ? integ.status : 'not set up', server: integ?.server || server };
  }).sort((x, y) => (y.status === 'connected') - (x.status === 'connected') || y.runs - x.runs || x.title.localeCompare(y.title));
}
function appBadge(a) {
  const tip = `${a.title} · ${a.runs ? `used in ${a.runs} run${a.runs > 1 ? 's' : ''}` : a.why === 'tools' ? 'its SKILL.md calls it' : 'named in its SKILL.md'} · ${a.status}`;
  const inner = a.path ? `<svg viewBox="0 0 24 24"><path fill="#${a.hex}" d="${a.path}"/></svg>` : esc(a.title[0].toUpperCase());
  return `<span class="app ${a.status === 'connected' ? '' : 'off'}" title="${esc(tip)}" style="${a.path ? '' : `background:#${a.hex}`}">${inner}</span>`;
}

function addEmployee(skill, delay) {
  employees.set(skill.id, { data: skill, born: performance.now() + delay });
}

let managerState = { inbox: [], files: [], briefs: [], busy: false, chatting: false };
function setManager(next) {
  managerState = next;
  work = withBriefWork(hookWork);
  renderPanel();
}
events.addEventListener('manager', e => setManager(JSON.parse(e.data)));
// talking in the Chat tab is talking to the Manager
events.addEventListener('chat', e => { const ev = JSON.parse(e.data); if (ev.kind === 'busy') managerState = { ...managerState, chatting: !!ev.any }; });
async function loadManager() { const r = await api('/api/manager'); if (!r.error) setManager(r); }
events.addEventListener('open', loadManager);
events.addEventListener('brain', loadManager);

function removeEmployee(id) {
  employees.delete(id);
  sphereStatus.remove(id);
}

const sourceOrder = (a, b) => (a.data.source === b.data.source ? 0 : a.data.source === 'project' ? -1 : b.data.source === 'project' ? 1 : a.data.source.localeCompare(b.data.source))
  || a.data.name.localeCompare(b.data.name);
function layoutEmployees() {
  TL.set(0.1, -1.75, 1.65); // the orb floats in front, below the windows (they are page elements and would cover it)
  layoutTimeline();
}
canvas.addEventListener('wheel', () => { userMoved = true; }, { passive: true });
// ⟲ Reset view (by the title): the camera back to where it starts, and every window in the scene back to its
// own place, angle and size (the Team window here, the chat panel and chat windows on terminalos:desk3d-reset)
document.getElementById('resetViewBtn')?.addEventListener('click', () => {
  userMoved = false;
  resize(); controls.update();
  window.terminalosDesk3D?.reset();
});

let agentInfo = [];
const agentLabel = id => agentInfo.find(a => a.id === id)?.name || (id === 'codex' ? 'Codex' : id === 'claude' ? 'Claude' : id);
const busyAgent = id => work.busy.get(id)?.agents?.[id] || null;
// the installed agents and whether each can work now (available, not signed in, out of usage, usage unknown)
const siteStatus = a => a.available ? 'ready' : a.status === 'out of usage' && a.until
  ? `out of usage until ${new Date(a.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : a.status;
function setAgentInfo(agents) {
  const list = (agents || []).filter(a => a.status !== 'not installed').map(a => ({ id: a.id, name: a.name, status: siteStatus(a) }));
  agentInfo = list;
}
async function loadAgentInfo() {
  const r = await api('/api/agents/status').catch(() => null);
  if (r?.agents) setAgentInfo(r.agents);
}
// team.js checks the same statuses for the "who should handle this?" picker
document.addEventListener('terminalos:agents', e => setAgentInfo(e.detail));
events.addEventListener('open', loadAgentInfo);
events.addEventListener('accounts', loadAgentInfo);
function disposeTree(o) {
  o.traverse(x => { x.geometry?.dispose(); x.material?.map?.dispose(); x.material?.dispose(); });
}
// ---------- state from server ----------
let state = { memories: [], skills: [], activity: [] };
let firstLoad = true;
let selected = null;

function matchSkill(name, skills) {
  return skills.find(s => s.invokeAs === name) || skills.find(s => s.name === name)
    || skills.find(s => s.name === name.split(':').pop());
}

// Turn the hook log into tasks (one per prompt), each employee's runs, and who is busy right now.
// A task runs from its prompt to its stop; every skill handed work in between ran in it.
function deriveWork(activity, skills, grades = {}) {
  const open = new Map();   // session -> its task still running
  const latest = new Map(); // session -> its newest task
  const tasks = [];
  const load = new Map();
  const contractors = new Map();
  const now = Date.now();
  for (const ev of activity) {
    let task = open.get(ev.session);
    if (ev.type === 'stop' && !task) {
      // the chat's own stop/error note lands just after the hook's stop: it has the better story
      const prev = latest.get(ev.session);
      if (prev && ev.outcome && ev.outcome !== 'done' && ev.ts - prev.end < 60000) Object.assign(prev, { outcome: ev.outcome, result: ev.result || prev.result });
      continue;
    }
    if (ev.type === 'task' || !task) {
      task = { key: `${ev.session}:${ev.ts}`, prompt: ev.type === 'task' ? ev.prompt : '', start: ev.ts, last: ev.ts, end: 0,
        outcome: '', result: '', files: [], tools: 0, bySkill: {}, skills: [], calledAs: {}, agents: {} };
      tasks.push(task);
      open.set(ev.session, task);
      latest.set(ev.session, task);
    }
    task.last = ev.ts;
    if (ev.type === 'skill') {
      let sk = matchSkill(ev.skill, skills);
      if (!sk) {
        const id = 'contractor:' + ev.skill;
        sk = contractors.get(id) || { id, name: ev.skill.split(':').pop(), invokeAs: ev.skill, source: 'contractor',
          description: $t('Built-in skill with no SKILL.md on this PC. Shows up when Claude calls it.') };
        contractors.set(id, sk);
      }
      if (!task.skills.includes(sk.id)) task.skills.push(sk.id);
      task.calledAs[sk.id] = ev.skill;
      // the agent that really loaded the skill (Claude's hook, or the chat for the others); none: unknown
      if (ev.agent) task.agents[sk.id] = ev.agent;
      load.set(sk.id, (load.get(sk.id) || 0) + 1);
    }
    if (ev.type === 'stop') {
      Object.assign(task, { end: ev.ts, outcome: ev.outcome || 'done', result: ev.result || '', files: ev.files || [], tools: ev.tools || 0, bySkill: ev.bySkill || {} });
      open.delete(ev.session);
    }
  }
  const busy = new Map(); // skill id -> the task it is on
  const runs = new Map(); // skill id -> its tasks, newest first
  for (const t of tasks.reverse()) {
    t.status = t.end ? t.outcome : now - t.last > BUSY_WINDOW_MS ? 'unfinished' : 'working';
    t.grade = grades[t.key] || null; // how good the work was (grades.mjs)
    for (const id of t.skills) {
      // a run whose agent is known beats one that isn't (a brief's own entry names no agent)
      if (t.status === 'working' && (!busy.has(id) || (t.agents[id] && !busy.get(id).agents?.[id]))) busy.set(id, t);
      if (!runs.has(id)) runs.set(id, []);
      runs.get(id).push(t);
    }
  }
  return { load, busy, runs, contractors: [...contractors.values()] };
}

let work = { load: new Map(), busy: new Map(), runs: new Map(), contractors: [] };
let hookWork = work;
// Employees working the Manager's brief are busy even in a brain whose activity hook isn't set up:
// the brief itself says who is on what.
function withBriefWork(base) {
  const brief = managerState.briefs.find(b => b.status === 'working');
  if (!brief) return base;
  const busy = new Map(base.busy);
  for (const t of brief.tasks) {
    if (t.status !== 'working') continue;
    const s = state.skills.find(x => x.source === 'project' && x.name === t.employee);
    if (s && !busy.has(s.id)) busy.set(s.id, { prompt: t.task.split('\n')[0], start: t.start, last: t.start, skills: [s.id], status: 'working' });
  }
  return { ...base, busy };
}

function duration(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60 ? (s % 60) + 's' : ''}`.trim();
  return `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m`;
}
const STATUS_TEXT = { working: 'working', done: 'done', stopped: 'stopped', error: 'failed', unfinished: 'no finish logged' };

// a small toast in the corner when someone on the team starts or finishes a job (not for contractors)
function toastWork(before, now, skills) {
  const clip = s => (s || '').length > 70 ? s.slice(0, 69) + '…' : s || '';
  for (const s of skills) {
    if (s.source === 'contractor') continue;
    const was = before.get(s.id), is = now.get(s.id);
    if (is && !was) mx.toast(employeeName(s), s.id, $t('has just started: {}', clip(is.prompt) || $t('a task')));
    else if (was && !is) {
      const run = work.runs.get(s.id)?.[0];
      mx.toast(employeeName(s), s.id, run?.status === 'error' ? $t('could not finish: {}', clip(was.prompt) || $t('a task')) : $t('has just finished: {}', clip(was.prompt) || $t('a task')));
    }
  }
}

let brainId = null;
function apply(next) {
  // switching brains: let the new cloud fill in dot by dot again
  if (next.brain && brainId && next.brain.id !== brainId) { firstLoad = true; selected = null; sphereStatus.reset(); }
  brainId = next.brain?.id ?? brainId;
  const prevMemIds = new Set(memories.keys());
  const memSorted = [...next.memories].sort((a, b) => a.created - b.created);
  let i = 0;
  for (const m of memSorted) {
    if (memories.has(m.id)) { memories.get(m.id).data = m; prevMemIds.delete(m.id); continue; }
    // first load: the cloud starts empty and fills dot by dot
    addMemory(m, firstLoad ? 1400 + i++ * 110 : 0, !firstLoad);
    if (!firstLoad) pushFeed({ type: 'memory', text: `Memory saved: ${m.name}`, ts: Date.now() });
  }
  for (const id of prevMemIds) removeMemory(id);

  syncSatellites(next.linked || []);
  hookWork = deriveWork(next.activity, next.skills, next.grades);
  const wasBusy = firstLoad ? null : work.busy;
  work = withBriefWork(hookWork);
  if (wasBusy) toastWork(wasBusy, work.busy, next.skills);
  const allSkills = [...next.skills, ...work.contractors];
  for (const [id, n] of Object.entries(next.names || {})) names.set(id, n);
  assignNames(allSkills); // only contractors are still unnamed here
  const prevEmp = new Set(employees.keys());
  let j = 0;
  for (const s of allSkills) {
    if (employees.has(s.id)) { employees.get(s.id).data = s; prevEmp.delete(s.id); continue; }
    addEmployee(s, firstLoad ? 600 + j++ * 90 : 0);
    if (!firstLoad && s.source !== 'contractor') pushFeed({ type: 'skill', text: $t('New hire: {} ({})', employeeName(s), s.name), ts: Date.now() });
  }
  for (const id of prevEmp) removeEmployee(id);
  layoutEmployees(next.org);

  state = { ...next, skills: allSkills };
  firstLoad = false;
  if (selectWhenHired && employees.has(selectWhenHired)) { selected = selectWhenHired; selectWhenHired = null; }
  renderPanel();
}

// ---------- panel ----------
const liveFeed = [];
function pushFeed(ev) { liveFeed.push(ev); }

const SOURCE_TITLES = { personal: 'Your skills', project: 'TerminalOS team', plugin: 'Plugin skills', contractor: 'Contractors (built-in)' };
function renderPanel() {
  document.getElementById('nMem').textContent = memories.size;
  drawCompact(state.memorySize);
  document.getElementById('nEmp').textContent = state.skills.filter(s => s.source !== 'contractor').length;
  document.getElementById('nBusy').textContent = work.busy.size;

  const team = document.getElementById('teamList'); // the briefs (queue.js) are on the Activity tab
  const groups = ['project', 'personal', 'plugin', 'contractor'];
  let html = state.brain ? `<div class="team-acts"><button class="btn" data-hire title="${$t.a('Write a new SKILL.md in {}/.claude/skills', esc(state.brain.name))}">${$t.h('+ Hire')}</button><button class="btn" data-hirelink title="${$t.a('Hire an employee a friend shared with you: paste their link')}">${$t.h('+ From link')}</button><button class="btn" data-newdept title="${$t.a('A room in the building for a group of employees and their projects')}">${$t.h('+ Department')}</button></div>` : '';
  html += learningHtml();
  // the contact list opens with you and the Manager, the way a messenger's list starts with your own status
  if (state.brain) html = `<div class="me-card">${mx.ME_DP}<div><b>${$t.h('You')}</b> <span class="st">${$t.h('(Online)')}</span><small>${esc(state.brain.name)}</small></div></div>`
    + `<div class="mgr-row" title="${$t.a('Open your chat with the Manager')}">${mx.MANAGER_DP}<div><b>${$t.h('Manager')}</b> <span class="st">${$t.h('(Online)')}</span><small>${$t.h('Briefs the team and splits the work')}</small></div></div>` + html;
  const byWork = (a, b) => (work.busy.has(b.id) - work.busy.has(a.id)) || ((work.load.get(b.id) || 0) - (work.load.get(a.id) || 0)) || a.name.localeCompare(b.name);
  const row = s => {
    const n = work.load.get(s.id) || 0;
    const busy = work.busy.get(s.id);
    const lastRun = work.runs.get(s.id)?.[0];
    const now = busy ? `<div class="now working">${esc(busy.prompt || $t('working'))}</div>`
      : lastRun ? `<div class="now ${lastRun.status}">${esc(lastRun.prompt || $t('a task'))} · ${ago(lastRun.end || lastRun.last)}</div>` : '';
    return `<div class="emp ${busy ? 'busy' : ''} ${selected === s.id ? 'sel' : ''}" data-id="${esc(s.id)}"${s.source !== 'contractor' ? ' draggable="true"' : ''}>
      <div class="dot" style="background:${hex(SOURCE_COLORS[s.source] ?? SOURCE_COLORS.plugin)}">${mx.dp(employeeName(s), s.id)}<i class="pres ${busy ? 'busy' : 'on'}" title="${busy ? $t.a('Busy') : $t.a('Online')}"></i></div>
      <div class="who">${esc(employeeName(s))}<span class="iq" title="${esc(mindTip(s))}" style="color:${ratingColor(mindOf(s).rating)}">🧠${ratingText(mindOf(s).rating)}</span>${needsWork(mindOf(s).fresh) ? NEEDS_BADGE : ''}${appsOf(s).slice(0, 5).map(appBadge).join('')}</div>
      <div class="load" title="${n ? $t.a('{} job{}', n, n > 1 ? 's' : '') : ''}">${busy ? $t.h('(Busy)') : $t.h('(Online)')}</div>
      <div class="role">${esc(s.name)}</div>${now}</div>`;
  };
  // the building: each department with its people, then the Lobby (everyone else, by where their skill lives)
  const depts = state.org?.departments || [];
  const placed = new Set(depts.flatMap(d => d.employees));
  for (const d of depts) {
    const list = state.skills.filter(s => d.employees.includes(s.id)).sort(byWork);
    const projects = d.projects.filter(p => p.status === 'active').length;
    html += `<div class="group dept ${selected === 'dept:' + d.id ? 'sel' : ''}" data-dept="${esc(d.id)}" data-drop="${esc(d.id)}" title="${$t.a('Open the {} department', esc(d.name))}">
      <i style="background:${esc(d.color)}"></i>${esc(d.name)} · ${list.length}${projects ? (' ' + $t('· {} project{}', projects, projects > 1 ? 's' : '')) : ''}</div>`;
    if (!list.length) html += `<div class="empty drop" data-drop="${esc(d.id)}">${$t.h('Drag people here, or pick this department on their board.')}</div>`;
    html += list.map(row).join('');
  }
  for (const g of groups) {
    const list = state.skills.filter(s => s.source === g && !placed.has(s.id)).sort(byWork);
    if (!list.length) continue;
    html += `<div class="group" data-drop="">${depts.length ? ($t('Lobby ·') + ' ') : ''}${SOURCE_TITLES[g]} · ${list.length}</div>`;
    html += list.map(row).join('');
  }
  // the teams of linked brains: copy a skill over to hire the same employee here
  const have = new Set(state.skills.filter(s => s.source === 'project').map(s => s.name));
  // Home (the user's own skills) comes first: a clean brain hires from it
  const sources = [...(state.home ? [state.home] : []), ...(state.linked || []).filter(b => b.id !== state.home?.id)];
  for (const b of sources) {
    html += `<div class="group">${$t.h('From {} · {}', esc(b.name), b.skills.length)}</div>`;
    if (!b.skills.length) html += `<div class="empty">${$t.h('{} has no team of its own yet.', esc(b.name))}</div>`;
    for (const s of [...b.skills].sort((x, y) => x.name.localeCompare(y.name))) {
      html += `<div class="lskill"><div class="dot" style="background:${hex(SOURCE_COLORS.project)}"></div>
        <div><b>${esc(s.name)}</b><span>${esc(s.description)}</span></div>
        ${have.has(s.name) ? ('<em>' + $t.h('on your team') + '</em>') : `<button class="btn" data-copy="${esc(s.name)}" data-from="${esc(b.id)}" title="${$t.a('Copy .claude/skills/{} into {}', esc(s.folder), esc(state.brain?.name || 'this brain'))}">${$t.h('Copy')}</button>`}</div>`;
    }
  }
  renderMemList();
  if (!state.skills.length && !state.linked?.length) html += ('<div class="empty">' + $t.h('No SKILL.md files found yet. Hire someone above, or ask Claude to write a skill. Every skill appears here as a new employee.') + '</div>');
  team.innerHTML = html;

  const feed = document.getElementById('feedList');
  const evs = [
    ...state.activity.map(ev => {
      if (ev.type === 'task') return { type: 'task', text: ev.prompt ? `Task: ${ev.prompt}` : $t('New task'), ts: ev.ts };
      if (ev.type === 'skill') {
        const sk = matchSkill(ev.skill, state.skills);
        return { type: 'skill', text: $t('{} picked up work ({})', sk ? employeeName(sk) : ev.skill, ev.skill), ts: ev.ts };
      }
      if (ev.type === 'stop') return { type: 'stop', text: ev.outcome === 'stopped' ? $t('Task stopped') : ev.outcome === 'error' ? $t('Task failed') : $t('Task finished'), ts: ev.ts };
      return null;
    }).filter(Boolean),
    ...liveFeed,
  ].sort((a, b) => b.ts - a.ts).slice(0, 120);
  feed.innerHTML = evs.length
    ? evs.map(e => `<div class="ev ${e.type}"><time>${ago(e.ts)}</time>${esc(e.text)}</div>`).join('')
    : `<div class="empty">${$t.h('No work logged yet. Turn on the activity hook (see')} <code>README.md</code>${$t.h(') and every task Claude runs shows up here, with the skills it hands work to.')}</div>`;
  renderDetail();
}

function renderDetail() {
  const el = document.getElementById('detail');
  // an employee's desk takes over the whole side panel; everything else is the Manager's panel
  const aside = document.querySelector('aside');
  aside.classList.toggle('emp', employees.has(selected));
  // the Apps tab: while the Apps panel is open it fills the side panel; leaving it brings back the tab you were on
  const appsFull = selected === APPS_PANEL;
  if (appsFull !== aside.classList.contains('apps-full')) {
    if (appsFull) {
      tabBeforeApps = document.querySelector('aside header button[aria-selected="true"]')?.dataset.tab || 'chat';
      if (tabBeforeApps === 'apps') tabBeforeApps = 'chat';
      for (const x of document.querySelectorAll('aside header button')) x.setAttribute('aria-selected', String(x.dataset.tab === 'apps'));
    } else if (document.querySelector('aside header [data-tab="apps"]')?.getAttribute('aria-selected') === 'true') showTab(tabBeforeApps);
    aside.classList.toggle('apps-full', appsFull);
  }
  // an employee's Chat tab is the chat box itself, showing their conversation
  const chatWith = employees.has(selected) && employees.get(selected).data.source !== 'contractor' && deskView === 'chat' ? selected : null;
  aside.classList.toggle('emp-chat', !!chatWith);
  if (chatWith !== chatFocus) { chatFocus = chatWith; api('/api/employee/view', { id: chatWith }).then(r => { if (r.error) toast(r.error); }); }
  // choosing something else closes the skill form
  if (skillForm.id && skillForm.id !== selected) skillForm = { id: null, mode: 'board', data: null, err: '' };
  if (shareState && shareState.id !== selected) shareState = null;
  if (!selected) { el.classList.remove('on', 'editing', 'deskv'); delete el.dataset.mode; return; }
  if (!employees.has(selected)) el.classList.remove('deskv');
  if (selected === HIRE) { el.classList.remove('board'); renderSkillForm(el, null); el.classList.add('on'); return; }
  if (selected === HIRE_LINK) { el.classList.remove('board'); renderLinkForm(el); el.classList.add('on'); return; }
  if (selected === APPS_PANEL) { el.classList.remove('board', 'editing'); renderAppsPanel(el); el.classList.add('on'); return; }
  if (selected === NEW_DEPT || String(selected).startsWith('dept:')) {
    el.classList.remove('editing');
    if (!renderDeptPanel(el)) { selected = null; el.classList.remove('on', 'board'); return; }
    el.classList.add('on', 'board');
    return;
  }
  const emp = employees.get(selected);
  const mem = memories.get(selected);
  const ld = linkedDot(selected);
  if (ld) {
    const { brain, memory: m } = ld.userData;
    el.classList.remove('board', 'editing');
    delete el.dataset.mode;
    el.innerHTML = `<h3>${esc(m.name)}</h3><div class="k">${$t.h('shared brain of {} · linked, read-only here', esc(brain.name))}</div>
      <div class="full">${esc(m.description)}</div><div class="file">${$t.h('Switch to {} to edit it.', esc(brain.name))}</div>`;
  } else if (emp && skillForm.id === selected && skillForm.mode !== 'board') {
    el.classList.remove('board');
    renderSkillForm(el, emp.data);
  } else if (emp) {
    el.classList.remove('editing');
    delete el.dataset.mode;
    // their desk: chat box, file cabinet and computer; contractors only have a profile
    const view = emp.data.source === 'contractor' ? 'profile' : deskView;
    el.classList.toggle('deskv', view !== 'profile');
    if (view === 'profile') renderBoard(el, emp.data);
    else { office.select(emp.data.id); office.render(el, emp.data, view, `${esc(employeeName(emp.data))} · ${esc(emp.data.name)}`, runsHtml(emp.data)); el.classList.add("board"); }
  } else if (mem) {
    el.classList.remove('board');
    renderMemoryDetail(el, mem.data);
  } else { selected = null; el.classList.remove('on', 'editing'); delete el.dataset.mode; return; }
  el.classList.add('on');
}

// ---------- employee task board ----------
// What the employee is on now, then its recent runs: the task, how it ended, Claude's answer,
// and the files this employee wrote in it.
const openRuns = new Set(); // runs whose full answer is showing
function renderBoard(el, s) {
  let html = `${s.source === 'contractor' ? office.backBar() : office.tabs('profile')}<h3>${esc(employeeName(s))} · ${esc(s.name)}</h3>
    <div class="k">${$t.h('{}{} · {} jobs', esc(SOURCE_TITLES[s.source] || s.source), s.owner ? ' · ' + esc(s.owner) : '', work.load.get(s.id) || 0)}</div>
    <div class="desc">${esc(s.description)}</div>${mindHtml(s)}${coachedHtml(s)}`;
  const apps = appsOf(s);
  if (s.source === 'project' && s.owner === brainFolder()) {
    const assigned = new Set((s.apps || []).map(a => a.key));
    const choices = Object.entries(APPS).filter(([key]) => !assigned.has(key)).sort((a, b) => a[1].title.localeCompare(b[1].title));
    html += `<div class="runs-h">${$t.h('Assign an app')}</div><div class="deptpick"><select data-employee-app aria-label="${$t.a('App to assign')}"><option value="">${$t.h('Choose an app…')}</option>${choices.map(([key, a]) => `<option value="${esc(key)}">${esc(a.title)}${(state.integrations || []).some(i => i.key === key && i.status === 'connected') ? (' ' + $t('· connected')) : ''}</option>`).join('')}</select><button class="btn mini" data-add-employee-app>${$t.h('Add app')}</button></div><div class="k">${$t.h('Saved in their instructions. Apps that need setup will show a connect button below.')}</div>`;
  }
  if (apps.length) {
    html += `<div class="runs-h">Apps</div><div class="apps-l">${apps.map(a => `<div class="row">${appBadge(a)}
      <div><b>${esc(a.title)}</b><span>${a.runs ? $t('used in {} run{}', a.runs, a.runs > 1 ? 's' : '') : a.why === 'tools' ? $t('its SKILL.md calls it') : $t('named in its SKILL.md')}</span></div>
      ${a.status === 'connected' ? `<em class="connected" title="${esc(`integration: ${a.server}`)}">connected</em>`
        : `<button class="btn mini" data-fixapp="${esc(a.key)}" title="${esc(a.server ? `integration: ${a.server}` : $t('No integration for this app in Claude yet'))}">${a.status === 'needs sign-in' ? $t('Sign in') : a.status === 'not set up' ? $t('Add') : $t('Fix')}</button>`}</div>`).join('')}</div>`;
  }
  if (s.source !== 'contractor' && state.brain) {
    const depts = state.org?.departments || [], mine = depts.find(d => d.employees.includes(s.id));
    html += `<div class="deptpick"><span>${$t.h('Department')}</span><select data-assign="${esc(s.id)}"><option value="">${$t.h('Lobby (no department)')}</option>${depts.map(d =>
      `<option value="${esc(d.id)}" ${mine === d ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>${mine ? `<button class="btn mini" data-opendept="${esc(mine.id)}">${$t.h('Open')}</button>` : ''}</div>`;
  }
  // their runs are on their computer; a contractor has no desk, so theirs stay here
  if (s.source === 'contractor') html += runsHtml(s);
  if (s.source !== 'contractor') {
    const editable = s.source === 'project' && s.owner === brainFolder();
    html += shareHtml(s);
    html += `<div class="bar"><span class="msg-err"></span>${editable
      ? `<button class="btn danger" data-skill="ask">${$t.h('Fire')}</button>${coachButton(s)}<button class="btn" data-skill="share">${$t.h('Share')}</button><button class="btn" data-skill="edit">${$t.h('Edit SKILL.md')}</button>`
      : `<button class="btn" data-skill="share">${$t.h('Share')}</button><button class="btn" data-skill="view">${$t.h('View SKILL.md')}</button>`}</div>`;
  }
  el.innerHTML = html;
  el.classList.add('board');
}
// The coach (coaching.mjs): rewrites their SKILL.md from their weak runs and saves it; it runs by itself when
// they need work, or now with this button. Undo puts the old instructions back.
let coachingId = null;
function coachButton(s) {
  const n = weakCount(s);
  if (coachingId === s.id) return ('<button class="btn" disabled>' + $t.h('Coaching…') + '</button>');
  return `<button class="btn" data-skill="coach" ${n ? '' : 'disabled'} title="${n
    ? $t('Claude Sonnet reads their {} weak run{} since the last coaching (and their best ones) and rewrites their SKILL.md instructions. Saved right away; Undo puts the old ones back.', n, n > 1 ? 's' : '')
    : $t('Nothing new to learn from: the coach needs a run graded 3/5 or lower, or one you gave 👎, since the last coaching.')}">${$t.h('Coach now')}</button>`;
}
function coachedHtml(s) {
  const c = state.coaching?.[s.id];
  if (!c) return '';
  const exam = c.exam?.tasks ? ` Practice exam: ${Math.round(c.exam.score * 100)}/100 against the old instructions (${c.exam.wins} better, ${c.exam.ties} even, ${c.exam.losses} worse).` : c.untested ? ' No practice tasks yet, so it went in untested.' : '';
  if (c.rejected) return `<div class="coached undone"><b>${$t.h('Coaching not used')}</b> ${$t.h('{}: the new instructions did worse on the practice exam, so they kept their current ones.{}', ago(c.at), esc(exam))}</div>`;
  if (c.rolledBack) return `<div class="coached undone"><b>${$t.h('Coaching rolled back')}</b> ${$t.h('{}: their real work got worse after it, so the old instructions are back.', ago(c.at))}</div>`;
  return `<div class="coached ${c.undone ? 'undone' : ''}"><b>${c.undone ? $t('Coaching undone') : c.settled ? $t('Coached, and it held up') : $t('Coached')}</b> ${ago(c.at)}${c.why === 'auto' ? (' ' + $t('(automatically)')) : ''}${c.weak ? (' ' + $t('from {} weak run{}', c.weak, c.weak > 1 ? 's' : '')) : ''}: ${esc(c.summary)}${esc(exam)}${c.undone ? '' : (' <button class="btn mini" data-skill="uncoach">' + $t.h('Undo') + '</button>')}</div>`;
}
async function uncoach(id) {
  const r = await api('/api/skills/uncoach', { id });
  toast(r.error || $t('Their old instructions are back.'));
}
events.addEventListener('coached', e => {
  const c = JSON.parse(e.data);
  if (c.outcome === 'rejected') return toast($t('{}\'s new instructions failed the practice exam, so they weren\'t used.', c.employee));
  if (c.outcome === 'rolledBack') return toast($t('{}\'s last coaching made real work worse, so it was rolled back.', c.employee));
  toast(`Coached ${c.employee}: ${c.summary}`, $t('Undo'), () => uncoach(c.id));
});
// The CEO report (learning.mjs): one plain line per employee on how they're doing and learning
const LEARN_ICONS = { good: '🟢', improving: '📈', steady: '🟡', slipping: '📉', attention: '🔴', new: '⚪' };
let learningOpen = localStorage.getItem('learningOpen') !== '0';
function learningHtml() {
  const L = state.learning;
  if (!L?.people?.length) return '';
  const g = L.grader;
  const grader = !g.enough ? `You've rated ${g.n} job${g.n === 1 ? '' : 's'} the AI grader also graded; after ${5 - g.n} more we can check that it judges like you.`
    : g.trusted ? `The AI grader agrees with your ratings ${g.agree} of ${g.n} times, so the coach trusts it.`
    : `The AI grader agrees with you only ${g.agree} of ${g.n} times, so the coach learns only from jobs you rated yourself.`;
  // each job: what was asked, what they delivered, then when, the AI grade and your thumbs
  const job = j => `<div class="lr-job" data-job="${esc(j.key)}">
    ${j.asked ? `<div><em>${$t.h('Asked')}</em> ${esc(j.asked)}</div>` : ''}<div><em>${$t.h('Delivered')}</em> ${esc(j.delivered || $t('No reply was saved for this job.'))}</div>
    <div class="lr-meta">${ago(j.end)}${j.ai ? ` · <span title="${esc(j.why || '')}">${$t.h('AI grade {}/5', j.ai)}</span>` : ''}
      <button class="vote ${j.user === 'up' ? 'on' : ''}" data-lr-vote="up" title="${$t.a('Good work')}">👍</button><button class="vote ${j.user === 'down' ? 'on' : ''}" data-lr-vote="down" title="${$t.a('Poor work')}">👎</button></div></div>`;
  const working = L.people.filter(p => p.recentJobs?.length), idle = L.people.filter(p => !p.recentJobs?.length);
  const rows = working.map(p => `<div class="lr-person"><div class="lr-row" data-id="${esc(p.id)}"><span>${LEARN_ICONS[p.status] || '⚪'}</span><b>${esc(p.name)}</b> ${esc(p.says)}${p.lesson ? `<small>${$t.h('Last lesson {}: {}.{}', ago(p.lesson.at), esc(p.lesson.outcome), p.rules ? (' ' + $t('{} learned rule{}.', p.rules, p.rules > 1 ? 's' : '')) : '')}</small>` : p.rules ? `<small>${$t.h('{} learned rule{}.', p.rules, p.rules > 1 ? 's' : '')}</small>` : ''}</div>
    ${p.recentJobs.map(job).join('')}</div>`).join('')
    + (idle.length ? `<div class="lr-note">${$t.h('No jobs yet: {}.', idle.map(p => esc(p.name)).join(', '))}</div>` : '');
  return `<div class="learning ${learningOpen ? '' : 'closed'}"><div class="lr-h" data-learning-toggle>${$t.h('Learning report')} <em>${learningOpen ? '▾' : '▸'}</em></div>${learningOpen ? `${rows}
    <div class="lr-note">${L.toRate ? `<b>${$t.h('Your part:')}</b> ${L.toRate} recent job${L.toRate > 1 ? 's are' : ' is'} waiting for your 👍/👎. Rate them right here; your ratings teach them fastest.` : ('<b>' + $t.h('Your part:') + '</b> nothing to rate right now.')}</div>
    <div class="lr-note">${esc(grader)}</div>` : ''}</div>`;
}
// Their brain explained: what each part of it shows, and what would raise it
function mindHtml(s) {
  const i = mindOf(s), r = i.record;
  const bar = (label, v, detail, tip) => `<div class="mbar" title="${esc(tip)}"><span>${label}</span><i><b style="width:${Math.round((v ?? 0) * 100)}%"></b></i><em>${v == null ? '–' : Math.round(v * 100)}</em><small>${esc(detail)}</small></div>`;
  return `<div class="runs-h">${$t.h('Intelligence')} <b class="iqbig" style="color:${ratingColor(i.rating)}">🧠 ${i.rating == null ? 'new' : $t('rated {}', i.rating)}</b></div><div class="mind">
    ${bar('Model', i.size, `${i.modelText} · the brain's size`, "A stronger model makes a bigger brain. Pick it in their own chat box (their desk).")}
    ${bar('Effort', i.brightness, `${i.effortText} · how bright it is`, 'More effort makes a brighter brain; high and up glow. Pick it in their own chat box.')}
    ${bar('SKILL.md', i.meter, `${skillText(s.craft)} · how full it is`, 'Clear instructions, a description that says when to use it, sections, steps, examples and bundled scripts fill the brain.')}
    ${bar('Finishing', r.runs ? r.finish : null, r.runs ? `${r.done} of ${r.runs} runs done${r.failed ? `, ${r.failed} failed` : ''}` : 'no runs yet', 'How often their runs finish. 40% of the rating once their work is graded.')}
    ${bar('Quality', r.quality, r.graded ? `${r.graded} run${r.graded > 1 ? 's' : ''} graded (the AI grader's 1–5, or your 👍/👎)` : 'not graded yet: Claude Sonnet grades each finished run', "How good the finished work was. 60% of the rating. Your 👍/👎 on a run replaces the AI grade.")}
    ${needsWork(i.fresh) ? `<div class="needs-note">${$t.h('{}Quality {}/100 over {} graded runs{}. The coach rewrites their instructions automatically within a minute, once no chat is working.', NEEDS_BADGE, Math.round(i.fresh.quality * 100), i.fresh.graded, state.coaching?.[s.id] ? ' since the last coaching' : '')}</div>` : ''}
    ${bar('Rating', r.runs ? r.score : null, r.runs ? 'finishing and quality, counting more the more runs there are · the number' : 'no runs yet: shows "new" until they finish work', 'Good, finished work raises their rating; it counts more the more runs there are.')}
  </div>`;
}
// How good a finished run's work was: the AI grader's grade and why, and the user's thumbs that override it
function gradeHtml(r) {
  const g = r.grade || {}, q = runQuality(g);
  const label = g.user ? `You rated it ${g.user === 'up' ? 'good' : 'poor'}${g.ai ? ` · AI grader gave ${g.ai}/5` : ''}`
    : g.ai ? `AI grade: ${g.ai}/5${g.why ? ` · ${g.why}` : ''}` : 'Waiting for a grade…';
  const color = q == null ? '#9aa3c7' : q >= 0.75 ? '#7ee0a8' : q >= 0.5 ? '#f2c14e' : '#f08a7e';
  return `<div class="grade"><span style="color:${color}" title="${esc(g.why || '')}">${esc(label)}</span>
    <button class="vote ${g.user === 'up' ? 'on' : ''}" data-vote="up" title="${$t.a('Good work')}">👍</button><button class="vote ${g.user === 'down' ? 'on' : ''}" data-vote="down" title="${$t.a('Poor work')}">👎</button></div>`;
}
// What the employee is on now, then the runs Claude handed them (from the activity hook)
function runsHtml(s) {
  const busy = work.busy.get(s.id);
  const runs = (work.runs.get(s.id) || []).slice(0, 20);
  let html = '';
  if (busy) html += `<div class="nowcard"><b>${$t.h('Working on')}</b>${esc(busy.prompt || $t('a task'))}<span>${$t.h('started {}', ago(busy.start))}</span></div>`;
  html += `<div class="runs-h">${$t.h('Recent runs')}</div>`;
  if (!runs.length) html += `<div class="empty">${$t.h('No runs yet. When Claude hands {} work, each task shows up here with how it went.', esc(employeeName(s)))}</div>`;
  for (const r of runs) {
    const mine = r.bySkill[r.calledAs[s.id]] || {};
    const others = r.skills.filter(id => id !== s.id).map(id => employees.get(id)).filter(Boolean).map(e => employeeName(e.data));
    const took = r.end ? ` · took ${duration(r.end - r.start)}` : r.status === 'working' ? ` · ${duration(Date.now() - r.start)} so far` : '';
    html += `<div class="run ${r.status} ${openRuns.has(r.key) ? 'open' : ''}" data-run="${esc(r.key)}">
      <div class="top"><i></i><b>${esc(r.prompt || $t('A task'))}</b></div>
      <div class="meta">${STATUS_TEXT[r.status] || r.status} · ${ago(r.start)}${took}${mine.tools ? (' ' + $t('· {} tool{}', mine.tools, mine.tools > 1 ? 's' : '')) : ''}</div>
      ${r.result ? `<div class="res">${esc(r.result)}</div>` : ''}
      ${mine.files?.length ? `<div class="files">${mine.files.slice(0, 8).map(f => `<code title="${esc(f)}">${esc(f.split(/[\\/]/).pop())}</code>`).join('')}${mine.files.length > 8 ? `<span>${$t.h('+{} more', mine.files.length - 8)}</span>` : ''}</div>` : ''}
      ${others.length ? `<div class="with">${$t.h('with {}', esc(others.join(', ')))}</div>` : ''}
      ${r.status === 'done' ? gradeHtml(r) : ''}
    </div>`;
  }
  return html;
}

// ---------- an employee's desk (office.js) ----------
// Clicking someone opens their chat box; their monitor opens their computer, their cabinet their files.
let deskView = 'chat';
let chatFocus; // the employee whose chat the chat box shows (null: the Manager's); unset until the first render
office.onChange(() => { if (employees.has(selected)) renderDetail(); });
office.onError(msg => toast(msg));
function backToManager() { if (employees.has(selected)) { selected = null; renderPanel(); } }
addEventListener('keydown', e => {
  if (e.key === 'Escape' && employees.has(selected) && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) backToManager();
});
document.getElementById('detail').addEventListener('click', async e => {
  if (e.target.closest('[data-desk-back]')) return backToManager();
  const addApp = e.target.closest('[data-add-employee-app]');
  if (addApp) {
    const key = document.querySelector('[data-employee-app]')?.value;
    if (!key) return toast($t('Choose an app first.'));
    addApp.disabled = true;
    try {
      const r = await api('/api/skills/app', { id: selected, key });
      toast(r.error || $t('{} added to their instructions.', APPS[key].title));
    } finally { addApp.disabled = false; }
    return;
  }
  const t = e.target.closest('[data-desk-view]');
  if (t) { deskView = t.dataset.deskView; return renderDetail(); }
  if (employees.has(selected)) office.click(e);
});

// ---------- departments and their projects ----------
// A department is a room in the building: its people, what it's for, and its projects. The Manager gives
// project work to the department that owns it; each finished task's report goes in the project's log.
const NEW_DEPT = '__dept__';
const deptById = id => (state.org?.departments || []).find(d => d.id === id);
let deptForm = { mode: 'view', err: '' }; // view | edit | confirm | project (adding one)
const openProjects = new Set();
async function orgApi(body) {
  const r = await api('/api/org', body);
  if (r.error) { deptForm.err = r.error; renderDetail(); }
  return r;
}
function renderDeptPanel(el) {
  // a live update mustn't wipe what is being typed
  const a = document.activeElement, key = `${selected}:${deptForm.mode}:${deptForm.err}`;
  if (el.dataset.for === key && el.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName)) return true;
  el.dataset.for = key;
  delete el.dataset.mode;
  const err = `<span class="msg-err">${esc(deptForm.err)}</span>`;
  if (selected === NEW_DEPT) {
    el.innerHTML = `<h3>${$t.h('New department')}</h3><div class="k">${$t.h('A room in the building for a group of employees and their projects. People in the same department work together more: the Manager pairs them up, and they see each other\'s reports.')}</div>
      <label for="dpName">${$t.h('Name')}</label><input class="f" id="dpName" placeholder="${$t.a('Design')}" maxlength="60">
      <label for="dpAbout">${$t.h('What it does')} <small>optional</small></label><input class="f" id="dpAbout" placeholder="${$t.a('Brand, layouts and video')}" maxlength="300">
      <div class="bar">${err}<button class="btn" data-d="cancel">${$t.h('Cancel')}</button><button class="btn primary" data-d="create">${$t.h('Create')}</button></div>`;
    el.querySelector('#dpName').focus();
    return true;
  }
  const d = deptById(selected.slice(5));
  if (!d) return false;
  const people = state.skills.filter(s => d.employees.includes(s.id));
  const active = d.projects.filter(p => p.status === 'active');
  let html = `<h3><i class="ddot" style="background:${esc(d.color)}"></i>${esc(d.name)}</h3>
    <div class="k">${$t.h('{} {} · {} active project{}{}', people.length, people.length === 1 ? $t('person') : $t('people'), active.length, active.length === 1 ? '' : 's', d.projects.length > active.length ? (' ' + $t('· {} done', d.projects.length - active.length)) : '')}</div>`;
  if (deptForm.mode === 'edit') {
    el.innerHTML = html + `<label for="dpName">${$t.h('Name')}</label><input class="f" id="dpName" maxlength="60">
      <label for="dpAbout">${$t.h('What it does')}</label><input class="f" id="dpAbout" maxlength="300">
      <label for="dpColor">${$t.h('Colour')}</label><input type="color" id="dpColor" value="${esc(d.color)}">
      <div class="bar">${err}<button class="btn" data-d="view">${$t.h('Cancel')}</button><button class="btn primary" data-d="save">${$t.h('Save')}</button></div>`;
    el.querySelector('#dpName').value = d.name;
    el.querySelector('#dpAbout').value = d.about || '';
    return true;
  }
  if (d.about) html += `<div class="desc">${esc(d.about)}</div>`;
  html += `<div class="runs-h">${$t.h('People')}</div>`;
  if (!people.length) html += `<div class="empty">${$t.h('Nobody works here yet. Add someone below, or drag them onto {} in the list.', esc(d.name))}</div>`;
  for (const s of people) {
    const busy = work.busy.get(s.id);
    html += `<div class="dperson" data-pick="${esc(s.id)}"><div class="dot" style="background:${hex(SOURCE_COLORS[s.source] ?? SOURCE_COLORS.plugin)}"></div>
      <div><b>${esc(employeeName(s))}</b><span>${esc(busy ? ($t('working:') + ' ') + (busy.prompt || $t('a task')) : s.name)}</span></div>
      <button class="btn mini" data-d="unassign" data-skill="${esc(s.id)}" title="${$t.a('Back to the Lobby')}">×</button></div>`;
  }
  const others = state.skills.filter(s => s.source !== 'contractor' && !d.employees.includes(s.id)).sort((x, y) => employeeName(x).localeCompare(employeeName(y)));
  if (others.length) html += `<select data-add="${esc(d.id)}" class="dadd"><option value="">${$t.h('+ Add someone…')}</option>${others.map(s => {
    const in_ = (state.org?.departments || []).find(x => x.employees.includes(s.id));
    return `<option value="${esc(s.id)}">${esc(employeeName(s))} · ${esc(s.name)}${in_ ? (' ' + $t('(from {})', esc(in_.name))) : ''}</option>`;
  }).join('')}</select>`;
  html += `<div class="runs-h">${$t.h('Projects')}</div>`;
  if (!d.projects.length && deptForm.mode !== 'project') html += `<div class="empty">${$t.h('No projects yet. A project gives the team a goal and a folder; the Manager puts its tasks on it, and everyone\'s reports collect here.')}</div>`;
  for (const p of [...active, ...d.projects.filter(x => x.status !== 'active')]) {
    const open = openProjects.has(p.id), log = [...p.log].reverse();
    html += `<div class="proj ${p.status} ${open ? 'open' : ''}" data-proj="${esc(p.id)}">
      <div class="top"><b>${esc(p.name)}</b><em>${p.status === 'done' ? 'done' : log.length ? $t('{} report{}', log.length, log.length > 1 ? 's' : '') : 'new'}</em></div>
      ${p.goal ? `<div class="goal">${esc(p.goal)}</div>` : ''}
      ${p.folder ? `<div class="file" data-file="${esc(p.folder)}">${esc(p.folder)}</div>` : ''}
      ${log.slice(0, open ? 20 : 2).map(l => `<div class="plog ${l.status}"><i></i><b>${esc(l.name)}</b> ${esc(l.task)} · ${ago(l.ts)}${open ? `<div class="res">${esc(l.result)}</div>` : ''}</div>`).join('')}
      <div class="pacts">${p.status === 'active' ? `<button class="btn mini" data-d="brief" data-p="${esc(p.id)}" title="${$t.a('Ask the Manager in Chat to put the team on it')}">${$t.h('Brief the team')}</button><button class="btn mini" data-d="done" data-p="${esc(p.id)}">${$t.h('Mark done')}</button>`
        : `<button class="btn mini" data-d="reopen" data-p="${esc(p.id)}">${$t.h('Reopen')}</button>`}<button class="btn mini danger" data-d="rmproj" data-p="${esc(p.id)}">${$t.h('Remove')}</button></div></div>`;
  }
  if (deptForm.mode === 'project') {
    html += `<div class="pform"><label for="pjName">${$t.h('Project name')}</label><input class="f" id="pjName" placeholder="${$t.a('Spring launch video')}" maxlength="60">
      <label for="pjGoal">${$t.h('Goal')} <small>${$t.h('what done looks like')}</small></label><textarea class="desc-f" id="pjGoal" maxlength="1000" placeholder="${$t.a('A 30-second launch video and three stills for socials, in our brand style.')}"></textarea>
      <label for="pjFolder">${$t.h('Folder')} <small>${$t.h('optional, full path to where its files live')}</small></label><input class="f" id="pjFolder" spellcheck="false" placeholder="${$t.a('C:\\Users\\you\\Projects\\launch')}">
      <div class="bar">${err}<button class="btn" data-d="view">${$t.h('Cancel')}</button><button class="btn primary" data-d="addproj">${$t.h('Add project')}</button></div></div>`;
  }
  html += deptForm.mode === 'confirm'
    ? `<div class="bar"><span class="ask">${$t.h('Remove {}? Its people go back to the Lobby and its projects are deleted.', esc(d.name))}</span><button class="btn" data-d="view">${$t.h('Cancel')}</button><button class="btn danger primary" data-d="remove">${$t.h('Remove')}</button></div>`
    : `<div class="bar">${deptForm.mode === 'project' ? '' : err}<button class="btn danger" data-d="ask">${$t.h('Remove')}</button><button class="btn" data-d="edit">${$t.h('Edit')}</button>${deptForm.mode === 'project' ? '' : ('<button class="btn primary" data-d="project">' + $t.h('+ Project') + '</button>')}</div>`;
  el.innerHTML = html;
  if (deptForm.mode === 'project') el.querySelector('#pjName').focus();
  return true;
}
function openDept(id) { selected = id === NEW_DEPT ? NEW_DEPT : 'dept:' + id; deptForm = { mode: 'view', err: '' }; renderPanel(); }
document.getElementById('detail').addEventListener('click', async e => {
  const od = e.target.closest('[data-opendept]');
  if (od) return openDept(od.dataset.opendept);
  if (selected !== NEW_DEPT && !String(selected).startsWith('dept:')) return;
  const pick = e.target.closest('.dperson');
  if (pick && !e.target.closest('button')) { selected = pick.dataset.pick; return renderPanel(); }
  const card = e.target.closest('.proj');
  const b = e.target.closest('[data-d]');
  if (!b) {
    if (card && !e.target.closest('[data-file]')) { openProjects.has(card.dataset.proj) ? openProjects.delete(card.dataset.proj) : openProjects.add(card.dataset.proj); renderDetail(); }
    return;
  }
  const act = b.dataset.d, id = String(selected).slice(5), val = sel => document.getElementById(sel)?.value ?? '';
  deptForm.err = '';
  if (act === 'cancel') { selected = null; return renderPanel(); }
  if (['view', 'edit', 'ask', 'project'].includes(act)) { deptForm.mode = act === 'ask' ? 'confirm' : act; return renderDetail(); }
  if (act === 'create') {
    const r = await orgApi({ op: 'addDept', name: val('dpName'), about: val('dpAbout') });
    if (r.ok) { selected = 'dept:' + r.id; deptForm.mode = 'view'; if (deptById(r.id)) renderPanel(); }
    return;
  }
  if (act === 'save') { const r = await orgApi({ op: 'editDept', id, name: val('dpName'), about: val('dpAbout'), color: val('dpColor') }); if (r.ok) { deptForm.mode = 'view'; renderDetail(); } return; }
  if (act === 'remove') { const r = await orgApi({ op: 'removeDept', id }); if (r.ok) { selected = null; deptForm.mode = 'view'; toast($t('Removed the {} department', r.removed.name)); } return; }
  if (act === 'unassign') return orgApi({ op: 'assign', skill: b.dataset.skill, dept: '' });
  if (act === 'addproj') { const r = await orgApi({ op: 'addProject', dept: id, name: val('pjName'), goal: val('pjGoal'), folder: val('pjFolder') }); if (r.ok) { deptForm.mode = 'view'; renderDetail(); } return; }
  if (act === 'done' || act === 'reopen') return orgApi({ op: 'editProject', id: b.dataset.p, status: act === 'done' ? 'done' : 'active' });
  if (act === 'rmproj') return orgApi({ op: 'removeProject', id: b.dataset.p });
  if (act === 'brief') {
    // the Manager is the chat: start the request there, the user says what to do
    const p = deptById(id)?.projects.find(x => x.id === b.dataset.p);
    if (!p) return;
    document.querySelector('aside header [data-tab="chat"]').click();
    const input = document.getElementById('input');
    input.value = `Put the ${deptById(id).name} department on the project "${p.name}" (${p.id}): `;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
});
document.getElementById('detail').addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
  const go = document.querySelector('#detail [data-d="create"], #detail [data-d="save"], #detail [data-d="addproj"]');
  if (go) { e.preventDefault(); go.click(); }
});
document.getElementById('detail').addEventListener('change', e => {
  const as = e.target.closest('select[data-assign]');
  if (as) return orgApi({ op: 'assign', skill: as.dataset.assign, dept: as.value });
  const add = e.target.closest('select[data-add]');
  if (add && add.value) orgApi({ op: 'assign', skill: add.value, dept: add.dataset.add });
});
// drag an employee row onto a department (or a Lobby heading) to move them
const teamEl = document.getElementById('team');
teamEl.addEventListener('dragstart', e => {
  const row = e.target.closest('.emp[draggable]');
  if (!row) return;
  e.dataTransfer.setData('text/x-claudeos-emp', row.dataset.id);
  e.dataTransfer.effectAllowed = 'move';
  teamEl.classList.add('dragging');
});
teamEl.addEventListener('dragend', () => { teamEl.classList.remove('dragging'); for (const x of teamEl.querySelectorAll('.over')) x.classList.remove('over'); });
teamEl.addEventListener('dragover', e => {
  const t = e.target.closest('[data-drop]');
  if (!t || !e.dataTransfer.types.includes('text/x-claudeos-emp')) return;
  e.preventDefault();
  for (const x of teamEl.querySelectorAll('.over')) if (x !== t) x.classList.remove('over');
  t.classList.add('over');
});
teamEl.addEventListener('drop', e => {
  const t = e.target.closest('[data-drop]'), id = e.dataTransfer.getData('text/x-claudeos-emp');
  if (!t || !id) return;
  e.preventDefault();
  orgApi({ op: 'assign', skill: id, dept: t.dataset.drop });
});

// ---------- skill editor ----------
// Share an employee with a friend (share.mjs): their skill folder goes into a secret GitHub gist and
// the link is what you send. Their name, cabinet, chats and memories stay here.
let shareState = null; // { id, step: 'ask' | 'busy' | 'done', url, err }
function shareHtml(s) {
  if (shareState?.id !== s.id) return '';
  const st = shareState;
  if (st.step === 'done') return `<div class="share-box"><b>${$t.h('Share link')}</b><div class="k">${$t.h('Send this to your friend. In TerminalOS they press')} <b>${$t.h('+ From link')}</b> ${$t.h('and paste it.')}</div>
    <div class="row"><input class="f" readonly value="${esc(st.url)}" onclick="this.select()"><button class="btn" data-skill="sharecopy">${$t.h('Copy')}</button><button class="btn" data-skill="unshare">${$t.h('Done')}</button></div></div>`;
  return `<div class="share-box"><b>${$t.h('Share {}?', esc(employeeName(s)))}</b><div class="k">${$t.h('Their skill folder ({}: SKILL.md and any scripts in it) goes into a', esc(s.name))} <b>${$t.h('secret gist')}</b> ${$t.h('on your GitHub account. Secret gists aren\'t listed or searchable, but anyone who has the link can read them. Their name, file cabinet, chats and memories stay here. You can delete the gist on GitHub at any time.')}</div>${st.err ? `<span class="msg-err">${esc(st.err)}</span>` : ''}
    <div class="row"><button class="btn" data-skill="unshare">${$t.h('Cancel')}</button><button class="btn primary" data-skill="sharego" ${st.step === 'busy' ? 'disabled' : ''}>${st.step === 'busy' ? $t('Uploading…') : $t('Make link')}</button></div></div>`;
}

// Hire from link: paste a friend's share link, see what's inside, then hire them into this brain.
const HIRE_LINK = '__hirelink__';
let linkForm = { link: '', peek: null, err: '', busy: false };
function renderLinkForm(el) {
  const f = linkForm;
  const key = `${f.peek?.id || ''}|${f.busy}|${f.err}`;
  // live updates re-render the panel; keep what is being typed
  if (el.dataset.mode === 'hirelink' && el.dataset.for === key && el.querySelector('#hlLink')) return;
  el.dataset.mode = 'hirelink';
  el.dataset.for = key;
  el.classList.add('editing');
  const p = f.peek;
  el.innerHTML = `<h3>${$t.h('Hire from a link')}</h3><div class="k">${$t.h('Paste the link a friend sent you from their employee\'s')} <b>${$t.h('Share')}</b> button.</div>
    <label for="hlLink">${$t.h('Link')}</label>
    <div class="row"><input class="f" id="hlLink" spellcheck="false" placeholder="https://gist.github.com/…"><button class="btn" data-hl="peek" ${f.busy ? 'disabled' : ''}>${f.busy && !p ? $t('Opening…') : $t('Open')}</button></div>
    ${p ? `<div class="share-peek">
      <b>${esc(p.name)}</b>${p.from ? ` <small>${$t.h('shared by {}', esc(p.from))}</small>` : ''}
      <div class="k">${esc(p.description)}</div>
      <div class="k">${p.files.length} file${p.files.length === 1 ? '' : 's'}: ${p.files.map(x => `${esc(x.path)} <small>(${kb(x.size)})</small>`).join(', ')}</div>
      ${p.scripts.length ? `<div class="warn">${$t.h('This employee comes with code ({}) that Claude may run when it works as them. Only hire them if you trust the friend who sent the link, or read the files first.', p.scripts.map(esc).join(', '))}</div>` : ''}
      <label for="hlName">${$t.h('Skill name')} <small>${p.taken ? $t('you already have one with this name: pick another') : 'lowercase-with-dashes'}</small></label>
      <input class="f" id="hlName" spellcheck="false">
    </div>` : ''}
    <div class="bar"><span class="msg-err">${esc(f.err)}</span><button class="btn" data-hl="cancel">${$t.h('Cancel')}</button>${p ? `<button class="btn primary" data-hl="hire" ${f.busy ? 'disabled' : ''}>${$t.h('Hire')}</button>` : ''}</div>`;
  el.querySelector('#hlLink').value = f.link;
  if (p) el.querySelector('#hlName').value = f.name ?? (p.taken ? `${p.name}-2` : p.name);
  el.querySelector(p ? '#hlName' : '#hlLink').focus();
}
async function hireLinkAct(act) {
  const f = linkForm;
  const linkEl = document.getElementById('hlLink'), nameEl = document.getElementById('hlName');
  if (linkEl) f.link = linkEl.value.trim();
  if (nameEl) f.name = nameEl.value.trim();
  if (act === 'cancel') { selected = null; return renderPanel(); }
  if (act === 'peek') {
    if (!f.link) { f.err = 'Paste the link first.'; return renderDetail(); }
    Object.assign(f, { busy: true, err: '', peek: null, name: undefined }); renderDetail();
    const r = await api('/api/skills/peek', { link: f.link });
    f.busy = false;
    if (r.error) f.err = r.error; else f.peek = r;
    return renderDetail();
  }
  if (act === 'hire' && f.peek) {
    f.busy = true; f.err = ''; renderDetail();
    const r = await api('/api/skills/hirelink', { id: f.peek.id, name: f.name });
    f.busy = false;
    if (r.error) { f.err = r.error; return renderDetail(); }
    linkForm = { link: '', peek: null, err: '', busy: false };
    toast(`Hired: ${r.name}`, null, null, `.claude/skills/${r.folder}/SKILL.md`);
    showWhenHired(r.id);
  }
}
document.getElementById('detail').addEventListener('click', e => {
  const b = e.target.closest('[data-hl]');
  if (b && selected === HIRE_LINK) hireLinkAct(b.dataset.hl);
});
document.getElementById('detail').addEventListener('keydown', e => {
  if (e.key === 'Enter' && selected === HIRE_LINK && e.target.id === 'hlLink') hireLinkAct('peek');
  if (e.key === 'Enter' && selected === HIRE_LINK && e.target.id === 'hlName') hireLinkAct('hire');
});

// Hire (a new SKILL.md in this brain's .claude/skills), edit or fire an employee without asking Claude.
// Personal and plugin skills open read-only: they belong to every project, not this brain.
const HIRE = '__hire__';
let skillForm = { id: null, mode: 'board', data: null, err: '' };
let selectWhenHired = null; // the new employee's id, until its sphere arrives
const brainFolder = () => state.brain?.path.split(/[\\/]/).filter(Boolean).pop();
const HIRE_BODY = `# What this employee does

1. **Read first.** What to look at before starting (files, the shared brain).
2. **Do the work.** The steps, in order.
3. **Hand it back.** Where the result goes and what to say when done.
`;

async function openSkill(id, mode) {
  skillForm = { id, mode, data: null, err: '' };
  renderDetail();
  const r = await api(`/api/skill?id=${encodeURIComponent(id)}`);
  if (skillForm.id !== id) return;
  if (r.error) { skillForm.mode = 'board'; renderDetail(); return toast(r.error); }
  skillForm.data = r;
  if (!r.editable) skillForm.mode = 'view';
  renderDetail();
}

function renderSkillForm(el, s) {
  const key = s ? s.id : HIRE;
  const mode = s ? skillForm.mode : 'hire';
  // live updates re-render the panel; keep what is being typed
  if ((mode === 'edit' || mode === 'hire') && el.dataset.mode === mode && el.dataset.for === key && el.querySelector('#skBody')) return;
  el.dataset.for = key;
  el.dataset.mode = mode;
  el.classList.add('editing');
  if (s && !skillForm.data) { el.innerHTML = `<h3>${esc(employeeName(s))} · ${esc(s.name)}</h3><div class="empty">${$t.h('Opening SKILL.md…')}</div>`; return; }
  const err = `<span class="msg-err">${esc(skillForm.err)}</span>`;
  const d = s ? skillForm.data : { name: '', description: '', body: HIRE_BODY };
  const ro = mode === 'view' || mode === 'confirm' ? 'readonly' : '';
  const head = !s
    ? `<h3>${$t.h('Hire an employee')}</h3><div class="k">${$t.h('Writes a new skill into {}/.claude/skills. Claude can hand it work from your next message.', esc(state.brain?.name || 'this brain'))}</div>`
    : `<h3>${esc(employeeName(s))} · ${esc(s.name)}</h3><div class="k">${mode !== 'view' ? $t('Claude picks this employee by its description, then follows the instructions.')
      : s.source === 'project' ? $t('Only {}\'s own team can be edited here.', esc(state.brain?.name || 'this brain'))
      : $t('{} are shared by every project, so they\'re read-only here.', esc(SOURCE_TITLES[s.source] || s.source))}</div>`;
  const bar = mode === 'confirm'
    ? `<span class="ask">${$t.h('Fire {}? Claude stops using this skill. You can undo right after.', esc(employeeName(s)))}</span><button class="btn" data-skill="board">${$t.h('Cancel')}</button><button class="btn danger primary" data-skill="fire">${$t.h('Fire')}</button>`
    : mode === 'view' ? `${err}<button class="btn" data-skill="board">${$t.h('Back')}</button>`
    : `${err}<button class="btn" data-skill="board">${$t.h('Cancel')}</button><button class="btn primary" data-skill="save">${s ? $t('Save') : $t('Hire')}</button>`;
  el.innerHTML = `${head}
    <label for="skName">${$t.h('Skill name')} <small>lowercase-with-dashes</small></label>
    <input class="f" id="skName" spellcheck="false" placeholder="proof-reader" ${ro}>
    <label for="skDesc">${$t.h('Description')} <small>${$t.h('what it does, and when Claude should use it')}</small></label>
    <textarea class="desc-f" id="skDesc" placeholder="${$t.a('Check a script for typos and awkward lines. Use when the user asks to proof-read or polish text.')}" ${ro}></textarea>
    <label for="skBody">${$t.h('Instructions')} <small>${$t.h('Markdown, the steps it follows')}</small></label>
    <textarea id="skBody" spellcheck="false" ${ro}></textarea>
    ${d.file ? `<div class="file">${esc(d.file)}</div>` : ''}
    <div class="bar">${bar}</div>`;
  el.querySelector('#skName').value = d.name;
  el.querySelector('#skDesc').value = d.description;
  el.querySelector('#skBody').value = d.body;
  if (!ro) el.querySelector(s ? '#skBody' : '#skName').focus();
}

document.getElementById('detail').addEventListener('click', async e => {
  const btn = e.target.closest('[data-skill]');
  if (!btn) return;
  const act = btn.dataset.skill;
  const id = selected === HIRE ? null : selected;
  if (act === 'edit' || act === 'view') return openSkill(id, act);
  if (act === 'share') { shareState = { id, step: 'ask' }; return renderDetail(); }
  if (act === 'unshare') { shareState = null; return renderDetail(); }
  if (act === 'sharego') {
    shareState = { id, step: 'busy' }; renderDetail();
    const r = await api('/api/skills/share', { id });
    if (shareState?.id !== id) return;
    if (r.error) { shareState = { id, step: 'ask', err: r.error }; return renderDetail(); }
    shareState = { id, step: 'done', url: r.url };
    renderDetail();
    navigator.clipboard?.writeText(r.url).then(() => toast($t('Link copied'), null, null, $t('Send it to your friend. They paste it into + From link.'))).catch(() => {});
    return;
  }
  if (act === 'sharecopy') { navigator.clipboard?.writeText(shareState?.url || '').then(() => { btn.textContent = $t('Copied'); }); return; }
  if (act === 'coach') {
    coachingId = id; renderDetail();
    const r = await api('/api/skills/coach', { id });
    coachingId = null; renderDetail();
    if (r.error) toast(r.error); // done: the 'coached' event shows it, with Undo
    return;
  }
  if (act === 'uncoach') return uncoach(id);
  if (act === 'board') {
    skillForm = { id: null, mode: 'board', data: null, err: '' };
    if (selected === HIRE) selected = null;
    return renderPanel();
  }
  btn.disabled = true;
  const showErr = msg => { skillForm.err = msg; btn.disabled = false; document.querySelector('#detail .msg-err').textContent = msg; };
  if (act === 'save') {
    const r = await api('/api/skills/save', { id, name: document.getElementById('skName').value,
      description: document.getElementById('skDesc').value, body: document.getElementById('skBody').value });
    if (r.error) return showErr(r.error);
    skillForm = { id: null, mode: 'board', data: null, err: '' };
    toast(id ? `Saved: ${r.name}` : `Hired: ${r.name}`, null, null, `.claude/skills/${r.folder}/SKILL.md`);
    showWhenHired(r.id);
  }
  if (act === 'fire') {
    const who = employeeName(employees.get(id).data);
    const r = await api('/api/skills/fire', { id });
    if (r.error) return showErr(r.error);
    skillForm = { id: null, mode: 'board', data: null, err: '' };
    selected = null;
    renderPanel();
    toast($t('Fired: {} ({})', who, r.name), $t('Undo'), async () => {
      const u = await api('/api/skills/restore', { trashId: r.trashId });
      if (u.error) return toast(u.error);
      showWhenHired(u.id);
    });
  }
});

// ---------- apps (integrations) ----------
// Add Claude's integrations from the page: pick an app with a known address, turn on a claude.ai
// connector, or paste any MCP address or command. Remote apps then sign in once in the browser.
const APPS_PANEL = '__apps__';
let tabBeforeApps = 'chat';
let appsPanel = { data: null, open: null, err: '', busy: false, scope: 'local', drawn: '', view: 'browse', cat: 'All', q: '' };

async function openApps(key) {
  selected = APPS_PANEL;
  appsPanel = { ...appsPanel, open: key || null, err: '', busy: false };
  renderPanel();
  const r = await api('/api/integrations');
  if (!r.error) appsPanel.data = r;
  renderDetail();
}
events.addEventListener('integrations', e => {
  appsPanel.data = JSON.parse(e.data);
  if (selected === APPS_PANEL) renderDetail();
});
events.addEventListener('account-login', e => {
  const r = JSON.parse(e.data);
  if (r.cancelled) return;
  const t = r.title || 'GitHub';
  if ('installed' in r) return toast(r.installed ? $t('{} is installed', t) : $t('{} didn’t install', t), null, null, r.installed ? $t('Sign in to it next (Apps → Accounts, or the Connect your AI screen).') : r.text);
  toast(r.ok ? $t('Signed in to {} as {}', t, r.user) : $t('{} sign-in didn’t finish', t), null, null,
    r.ok ? (r.key === 'claude' ? $t('Your chats and employees run on this account.') : r.key === 'codex' ? $t('Codex chats run on this account.') : $t('git push, pull requests and CI work from now on.')) : r.text);
});
// another part of the page (the Git tab) asks for the Apps panel
document.addEventListener('claudeos:open-apps', e => { if (e.detail?.view) appsPanel.view = e.detail.view; openApps(); });
events.addEventListener('integration-login', e => {
  const r = JSON.parse(e.data);
  if (r.cancelled) return;
  toast(r.ok ? `Signed in: ${r.server}` : $t('Sign-in didn\'t finish for {}', r.server), null, null, r.ok ? $t('Its employees can use it from your next message.') : r.text);
});

const appMeta = (key, fallback) => APPS[key] ? { title: APPS[key].title, hex: APPS[key].hex, path: APPS[key].path } : { title: fallback || key, hex: '8a8fa8', path: null };
function logo(key, fallback, off) {
  return appBadge({ ...appMeta(key, fallback), key, status: off ? 'off' : 'connected', runs: 0, why: '' }).replace(/title="[^"]*"/, '');
}

// The Apps page works like Claude's connector directory: Browse (search, categories, cards),
// Connected (what Claude can reach now, with sign-in and sign-out), Accounts (Claude, Codex, GitHub on
// this PC) and a page per app with what it does, how it connects, who uses it and the Connect button.
const AP_CATS = ['Communication', 'Productivity', 'Creative', 'Developer tools', 'Data & analytics', 'Sales & marketing', 'Financial services', 'Commerce & shopping', 'Travel', 'Health & science'];
const apMatch = (c, q) => !q || `${appMeta(c.key).title} ${c.desc || ''} ${(c.cats || []).join(' ')}`.toLowerCase().includes(q);

function accountsHtml(d) {
  let html = '<div class="apps-l">';
  let agentsHead = false;
  for (const a of d.accounts || []) {
    if (a.acp) {
      // every other agent: installed (ready) or not, its API key if it takes one, and yours can be removed
      if (!agentsHead) { agentsHead = true; html += `</div><h3 class="apx-h">${$t.h('More agents')}</h3><p class="apx-sub">${$t.h('Any of these can answer a chat: pick it in the chat box. They connect through the Agent Client Protocol and sign in with their own accounts the first time you use them.')}</p><div class="apps-l">`; }
      const signIn = cls => `<button class="btn mini ${cls}" data-ap="acct" data-act="login" data-key="${esc(a.key)}" title="${$t.a('Starts {} and signs in the way it offers: a page in your browser, or the API key saved here', esc(a.title))}">${$t.h('Sign in')}</button>`;
      const st = a.flow ? `<em>${a.flow.login ? $t.h('waiting for {}…', 'your browser') : $t.h('checking…')}</em>`
        : a.state === 'signed-in' ? `<em class="connected">${$t.h('signed in')}</em>`
        : a.state === 'signed-out' ? `<em class="needs">${$t.h('not signed in')}</em>${signIn('primary')}`
        : a.state === 'ready' ? `<em class="connected">${$t.h('ready')}</em>${signIn('')}`
        : a.installer?.running ? ('<em>' + $t.h('installing…') + '</em>')
        : a.installer ? `<em class="failed">${$t.h('not installed')}</em><button class="btn mini primary" data-ap="acct" data-act="install" data-key="${esc(a.key)}" title="${$t.a('Runs: {}', esc(a.installer.command))}">${$t.h('Install')}</button>`
        : a.install ? `<em class="failed">${$t.h('not found')}</em><a class="btn mini" href="${esc(a.install)}" target="_blank" rel="noopener">${$t.h('Get it')}</a>`
        : `<em class="failed">${$t.h('not found')}</em>`;
      const rm = a.custom ? `<button class="btn mini" data-ap="agentdel" data-key="${esc(a.key)}" title="${$t.a('Remove this agent from TerminalOS (it stays installed)')}">${$t.h('Remove')}</button>` : '';
      html += `<div class="row">${logo(a.key, a.title, !['ready', 'signed-in'].includes(a.state))}<div><b>${esc(a.title)}</b><span title="${esc(a.by || '')}">${esc(a.what)}</span></div><div class="acts">${st}${rm}</div></div>`;
      if (a.installer?.running && a.installer.log) html += `<div class="ap-box ap-code">${$t.h('Installing {}…', esc(a.title))}<div class="note">${esc(a.installer.log)}</div></div>`;
      else if (a.state === 'missing' && a.installer?.error) html += `<div class="ap-box ap-code">${esc(a.installer.error)}</div>`;
      if (a.keyEnv) html += `<div class="ap-box ap-key"><div class="note">${a.hasKey ? $t.h('An API key is set ({}).', esc(a.keyEnv)) : $t.h('Optional: paste an API key ({}) instead of signing in.', esc(a.keyEnv))} <a href="${esc(a.keyUrl)}" target="_blank" rel="noopener">${$t.h('Get a key')}</a></div>
        <div class="code-line"><input class="f" type="password" data-keyin="agent-${esc(a.key)}" placeholder="${esc(a.keyEnv)}" autocomplete="off" spellcheck="false"><button class="btn mini primary" data-ap="agentkey" data-key="${esc(a.key)}">${$t.h('Save')}</button>${a.hasKey ? `<button class="btn mini" data-ap="agentkey" data-clear="1" data-key="${esc(a.key)}">${$t.h('Remove')}</button>` : ''}</div></div>`;
      continue;
    }
    const st =a.state === 'signed-in' ? `<em class="connected">${$t.h('signed in')}</em><button class="btn mini" data-ap="acct" data-act="logout" data-key="${esc(a.key)}" title="${$t.a('Sign {} out of {} on this PC', esc(a.user), esc(a.title))}">${$t.h('Sign out')}</button>`
      : a.state === 'missing' && a.installer?.running ? ('<em>' + $t.h('installing…') + '</em>')
      : a.state === 'missing' && a.installer ? `<em class="failed">${$t.h('not installed')}</em><button class="btn mini primary" data-ap="acct" data-act="install" data-key="${esc(a.key)}" title="${$t.a('Runs the official installer: {}', esc(a.installer.command))}">${$t.h('Install')}</button>`
      : a.state === 'missing' ? `<em class="failed">${$t.h('not installed')}</em><a class="btn mini" href="${esc(a.install)}" target="_blank" rel="noopener">${$t.h('Get it')}</a>`
      : a.state === 'checking' ? ('<em>' + $t.h('checking…') + '</em>')
      : a.flow ? `<em>${$t.h('waiting for {}…', a.ai ? 'your browser' : 'GitHub')}</em><button class="btn mini" data-ap="acct" data-act="cancel" data-key="${esc(a.key)}">${$t.h('Cancel')}</button>`
      : `<em class="needs">${a.state === 'expired' ? $t('{}\'s sign-in expired', esc(a.user)) : $t('not signed in')}</em><button class="btn mini primary" data-ap="acct" data-act="login" data-key="${esc(a.key)}">${$t.h('Sign in')}</button>`;
    // signed in: the account shows under the name; otherwise what it's for
    const sub = a.state === 'signed-in' && a.user ? `<span title="${esc(a.what)}">${esc(a.user)}</span>` : `<span>${esc(a.what)}</span>`;
    html += `<div class="row">${logo(a.key, a.title, a.state !== 'signed-in')}<div><b>${esc(a.title)}</b>${sub}</div><div class="acts">${st}</div></div>`;
    // Claude / Codex: the CLI opens the sign-in page; the link is here too, and Claude's page may hand back a code to paste
    if (a.installer?.running && a.installer.log) html += `<div class="ap-box ap-code">${$t.h('Installing {}…', esc(a.title))}<div class="note">${esc(a.installer.log)}</div></div>`;
    else if (a.state === 'missing' && a.installer?.error) html += `<div class="ap-box ap-code">${esc(a.installer.error)}</div>`;
    if (a.ai && a.flow) html += `<div class="ap-box ap-code">${a.flow.url
      ? `Finish signing in to ${esc(a.title)} in your browser. This finishes by itself.
        <div class="code-line"><a class="btn mini" href="${esc(a.flow.url)}" target="_blank" rel="noopener">${$t.h('Open the sign-in page again')}</a></div>
        ${a.flow.paste ? `<div class="note">${$t.h('If the page shows a code instead, paste it here:')}</div>
        <div class="code-line"><input class="f" data-keyin="acct-${esc(a.key)}" placeholder="${$t.a('Code from the sign-in page')}" autocomplete="off" spellcheck="false"><button class="btn mini primary" data-ap="acctcode" data-key="${esc(a.key)}">${$t.h('Continue')}</button></div>` : ''}`
      : $t('Starting the {} sign-in…', esc(a.title))}</div>`;
    else if (a.flow?.code) html += `<div class="ap-box ap-code">${$t.h('Enter this code on the GitHub page that just opened:')}
      <div class="code-line"><code class="otc">${esc(a.flow.code)}</code><button class="btn mini" data-ap="copy" data-text="${esc(a.flow.code)}">${$t.h('Copy')}</button><a class="btn mini" href="${esc(a.flow.url)}" target="_blank" rel="noopener">${$t.h('Open github.com/login/device')}</a></div>
      <div class="note">${$t.h('Then click Authorize. This finishes by itself, and git push uses the same sign-in.')}</div></div>`;
    else if (a.flow) html += `<div class="ap-box ap-code">${$t.h('Asking GitHub for a code…')}</div>`;
  }
  // any other agent that speaks ACP: its name and the command that starts it in ACP mode
  html += `</div><div class="ap-box ap-add"><b>${$t.h('Add an agent')}</b><div class="note">${$t.h('Any agent that supports the Agent Client Protocol works. Type the command that starts it in ACP mode, for example {} or {}.', '<code>goose acp</code>', '<code>kiro-cli acp</code>')} <a href="https://agentclientprotocol.com/overview/agents" target="_blank" rel="noopener">${$t.h('See the list of agents')}</a></div>
    <div class="code-line"><input class="f" data-keyin="agent-name" placeholder="${$t.a('Name')}" autocomplete="off" spellcheck="false" style="max-width:140px"><input class="f" data-keyin="agent-cmd" placeholder="${$t.a('Command, e.g. goose acp')}" autocomplete="off" spellcheck="false"><button class="btn mini primary" data-ap="agentadd">${$t.h('Add')}</button></div></div>`;
  return html;
}

// one connected app: its row (status, Sign in / Sign out, remove) and any sign-in or key box under it
function connectedRowHtml(i) {
  let html = '';
    const m = appMeta(i.key, i.server.replace(/^plugin:[^:]+:/, ''));
    const fixed = /^(claude\.ai |plugin:)/.test(i.server);
    const keys = i.keys || [];
    // Every app works like the accounts above: Sign in, waiting for your browser (Cancel), signed in (Sign out).
    // How it signs in: with a key (pasted once), in the browser (remote apps and claude.ai connectors),
    // or not at all (a local app that runs on this PC).
    const how = keys.length ? 'key' : i.remote ? 'browser' : 'local';
    const s = esc(i.server), on = i.status === 'connected';
    const keyMissing = keys.some(k => !k.set);
    const st = i.signingIn ? `<em>${$t.h('waiting for your browser…')}</em><button class="btn mini" data-ap="cancel-login" data-server="${s}">${$t.h('Cancel')}</button>`
      : how === 'key' ? (on && !keyMissing ? `<em class="connected">${$t.h('signed in with a key')}</em><button class="btn mini" data-ap="keyout" data-server="${s}" data-names="${esc(keys.map(k => k.name).join(','))}" title="${$t.a('Delete the saved key from this PC')}">${$t.h('Sign out')}</button>`
        : `<em class="needs">${keyMissing ? $t('needs a key') : $t('key refused')}</em>`)
      : how === 'browser' ? (on ? `<em class="connected">${$t.h('signed in')}</em><button class="btn mini" data-ap="logout" data-server="${s}" title="${$t.a('Sign Claude out of {} on this PC', esc(m.title))}">${$t.h('Sign out')}</button>`
        : i.status === 'needs approval' ? `<em class="needs">${$t.h('needs approval')}</em>`
        : `<em class="needs">${i.status === 'needs sign-in' ? $t('not signed in') : $t('sign-in failed')}</em><button class="btn mini primary" data-ap="login" data-server="${s}">${i.status === 'needs sign-in' ? $t('Sign in') : $t('Sign in again')}</button>`)
      : `<em class="${on ? 'connected' : i.status.split(' ')[0]}" title="${$t.a('Runs on this PC; it has no account to sign in to')}">${on ? $t('on this PC · no sign-in') : esc(i.status)}</em>`;
    html += `<div class="row">${logo(i.key, i.server, !on)}
      <div><b>${esc(m.title)}</b><span title="${esc(i.detail)}">${s}${on || keys.length ? '' : ' · ' + esc(i.detail)}</span></div>
      <div class="acts">${st}${fixed ? '' : `<button class="btn mini danger" data-ap="remove" data-server="${s}" title="${$t.a('Remove from Claude Code')}">×</button>`}</div></div>`;
    if (i.signingIn) html += `<div class="ap-box ap-code">${i.signInUrl
      ? `Finish signing in to ${esc(m.title)} in your browser. This finishes by itself.
        <div class="code-line"><a class="btn mini" href="${esc(i.signInUrl)}" target="_blank" rel="noopener">${$t.h('Open the sign-in page again')}</a></div>
        <div class="note">${$t.h('If the browser ends on a page that won\'t load, copy its address and paste it here:')}</div>
        <div class="code-line"><input class="f" data-keyin="redirect-${s}" placeholder="http://localhost:…/callback?code=…" autocomplete="off" spellcheck="false"><button class="btn mini primary" data-ap="login-redirect" data-server="${s}">${$t.h('Continue')}</button></div>`
      : $t('Opening the {} sign-in page in your browser…', esc(m.title))}</div>`;
    // apps that sign in with an API key: paste it once, TerminalOS keeps it as a Windows user variable
    for (const k of on && !keyMissing ? [] : keys) {
      html += `<div class="ap-box ap-key"><div><b>${esc(m.title)}</b> ${$t.h('signs in with a key,')} <code>${esc(k.name)}</code>. ${k.set ? $t('One is saved, but it was refused: paste a new one.') : $t('Paste yours and it works from your next message.')}${k.help ? ` <a href="${esc(k.help)}" target="_blank" rel="noopener">${$t.h('Get a key')}</a>` : ''}</div>
        <div class="code-line"><input class="f" type="password" data-keyin="${esc(k.name)}" placeholder="${esc(k.name)}" autocomplete="off" spellcheck="false"><button class="btn mini primary" data-ap="savekey" data-name="${esc(k.name)}">${$t.h('Save')}</button>${k.set ? `<button class="btn mini" data-ap="rmkey" data-name="${esc(k.name)}" title="${$t.a('Delete the saved key from this PC')}">${$t.h('Remove')}</button>` : ''}</div></div>`;
    }
  return html;
}

function apCard(c, i) {
  const on = i?.status === 'connected';
  const tag = i ? `<span class="apx-tag ${on ? 'ok' : 'warn'}">${on ? $t('Connected') : esc(i.status)}</span>`
    : c.how === 'connector' ? ('<span class="apx-tag">' + $t.h('Through claude.ai') + '</span>')
    : c.signin === false ? ('<span class="apx-tag">' + $t.h('No sign-in') + '</span>') : '';
  return `<button class="apx-card" data-ap="open" data-key="${esc(c.key)}">${logo(c.key)}<span class="apx-txt"><b>${esc(appMeta(c.key).title)}</b><span>${esc($t(c.desc || ''))}</span></span>${tag}</button>`;
}

function renderAppsPanel(el) {
  const d = appsPanel.data;
  // live updates re-render the panel; keep a half-filled form as it is
  const sig = JSON.stringify([d?.list, d?.accounts, d?.checking, appsPanel.open, appsPanel.err, appsPanel.busy, appsPanel.scope, appsPanel.view, appsPanel.cat, appsPanel.q]);
  if (el.dataset.mode === 'apps' && appsPanel.drawn === sig) return;
  const typing = el.querySelector('#apName, #apTarget, #apExtra');
  const keep = typing && { name: el.querySelector('#apName')?.value, target: el.querySelector('#apTarget')?.value, extra: el.querySelector('#apExtra')?.value };
  // a key half pasted in survives the redraw too, and so does the search box's focus
  const keysTyped = Object.fromEntries([...el.querySelectorAll('[data-keyin]')].filter(i => i.value).map(i => [i.dataset.keyin, i.value]));
  const searching = document.activeElement?.id === 'apSearch' ? document.activeElement.selectionStart : null;
  appsPanel.drawn = sig;
  el.dataset.mode = 'apps';
  delete el.dataset.for;
  if (!d) { el.innerHTML = ('<h3>Apps</h3><div class="empty">' + $t.h('Loading…') + '</div>'); return; }
  const conn = new Map(d.list.filter(i => i.key).map(i => [i.key, i]));
  const q = (appsPanel.q || '').trim().toLowerCase();
  const cat = appsPanel.cat || 'All';
  const view = appsPanel.open ? 'detail' : appsPanel.view || 'browse';
  const err = `<span class="msg-err">${esc(appsPanel.err)}</span>`;
  const scope = `<select id="apScope" title="${$t.a('Where Claude can use it')}"><option value="local" ${appsPanel.scope === 'local' ? 'selected' : ''}>${$t.h('This brain only')}</option><option value="user" ${appsPanel.scope === 'user' ? 'selected' : ''}>${$t.h('All my projects')}</option></select>`;
  const connectors = `<a href="${esc(d.connectorsUrl)}" target="_blank" rel="noopener">${$t.h('claude.ai connectors')}</a>`;

  let html = `<div class="apx-head"><div><h3>Apps</h3><p>${$t.h('Bring the tools you already use into every chat. Your employees use them through their skills.')}</p></div>
    <div class="apx-tools"><button class="btn mini" data-ap="refresh" ${d.checking ? 'disabled' : ''}>${d.checking ? $t('Checking…') : $t('Refresh')}</button>
    <button class="btn mini" data-ap="plugins" title="${$t.a('Browse and install Claude Code plugins: skills, commands, agents and MCP servers from marketplaces')}">Plugins…</button></div></div>`;
  const tabs = [['browse', $t('Browse')], ['connected', `${$t('Connected')}${d.list.length ? ` · ${d.list.length}` : ''}`], ['accounts', $t('Accounts')]];
  html += `<div class="apx-bar"><div class="apx-tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" class="apx-tab" data-ap="view" data-view="${k}" aria-selected="${(view === 'detail' ? 'browse' : view) === k}">${t}</button>`).join('')}</div>
    ${view === 'browse' || view === 'connected' ? `<input type="search" id="apSearch" placeholder="${$t.a('Search apps')}" value="${esc(appsPanel.q || '')}" autocomplete="off" spellcheck="false">` : ''}</div>`;

  if (view === 'browse') {
    const cats = AP_CATS.filter(c => d.catalog.some(x => x.cats?.includes(c)));
    html += `<div class="apx-chips">${['All', ...cats].map(c => `<button class="apx-chip" data-ap="cat" data-cat="${esc(c)}" aria-pressed="${cat === c}">${esc($t(c))}</button>`).join('')}</div>`;
    const list = d.catalog.filter(c => (cat === 'All' || c.cats?.includes(cat)) && apMatch(c, q));
    const featured = !q && cat === 'All' ? list.filter(c => c.featured) : [];
    const rest = featured.length ? list.filter(c => !c.featured) : list;
    if (featured.length) html += `<div class="apx-h">${$t.h('Popular')}</div><div class="apx-grid">${featured.map(c => apCard(c, conn.get(c.key))).join('')}</div>`;
    html += `<div class="apx-h">${featured.length ? $t('More apps') : q ? $t('{} app{} found', list.length, list.length === 1 ? '' : 's') : esc($t(cat))}</div>`;
    html += `<div class="apx-grid">${rest.map(c => apCard(c, conn.get(c.key))).join('')}
      <button class="apx-card custom" data-ap="open" data-key="custom"><span class="app">+</span><span class="apx-txt"><b>${$t.h('Custom app')}</b><span>${$t.h('Any app with an MCP server: paste its address or command')}</span></span></button></div>`;
    if (q && !list.length) html += `<div class="apx-empty">${$t.h('No app in the directory matches “{}”. If it has an MCP server, add it as a custom app.', esc(appsPanel.q))}</div>`;
  }

  if (view === 'connected') {
    const rows = d.list.filter(i => !q || `${i.server} ${appMeta(i.key, i.server).title}`.toLowerCase().includes(q));
    html += `<div class="apps-l apx-conn">`;
    if (!d.list.length) html += `<div class="apx-empty">${d.checking ? $t('Checking your apps…') : $t('No apps connected yet.')} <button class="btn mini primary" data-ap="view" data-view="browse">${$t.h('Browse apps')}</button></div>`;
    for (const i of rows) html += connectedRowHtml(i);
    html += `</div>`;
  }

  if (view === 'accounts') html += `<p class="apx-sub">${$t.h('The accounts TerminalOS works with on this PC.')}</p>` + accountsHtml(d);

  if (view === 'detail') {
    html += `<button class="btn mini apx-back" data-ap="back">${$t.h('← All apps')}</button>`;
    if (appsPanel.open === 'custom') {
      html += `<div class="apx-hero"><span class="app">+</span><div><h4>${$t.h('Custom app')}</h4><p>${$t.h('Any app with an MCP server. Its website or GitHub page gives the address (https://…) or the command that starts it.')}</p></div></div>`;
      html += `<div class="ap-box apx-go">
      <label for="apName">${$t.h('Name')}</label><input class="f" id="apName" placeholder="unreal" spellcheck="false">
      <label for="apTarget">${$t.h('Address or command')}</label><input class="f" id="apTarget" placeholder="https://… or npx -y some-mcp-server" spellcheck="false">
      <label for="apExtra">${$t.h('Keys')} <small>${$t.h('optional, one per line: API_KEY=… for a command, Authorization: Bearer … for an address')}</small></label>
      <textarea class="desc-f" id="apExtra" spellcheck="false"></textarea>
      <div class="bar">${err}${scope}<button class="btn primary" data-ap="add" ${appsPanel.busy ? 'disabled' : ''}>${appsPanel.busy ? $t('Adding…') : $t('Add')}</button></div></div>`;
    } else {
      const key = appsPanel.open, c = d.catalog.find(x => x.key === key), i = conn.get(key), m = appMeta(key, i?.server);
      const users = (state.skills || []).filter(sk => sk.apps?.some(a => a.key === key)).map(employeeName);
      const meta = [...(c?.cats || []).map(x => `<span class="apx-tag">${esc(x)}</span>`),
        c?.how === 'connector' ? ('<span class="apx-tag">' + $t.h('Through claude.ai') + '</span>') : c?.how === 'stdio' ? ('<span class="apx-tag">' + $t.h('Runs on this PC') + '</span>') : '',
        c ? `<span class="apx-tag">${c.signin === false ? $t('No sign-in needed') : c.how === 'stdio' ? $t('No account') : $t('Sign-in required')}</span>` : ''].join('');
      html += `<div class="apx-hero">${logo(key, m.title)}<div><h4>${esc(m.title)}</h4><p>${esc(c?.desc || i?.detail || '')}</p><div class="apx-meta">${meta}</div></div></div>`;
      if (i) html += `<div class="apx-h">${$t.h('Status')}</div><div class="apps-l">${connectedRowHtml(i)}</div>`;
      else if (c?.how === 'connector') html += `<div class="ap-box apx-go"><b>${esc(m.title)}</b> ${$t.h('connects through your claude.ai account, where Anthropic runs it. Turn it on in {} and sign in; it then shows up here, in every brain, by itself.', connectors)}
        <div class="bar">${err}<button class="btn" data-ap="refresh">${$t.h('I turned it on')}</button><a class="btn primary" href="${esc(d.connectorsUrl)}" target="_blank" rel="noopener">${$t.h('Open claude.ai connectors')}</a></div></div>`;
      else if (c) html += `<div class="ap-box apx-go">${c.how === 'stdio' ? `Runs <code>${esc(c.command.join(' '))}</code> on this PC.` : c.signin === false ? $t('Connects straight away; no account needed.') : $t('Your browser opens once so you can sign in to your account. Claude only gets what that account can see.')}
        ${c.note ? `<div class="note">${esc(c.note)}</div>` : ''}
        <div class="bar">${err}${scope}<button class="btn primary" data-ap="add" ${appsPanel.busy ? 'disabled' : ''}>${appsPanel.busy ? $t('Connecting…') : $t('Connect')}</button></div>
        ${c.how === 'stdio' ? '' : `<div class="apx-alt">${$t.h('Sign-in refused? Most apps can also be turned on in {}.', connectors)}</div>`}</div>`;
      html += `<div class="apx-h">${$t.h('Details')}</div><dl class="apx-dl">
        ${c?.url ? `<dt>${$t.h('Address')}</dt><dd><code>${esc(c.url)}</code></dd>` : ''}
        ${i ? `<dt>${$t.h('Name in Claude Code')}</dt><dd><code>${esc(i.server)}</code></dd>` : ''}
        <dt>${$t.h('Used by')}</dt><dd>${users.length ? users.map(esc).join(', ') : $t('No employee yet. Name it in a skill, or just ask for it in the chat.')}</dd></dl>`;
      html += `<p class="apx-fine">${$t.h('Only connect apps you trust. Claude reads what an app sends back, and an app that fetches outside content could carry instructions meant to mislead it.')}</p>`;
    }
  }
  el.innerHTML = html;
  if (keep) for (const [id, v] of [['#apName', keep.name], ['#apTarget', keep.target], ['#apExtra', keep.extra]]) if (el.querySelector(id) && v != null) el.querySelector(id).value = v;
  for (const i of el.querySelectorAll('[data-keyin]')) if (keysTyped[i.dataset.keyin]) i.value = keysTyped[i.dataset.keyin];
  const search = el.querySelector('#apSearch');
  if (search && searching != null) { search.focus(); search.setSelectionRange(searching, searching); }
}

document.getElementById('detail').addEventListener('input', e => {
  if (e.target.id !== 'apSearch') return;
  appsPanel.q = e.target.value;
  if (appsPanel.q) appsPanel.cat = 'All';
  renderDetail();
});
document.getElementById('detail').addEventListener('change', e => { if (e.target.id === 'apScope') appsPanel.scope = e.target.value; });
document.getElementById('detail').addEventListener('click', async e => {
  const fix = e.target.closest('[data-fixapp]');
  if (fix) return openApps(fix.dataset.fixapp.startsWith('mcp:') ? 'custom' : fix.dataset.fixapp);
  const btn = e.target.closest('[data-ap]');
  if (!btn || selected !== APPS_PANEL) return;
  const act = btn.dataset.ap;
  const redraw = () => { appsPanel.drawn = ''; renderDetail(); };
  if (act === 'open') { appsPanel.open = btn.dataset.key; appsPanel.err = ''; redraw(); return document.getElementById('detail').scrollTo(0, 0); }
  if (act === 'back') { appsPanel.open = null; appsPanel.err = ''; return redraw(); }
  if (act === 'view') { appsPanel.view = btn.dataset.view; appsPanel.open = null; appsPanel.err = ''; return redraw(); }
  if (act === 'cat') { appsPanel.cat = btn.dataset.cat; appsPanel.q = ''; return redraw(); }
  if (act === 'refresh') return api('/api/integrations/refresh', {});
  if (act === 'plugins') return document.dispatchEvent(new CustomEvent('claudeos:plugins'));
  if (act === 'acct') {
    if (btn.dataset.key === 'claude' && btn.dataset.act === 'logout'
      && !confirm($t('Sign out of Claude on this PC? Every chat and employee in TerminalOS runs on this sign-in, so they stop working until you sign in again (Apps → Accounts → Sign in).'))) return;
    const r = await api('/api/integrations/account', { key: btn.dataset.key, act: btn.dataset.act });
    if (r.error) toast(r.error);
    return;
  }
  if (act === 'agentkey' || act === 'agentadd' || act === 'agentdel') {
    const box = btn.closest('.ap-box');
    const val = k => box?.querySelector(`[data-keyin="${k}"]`)?.value || '';
    if (act === 'agentdel' && !confirm($t('Remove this agent from TerminalOS? It stays installed on this PC.'))) return;
    btn.disabled = true;
    const r = await api('/api/agents', act === 'agentadd' ? { act: 'add', name: val('agent-name'), command: val('agent-cmd') }
      : act === 'agentdel' ? { act: 'remove', id: btn.dataset.key }
      : { act: 'key', id: btn.dataset.key, key: btn.dataset.clear ? '' : val(`agent-${btn.dataset.key}`) });
    btn.disabled = false;
    if (r.error) return toast(r.error);
    box?.querySelectorAll('[data-keyin]').forEach(i => { i.value = ''; });
    return toast(act === 'agentadd' ? $t('Added. Pick it in the chat box.') : act === 'agentdel' ? $t('Removed') : $t('Saved'));
  }
  if (act === 'acctcode') {
    const input = btn.closest('.ap-box')?.querySelector('[data-keyin]');
    const r = await api('/api/integrations/account', { key: btn.dataset.key, act: 'code', code: input?.value || '' });
    if (r.error) toast(r.error); else { btn.textContent = $t('Checking…'); btn.disabled = true; }
    return;
  }
  if (act === 'copy') { navigator.clipboard?.writeText(btn.dataset.text).then(() => { btn.textContent = $t('Copied'); }); return; }
  if (act === 'savekey' || act === 'rmkey') {
    const input = btn.closest('.ap-key')?.querySelector('[data-keyin]');
    if (act === 'rmkey' && !confirm($t('Delete the saved {} from this PC?', btn.dataset.name))) return;
    btn.disabled = true;
    const r = await api('/api/integrations/key', act === 'rmkey' ? { name: btn.dataset.name, remove: true } : { name: btn.dataset.name, value: input?.value || '' });
    btn.disabled = false;
    if (r.error) return toast(r.error);
    if (input) input.value = '';
    return toast(act === 'rmkey' ? $t('Removed {}', btn.dataset.name) : $t('Saved {}', btn.dataset.name), null, null, act === 'rmkey' ? '' : $t('Checking that it connects…'));
  }
  if (act === 'login' || act === 'cancel-login') { const r = await api(`/api/integrations/${act}`, { server: btn.dataset.server }); if (r.error) toast(r.error); return; }
  if (act === 'login-redirect') {
    const input = btn.closest('.ap-box')?.querySelector('[data-keyin]');
    const r = await api('/api/integrations/login-redirect', { server: btn.dataset.server, address: input?.value || '' });
    if (r.error) toast(r.error); else { btn.textContent = $t('Checking…'); btn.disabled = true; }
    return;
  }
  if (act === 'logout') {
    if (!confirm($t('Sign out of {}? Employees that use it can\'t reach it until you sign in again.', btn.dataset.server))) return;
    btn.disabled = true;
    const r = await api('/api/integrations/logout', { server: btn.dataset.server });
    btn.disabled = false;
    return r.error ? toast(r.error) : toast(`Signed out: ${btn.dataset.server}`, null, null, $t('Press Sign in to use it again.'));
  }
  if (act === 'keyout') {
    const names = btn.dataset.names.split(',').filter(Boolean);
    if (!confirm($t('Sign out of {}? This deletes its saved key ({}) from this PC. Paste a key again to sign back in.', btn.dataset.server, names.join(', ')))) return;
    btn.disabled = true;
    for (const name of names) {
      const r = await api('/api/integrations/key', { name, remove: true });
      if (r.error) { btn.disabled = false; return toast(r.error); }
    }
    return toast(`Signed out: ${btn.dataset.server}`, null, null, $t('Its key is deleted from this PC.'));
  }
  if (act === 'remove') {
    if (!confirm($t('Remove {} from Claude Code? Employees that use it stop reaching it.', btn.dataset.server))) return;
    const r = await api('/api/integrations/remove', { server: btn.dataset.server });
    return r.error ? toast(r.error) : toast(`Removed: ${btn.dataset.server}`);
  }
  if (act === 'add') {
    const c = appsPanel.data.catalog.find(x => x.key === appsPanel.open);
    const body = c ? { key: c.key, scope: appsPanel.scope }
      : { name: document.getElementById('apName').value, target: document.getElementById('apTarget').value, extra: document.getElementById('apExtra').value, scope: appsPanel.scope };
    appsPanel.busy = true; appsPanel.err = ''; redraw();
    const r = await api('/api/integrations/add', body);
    appsPanel.busy = false;
    if (r.error) { appsPanel.err = r.error; return redraw(); }
    // a catalog app stays open on its page, which now shows its status; a custom one goes to Connected
    if (!c) { appsPanel.open = null; appsPanel.view = 'connected'; }
    redraw();
    const signIn = c && c.how !== 'stdio' && c.signin !== false;
    toast(`Added: ${c ? appMeta(c.key).title : r.name}`, null, null, signIn ? $t('Your browser opens so you can sign in.') : $t('Checking that it connects…'));
    // a remote app signs in right away, so it's ready for the next message
    if (signIn) api('/api/integrations/login', { server: r.name });
  }
});

// a new or renamed employee's sphere comes with the next live update; select it once it's there
function showWhenHired(id) {
  if (employees.has(id)) { selected = id; selectWhenHired = null; } else { selected = null; selectWhenHired = id; }
  renderPanel();
}
document.getElementById('detail').addEventListener('click', async e => {
  const run = e.target.closest('.run');
  const vote = e.target.closest('[data-vote]');
  if (run && vote) {
    // a second click on the same thumb takes the vote back
    const r = await api('/api/grade', { key: run.dataset.run, vote: vote.classList.contains('on') ? '' : vote.dataset.vote });
    if (r.error) toast(r.error);
    return;
  }
  if (!run || !run.querySelector('.res')) return;
  openRuns.has(run.dataset.run) ? openRuns.delete(run.dataset.run) : openRuns.add(run.dataset.run);
  run.classList.toggle('open');
});

// ---------- memory inspector ----------
// What the detail panel is doing with the selected memory: reading it, editing it, or asking to delete it.
let inspect = { id: null, mode: 'view', text: null, kind: '', file: '', err: '' };
const stripFrontmatter = t => t.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim();

async function loadMemory(id) {
  const r = await api(`/api/memory?id=${encodeURIComponent(id)}`);
  if (inspect.id !== id) return; // picked something else meanwhile
  if (r.error) inspect.err = r.error; else Object.assign(inspect, { text: r.text, kind: r.kind, file: r.file, err: '' });
  renderDetail();
}

function renderMemoryDetail(el, m) {
  if (inspect.id !== m.id) { inspect = { id: m.id, mode: 'view', text: null, kind: '', file: '', err: '' }; loadMemory(m.id); }
  // the panel re-renders on every live update; don't wipe out what is being typed
  if (inspect.mode === 'edit' && el.dataset.mode === 'edit' && el.dataset.for === m.id) return;
  el.dataset.for = m.id;
  el.dataset.mode = inspect.mode;
  el.classList.toggle('editing', inspect.mode === 'edit');
  const head = `<h3>${esc(m.name)}</h3><div class="k">${$t.h('{} memory · {}{}', esc(m.type), esc(m.projectLabel), m.created ? ' · ' + new Date(m.created).toLocaleDateString() : '')}</div>`;
  const err = `<span class="msg-err">${esc(inspect.err)}</span>`;
  if (inspect.mode === 'edit') {
    el.innerHTML = `${head}<textarea id="memEdit" spellcheck="false"></textarea>
      <div class="bar">${err}<button class="btn" data-act="cancel">${$t.h('Cancel')}</button><button class="btn primary" data-act="save">${$t.h('Save')}</button></div>`;
    const ta = el.querySelector('textarea');
    ta.value = inspect.text ?? m.description;
    ta.focus();
    return;
  }
  const body = inspect.text == null ? m.description : inspect.kind === 'claude' ? stripFrontmatter(inspect.text) : inspect.text;
  const bar = inspect.mode === 'confirm'
    ? `<span class="ask">${$t.h('Delete this memory? Claude stops seeing it. You can undo right after.')}</span><button class="btn" data-act="cancel">${$t.h('Cancel')}</button><button class="btn danger primary" data-act="delete">${$t.h('Delete')}</button>`
    : `${err}<button class="btn danger" data-act="ask">${$t.h('Delete')}</button><button class="btn" data-act="edit" ${inspect.text == null ? 'disabled' : ''}>${$t.h('Edit')}</button>`;
  el.innerHTML = `${head}<div class="full">${esc(body)}</div>
    ${inspect.file ? `<div class="file">${esc(inspect.file)}${inspect.kind === 'brain' ? ` · ${esc(m.name)}` : ''}</div>` : ''}
    <div class="bar">${bar}</div>`;
}

function setMode(mode) { inspect.mode = mode; inspect.err = ''; renderDetail(); }

document.getElementById('detail').addEventListener('click', async e => {
  const btn = e.target.closest('[data-act]');
  if (!btn || !memories.has(inspect.id)) return;
  const act = btn.dataset.act;
  if (act === 'edit') return setMode('edit');
  if (act === 'ask') return setMode('confirm');
  if (act === 'cancel') return setMode('view');
  btn.disabled = true;
  if (act === 'save') {
    const r = await api('/api/memory/save', { id: inspect.id, text: document.getElementById('memEdit').value });
    if (r.error) { inspect.err = r.error; btn.disabled = false; document.querySelector('#detail .msg-err').textContent = r.error; return; }
    // a shared-brain memory's id comes from its text, so an edit gives it a new id (and a new dot)
    selected = r.id;
    inspect = { id: r.id, mode: 'view', text: null, kind: '', file: '', err: '' };
    loadMemory(r.id);
    renderPanel();
  }
  if (act === 'delete') {
    const name = memories.get(inspect.id).data.name;
    const r = await api('/api/memory/delete', { id: inspect.id });
    if (r.error) { inspect.mode = 'view'; inspect.err = r.error; return renderDetail(); }
    selected = null;
    renderPanel();
    toast(`Deleted: ${name}`, $t('Undo'), async () => {
      const u = await api('/api/memory/restore', { trashId: r.trashId });
      if (u.error) return toast(u.error);
      selected = u.id; // the dot comes back with the next live update
    });
  }
});

addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !selected || e.target.closest?.('#log, .composer, .modal')) return;
  if (inspect.mode !== 'view' && memories.has(selected)) return setMode('view');
  selected = null;
  renderPanel();
});

// ---------- Compact brain ----------
// Every search or read of memory puts its notes into the chat, so an oversized entry costs tokens in every chat.
const kb = n => n >= 10240 ? Math.round(n / 1024) + ' KB' : (n / 1024).toFixed(1) + ' KB';
function drawCompact(m) {
  const top = document.getElementById('compactTop'), bar = document.getElementById('memSize'), ops = document.getElementById('opsMemory');
  if (!m) { top.hidden = true; bar.hidden = true; if (ops) ops.innerHTML = ''; return; }
  top.hidden = false; bar.hidden = false;
  top.disabled = !!m.busy; top.textContent = m.busy ? $t('Tidying…') : $t('Tidy');
  top.classList.toggle('suggest', !!m.suggest && !m.busy);
  const big = m.large[0];
  bar.innerHTML = `<span>${$t.h('Brain memory:')} <b>${kb(m.chars)}</b> ${$t.h('· {} entries · {} notes', m.entries, m.notes)}</span>`
    + `<button type="button" class="btn${m.suggest ? ' primary' : ''}" data-compact ${m.busy ? 'disabled' : ''}>${m.busy ? $t('Tidying…') : $t('Tidy memory')}</button>`
    + (m.canUndo && !m.busy ? ('<button type="button" class="btn" data-compact-undo>' + $t.h('Undo last compact') + '</button>') : '')
    + (m.suggest ? `<span class="warn">${esc(big.name)} is large (${big.notes} notes, ${kb(big.chars)})${m.large.length > 1 ? ` and ${m.large.length - 1} more entr${m.large.length === 2 ? 'y is' : 'ies are'} too` : ''}: every chat that searches memory pays for it.</span>` : '');
  // the dashboard's Master operations panel (always on screen): the same size and button
  if (ops) ops.innerHTML = `<span>${$t.h('{} · {} entries', kb(m.chars), m.entries)}</span><button type="button" class="btn${m.suggest ? ' primary' : ''}" data-compact ${m.busy ? 'disabled' : ''}>${m.busy ? $t('Tidying…') : $t('Tidy memory')}</button>` + (m.canUndo && !m.busy ? ('<button type="button" class="btn" data-compact-undo>' + $t.h('Undo') + '</button>') : '') + (m.suggest ? `<span class="warn">${$t.h('{} large entr{}: chats that search memory pay for {}.', m.large.length, m.large.length === 1 ? 'y' : 'ies', m.large.length === 1 ? 'it' : 'them')}</span>` : '');
}
async function compactBrain() {
  const m = state.memorySize;
  if (!m?.large.length) { toast($t('Nothing to compact: every memory entry is already short.')); return; }
  const names = m.large.map(e => e.name).join(', ');
  if (!confirm($t('Compact this brain\'s memory? The selected chat\'s AI rewrites {} large entr{} ({}) into a few short, dated notes: current preferences, decisions and facts, plus a short history. Other entries stay as they are. A backup is kept first, and Undo puts it back. It takes a minute or two.', m.large.length, m.large.length === 1 ? 'y' : 'ies', names))) return;
  const r = await api('/api/memory/compact', {});
  if (r.error) toast(r.error); else toast($t('Compacting the brain…'), null, null, $t('You can keep working; it tells you when it is done.'));
}
async function undoCompact() {
  if (!confirm($t('Put the brain\'s memory back the way it was before the last compact?'))) return;
  const r = await api('/api/memory/compact-undo', {});
  toast(r.error || $t('Memory restored from before the last compact.'));
}
document.addEventListener('click', e => {
  if (e.target.closest('#compactTop, [data-compact]')) compactBrain();
  else if (e.target.closest('[data-compact-undo]')) undoCompact();
});
events.addEventListener('memory-compacted', event => {
  const r = JSON.parse(event.data);
  if (r.brain && r.brain !== brainId) return;
  if (r.error) return toast(($t('Compacting stopped:') + ' ') + r.error);
  if (r.nothing) return toast($t('Nothing to compact: every memory entry is already short.'));
  const kept = r.entries.filter(e => e.kept);
  toast(`Brain compacted: ${kb(r.before.chars)} → ${kb(r.after.chars)}`, $t('Undo'), undoCompact,
    kept.length ? `Left as they were: ${kept.map(e => `${e.name} (${e.kept})`).join('; ')}` : '');
});

function toast(title, action, onAction, detail) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `${esc(title)}${action ? `<button class="btn">${esc(action)}</button>` : ''}${detail ? `<span>${esc(detail)}</span>` : ''}`;
  t.querySelector('button')?.addEventListener('click', () => { t.remove(); onAction(); });
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 8000);
}

// ---------- memory search ----------
const memSearch = document.getElementById('memSearch');
let query = [];
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function highlight(text) {
  if (!query.length) return esc(text);
  return String(text).split(new RegExp(`(${query.map(reEsc).join('|')})`, 'i'))
    .map((part, i) => i % 2 ? `<mark>${esc(part)}</mark>` : esc(part)).join('');
}

function renderMemList() {
  const list = document.getElementById('memList');
  const all = [...memories.values()].sort((a, b) => b.data.created - a.data.created);
  let shown = 0, html = '';
  for (const e of all) {
    const m = e.data;
    const hay = `${m.name} ${m.description} ${m.projectLabel} ${m.type}`.toLowerCase();
    e.match = query.every(q => hay.includes(q));
    if (!e.match) continue;
    shown++;
    html += `<div class="mem ${selected === m.id ? 'sel' : ''}" data-id="${esc(m.id)}">
      <i style="color:${hex(TYPE_COLORS[m.type] ?? TYPE_COLORS.project)};background:currentColor"></i>
      <b>${highlight(m.name)}</b><span>${highlight(m.description)}</span></div>`;
  }
  if (!all.length) html = ('<div class="empty">' + $t.h('No memories yet. Everything Claude saves in this brain shows up here.') + '</div>');
  else if (!shown) html = ('<div class="empty">' + $t.h('No memory matches that.') + '</div>');
  list.innerHTML = html;
}

memSearch.addEventListener('input', () => {
  query = memSearch.value.toLowerCase().split(/\s+/).filter(Boolean);
  renderMemList();
});
document.getElementById('memList').addEventListener('click', e => {
  const row = e.target.closest('.mem');
  if (!row) return;
  selected = row.dataset.id;
  renderPanel();
});

document.querySelector('aside header').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  // Apps is its own tab: the Apps panel fills the side panel (renderDetail sets that up)
  if (b.dataset.tab === 'apps') { document.querySelector('aside').classList.remove('bench-wide'); return openApps(); }
  showTab(b.dataset.tab);
  if (selected === APPS_PANEL) { selected = null; renderPanel(); }
});
function showTab(name) {
  document.querySelector('aside').classList.toggle('bench-wide', name === 'benchmark');
  if (name === 'benchmark') { const frame = document.getElementById('benchFrame'); if (!frame.getAttribute('src')) frame.src = '/benchmark/'; }
  for (const x of document.querySelectorAll('aside header button')) x.setAttribute('aria-selected', String(x.dataset.tab === name));
  for (const t of document.querySelectorAll('.tab')) t.classList.toggle('on', t.id === name);
}
document.getElementById('team').addEventListener('click', async e => {
  if (e.target.closest('[data-learning-toggle]')) { learningOpen = !learningOpen; localStorage.setItem('learningOpen', learningOpen ? '1' : '0'); return renderPanel(); }
  // rating a job in the Learning report; a second click on the same thumb takes the vote back
  const lrVote = e.target.closest('[data-lr-vote]');
  if (lrVote) {
    const r = await api('/api/grade', { key: lrVote.closest('[data-job]').dataset.job, vote: lrVote.classList.contains('on') ? '' : lrVote.dataset.lrVote });
    if (r.error) return toast(r.error);
    for (const b of lrVote.parentElement.querySelectorAll('.vote')) b.classList.toggle('on', b === lrVote && !lrVote.classList.contains('on'));
    return;
  }
  if (e.target.closest('.lr-job')) return;
  if (e.target.closest('[data-newdept]')) return openDept(NEW_DEPT);
  const dh = e.target.closest('[data-dept]');
  if (dh) return openDept(dh.dataset.dept);
  if (e.target.closest('[data-hirelink]')) {
    linkForm = { link: '', peek: null, err: '', busy: false };
    selected = HIRE_LINK;
    return renderPanel();
  }
  if (e.target.closest('[data-hire]')) {
    skillForm = { id: null, mode: 'hire', data: null, err: '' };
    selected = HIRE;
    return renderPanel();
  }
  const copy = e.target.closest('[data-copy]');
  if (copy) {
    copy.disabled = true;
    const r = await api('/api/skills/copy', { from: copy.dataset.from, skill: copy.dataset.copy });
    if (r.error) { copy.disabled = false; return toast(r.error); }
    return toast(`Hired: ${copy.dataset.copy}`, null, null, $t('Copied into .claude/skills/{}', r.folder));
  }
  const row = e.target.closest('.emp, .lr-row');
  if (!row) return;
  selected = row.dataset.id;
  deskView = 'chat';
  renderPanel();
});

// ---------- picking ----------
const ray = new THREE.Raycaster();
const mouse = new THREE.Vector2();
const tip = document.getElementById('tip');
let downAt = null, orbHover = false;
function pick(ev) {
  const bounds = canvas.getBoundingClientRect();
  mouse.set((ev.clientX - bounds.left) / bounds.width * 2 - 1, -(ev.clientY - bounds.top) / bounds.height * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const targets = [orbShell, ...(brainLabel ? [brainLabel] : []),
    ...[...satellites.values()].flatMap(satellite => [...satellite.dots.values()])];
  const hit = ray.intersectObjects(targets, false)[0];
  return hit?.object.userData;
}
canvas.addEventListener('pointermove', ev => {
  const u = pick(ev);
  orbHover = u?.kind === 'brain';
  if (!u) { tip.style.display = 'none'; canvas.style.cursor = ''; return; }
  canvas.style.cursor = 'pointer';
  let title, sub;
  if (u.kind === 'brain') { title = $t('Brain · {} memories', memories.size); sub = $t('Click to open its timeline: everything this brain has saved, newest first.'); }
  else if (u.kind === 'linked') { title = `${u.memory.name} · ${u.brain.name}`; sub = u.memory.description; }
  else { const m = memories.get(u.id).data; title = m.name; sub = m.description; }
  tip.innerHTML = `<b>${esc(title)}</b><span>${esc(sub)}</span>`;
  tip.style.display = 'block';
  tip.style.left = Math.min(ev.clientX + 14, innerWidth - 300) + 'px';
  tip.style.top = ev.clientY + 14 + 'px';
});
canvas.addEventListener('pointerdown', ev => { downAt = [ev.clientX, ev.clientY, ev.button]; });
canvas.addEventListener('pointerup', ev => {
  if (!downAt) return;
  if (Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 5) { userMoved = true; downAt = null; return; }
  const left = downAt[2] === 0;
  downAt = null;
  if (!left) return; // a right-click only moves the camera (right-drag), it doesn't open anything
  const u = pick(ev);
  if (u?.kind === 'brain') { tip.style.display = 'none'; return openBrainTimeline(); }
  if (u) selectDesktopContact(u);
});

function selectDesktopContact(contact) {
  if (contact.kind === 'brain') return openBrainTimeline();
  if (document.documentElement.classList.contains('chat-closed')) document.getElementById('chatReopen').click();
  if (document.documentElement.dataset.view !== 'simple') document.body.classList.add('ops-chat');
  document.getElementById('opsChatToggle').setAttribute('aria-expanded', 'true');
  document.getElementById('opsChatToggle').textContent = $t('Back to overview');
  if (contact.kind === 'agent') {
    document.dispatchEvent(new CustomEvent('claudeos:open-apps', { detail: { view: 'accounts' } }));
    return;
  }
  if (contact.kind === 'conversation') {
    document.querySelector('aside header [data-tab="chat"]').click();
    document.getElementById('input').focus();
    return;
  }
  if (contact.kind === 'manager') {
    selected = null;
    renderPanel();
    document.querySelector('aside header [data-tab="chat"]').click();
    document.getElementById('input').focus();
    return;
  }
  if (contact.kind === 'dept') return openDept(contact.id.slice(5));
  if (contact.kind === 'employee') deskView = contact.view || 'chat';
  selected = contact.id;
  renderPanel();
}

// ---------- animation ----------
const clock = new THREE.Clock();
const brainWorld = new THREE.Vector3();
function animate() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  const now = performance.now();

  // cloud breathes; it brightens as the brain learns more
  const fill = Math.min(1, memories.size / 80);
  for (const p of puffs) {
    const u = p.userData;
    p.position.set(u.base.x + Math.sin(t * u.speed + u.phase) * 0.25, u.base.y + Math.cos(t * u.speed * 0.8 + u.phase) * 0.18, u.base.z);
    p.material.opacity = u.op * (0.85 + fill * 0.6);
  }
  core.material.opacity = 0.03 + fill * 0.08 + Math.sin(t * 1.3) * 0.01;
  // the orb: dots drift round inside it; it swells a little under the pointer
  memoryGroup.rotation.y = t * 0.12;
  orbGroup.scale.setScalar(THREE.MathUtils.lerp(orbGroup.scale.x, orbHover ? 1.06 : 1, Math.min(1, dt * 8)));
  orbGroup.position.y = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : Math.sin(t * 0.9) * 0.12; // drifting gently
  orbGlow.material.opacity = 0.25 + fill * 0.15 + (orbHover ? 0.25 : 0) + Math.sin(t * 1.3) * 0.04;
  brainLight.intensity = 1.5 + fill * 2 + Math.min(3, work.busy.size) * 0.5;

  for (const e of memories.values()) {
    if (e.target) e.mesh.position.lerp(e.target, Math.min(1, dt * 4));
    const age = (now - e.born) / 1000;
    if (age < 0) continue;
    const k = Math.min(1, age / 0.8);
    const dim = query.length && !e.match;
    const s = easeOutBack(k) * (1 + Math.sin(t * 2 + e.twinkle) * 0.12) * (dim ? 0.45 : 1);
    e.mesh.scale.setScalar(Math.max(0.0001, s));
    e.halo.scale.setScalar(selected === e.data.id ? 1.2 : 0.45);
    e.halo.material.opacity = dim ? 0.04 : selected === e.data.id ? 0.4 : 0.12;
    const ringT = Math.min(1, age / (e.big ? 1.6 : 0.9));
    e.ring.scale.setScalar(0.3 + ringT * (e.big ? 9 : 3.5));
    e.ring.material.opacity = (1 - ringT) * (e.big ? 0.9 : 0.5);
  }

  cloud.updateMatrixWorld();
  brainWorld.copy(TL).setY(TL.y + ORB_Y * TL_SCALE);
  brainLight.position.copy(brainWorld);
  const people = [...employees.values()].sort(sourceOrder).map(employee => ({
    id: employee.data.id, name: employeeName(employee.data), busy: work.busy.has(employee.data.id),
    agent: busyAgent(employee.data.id),
    note: work.busy.get(employee.data.id)?.prompt || employee.data.name,
    cached: sphereStatus.states.get(employee.data.id)?.cached, evolved: sphereStatus.states.get(employee.data.id)?.evolved,
  }));
  const agents = [...agentInfo];
  for (const person of people) if (person.agent && !agents.some(agent => agent.id === person.agent)) {
    agents.push({ id: person.agent, name: agentLabel(person.agent), status: 'ready' });
  }
  desktopScene.update({ name: state.brain?.name, people, agents, selected, managerBusy: managerState.chatting || managerState.busy }, t);

  for (const sat of satellites.values()) {
    const busy = sat.data.busy;
    sat.group.position.copy(sat.home).add(TL).setY(TL.y + sat.home.y + Math.sin(t * 0.6 + sat.phase) * 0.25);
    sat.group.rotation.y += dt * 0.08;
    sat.glow.material.opacity = busy ? 0.22 + Math.sin(t * 5) * 0.08 : 0.12;
    sat.label.material.opacity = dayLabel(busy ? 0.95 : 0.55);
    for (const d of sat.dots.values()) d.material.opacity = selected === d.userData.id ? 1 : busy ? 0.85 : 0.5;
    const pos = sat.beam.geometry.attributes.position;
    pos.setXYZ(0, TL.x, TL.y, TL.z);
    pos.setXYZ(1, sat.group.position.x, sat.group.position.y, sat.group.position.z);
    pos.needsUpdate = true;
    sat.beam.material.opacity = busy ? 0.4 + Math.sin(t * 6) * 0.15 : 0.08;
  }

  controls.update();
  composer.render();
  desktopScene.render();
}

// Draw only as often as it shows: every frame while you move the view, 30 fps while the team works,
// a calm 20 fps when the office is just breathing, and nothing while the window is hidden. Drawing every
// frame all the time kept the window and the GPU at ~40% of a core each, even with nothing happening.
let lastInput = 0, lastFrame = 0, frameReq = 0;
for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown']) addEventListener(type, () => { lastInput = performance.now(); }, { passive: true });
function frameGap(now) {
  if (now - lastInput < 2000) return 0;
  return work.busy.size || managerState.chatting ? 1000 / 30 - 2 : 1000 / 20 - 2;
}
// a chat window of its own (⧉ New window) shows only the chat: the office isn't drawn there
const soloChat = document.documentElement.classList.contains('solo-chat');
function frame(now) {
  frameReq = 0;
  if (document.hidden || soloChat) return;
  frameReq = requestAnimationFrame(frame);
  if (now - lastFrame < frameGap(now)) return;
  lastFrame = now;
  animate();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden || frameReq) return;
  clock.getDelta(); // no jump after a long pause
  frameReq = requestAnimationFrame(frame);
});
frameReq = requestAnimationFrame(frame);

// ---------- live connection ----------
const conn = document.getElementById('conn');
function connect() {
  events.addEventListener('open', () => { conn.textContent = 'live'; });
  // the server says which version it is (with its start id); shown beside the status
  events.addEventListener('hello', e => { const v = JSON.parse(e.data).version; conn.dataset.version = v ? `v${v}` : ''; });
  events.addEventListener('message', ev => { lastRaw = JSON.parse(ev.data); apply(lastRaw); });
  events.addEventListener('error', () => { conn.textContent = $t('reconnecting…'); });
}
events.addEventListener('chat', event => {
  const ev = JSON.parse(event.data);
  if (ev.kind !== 'sphere-cache') return;
  const employee = employees.get(ev.skillId) || [...employees.values()].find(e => e.data.name === ev.skillId);
  if (employee) sphereStatus.cache(employee.data.id, ev.cached);
});
events.addEventListener('skill-correction', event => {
  const ev = JSON.parse(event.data);
  if (ev.brain && ev.brain !== brainId) return;
  const employee = employees.get(ev.id);
  if (employee) sphereStatus.evolve(employee.data.id, null, performance.now());
});
events.addEventListener('brain', () => sphereStatus.reset());
let lastRaw = null;
connect();
setInterval(() => lastRaw && apply(lastRaw), 30000); // keep "x min ago" and busy timeouts fresh
