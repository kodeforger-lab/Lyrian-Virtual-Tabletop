// table/viewport.js: this person's own view of the map. Zoom (buttons, wheel, pinch, keys), the zoom bar, and the per-layer snap
// choices. None of it is shared or sent to the server: camera and snapping are local, like selection.
import { html } from '../ui.js';
import { icon } from '../symbols.js';
import { dimsOf } from './map.js';

export const MAX_ZOOM = 3;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/** The zoom that fits the whole map in the map area, and the range allowed for this map in this window. */
export function zoomLimits(sc, scroller) {
  const d = dimsOf(sc), cw = scroller ? scroller.clientWidth : 0, ch = scroller ? scroller.clientHeight : 0;
  const fit = cw && ch ? clamp(Math.min((cw - 24) / d.W, (ch - 24) / d.H), 0.01, MAX_ZOOM) : 0.5;
  return { fit, min: Math.min(0.15, fit * 0.8), max: MAX_ZOOM };   // a 160 by 160 map can always zoom out far enough to be seen whole
}

// ---- snapping: one choice per layer, kept per person in this browser ----
const SNAP_KEY = 'lyrian:snap';
export const SNAP_LAYERS = [['tokens', 'Tokens'], ['marks', 'Drawings'], ['measure', 'Measure'], ['zones', 'Zones']];
export const snapLayersFor = (role) => (role === 'gm' ? SNAP_LAYERS : role === 'player' ? SNAP_LAYERS.slice(0, 3) : []);
export const defaultSnap = (sc) => (sc && sc.overlay === 'none' ? { tokens: false, marks: false, measure: false, zones: false } : { tokens: true, marks: false, measure: true, zones: true });
export function savedSnap() {
  try { const o = JSON.parse(localStorage.getItem(SNAP_KEY) || 'null'); if (!o || typeof o !== 'object') return null; return Object.fromEntries(SNAP_LAYERS.map(([k]) => [k, o[k] === true])); } catch { return null; }
}
export function saveSnap(snap) { try { localStorage.setItem(SNAP_KEY, JSON.stringify(snap)); } catch { /* storage is off: the choice lasts until the page reloads */ } }

/** The floating bar over the map: snap choices, zoom out, the zoom readout (press for 100%), zoom in, fit. */
export function hudHtml(ui, role, k) {
  const pct = Math.round(k * 100), layers = snapLayersFor(role);
  const zb = (t, label) => html`<button type="button" class="ib sm" data-act="zoom" data-t="${t}" data-tip="${label}" aria-label="${label}" data-testid="rail-${t}">${icon(t)}</button>`;
  return html`<div class="maphud" data-testid="maphud">
    ${layers.length ? html`<div class="snapgrp" role="group" aria-label="Snap to grid">
      <button type="button" class="snapbtn" data-act="snapmenu" aria-expanded="${ui.snapOpen ? 'true' : 'false'}" data-testid="snap-menu" data-tip="Hold Alt while dragging to temporarily invert snap">Snap</button>
      ${ui.snapOpen ? html`${layers.map(([key, label]) => html`<button type="button" class="snapbtn ${ui.snap[key] ? 'on' : ''}" data-act="snap" data-t="${key}" aria-pressed="${ui.snap[key] ? 'true' : 'false'}" data-testid="snap-${key}">${label}</button>`)}<span class="snaphint" id="snaphint">Hold Alt while dragging to temporarily invert snap</span>` : ''}
    </div>` : ''}
    <div class="zoomgrp" role="group" aria-label="Zoom">
      ${zb('zout', 'Zoom out')}
      <button type="button" class="zpct" data-act="zoom" data-t="z100" data-testid="zoom-pct" data-tip="Reset to 100%" aria-label="Zoom ${pct} percent. Press for 100 percent.">${pct}%</button>
      ${zb('zin', 'Zoom in')}${zb('zfit', 'Fit map')}
    </div>
  </div>`;
}

