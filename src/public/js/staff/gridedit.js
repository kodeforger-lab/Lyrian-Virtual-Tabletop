// staff/gridedit.js (v0.5.1, web editor board "Forge Grimoire A + C"): moving and sizing tiles on the page itself, inside the canvas.
// The canvas is the real page in a same-origin frame. A click on a tile selects it there; the selected tile gets a small toolbar,
// six handles, a line saying where it sits ("col 5 · span 4 · 1 row"), and can be dragged: a dashed ghost shows where it will land.
// Snap to grid lands it on a whole column; Free (or holding Alt) keeps the exact spot as a part-column offset.
// Everything a drag can do also has a key: arrows nudge one column or move it earlier or later, Shift+arrows resize, Escape deselects.
// Nothing here saves: it hands the new numbers to the editor (host), which writes them into the draft like any other edit.
//
// host: { frame(), selected(), select(id|''), info(id) -> { label, span, start, rows, off, hidden, req, mark, staff } | null, free(),
//         place(id, { start?, span?, rows?, off? }, { before?, after? }), tool(name, id), device(),
//         texts(id) -> { field: words } the words of a tile that can be typed on the page, setText(id, field, words) -> changed? }
import { mark, groupOf } from '../tiletext.js';
import { MENU_CSS, openLookMenu, closeLookMenu } from './lookmenu.js';
const GAP = 16;
const CSS_TEXT = `
.tile-cell.gv-can{cursor:pointer}
.tile-cell.gv-can:hover{outline:2px dashed rgba(223,184,88,.7);outline-offset:2px}
.gv-sel{position:absolute;z-index:1900;pointer-events:none}
.gv-frame{position:absolute;inset:0;border:2px solid #dfb858;border-radius:10px;box-shadow:0 0 0 1px #14100a;pointer-events:auto;cursor:grab;touch-action:none;background:transparent;padding:0}
.gv-frame.gv-drag{cursor:grabbing}
.gv-frame:focus-visible{outline:3px solid #7fd0c0;outline-offset:3px}
.gv-h{position:absolute;width:16px;height:16px;margin:-8px;padding:0;border:2px solid #14100a;border-radius:50%;background:#dfb858;pointer-events:auto;touch-action:none}
.gv-h:focus-visible{outline:3px solid #7fd0c0;outline-offset:2px}
.gv-h[data-h=nw]{left:0;top:0;cursor:ew-resize}.gv-h[data-h=ne]{left:100%;top:0;cursor:ew-resize}.gv-h[data-h=e]{left:100%;top:50%;cursor:ew-resize}
.gv-h[data-h=se]{left:100%;top:100%;cursor:nwse-resize}.gv-h[data-h=sw]{left:0;top:100%;cursor:nesw-resize}.gv-h[data-h=w]{left:0;top:50%;cursor:ew-resize}
.gv-bar{position:absolute;left:-2px;bottom:calc(100% + 10px);display:flex;gap:6px;padding:5px 7px;background:#14100a;border:1px solid #dfb858;border-radius:999px;pointer-events:auto}
.gv-bar.gv-down{bottom:auto;top:calc(100% + 34px)}
.gv-b{width:28px;height:28px;border-radius:50%;border:1.5px solid rgba(223,184,88,.5);background:#0d0f1a;color:#dfb858;display:inline-flex;align-items:center;justify-content:center;padding:0;cursor:pointer}
.gv-b svg{width:14px;height:14px}
.gv-b:hover{border-color:#dfb858}.gv-b:focus-visible{outline:3px solid #7fd0c0;outline-offset:1px}
.gv-b.gv-danger{color:#f08a7a;border-color:rgba(240,138,122,.6)}
.gv-b.gv-teal{background:#5bb5a6;border-color:#5bb5a6;color:#14100a}
.gv-b:disabled{opacity:.4;cursor:not-allowed}
.gv-b[data-g=move]{cursor:grab;touch-action:none}
.gv-where{position:absolute;left:0;top:calc(100% + 8px);padding:2px 8px;border-radius:999px;background:#14100a;border:1px solid rgba(223,184,88,.5);color:#e8dcc8;font:500 12px/1.4 system-ui,sans-serif;white-space:nowrap}
.gv-ins{position:absolute;left:50%;top:calc(100% + 4px);margin-left:-14px;pointer-events:auto}
.gv-sel.gv-typing .gv-frame{pointer-events:none;cursor:default}
[data-gvt]{cursor:text;border-radius:4px}
[data-gvt]:empty{min-height:1.4em}
[data-gvt]:empty::before{content:'Click to write';opacity:.55}
.tile-cell.gv-can [data-gvt]:hover{outline:1.5px dashed #5bb5a6;outline-offset:3px}
[data-gvt][contenteditable]{outline:2px solid #5bb5a6;outline-offset:3px;background:rgba(91,181,166,.10);white-space:pre-wrap;min-width:2ch}
.gv-ghost{position:absolute;z-index:1890;pointer-events:none;border:1.5px dashed #5bb5a6;border-radius:10px;background:rgba(91,181,166,.12);color:#bfeee4;font:600 13px/1.3 system-ui,sans-serif;display:flex;align-items:center;justify-content:center;text-align:center}
`;
const P = (d, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
// The same strokes the app's own symbols use (symbols.js): the frame's page cannot import them, so they are drawn here.
const TOOLS = [
  ['move', 'Drag to move', P('M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3')],
  ['narrow', 'Narrower', P('M4 5v14M20 5v14M9 12h6M9 12l2-2M9 12l2 2M15 12l-2-2M15 12l-2 2')],
  ['wide', 'Wider', P('M8 5v14M16 5v14M3 12h3M21 12h-3M3 12l2-2M3 12l2 2M21 12l-2-2M21 12l-2 2')],
  ['center', 'Center on the grid', P('M12 3v18M6 8h12v8H6z')],
  ['hide', 'Hide on this screen size', P('M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM4.5 19.5L19.5 4.5')],
  ['dup', 'Duplicate', P('M8.5 8.5h11v11h-11zM4.5 15.5v-11h11')],
  ['remove', 'Remove tile', P('M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13')],
];
const HANDLES = [['nw', 'left edge'], ['ne', 'right edge'], ['e', 'right edge'], ['se', 'bottom right corner'], ['sw', 'bottom left corner'], ['w', 'left edge']];
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

export function gridEditor(host) {
  let box = null, ghost = null, drag = null, wired = null, refocus = false, typing = null, dragged = false;
  const D = () => { const f = host.frame(); try { return f && f.contentDocument; } catch { return null; } };
  const cellOf = (d, id) => (d && id ? d.querySelector(`.tile-cell[data-tid="${CSS.escape(id)}"]`) : null);
  /** The 12-column track a cell sits in: its left edge and one column's width, in page pixels. */
  function track(el) {
    const g = el.parentElement, w = el.ownerDocument.defaultView, r = g.getBoundingClientRect(), cs = w.getComputedStyle(g);
    const left = r.left + w.scrollX + parseFloat(cs.paddingLeft || 0), inner = r.width - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
    return { left, colW: (inner - 11 * GAP) / 12, step: (inner - 11 * GAP) / 12 + GAP };
  }
  /** Where a cell is now: column (counted from where the grid put it, before any free offset), span, rows, offset. */
  function where(el) {
    const i = host.info(el.dataset.tid) || {}; const t = track(el), w = el.ownerDocument.defaultView, r = el.getBoundingClientRect();
    const off = Number(el.dataset.off) || 0, n = Number(el.dataset.n) || i.span || 12;
    const col = clamp(Math.round((r.left + w.scrollX - off * t.step - t.left) / t.step) + 1, 1, 12);
    return { col, span: n, rows: Number(el.dataset.rows) || 1, off };
  }
  const line = (p) => `col ${p.col}${p.off ? ` ${p.off > 0 ? '+' : ''}${Math.round(p.off * 100) / 100}` : ''} · span ${p.span} · ${p.rows} row${p.rows === 1 ? '' : 's'}`;

  // ---- v0.5.12: typing a tile's words on the page. Each piece of a tile's own text (title, words, one-line text; a text block's heading
  // and words) is found on the page by its exact words and marked. A click on it puts the cursor there; leaving it (or Enter on a one-line
  // text, Ctrl+Enter on a longer one) writes the words into the draft; Escape puts the old words back.
  const one = (f) => f !== 'cfg.body' && f !== 'body';
  function markTexts(d) {
    d.querySelectorAll('.tile-cell[data-tid]').forEach((c) => { if (typing && c.contains(typing.el)) return; mark(c, host.texts ? host.texts(c.dataset.tid) : {}); });
  }
  function startTyping(el, e) {
    const d = el.ownerDocument, c = el.closest('.tile-cell'); if (!c || typing) return;
    if (c.dataset.tid !== host.selected()) host.select(c.dataset.tid);
    typing = { el, id: c.dataset.tid, f: el.dataset.gvt, was: el.textContent };
    el.setAttribute('contenteditable', 'plaintext-only'); if (el.contentEditable !== 'plaintext-only') el.setAttribute('contenteditable', 'true');
    el.setAttribute('role', 'textbox'); el.setAttribute('aria-label', one(typing.f) ? 'Edit these words. Enter keeps them, Escape puts the old words back.' : 'Edit these words. Control and Enter keeps them, Escape puts the old words back.');
    if (box) box.classList.add('gv-typing'); el.focus({ preventScroll: true });
    try { const r = e && d.caretRangeFromPoint ? d.caretRangeFromPoint(e.clientX, e.clientY) : null; const s = d.defaultView.getSelection(); if (r && el.contains(r.startContainer)) { s.removeAllRanges(); s.addRange(r); } else { s.selectAllChildren(el); s.collapseToEnd(); } } catch { /* the cursor stays where the browser put it */ }
    el.addEventListener('blur', endTyping); el.addEventListener('keydown', typeKey); el.addEventListener('keyup', typeUp); el.addEventListener('paste', typePaste);
  }
  function typePaste(e) { if (typing && typing.el.contentEditable === 'plaintext-only') return; e.preventDefault(); const t = (e.clipboardData || { getData: () => '' }).getData('text/plain'); e.target.ownerDocument.execCommand('insertText', false, t); }
  function typeUp(e) { if (e.key === ' ' && e.target.closest('summary,button')) e.preventDefault(); }
  function typeKey(e) {
    e.stopPropagation();
    if (e.key === ' ' && e.target.closest('summary,a,button')) { e.preventDefault(); e.target.ownerDocument.execCommand('insertText', false, ' '); return; }   // a space would open the answer or follow the link
    if (e.key === 'Escape') { e.preventDefault(); typing.cancel = true; e.target.blur(); }
    else if (e.key === 'Enter' && (one(typing.f) || e.ctrlKey || e.metaKey)) { e.preventDefault(); e.target.blur(); }
  }
  function endTyping() {
    const t = typing; if (!t) return; typing = null; const el = t.el;
    el.removeEventListener('blur', endTyping); el.removeEventListener('keydown', typeKey); el.removeEventListener('keyup', typeUp); el.removeEventListener('paste', typePaste);
    const words = t.cancel ? t.was : (el.innerText || el.textContent || '');
    el.removeAttribute('contenteditable'); el.removeAttribute('role'); el.removeAttribute('aria-label'); if (box) box.classList.remove('gv-typing');
    if (t.cancel || !host.setText(t.id, t.f, words)) el.textContent = t.was;
    if (host.resume) host.resume();
  }
  function clear() { closeLookMenu(D()); if (box) box.remove(); if (ghost) ghost.remove(); box = null; ghost = null; drag = null; }
  function place() {
    const d = D(), el = cellOf(d, host.selected()); if (!box || !el) return; const w = d.defaultView, r = el.getBoundingClientRect();
    box.style.left = r.left + w.scrollX + 'px'; box.style.top = r.top + w.scrollY + 'px'; box.style.width = r.width + 'px'; box.style.height = r.height + 'px';
    box.querySelector('.gv-bar').classList.toggle('gv-down', r.top + w.scrollY < 60);
    box.querySelector('.gv-where').textContent = line(where(el));
  }
  /** Draws the selection for the editor's selected tile (or removes it). Called after each paint and each change of selection. */
  function sync() {
    const d = D(); if (!d) return; wire(d); markTexts(d); const id = host.selected(), el = cellOf(d, id), i = id ? host.info(id) : null;
    d.querySelectorAll('.tile-cell').forEach((c) => c.classList.toggle('gv-can', !c.classList.contains('secmark')));
    const phone = host.device() === 'phone'; const sig = `${id}|${phone ? 'p' : 'd'}`;
    // The same tile is still selected: keep its frame (and the focus on it) and only bring the frame up to date.
    const keep = box && el && i && !i.mark && box.dataset.sig === sig && d.body.contains(box);
    if (box && !keep) { box.remove(); box = null; }
    if (!el || !i || i.mark) return;
    if (!keep) { box = d.createElement('div'); box.className = 'gv-sel'; box.setAttribute('data-testid', 'gv-sel'); box.dataset.sig = sig; build(phone); }
    dress(i, phone); if (!keep) d.body.appendChild(box); place();
    if (refocus) { refocus = false; if (!box.contains(d.activeElement)) box.querySelector('.gv-frame').focus({ preventScroll: true }); }
  }
  function build(phone) {
    box.innerHTML = `<button type="button" class="gv-frame" data-testid="gv-frame"></button>
      <div class="gv-bar" role="toolbar" aria-label="Tile tools">${TOOLS.map(([k, l, svg]) => `<button type="button" class="gv-b${k === 'remove' ? ' gv-danger' : ''}" data-g="${k}" data-testid="gv-${k}" aria-label="${l}" title="${l}">${svg}</button>`).join('')}</div>
      ${phone ? '' : HANDLES.map(([h, l]) => `<button type="button" class="gv-h" data-h="${h}" data-testid="gv-h-${h}" aria-label="Resize from the ${l}. Arrow keys also resize."></button>`).join('')}
      <span class="gv-where" data-testid="gv-where"></span>
      <button type="button" class="gv-b gv-teal gv-ins" data-g="insert" data-testid="gv-insert" aria-label="Insert a tile or band after this" title="Insert a tile or band after this">${P('M12 5v14M5 12h14', 2.6)}</button>`;
  }
  function dress(i, phone) {
    const fr = box.querySelector('.gv-frame');
    fr.setAttribute('aria-label', `${i.label}, selected. ${phone ? 'Up and down arrows move it earlier or later.' : 'Arrow keys nudge it one column or move it earlier or later. Shift and arrow keys resize it.'} Escape deselects.`);
    const q = (k) => box.querySelector(`[data-g="${k}"]`);
    q('narrow').disabled = q('wide').disabled = q('center').disabled = phone;
    q('hide').disabled = !!i.req; q('dup').disabled = !i.staff; q('remove').disabled = !!i.keep;   // v0.5.2: every tile can be removed, except the sign-in form
    q('hide').setAttribute('aria-label', i.hidden ? 'Show on this screen size' : 'Hide on this screen size'); q('hide').title = q('hide').getAttribute('aria-label'); q('hide').setAttribute('aria-pressed', String(!!i.hidden));
  }

  // ---- dragging and resizing
  function showGhost(d, rect, text) {
    if (!ghost) { ghost = d.createElement('div'); ghost.className = 'gv-ghost'; ghost.setAttribute('data-testid', 'gv-ghost'); d.body.appendChild(ghost); }
    ghost.style.left = rect.left + 'px'; ghost.style.top = rect.top + 'px'; ghost.style.width = rect.width + 'px'; ghost.style.height = rect.height + 'px'; ghost.textContent = text;
  }
  function target(e, d, el, w) {   // the other tile under the pointer, if any
    const hit = d.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest && x.closest('.tile-cell')).find((c) => c && c !== el);
    if (!hit) return null; const r = hit.getBoundingClientRect(); return { el: hit, id: hit.dataset.tid, before: e.clientX < r.left + r.width / 2, top: r.top + w.scrollY, height: r.height };
  }
  function onDown(e) {
    const d = D(), el = cellOf(d, host.selected()); if (!el || e.button > 0) return;
    const h = e.target.closest('.gv-h'), mv = e.target.closest('.gv-frame,[data-g="move"]'); if (!h && !mv) return;
    if (host.device() === 'phone' && h) return;
    e.preventDefault(); const w = d.defaultView, t = track(el), p0 = where(el), r = el.getBoundingClientRect();
    drag = { kind: h ? 'size' : 'move', h: h ? h.dataset.h : '', el, t, p0, x0: e.clientX, y0: e.clientY, left0: r.left + w.scrollX, top0: r.top + w.scrollY, w0: r.width, h0: r.height, moved: false, next: null, tg: null };
    try { e.target.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    box.querySelector('.gv-frame').classList.add('gv-drag');
  }
  function onMove(e) {
    if (!drag) return; const d = D(), w = d.defaultView, { t, p0 } = drag, dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return; drag.moved = true;
    const phone = host.device() === 'phone';
    if (drag.kind === 'move') {
      const free = host.free() || e.altKey, tg = target(e, d, drag.el, w); drag.tg = tg;
      const raw = (drag.left0 + dx - t.left) / t.step + 1;   // the dragged left edge, in columns (1 = first)
      const col = clamp(free ? Math.floor(raw + 1e-6) : Math.round(raw), 1, 13 - p0.span), off = free ? Math.round((clamp(raw, 1, 13 - p0.span) - col) * 20) / 20 : 0;
      drag.next = phone ? {} : { start: col, off };
      const top = tg ? tg.top : drag.top0, hgt = tg ? tg.height : drag.h0;
      showGhost(d, { left: phone ? drag.left0 : t.left + (col - 1 + off) * t.step, top, width: drag.w0, height: hgt }, phone ? `Lands ${tg ? (tg.before ? 'before' : 'after') + ' this tile' : 'here'}` : `Lands here: col ${col}${off ? ` +${off}` : ''} · span ${p0.span}`);
    } else {
      const cols = Math.round(dx / t.step), rowsD = Math.round(dy / Math.max(80, drag.h0 / p0.rows));
      let start = p0.col, span = p0.span, rows = p0.rows;
      if (drag.h.includes('e')) span = clamp(p0.span + cols, 3, 13 - p0.col);
      if (drag.h.includes('w')) { start = clamp(p0.col + cols, 1, p0.col + p0.span - 3); span = p0.span + (p0.col - start); }
      if (drag.h.startsWith('s')) rows = clamp(p0.rows + rowsD, 1, 4);
      drag.next = { start, span, rows };
      showGhost(d, { left: t.left + (start - 1) * t.step, top: drag.top0, width: span * t.step - GAP, height: drag.h0 * (rows / p0.rows) }, `col ${start} · span ${span} · ${rows} row${rows === 1 ? '' : 's'}`);
    }
  }
  function onUp() {
    if (!drag) return; const g = drag; drag = null; dragged = g.moved; if (ghost) { ghost.remove(); ghost = null; }
    if (box) box.querySelector('.gv-frame').classList.remove('gv-drag');
    if (!g.moved || !g.next) return;
    refocus = true;
    host.place(g.el.dataset.tid, g.next, g.tg ? (g.tg.before ? { before: g.tg.id } : { after: g.tg.id }) : {});
  }
  function onKey(e) {
    if (!e.target.closest || !e.target.closest('.gv-sel')) return; const d = D(), id = host.selected(), el = cellOf(d, id); if (!el) return;
    if (e.key === 'Escape') { e.preventDefault(); host.select(''); return; }
    if (!e.target.closest('.gv-frame,.gv-h')) return;
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!dir) return;
    // The numbers come from the draft where it has them: the page may still be redrawing the last key press.
    e.preventDefault(); const dom = where(el), i = host.info(id) || {}, p = { col: i.start || dom.col, span: i.span || dom.span, rows: i.rows || dom.rows }, phone = host.device() === 'phone'; refocus = true;
    if (e.shiftKey) { if (phone) return; if (dir[0]) host.place(id, { span: clamp(p.span + dir[0], 3, 12), start: Math.min(p.col, 13 - clamp(p.span + dir[0], 3, 12)) }); else host.place(id, { rows: clamp(p.rows + dir[1], 1, 4) }); return; }
    if (dir[0]) { if (!phone) host.place(id, { start: clamp(p.col + dir[0], 1, 13 - p.span), off: 0 }); return; }
    host.tool(dir[1] < 0 ? 'earlier' : 'later', id);
  }
  function onClick(e) {
    if (!e.target.closest) return;
    const b = e.target.closest('.gv-b'); if (b) { e.preventDefault(); e.stopPropagation(); if (b.dataset.g !== 'move' && !b.disabled) { refocus = true; host.tool(b.dataset.g, host.selected()); } return; }
    if (typing) { if (typing.el.contains(e.target)) { e.stopPropagation(); return; } }
    // A click on a tile's own words puts the cursor in them. The selected tile's frame lies over its words, so look under it.
    const under = e.target.closest('.gv-frame') ? D().elementsFromPoint(e.clientX, e.clientY).find((x) => !x.closest('.gv-sel')) : e.target;
    const words = under && under.closest && under.closest('[data-gvt]');
    const wasDrag = dragged; dragged = false;
    if (words && !wasDrag) { e.preventDefault(); e.stopPropagation(); startTyping(words, e); return; }
    if (e.target.closest('.gv-sel,.lv-sel,.lv-img,.lv-bar')) return;   // our own selection, or a picture (imgedit.js looks after those)
    const c = e.target.closest('.tile-cell');
    if (c && !c.classList.contains('secmark')) { e.preventDefault(); e.stopPropagation(); if (c.dataset.tid !== host.selected()) { refocus = true; host.select(c.dataset.tid); } return; }
    if (host.selected() && !e.target.closest('a,button,input,select,textarea')) host.select('');
  }
  // ---- v0.5.13: the right-click menu. On words: that text field's size, font, colour, columns and line-up. On a staff tile: border and
  // the picture behind the words. The keyboard's menu key opens it for the selected tile, or for the words being typed.
  function onMenu(e) {
    if (!e.target.closest || e.target.closest('.gv-menu')) return; const d = D(), own = e.target.closest('.gv-sel');
    let under = own ? d.elementsFromPoint(e.clientX, e.clientY).find((x) => !x.closest('.gv-sel')) : e.target, c = under && under.closest ? under.closest('.tile-cell') : null;
    if (!c && own) { c = cellOf(d, host.selected()); under = c; }
    if (!c || c.classList.contains('secmark') || !host.look) return; const id = c.dataset.tid, look = host.look(id); if (!look) return;
    e.preventDefault(); e.stopPropagation();
    const w = (typing && c.contains(typing.el) ? typing.el : null) || (under && under.closest && under.closest('[data-gvt]')), group = w ? groupOf(w.dataset.gvt) : '';
    if (typing) typing.el.blur(); if (id !== host.selected()) host.select(id);
    const win = d.defaultView, r = c.getBoundingClientRect(), at = e.clientX || e.clientY ? [e.clientX + win.scrollX, e.clientY + win.scrollY] : [r.left + win.scrollX + 12, r.top + win.scrollY + 12];
    openLookMenu(d, at[0], at[1], { id, group, look }, (kind, v) => {
      refocus = true;
      if (kind === 'border') host.setLook(id, { border: v }); else if (kind === 'dim') host.setLook(id, { dim: +v }); else if (kind === 'bgoff') host.setLook(id, { bg: null });
      else if (kind === 'bgpic' || kind === 'settings') host.tool(kind, id); else if (kind === 'cleartx') host.setTx(id, group, null);
      else host.setTx(id, group, { [kind]: kind === 'cols' ? +v || 0 : v });
    });
  }
  // A double click on a tile, away from its words, opens all of that tile's settings.
  function onDbl(e) {
    if (typing || !e.target.closest || e.target.closest('.gv-b')) return; const own = e.target.closest('.gv-frame,.gv-h'), under = own ? D().elementsFromPoint(e.clientX, e.clientY).find((x) => !x.closest('.gv-sel')) : e.target;
    if (under && under.closest && under.closest('[data-gvt]')) return; const c = own ? cellOf(D(), host.selected()) : under && under.closest ? under.closest('.tile-cell') : null;
    if (c && !c.classList.contains('secmark')) { e.preventDefault(); host.tool('settings', c.dataset.tid); }
  }
  // ---- a card dragged from the Add tile drawer onto the page: the ghost shows which tile it will follow; the drop makes it there
  const carries = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('application/x-lyrian-tile');
  function overTile(e) {
    const d = D(), w = d.defaultView; const hit = d.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest && x.closest('.tile-cell')).find(Boolean);
    if (!hit) return null; const r = hit.getBoundingClientRect(); const before = e.clientX < r.left + r.width / 2 && !hit.classList.contains('secmark');
    return { id: hit.dataset.tid, before, rect: { left: r.left + w.scrollX, top: r.top + w.scrollY, width: r.width, height: r.height } };
  }
  function onDragOver(e) { if (!carries(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; const t = overTile(e); if (t) showGhost(D(), t.rect, `Lands ${t.before ? 'before' : 'after'} this`); else if (ghost) { ghost.remove(); ghost = null; } }
  function onDrop(e) { if (!carries(e)) return; e.preventDefault(); const t = overTile(e); if (ghost) { ghost.remove(); ghost = null; } refocus = true; host.dropNew(e.dataTransfer.getData('application/x-lyrian-tile'), t ? (t.before ? { before: t.id } : { after: t.id }) : {}); }
  function wire(d) {
    if (wired === d) return; wired = d;
    d.addEventListener('dragover', onDragOver); d.addEventListener('drop', onDrop); d.addEventListener('dragleave', (e) => { if (!e.relatedTarget && ghost && !drag) { ghost.remove(); ghost = null; } });
    if (!d.getElementById('gv-css')) { const st = d.createElement('style'); st.id = 'gv-css'; st.textContent = CSS_TEXT + MENU_CSS; d.head.appendChild(st); }
    d.addEventListener('click', onClick, true); d.addEventListener('dblclick', onDbl, true); d.addEventListener('contextmenu', onMenu, true); d.addEventListener('pointerdown', onDown); d.addEventListener('pointermove', onMove); d.addEventListener('pointerup', onUp); d.addEventListener('pointercancel', onUp);
    d.addEventListener('keydown', onKey); d.defaultView.addEventListener('resize', place);
  }
  return { typing: () => !!typing, painted(on) { if (!on) { clear(); return; } sync(); }, sync, clear, where: (id) => { const el = cellOf(D(), id); return el ? where(el) : null; } };
}
