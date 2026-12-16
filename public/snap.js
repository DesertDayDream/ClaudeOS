// ---------- Snap layouts ----------
// Hovering a window's full-screen button (□) opens the layouts, as in Windows 11: halves, two thirds and a
// third, a half and two quarters, four quarters. Clicking a zone snaps the window to that part of the
// TerminalOS window. Zones are fractions of the window, so a snapped window follows its size.
const LAYOUTS = [
  [[0, 0, 1 / 2, 1], [1 / 2, 0, 1 / 2, 1]],
  [[0, 0, 2 / 3, 1], [2 / 3, 0, 1 / 3, 1]],
  [[0, 0, 1 / 2, 1], [1 / 2, 0, 1 / 2, 1 / 2], [1 / 2, 1 / 2, 1 / 2, 1 / 2]],
  [[0, 0, 1 / 2, 1 / 2], [1 / 2, 0, 1 / 2, 1 / 2], [0, 1 / 2, 1 / 2, 1 / 2], [1 / 2, 1 / 2, 1 / 2, 1 / 2]],
];
const GAP = 6;
// the snapped window's box in pixels, with a small gap between windows and around the edge
export function snapRect(z) {
  const [fx, fy, fw, fh] = z;
  const x = Math.round(fx * innerWidth + GAP), y = Math.round(fy * innerHeight + GAP);
  return { x, y, w: Math.round((fx + fw) * innerWidth - GAP) - x, h: Math.round((fy + fh) * innerHeight - GAP) - y };
}
export const isZone = z => Array.isArray(z) && z.length === 4 && z.every(n => Number.isFinite(n) && n >= 0 && n <= 1);

let menu = null, owner = null, pick = null, openT = 0, closeT = 0;
function build() {
  menu = document.createElement('div');
  menu.className = 'snap-menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = LAYOUTS.map((zones, i) => `<div class="snap-layout">${zones.map((z, j) =>
    `<button type="button" role="menuitem" data-l="${i}" data-z="${j}" aria-label="${$t.a('Snap here')}" style="left:${z[0] * 100}%;top:${z[1] * 100}%;width:${z[2] * 100}%;height:${z[3] * 100}%"></button>`).join('')}</div>`).join('');
  document.body.appendChild(menu);
  menu.addEventListener('pointerenter', () => clearTimeout(closeT));
  menu.addEventListener('pointerleave', () => later(close, 300));
  menu.addEventListener('pointerdown', e => e.stopPropagation());
  menu.addEventListener('click', e => {
    const b = e.target.closest('button[data-l]');
    if (!b) return;
    const f = pick;
    close();
    f?.(LAYOUTS[b.dataset.l][b.dataset.z]);
  });
  addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  addEventListener('blur', close);
}
const later = (f, ms) => { clearTimeout(closeT); closeT = setTimeout(f, ms); };
function show(btn, onPick) {
  if (!menu) build();
  owner = btn; pick = onPick;
  menu.classList.add('open');
  const r = btn.getBoundingClientRect(), m = menu.getBoundingClientRect();
  const x = Math.max(8, Math.min(r.right - m.width + 40, innerWidth - m.width - 8));
  const below = r.bottom + 6 + m.height <= innerHeight - 8;
  menu.style.left = `${Math.round(x)}px`;
  menu.style.top = `${Math.round(below ? r.bottom + 6 : Math.max(8, r.top - m.height - 6))}px`;
}
export function close() { clearTimeout(openT); clearTimeout(closeT); menu?.classList.remove('open'); owner = null; pick = null; }
// attach the layouts to a full-screen button; onPick(zone) snaps its window; enabled() says whether they apply now
export function snapMenu(btn, onPick, enabled = () => true) {
  btn.addEventListener('pointerenter', e => {
    if (e.pointerType === 'touch' || !enabled()) return;
    clearTimeout(closeT); clearTimeout(openT);
    openT = setTimeout(() => show(btn, onPick), owner && owner !== btn ? 0 : 350);
  });
  btn.addEventListener('pointerleave', () => { clearTimeout(openT); if (owner === btn) later(close, 300); });
  btn.addEventListener('click', close);
}