/** Wires zoom on the map area. o: { root, ui, scene(), render(), cancelDrag() }. Returns { setZoom, fit, current, teardown }. */
export function bindViewport(o) {
  const { root, ui } = o;
  const scroller = () => root.querySelector('#mapscroll');
  const current = () => (ui.zoom === 'fit' ? ui.fitK : ui.zoom);
  // Changes the zoom without redrawing the map, keeping the scene point under (ax, ay) exactly where it is on screen.
  function setZoom(next, ax, ay) {
    const sc = o.scene(), sw = scroller(); if (!sc || !sw) return;
    const fitEl = sw.querySelector('.mapfit'), scaleEl = sw.querySelector('.mapscale'); if (!fitEl || !scaleEl) return;
    const lim = zoomLimits(sc, sw), k0 = current(), k1 = +clamp(next, lim.min, lim.max).toFixed(4), d = dimsOf(sc);
    const box = sw.getBoundingClientRect();
    if (ax == null) { ax = box.left + sw.clientWidth / 2; ay = box.top + sw.clientHeight / 2; }
    const r0 = scaleEl.getBoundingClientRect(), sx = (ax - r0.left) / k0, sy = (ay - r0.top) / k0;
    ui.zoom = k1;
    fitEl.style.width = Math.round(d.W * k1) + 'px'; fitEl.style.height = Math.round(d.H * k1) + 'px';
    scaleEl.style.transform = `scale(${k1})`;
    const r1 = scaleEl.getBoundingClientRect();
    sw.scrollLeft += r1.left + sx * k1 - ax; sw.scrollTop += r1.top + sy * k1 - ay;
    const pct = root.querySelector('[data-testid="zoom-pct"]');
    if (pct) { const n = Math.round(k1 * 100); pct.textContent = n + '%'; pct.setAttribute('aria-label', `Zoom ${n} percent. Press for 100 percent.`); }
  }
  const fit = () => { ui.zoom = 'fit'; o.render(); };
  const off = []; const on = (t, type, fn, opts) => { t.addEventListener(type, fn, opts); off.push(() => t.removeEventListener(type, fn, opts)); };
  // Wheel zooms toward the pointer (so does a trackpad pinch, which arrives as Ctrl+wheel). Shift+wheel is left alone so it still scrolls sideways.
  on(root, 'wheel', (e) => {
    const sw = e.target.closest && e.target.closest('#mapscroll'); if (!sw || e.shiftKey || !o.scene()) return;
    e.preventDefault();
    setZoom(current() * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), e.clientX, e.clientY);
  }, { passive: false });
  // Two fingers: pinch to zoom, and move both to pan. One finger keeps doing whatever the chosen tool does.
  const touches = new Map(); let pinch = null;
  const two = () => { const [a, b] = [...touches.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  on(root, 'pointerdown', (e) => {
    if (e.pointerType !== 'touch' || !(e.target.closest && e.target.closest('#mapscroll'))) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) { o.cancelDrag(); ui.pinch = true; const t = two(); pinch = { d: t.d, k: current(), x: t.x, y: t.y }; e.stopPropagation(); }
  }, true);
  on(root, 'pointermove', (e) => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!pinch || touches.size < 2) return;
    e.stopPropagation(); e.preventDefault();
    const t = two(), sw = scroller();
    if (sw) { sw.scrollLeft -= t.x - pinch.x; sw.scrollTop -= t.y - pinch.y; }
    pinch.x = t.x; pinch.y = t.y;
    setZoom(pinch.k * (t.d / pinch.d), t.x, t.y);
  }, { capture: true, passive: false });
  const lift = (e) => { if (!touches.delete(e.pointerId)) return; if (pinch && touches.size < 2) { pinch = null; e.stopPropagation(); if (!touches.size) ui.pinch = false; o.render(); } else if (!touches.size) ui.pinch = false; };
  on(root, 'pointerup', lift, true); on(root, 'pointercancel', lift, true);
  // Keys: + and - zoom, 0 is 100%, F or Shift+0 fits. Never while typing, and never with Ctrl or the Command key (the browser's own zoom).
  on(window, 'keydown', (e) => {
    const a = document.activeElement;
    if (e.ctrlKey || e.metaKey || e.altKey || (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) || document.querySelector('dialog[open]') || !o.scene()) return;
    if (e.key === '+' || e.key === '=') setZoom(current() * 1.25);
    else if (e.key === '-' || e.key === '_') setZoom(current() * 0.8);
    else if (e.code === 'Digit0' && e.shiftKey) fit();
    else if (e.key === '0') setZoom(1);
    else if (e.key === 'f' || e.key === 'F') fit();
    else return;
    e.preventDefault();
  });
  return { setZoom, fit, current, teardown: () => { for (const f of off.splice(0)) f(); } };
}
