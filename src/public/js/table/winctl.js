// table/winctl.js: the table's panels (0.4.0, Open Map): where they sit, opening, pinning, dragging with snapping, resizing from any edge
// or corner, the Default / Combat / Minimal presets, Lock all panels, and popping three of them out into their own browser window and back.
import { dimsOf } from './map.js';
import { zoomLimits, defaultSnap } from './viewport.js';
import { sheetMode } from './windows.js';
import { PANEL_NAMES, ROLE_PANELS, MINS, preset, rectOf, anchorOf, snapRect } from './layout.js';
import { ui, activeScene, ORDER, saveWins, root, store, gameId, popRefs, say, role } from './context.js';
import { render } from './context.js';

const PANELS = PANEL_NAMES;
export function layout() {
  const mw = document.getElementById('mapwrap');
  if (mw) { const a = { w: mw.clientWidth, h: mw.clientHeight }; if (a.w && (a.w !== ui.area.w || a.h !== ui.area.h)) ui.area = a; }
  const sc = activeScene();
  if (sc && ui.area.w) {
    const k = zoomLimits(sc, document.getElementById('mapscroll')).fit;
    if (Math.abs(k - ui.fitK) > 0.004) ui.fitK = k;
    // The first time this person sees a scene at a given size it is fitted to the window; after that their own zoom is kept.
    const d = dimsOf(sc), key = `${sc.id}:${d.cols}x${d.rows}:${d.cell}`;
    if (ui.fitKey !== key) { ui.fitKey = key; if (!ui.seen.has(key)) { ui.seen.add(key); ui.zoom = sheetMode() ? 0.6 : 'fit'; } }
    if (!ui.snapSaved && ui.snapFor !== sc.overlay) { ui.snapFor = sc.overlay; ui.snap = defaultSnap(sc); }
  }
  const area = ui.area.w ? ui.area : { w: 900, h: 600 };
  ui.rects = sheetMode() ? {} : Object.fromEntries((ROLE_PANELS[role()] || []).map((k) => [k, rectOf(k, ui.wins[k], area)]));
}
const top = () => Math.max(0, ...ORDER.map((x) => ui.wins[x].z || 0)) + 1;
// ---------------------------------------------------------------- opening and closing
export function openWin(k) {
  const W = ui.wins[k]; if (!W) return;
  if (sheetMode()) ORDER.forEach((x) => { if (x !== k && !['tools', 'quick'].includes(x)) ui.wins[x].open = false; });
  if (!W.open) {   // a panel opened on top of another open one steps down and right so both can be seen
    const area = ui.area.w ? ui.area : { w: 1200, h: 760 }, others = (ROLE_PANELS[role()] || []).filter((x) => x !== k && ui.wins[x].open && !ui.wins[x].popped).map((x) => rectOf(x, ui.wins[x], area));
    for (let i = 0; i < 12; i++) { const r = rectOf(k, W, area); if (!others.some((o) => Math.abs(o.x - r.x) < 16 && Math.abs(o.y - r.y) < 16)) break; Object.assign(W, anchorOf({ ...r, x: r.x + 28, y: r.y + 28 }, area)); }
  }
  W.open = true; W.min = false; W.z = top(); ui.preset = 'custom'; saveWins(); render(true);
  setTimeout(() => { const b = root.querySelector(`[data-win="${k}"] .wb`); if (b) b.setAttribute('tabindex', '-1'); const h = root.querySelector(`[data-win="${k}"] [data-act="wclose"]`); if (h) h.focus(); }, 30);
}
export function toggleWin(k) {
  const W = ui.wins[k]; if (!W) return;
  if (W.open && !W.popped && !ui.hideWins) { W.open = false; ui.preset = 'custom'; saveWins(); render(true); } else { ui.hideWins = false; openWin(k); }
}
/** Default, Combat or Minimal: the whole arrangement for this person's role, fitted to their screen. */
export function applyPreset(name) {
  const p = preset(role(), name, ui.area.w ? ui.area : { w: 1200, h: 760 });
  for (const k of ROLE_PANELS[role()]) ui.wins[k] = { ...ui.wins[k], ...p[k], pin: false, popped: ui.wins[k].popped, z: ui.wins[k].z };
  ui.preset = name; ui.hideWins = false; saveWins(); render(true);
}
export function popout(k) {
  const size = { sheet: [420, 640], gm: [440, 640], order: [340, 460] }[k];
  if (!size) return;
  const name = `lvtt_${gameId}_${k}`;
  let w = null;
  try { w = window.open(`table-window.html?game=${encodeURIComponent(gameId)}&panel=${k}`, name, `popup=yes,width=${size[0]},height=${size[1]}`); } catch { w = null; }
  if (!w || w.closed) { ui.blocked = k; ui.wins[k].open = true; render(true); return; }
  popRefs[k] = w; ui.wins[k].popped = true; ui.wins[k].open = true; ui.blocked = ''; render(true);
  say(`${PANELS[k]} opened in a new window.`);
}
export function popIn(k, quiet) {
  if (!ui.wins[k] || !ui.wins[k].popped) return;
  ui.wins[k].popped = false; delete popRefs[k]; render(true);
  if (!quiet) say(`${PANELS[k]} is back in the table.`);
}
setInterval(() => { if (!ui) return; for (const k of Object.keys(popRefs)) if (popRefs[k].closed) popIn(k); }, 1000);
const frozen = (k) => ui.lock || (ui.wins[k] && ui.wins[k].pin);
// ---------------------------------------------------------------- dragging (by the title bar), with snapping
export function winDrag(el, e) {
  if (e.target.closest('button') || sheetMode() || e.button > 0) return;
  const k = el.dataset.w, wn = el.closest('.win'), W = ui.wins[k];
  W.z = top(); wn.style.zIndex = 30 + W.z;
  if (frozen(k)) return;
  const mw = document.getElementById('mapwrap'), host = mw.getBoundingClientRect(), r = wn.getBoundingClientRect(), area = { w: host.width, h: host.height };
  const off = { x: e.clientX - r.left, y: e.clientY - r.top }, size = { w: r.width, h: r.height };
  const others = Object.entries(ui.rects || {}).filter(([q]) => q !== k && ui.wins[q].open && !ui.wins[q].popped).map(([, b]) => b);
  el.setPointerCapture(e.pointerId); let moved = false, last = null;
  const mv = (ev) => {
    moved = true;
    const raw = { x: Math.max(0, Math.min(area.w - size.w, ev.clientX - off.x - host.left)), y: Math.max(0, Math.min(area.h - size.h, ev.clientY - off.y - host.top)), ...size };   // whole panel stays on screen, so its edges can always be reached
    const s = ev.altKey ? { x: raw.x, y: raw.y, hit: false } : snapRect(raw, others, area);   // Alt: place freely, no snapping
    last = { ...raw, x: s.x, y: s.y }; wn.style.left = s.x + 'px'; wn.style.top = s.y + 'px'; wn.classList.toggle('snapped', s.hit);
  };
  const up = () => {
    el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); wn.classList.remove('snapped');
    if (moved && last) { Object.assign(W, anchorOf(last, area)); ui.preset = 'custom'; saveWins(); render(true); }
  };
  el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
}
// ---------------------------------------------------------------- resizing
// Any edge or corner resizes a panel (data-e: n, s, e, w, ne, nw, se, sw). A top or left edge moves that edge, so the opposite one stays put.
const minOf = (k) => MINS[k] || [200, 100];
const clampRect = (k, r, host) => {
  const [mw, mh] = minOf(k), w = Math.max(mw, Math.min(r.w, host.width)), h = Math.max(mh, Math.min(r.h, host.height));
  return { x: Math.max(0, Math.min(r.x, host.width - w)), y: Math.max(0, Math.min(r.y, host.height - h)), w, h };
};
function applyRect(wn, r) { wn.style.left = r.x + 'px'; wn.style.top = r.y + 'px'; wn.style.width = r.w + 'px'; wn.style.height = r.h + 'px'; }
function keep(k, r, host) { Object.assign(ui.wins[k], anchorOf(r, { w: host.width, h: host.height })); ui.preset = 'custom'; saveWins(); render(true); }
export function winSize(el, e) {
  if (sheetMode() || e.button > 0) return;
  const k = el.dataset.w; if (frozen(k)) return;
  e.preventDefault();
  const edge = el.dataset.e, wn = el.closest('.win'), mw = document.getElementById('mapwrap'); if (!mw) return;
  const host = mw.getBoundingClientRect(), b = wn.getBoundingClientRect(), [minW, minH] = minOf(k);
  const start = { x: b.left - host.left, y: b.top - host.top, w: b.width, h: b.height }, sx = e.clientX, sy = e.clientY;
  const W = ui.wins[k]; W.z = top(); wn.style.zIndex = 30 + W.z; wn.classList.add('sizing');
  try { el.setPointerCapture(e.pointerId); } catch { /* the pointer may already be gone */ }
  let r = start, moved = false;
  const mv = (ev) => {
    moved = true;
    const dx = ev.clientX - sx, dy = ev.clientY - sy, n = { ...start };
    if (edge.includes('e')) n.w = start.w + dx;
    if (edge.includes('s')) n.h = start.h + dy;
    if (edge.includes('w')) { n.w = Math.max(minW, start.w - dx); n.x = start.x + start.w - n.w; }
    if (edge.includes('n')) { n.h = Math.max(minH, start.h - dy); n.y = start.y + start.h - n.h; }
    // a left or top edge cannot push the panel past the map's edge: shrink instead
    if (n.x < 0) { n.w += n.x; n.x = 0; } if (n.y < 0) { n.h += n.y; n.y = 0; }
    if (n.x + n.w > host.width) n.w = host.width - n.x; if (n.y + n.h > host.height) n.h = host.height - n.y;
    r = { x: Math.round(n.x), y: Math.round(n.y), w: Math.round(Math.max(minW, n.w)), h: Math.round(Math.max(minH, n.h)) };
    applyRect(wn, r);
  };
  const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); wn.classList.remove('sizing'); if (moved) keep(k, r, host); };
  el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
}
/** Keyboard resizing on the corner handle: arrows grow or shrink by 16 px, with Shift by 64 px. */
export function winSizeKey(el, e) {
  const step = e.shiftKey ? 64 : 16, d = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowDown: [0, step], ArrowUp: [0, -step] }[e.key];
  if (!d || sheetMode()) return false;
  const k = el.dataset.w; if (frozen(k)) return false;
  e.preventDefault();
  const wn = el.closest('.win'), mw = document.getElementById('mapwrap'); if (!mw) return false;
  const host = mw.getBoundingClientRect(), b = wn.getBoundingClientRect();
  const r = clampRect(k, { x: b.left - host.left, y: b.top - host.top, w: b.width + d[0], h: b.height + d[1] }, host);
  keep(k, { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }, host);
  say(`${PANELS[k]}: ${Math.round(r.w)} by ${Math.round(r.h)}.`);
  setTimeout(() => { const h = root.querySelector(`[data-win="${k}"] .rz-se`); if (h) h.focus(); }, 0);
  return true;
}
/** Double-click the corner: back to the panel's size in the Default preset (its place is kept). */
export function winSizeReset(k) {
  const d = preset(role(), 'default', ui.area.w ? ui.area : { w: 1200, h: 760 })[k]; if (!d) return;
  const W = ui.wins[k]; W.w = d.w; W.h = d.h; ui.preset = 'custom'; saveWins(); render(true);
  say(`${PANELS[k]} is back to its normal size.`);
}
export const togglePin = (k) => { const W = ui.wins[k]; W.pin = !W.pin; saveWins(); render(true); say(W.pin ? `${PANELS[k]} is pinned in place.` : `${PANELS[k]} can move again.`); };
void store;
