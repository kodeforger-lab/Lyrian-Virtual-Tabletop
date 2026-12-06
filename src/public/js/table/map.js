// table/map.js: the map for one scene. Positions are scene pixels (cell x the scene's columns, cell x its rows; 32 by 20 unless the GM
// sized it). Tokens, fog, marks and zones are drawn from the server's data; moves, marks and fog changes are sent to the server and
// come back through the stream. Tokens stay real buttons and the drawing layers stay inline SVG (docs/ux/a11y-checklist.md).
import { isDark, normLight, weakLight, unaidedFt } from '../rules/lighting.js';
import { html, raw, esc } from '../ui.js';
import { GRADIENTS, imgStyle } from '../ui.js';

export const DEFAULT_COLS = 32, DEFAULT_ROWS = 20, MIN_DIM = 6, MAX_DIM = 160;
/** A scene's size in cells and pixels. */
export const dimsOf = (sc) => { const cell = (sc && sc.cell) || 40, cols = (sc && sc.cols) || DEFAULT_COLS, rows = (sc && sc.rows) || DEFAULT_ROWS; return { cell, cols, rows, W: cell * cols, H: cell * rows }; };
const THEME = { forest: 'forest', marsh: 'marsh', cavern: 'cavern', coast: 'coast', ice: 'ice', ruins: 'ruins', desert: 'desert', night: 'night' };
const ini = (n) => String(n || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const colorOk = (c) => (/^#[0-9a-fA-F]{3,8}$/.test(c || '') ? c : '#7fa6c4');

/** Fog string (one 0/1 per cell, row by row) -> merged SVG rects per row. */
// v0.5.3 dynamic lighting (rules/lighting.js). The dark is one sheet over the map with a round hole for every light burning in the
// scene, and for the viewer's own sight: darkvision, nightvision when there is weak light, and the GM's distance for unaided eyes.
// It sits under the tokens, so the party's own tokens stay readable; what a player may not see in the dark is never sent to them.
function darkLayer(sc, o, W, H) {
  if (!isDark(sc.light)) return '';
  const gm = o.role === 'gm', px = (ft) => (ft / (sc.ft || 5)) * (sc.cell || 40), L = normLight(sc.light);
  const lights = [...sc.tokens.filter((t) => t.light && t.light.ft > 0 && !t.hidden).map((t) => ({ x: t.x, y: t.y, ft: t.light.ft })), ...(sc.props || []).filter((p) => p.light > 0 && !p.hidden).map((p) => ({ x: p.x, y: p.y, ft: p.light }))];
  const me = gm || !o.myChar ? null : sc.tokens.find((t) => t.characterId === o.myChar);
  const own = me ? Math.max(unaidedFt(L), (me.vis && me.vis.dark) || 0, me.vis && me.vis.night && weakLight(sc.light, lights) ? me.vis.night : 0) : 0;
  const hole = (c, r, cls) => `<circle class="${cls}" cx="${c.x}" cy="${c.y}" r="${Math.round(px(r))}" fill="black"/>`;
  const id = 'dk-' + String(sc.id).replace(/[^\w-]/g, '');
  return `<svg class="mdark ${gm ? 'gm' : ''}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true" data-testid="map-dark" data-lights="${lights.length}" data-own="${own}">
    <defs><filter id="${id}-b" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="${Math.round((sc.cell || 40) * 0.35)}"/></filter>
    <mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="white"/><g filter="url(#${id}-b)">${lights.map((l) => hole(l, l.ft, 'lit')).join('')}${me && own > 0 ? hole(me, own, 'own') : ''}</g></mask></defs>
    <rect width="${W}" height="${H}" fill="#04050b" fill-opacity="${gm ? 0.5 : 0.96}" mask="url(#${id})"/></svg>`;
}
function fogRects(fog, cell, cols, rows, opacity) {
  if (!fog) return '';
  let out = '';
  for (let y = 0; y < rows; y++) {
    let x = 0;
    while (x < cols) {
      if (fog[y * cols + x] !== '1') { x++; continue; }
      let x2 = x; while (x2 < cols && fog[y * cols + x2] === '1') x2++;
      out += `<rect x="${x * cell}" y="${y * cell}" width="${(x2 - x) * cell}" height="${cell}"/>`;
      x = x2;
    }
  }
  return `<g fill="#05060c" fill-opacity="${opacity}">${out}</g>`;
}
// The server stores marks as [x,y] pairs; numbers are re-checked here so a bad record can never put text into the markup.
const xy = (p) => (Array.isArray(p) ? [+p[0] || 0, +p[1] || 0] : [+(p && p.x) || 0, +(p && p.y) || 0]);
const colorMark = (c) => (/^#[0-9a-fA-F]{3,8}$/.test(c || '') ? c : '#e8c765');
const markSvg = (m, erase) => {
  const w = Math.max(1, Math.min(30, +m.w || 3)), col = colorMark(m.color);
  let shape = '', hit = '';
  if (m.kind === 'line' && m.a && m.b) { const [x1, y1] = xy(m.a), [x2, y2] = xy(m.b); const g = `x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"`; shape = `<line ${g} stroke="${col}" stroke-width="${w}" stroke-linecap="round"/>`; hit = `<line ${g}`; }
  else if (m.pts && m.pts.length > 1) { const g = `points="${m.pts.map((p) => xy(p).join(',')).join(' ')}" fill="none"`; shape = `<polyline ${g} stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`; hit = `<polyline ${g}`; }
  else return '';
  // With the Eraser, each drawing is one focusable button with a wide invisible stroke, so a thin line is easy to hit and to reach by keyboard.
  if (!erase) return `<g data-mid="${esc(m.id)}">${shape}</g>`;
  return `<g data-mid="${esc(m.id)}" class="erasable" tabindex="0" role="button" aria-label="Erase this drawing">${shape}${hit} stroke="transparent" stroke-width="${Math.max(18, w + 12)}" stroke-linecap="round" pointer-events="stroke"/></g>`;
};

/** The background layer: a picture (a GIF animates by itself), a looping muted MP4, or the scene theme's gradient.
 * Keyed by its address, so a redraw keeps the same <video> playing and a new background swaps the element. */
function bgLayer(sc) {
  if (sc.bgUrl && sc.bgType === 'video') return html`<div class="mbg mvid" data-key="bg-${sc.bgUrl}" data-morph-skip><video src="${sc.bgUrl}" muted loop ${raw(bgStill() ? '' : 'autoplay')} playsinline preload="auto" disablepictureinpicture disableremoteplayback tabindex="-1" aria-hidden="true"></video></div>`;
  return html`<div class="mbg" data-key="bg-${sc.bgUrl || sc.theme}" style="${sc.bgUrl ? imgStyle({ url: sc.bgUrl }) : 'background-image:' + (GRADIENTS[sc.theme] || GRADIENTS.forest)}"></div>`;
}
/** Starts (or, for someone who asked for less motion, stops) every video background on the page. Called after each redraw:
 * a <video> put in by a redraw does not always start by itself, and a browser may pause one when its tab is hidden. */
/** True when this person asked for less motion (the device setting, or a site setting of 'reduce' or 'off'). */
function bgStill() {
  const m = document.documentElement.dataset.motion;
  if (document.documentElement.dataset.stillbg === '1') return true;   // Table settings > Accessibility: still map backgrounds (0.4.0)
  return m === 'reduce' || m === 'off' || (m !== 'on' && matchMedia('(prefers-reduced-motion: reduce)').matches);
}
export function syncBgVideos(root) {
  const still = bgStill();
  root.querySelectorAll('.mvid video').forEach((v) => {
    v.muted = true; v.defaultMuted = true;
    if (still) { if (!v.paused) v.pause(); }
    else if (v.paused) v.play().catch(() => {});
  });
}
export function mapHtml(sc, o) {
  const { cell, cols, rows, W, H } = dimsOf(sc), gm = o.role === 'gm';
  const canMove = (t) => o.session !== 'paused' && (gm || (o.role === 'player' && t.ownerId === o.userId));
  const cur = o.init && o.init.order && o.init.order.find((u) => u.current);
  const step = o.snapTokens === false ? 'Arrow keys nudge it.' : 'Arrow keys move it one square.';
  return html`<div class="map theme-${THEME[sc.theme] || 'forest'}" data-scene="${sc.id}" data-cell="${cell}" data-cols="${cols}" data-rows="${rows}" style="width:${W}px;height:${H}px;--cell:${cell}px">
    ${bgLayer(sc)}
    <div class="mgrid ${sc.overlay === 'none' ? 'g-none' : sc.overlay === 'hex' ? 'g-hex' : 'g-square'}" aria-hidden="true"></div>
    ${gm && sc.zones ? sc.zones.map((z) => html`<div class="zone" data-zid="${z.id}" style="left:${z.x}px;top:${z.y}px;width:${z.w}px;height:${z.h}px"><span>${z.label || 'Zone'}</span></div>`) : ''}
    <svg class="mmarks ${o.tool === 'erase' ? 'erase' : ''}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${o.tool === 'erase' ? '' : raw('aria-hidden="true"')}>${raw((sc.marks || []).map((m) => markSvg(m, o.tool === 'erase')).join(''))}${o.draft ? raw(o.draft) : ''}</svg>
    ${raw(darkLayer(sc, o, W, H))}
    ${o.props || ''}
    <div class="mtokens">${sc.tokens.map((t) => {
      const r = t.r || cell * 0.45, mv = canMove(t), hpPct = t.max ? Math.max(0, Math.min(100, (t.hp / t.max) * 100)) : null, isCur = cur && cur.id === t.id;
      const label = `${t.name}${t.hp != null ? `, ${t.hp} of ${t.max} HP` : ''}${t.hidden ? ', hidden from players' : ''}${isCur ? ', their turn' : ''}${mv ? '. ' + step : ''}`;
      return html`<button type="button" class="tok ${t.npc ? 'npc' : ''} ${t.hidden ? 'hid' : ''} ${isCur ? 'cur' : ''} ${o.sel === t.id ? 'sel' : ''}" data-key="tok-${t.id}" data-tid="${t.id}" data-mv="${mv ? 1 : ''}" style="left:${t.x}px;top:${t.y}px;width:${r * 2}px;height:${r * 2}px;--c:${colorOk(t.color)};${t.assetUrl ? imgStyle({ url: t.assetUrl }) : ''}" aria-label="${label}" aria-pressed="${o.sel === t.id}"><span class="ti">${t.assetUrl ? '' : ini(t.name)}</span>${hpPct !== null ? html`<i class="thp ${hpPct > 0 && hpPct <= 25 ? 'low' : ''} ${t.hp === 0 ? 'out' : ''}"><b style="width:${hpPct}%"></b></i><em class="thn">${t.hp}/${t.max}</em>` : ''}${(t.status || []).length ? html`<em class="tst">${t.status.length}</em>` : ''}</button>`;
    })}</div>
    <svg class="mfog" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${raw(fogRects(sc.fog, cell, cols, rows, gm ? 0.55 : 1))}</svg>
    <svg class="mfogdraft" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${o.fogPaint ? raw(o.fogPaint) : ''}</svg>
  </div>`;
}

/** Straight-line distance between two scene points, in squares and feet. Squares are whole when both ends sit on cell centres in a row or column. */
export function distance(a, b, cell, ft) {
  const sq = Math.hypot(b.x - a.x, b.y - a.y) / cell;
  const r1 = (n) => Math.round(n * 10) / 10;
  return { sq: r1(sq), ft: r1(sq * (ft || 5)) };
}

/** Pointer interactions on the map host. ctx: { store, ui, scene(), rerenderSoft(), act(fn), addTokenAt, addZone, say }.
 *  Returns a teardown function that removes the window listeners (call it before binding again or leaving the table). */
export function bindMap(host, ctx) {
  const mapEl = () => host.querySelector('.map');
  // .map is scaled by the zoom, so its on-screen width over its layout width is the zoom: this maps a pointer to exact scene pixels at any zoom.
  const pt = (e) => { const m = mapEl(), r = m.getBoundingClientRect(), k = r.width / m.offsetWidth; return { x: Math.round((e.clientX - r.left) / k), y: Math.round((e.clientY - r.top) / k), k }; };
  /** The squares one touch of the fog brush covers: a block `ui.fogSize` wide around the square under the pointer, kept on the map. */
  const stamp = (cells, c, d) => { const n = Math.max(1, Math.min(5, ctx.ui.fogSize || 1)), lo = -Math.floor((n - 1) / 2); for (let dy = 0; dy < n; dy++) for (let dx = 0; dx < n; dx++) { const x = c.cx + lo + dx, y = c.cy + lo + dy; if (x >= 0 && y >= 0 && x < d.cols && y < d.rows) cells.set(x + ',' + y, [x, y]); } };
  const cellOf = (p, d) => ({ cx: Math.min(d.cols - 1, Math.max(0, Math.floor(p.x / d.cell))), cy: Math.min(d.rows - 1, Math.max(0, Math.floor(p.y / d.cell))) });
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  // Each layer snaps or not by the person's own choice; holding Alt flips it for that one drag or key press.
  const shouldSnap = (layer, e) => Boolean(ctx.ui.snap && ctx.ui.snap[layer]) !== Boolean(e && e.altKey);
  const toCentre = (p, d) => ({ x: (clamp(Math.floor(p.x / d.cell), 0, d.cols - 1) + 0.5) * d.cell, y: (clamp(Math.floor(p.y / d.cell), 0, d.rows - 1) + 0.5) * d.cell });
  const toCorner = (p, d) => ({ x: clamp(Math.round(p.x / d.cell), 0, d.cols) * d.cell, y: clamp(Math.round(p.y / d.cell), 0, d.rows) * d.cell });
  const inMap = (p, d) => ({ x: clamp(p.x, 0, d.W), y: clamp(p.y, 0, d.H) });
  let drag = null, space = false;
  const done = () => { const s = host.querySelector('#mapscroll'); if (s) s.classList.remove('panning'); drag = null; ctx.ui.busy = false; };
  const draftIn = (sel, svg) => { const m = host.querySelector(sel); if (!m) return; let d = m.querySelector('.draft'); if (!d) { d = document.createElementNS('http://www.w3.org/2000/svg', 'g'); d.setAttribute('class', 'draft'); m.appendChild(d); } d.innerHTML = svg; };
  const draft = (svg) => draftIn('.mmarks', svg);
  const clear = () => { for (const g of host.querySelectorAll('.mmarks .draft, .mfogdraft .draft')) g.remove(); };
  // A dashed ruler with its distance. Nothing about it is sent anywhere: it is this person's own view.
  const ruler = (a, b, d, sc, k) => {
    const m = distance(a, b, d.cell, sc.ft), f = 14 / (k || 1), label = `${m.sq} sq · ${m.ft} ft`;
    const tx = (a.x + b.x) / 2, ty = (a.y + b.y) / 2 - f * 0.8, w = label.length * f * 0.58 + f;
    return `<g class="ruler" data-sq="${m.sq}" data-ft="${m.ft}"><line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#ffe9a8" stroke-width="${2.5 / (k || 1)}" stroke-dasharray="${8 / (k || 1)} ${6 / (k || 1)}" stroke-linecap="round"/>`
      + `<rect x="${tx - w / 2}" y="${ty - f}" width="${w}" height="${f * 1.5}" rx="${f * 0.4}" fill="#10121c" fill-opacity=".9"/><text x="${tx}" y="${ty + f * 0.1}" text-anchor="middle" font-size="${f}" font-family="system-ui,sans-serif" fill="#ffe9a8">${label}</text></g>`;
  };
  const fogCells = (d) => { if (d.kind !== 'fogrect') return [...d.cells.values()]; const out = []; for (let y = Math.min(d.a.cy, d.b.cy); y <= Math.max(d.a.cy, d.b.cy); y++) for (let x = Math.min(d.a.cx, d.b.cx); x <= Math.max(d.a.cx, d.b.cx); x++) out.push([x, y]); return out; };
  const paintFog = (sc, d) => { const cell = sc.cell || 40; draftIn('.mfogdraft', fogCells(d).map(([x, y]) => `<rect x="${x * cell}" y="${y * cell}" width="${cell}" height="${cell}" fill="${d.value ? '#05060c' : '#6fa6d6'}" fill-opacity="${d.value ? 0.7 : 0.35}"/>`).join('')); };
  // Panning moves the scroll position of the map area. It never touches the scene, so nothing is sent to the server.
  // Ways in: drag on empty map with the Select tool, hold Space and drag with any tool, drag with the middle button.
  const startPan = (e, scroller, deselect) => {
    if (!scroller) { if (deselect) { ctx.ui.sel = ''; ctx.rerenderSoft(); } return; }
    drag = { kind: 'pan', s: scroller, x: e.clientX, y: e.clientY, l: scroller.scrollLeft, t: scroller.scrollTop, moved: false, deselect };
    ctx.ui.busy = true; scroller.classList.add('panning');
    try { scroller.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    e.preventDefault();
  };
  const onScrollbar = (e, s) => { if (e.target !== s) return false; const r = s.getBoundingClientRect(); return e.clientX - r.left >= s.clientWidth || e.clientY - r.top >= s.clientHeight; };
  // Space is the pan key only while the pointer is over the map, and never while typing in a field. A focused rail button must not swallow it,
  // and a keyboard user whose pointer is elsewhere still gets Space as the normal "press" key.
  let over = false;
  const textField = (el) => !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
  const canpan = (on) => { const s = host.querySelector('#mapscroll'); if (s) s.classList.toggle('canpan', on); };
  const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); return () => target.removeEventListener(type, fn, opts); };
  const off = [];
  off.push(on(host, 'pointermove', (e) => { over = !!(e.target.closest && e.target.closest('#mapscroll')); }, { passive: true }));
  off.push(on(host, 'pointerleave', () => { over = false; }));
  off.push(on(window, 'keydown', (e) => { if (e.code === 'Space' && over && !e.repeat && !textField(document.activeElement)) { space = true; canpan(true); e.preventDefault(); } else if (e.code === 'Space' && space) e.preventDefault(); }));
  off.push(on(window, 'keyup', (e) => { if (e.code === 'Space' && space) { space = false; canpan(false); e.preventDefault(); } }));
  off.push(on(window, 'blur', () => { space = false; canpan(false); }));
  off.push(on(host, 'mousedown', (e) => { if (e.button === 1 && e.target.closest('#mapscroll')) e.preventDefault(); }));
  off.push(on(host, 'pointerdown', (e) => {
    const sc = ctx.scene(); if (!sc || e.button > 1 || ctx.ui.pinch) return;
    const scroller = e.target.closest('#mapscroll');
    if (scroller && !onScrollbar(e, scroller) && (e.button === 1 || space)) { startPan(e, scroller, false); return; }
    if (e.button > 0) return;
    if (scroller && !onScrollbar(e, scroller) && !e.target.closest('.map') && !e.target.closest('.tok') && (ctx.ui.tool === 'select' || !ctx.ui.tool)) { startPan(e, scroller, true); return; }
    if (!e.target.closest('.map')) return;
    const tool = ctx.ui.tool, tokEl = e.target.closest('.tok'), p = pt(e), d = dimsOf(sc);
    // v0.5.0: a prop. The GM drags it to move it; a press without a drag opens it (for anyone).
    const propEl = !tokEl && e.target.closest('.mprop');
    if (propEl && (tool === 'select' || !tool)) { const at = { x: parseFloat(propEl.style.left), y: parseFloat(propEl.style.top) }; drag = { kind: 'tok', prop: true, fixed: !propEl.dataset.mv, el: propEl, id: propEl.dataset.pid, off: { x: p.x - at.x, y: p.y - at.y }, from: at, moved: false, start: p }; propEl.setPointerCapture(e.pointerId); ctx.ui.busy = true; return; }
    if (tokEl && (tool === 'select' || !tool)) {
      ctx.ui.sel = tokEl.dataset.tid;
      if (tokEl.dataset.mv) { const at = { x: parseFloat(tokEl.style.left), y: parseFloat(tokEl.style.top) }; drag = { kind: 'tok', el: tokEl, id: tokEl.dataset.tid, off: { x: p.x - at.x, y: p.y - at.y }, from: at, moved: false, start: p }; tokEl.setPointerCapture(e.pointerId); ctx.ui.busy = true; }
      ctx.rerenderSoft(); return;
    }
    const cap = () => { ctx.ui.busy = true; try { e.target.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ } };
    if (tool === 'draw' || tool === 'line') { const a = shouldSnap('marks', e) ? toCorner(p, d) : p; drag = { kind: tool, pts: [a], a }; cap(); }
    else if (tool === 'measure') { const a = shouldSnap('measure', e) ? toCentre(p, d) : inMap(p, d); drag = { kind: 'measure', a }; cap(); draft(ruler(a, a, d, sc, p.k)); }
    else if (tool === 'fogcover' || tool === 'fogreveal') {
      const c = cellOf(p, d);
      // v0.5.7: area select is a mode of the tool (Shift still does it for one stroke); the brush can be 1, 2, 3 or 5 squares wide
      drag = e.shiftKey || ctx.ui.fogMode === 'area' ? { kind: 'fogrect', a: c, b: c, value: tool === 'fogcover' } : { kind: 'fog', cells: new Map(), value: tool === 'fogcover' };
      if (drag.kind === 'fog') stamp(drag.cells, c, d);
      cap(); paintFog(sc, drag);
    }
    else if (tool === 'zone') { const a = shouldSnap('zones', e) ? toCorner(p, d) : p; drag = { kind: 'zone', a, b: a }; cap(); }
    else if (tool === 'select' || !tool) { startPan(e, scroller, true); }
  }));
  off.push(on(host, 'pointermove', (e) => {
    if (!drag) return;
    if (drag.kind === 'pan') {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.moved = drag.moved || Math.hypot(dx, dy) > 4;
      if (drag.moved) { drag.s.scrollLeft = drag.l - dx; drag.s.scrollTop = drag.t - dy; }
      return;
    }
    const sc = ctx.scene(), p = pt(e), d = dimsOf(sc);
    if (drag.kind === 'tok') {
      drag.moved = drag.moved || Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > 4;
      if (drag.fixed) return;
      const at = inMap({ x: p.x - drag.off.x, y: p.y - drag.off.y }, d);
      drag.el.style.left = at.x + 'px'; drag.el.style.top = at.y + 'px';
      if (drag.moved) draft(ruler(drag.from, shouldSnap('tokens', e) ? toCentre(at, d) : at, d, sc, p.k));
    }
    else if (drag.kind === 'draw') { const q = shouldSnap('marks', e) ? toCorner(p, d) : p, l = drag.pts[drag.pts.length - 1]; if (Math.hypot(q.x - l.x, q.y - l.y) > 4 && drag.pts.length < 300) { drag.pts.push(q); draft(`<polyline points="${drag.pts.map((n) => n.x + ',' + n.y).join(' ')}" fill="none" stroke="#e8c765" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" opacity=".7"/>`); } }
    else if (drag.kind === 'line') { const q = shouldSnap('marks', e) ? toCorner(p, d) : p; draft(`<line x1="${drag.a.x}" y1="${drag.a.y}" x2="${q.x}" y2="${q.y}" stroke="#e8c765" stroke-width="3" stroke-linecap="round" opacity=".7"/>`); }
    else if (drag.kind === 'measure') { drag.b = shouldSnap('measure', e) ? toCentre(p, d) : inMap(p, d); draft(ruler(drag.a, drag.b, d, sc, p.k)); }
    else if (drag.kind === 'fog') { stamp(drag.cells, cellOf(p, d), d); paintFog(sc, drag); }
    else if (drag.kind === 'fogrect') { drag.b = cellOf(p, d); paintFog(sc, drag); }
    else if (drag.kind === 'zone') { const q = shouldSnap('zones', e) ? toCorner(p, d) : p; drag.b = q; draft(`<rect x="${Math.min(drag.a.x, q.x)}" y="${Math.min(drag.a.y, q.y)}" width="${Math.abs(q.x - drag.a.x)}" height="${Math.abs(q.y - drag.a.y)}" fill="rgba(111,166,214,.2)" stroke="#6fa6d6" stroke-dasharray="6 4"/>`); }
  }));
  const end = async (e) => {
    if (!drag) return;
    if (drag.kind === 'pan') { const d0 = drag; done(); if (d0.deselect && !d0.moved) ctx.ui.sel = ''; ctx.rerenderSoft(); return; }
    const d = drag, sc = ctx.scene(), p = pt(e), dm = dimsOf(sc);
    const sid = encodeURIComponent(sc.id);
    if (d.kind === 'tok' && d.prop) {
      clear(); done();
      if (!d.moved || d.fixed) { ctx.openProp(d.id); return; }
      const at = inMap({ x: p.x - d.off.x, y: p.y - d.off.y }, dm); const pr = (sc.props || []).find((q) => q.id === d.id), was = pr ? { x: pr.x, y: pr.y } : null;
      if (pr) { pr.x = at.x; pr.y = at.y; }
      await ctx.act(() => ctx.store.call('PATCH', `/props/${encodeURIComponent(d.id)}`, { x: at.x, y: at.y }), null, () => { if (pr && was) { pr.x = was.x; pr.y = was.y; } ctx.rerenderSoft(); });
      ctx.rerenderSoft(); return;
    }
    if (d.kind === 'tok') {
      clear();
      if (!d.moved) { done(); ctx.rerenderSoft(); return; }
      const raw0 = inMap({ x: p.x - d.off.x, y: p.y - d.off.y }, dm), at = shouldSnap('tokens', e) ? toCentre(raw0, dm) : raw0;
      d.el.style.left = at.x + 'px'; d.el.style.top = at.y + 'px';
      // The local token moves first, so the redraw that follows shows it where it was dropped; a refused move puts it back.
      const tk = sc.tokens.find((q) => q.id === d.id), was = tk ? { x: tk.x, y: tk.y } : null;
      if (tk) { tk.x = at.x; tk.y = at.y; }
      done();
      await ctx.act(() => ctx.store.call('PATCH', `/tokens/${encodeURIComponent(d.id)}`, { x: at.x, y: at.y }), null, () => { if (tk && was) { tk.x = was.x; tk.y = was.y; } ctx.rerenderSoft(); });
      ctx.rerenderSoft(); return;
    }
    done(); clear();
    if (d.kind === 'draw' && d.pts.length > 1) await ctx.act(() => ctx.store.call('POST', `/scenes/${sid}/marks`, { kind: 'free', pts: d.pts.map((q) => [q.x, q.y]) }));
    else if (d.kind === 'line') { const q = shouldSnap('marks', e) ? toCorner(p, dm) : inMap(p, dm); if (Math.hypot(q.x - d.a.x, q.y - d.a.y) > 6) await ctx.act(() => ctx.store.call('POST', `/scenes/${sid}/marks`, { kind: 'line', a: [d.a.x, d.a.y], b: [q.x, q.y] })); }
    else if (d.kind === 'measure') { const b = d.b || d.a, m = distance(d.a, b, dm.cell, sc.ft); if (m.sq > 0) ctx.say(`Measured ${m.sq} squares, ${m.ft} feet. Only you saw this.`); }
    else if (d.kind === 'fog' || d.kind === 'fogrect') await ctx.act(() => ctx.store.call('PUT', `/scenes/${sid}/fog`, { op: 'set', cells: fogCells(d), value: d.value }));
    else if (d.kind === 'zone') { const q = d.b, x = Math.min(d.a.x, q.x), y = Math.min(d.a.y, q.y), w = Math.abs(q.x - d.a.x), h = Math.abs(q.y - d.a.y); if (w > 20 && h > 20) ctx.addZone({ x, y, w, h }); }
    ctx.rerenderSoft();
  };
  const cancel = () => { if (!drag) return; done(); clear(); ctx.rerenderSoft(); };
  off.push(on(host, 'pointerup', end)); off.push(on(host, 'pointercancel', cancel));
  const eraseMark = (m) => ctx.act(() => ctx.store.call('DELETE', `/scenes/${encodeURIComponent(ctx.scene().id)}/marks/${encodeURIComponent(m.dataset.mid)}`));
  off.push(on(host, 'click', (e) => { const m = e.target.closest('[data-mid]'); if (m && ctx.ui.tool === 'erase') eraseMark(m); }));
  // keyboard: arrow keys move the focused token (one square when snapping, a small nudge when not); Enter or Space erases a focused drawing
  off.push(on(host, 'keydown', (e) => {
    const m = e.target.closest && e.target.closest('[data-mid]');
    if (m && ctx.ui.tool === 'erase' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); eraseMark(m); return; }
    const t = e.target.closest && e.target.closest('.tok'); if (!t) return;
    const D = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!D) return; e.preventDefault(); if (!t.dataset.mv) { ctx.say('You cannot move that token.'); return; }
    const sc = ctx.scene(), d = dimsOf(sc), tk = sc.tokens.find((q) => q.id === t.dataset.tid); if (!tk) return;
    let x, y;
    if (shouldSnap('tokens', e)) { const c = toCentre({ x: tk.x, y: tk.y }, d); x = clamp(c.x + D[0] * d.cell, d.cell * 0.5, d.W - d.cell * 0.5); y = clamp(c.y + D[1] * d.cell, d.cell * 0.5, d.H - d.cell * 0.5); }
    else { const n = Math.max(4, Math.round(d.cell / 4)); x = clamp(tk.x + D[0] * n, 0, d.W); y = clamp(tk.y + D[1] * n, 0, d.H); }
    tk.x = x; tk.y = y; t.style.left = x + 'px'; t.style.top = y + 'px';
    clearTimeout(t._kt); t._kt = setTimeout(() => ctx.act(() => ctx.store.call('PATCH', `/tokens/${encodeURIComponent(tk.id)}`, { x, y }), null, () => ctx.rerenderSoft()), 350);
  }));
  const teardown = () => { for (const f of off.splice(0)) f(); space = false; drag = null; };
  teardown.cancel = cancel;
  return teardown;
}
