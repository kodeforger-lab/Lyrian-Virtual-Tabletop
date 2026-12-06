// staff/imgedit.js: resizing and framing pictures directly on the page inside the web editor's canvas (v0.3.10).
// The canvas is the real page in a same-origin frame, so this reaches into that page: a picture slot or an image block can be
// selected there, resized with handles, dragged to reframe, and given a new picture by dropping a file on it. Every control is a
// real button with a name, and everything a drag can do has a button or a key. Nothing here saves by itself: it hands the new
// numbers to the editor (host), which writes them into the draft like any other edit.
//
// host: { frame(), slot(id) -> {has,x,y,z,name}, block(id) -> {has,x,y,z,w,ratio}, saveSlot(id, patch), saveBlock(id, patch),
//         upload(kind, id, file), say(text) }
const PRESETS = [['Compact', 40], ['Standard', 60], ['Wide', 80], ['Full', 100]];
const GRID = [['Top left', 0, 0], ['Top', 50, 0], ['Top right', 100, 0], ['Left', 0, 50], ['Center', 50, 50], ['Right', 100, 50], ['Bottom left', 0, 100], ['Bottom', 50, 100], ['Bottom right', 100, 100]];
const HANDLES = [['nw', 'top left corner'], ['n', 'top edge'], ['ne', 'top right corner'], ['e', 'right edge'], ['se', 'bottom right corner'], ['s', 'bottom edge'], ['sw', 'bottom left corner'], ['w', 'left edge']];
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round = (n) => Math.round(n * 10) / 10;
const CSS_TEXT = `
.lv-img{cursor:pointer}
.lv-img:hover,.lv-img:focus-visible{outline:2px dashed #f5d37a;outline-offset:2px}
.lv-img.lv-drop{outline:3px solid #7fd0c0;outline-offset:2px}
.lv-sel{position:absolute;z-index:2000;pointer-events:none}
.lv-frame{position:absolute;inset:0;border:2px solid #f5d37a;box-shadow:0 0 0 1px #14100a;pointer-events:auto;cursor:grab;touch-action:none;border-radius:8px}
.lv-frame.lv-drag{cursor:grabbing}
.lv-frame:focus-visible{outline:3px solid #7fd0c0;outline-offset:3px}
.lv-h{position:absolute;width:18px;height:18px;margin:-9px;padding:0;border:2px solid #14100a;border-radius:50%;background:#f5d37a;pointer-events:auto;touch-action:none}
.lv-h:focus-visible{outline:3px solid #7fd0c0;outline-offset:2px}
.lv-h[data-h=nw]{left:0;top:0;cursor:nwse-resize}.lv-h[data-h=n]{left:50%;top:0;cursor:ns-resize}.lv-h[data-h=ne]{left:100%;top:0;cursor:nesw-resize}
.lv-h[data-h=e]{left:100%;top:50%;cursor:ew-resize}.lv-h[data-h=se]{left:100%;top:100%;cursor:nwse-resize}.lv-h[data-h=s]{left:50%;top:100%;cursor:ns-resize}
.lv-h[data-h=sw]{left:0;top:100%;cursor:nesw-resize}.lv-h[data-h=w]{left:0;top:50%;cursor:ew-resize}
.lv-bar{position:absolute;left:0;top:calc(100% + 14px);display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;max-width:min(760px,96vw);padding:8px 10px;background:#14100a;color:#fff8ee;border:1px solid #f5d37a;border-radius:10px;pointer-events:auto;font:500 13px/1.3 system-ui,sans-serif}
.lv-bar.lv-up{top:auto;bottom:calc(100% + 14px)}
.lv-grp{display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap}
.lv-grp>span{color:#d9cfb8;margin-right:2px}
.lv-b{min-height:30px;min-width:30px;padding:3px 9px;border:1px solid #8a7a4e;border-radius:6px;background:#221b10;color:#fff8ee;font:inherit;cursor:pointer}
.lv-b:hover{border-color:#f5d37a}
.lv-b:focus-visible{outline:3px solid #7fd0c0;outline-offset:1px}
.lv-b[aria-pressed=true]{background:#f5d37a;color:#14100a;border-color:#f5d37a;font-weight:700}
.lv-b:disabled{opacity:.45;cursor:not-allowed}
.lv-num{min-width:3.2em;text-align:center}
.lv-g9{display:grid;grid-template-columns:repeat(3,22px);gap:2px}
.lv-g9 .lv-b{min-height:22px;min-width:22px;padding:0;border-radius:4px;position:relative}
.lv-g9 .lv-b::after{content:"";position:absolute;inset:7px;border-radius:50%;background:currentColor}
.lv-file{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
`;

export function imageEditor(host) {
  let sel = null, lock = true, box = null, drag = null, m = null, refocus = '', wiredDoc = null; const natural = new Map();
  const D = () => { const f = host.frame(); try { return f && f.contentDocument; } catch { return null; } };
  const find = (d, s) => (d && s ? d.querySelector(s.kind === 'slot' ? `[data-slot="${CSS.escape(s.id)}"]` : `[data-block="${CSS.escape(s.id)}"]`) : null);
  const read = () => { if (!sel) return null; const r = sel.kind === 'slot' ? host.slot(sel.id) : host.block(sel.id); if (!r) return null; return { has: !!r.has, x: r.x ?? 50, y: r.y ?? 50, z: Math.max(100, r.z || 100), w: r.w || 100, ratio: r.ratio || '16/6', name: r.name || '' }; };
  const ratioNum = (r) => { const [a, b] = String(r).split('/').map(Number); return a > 0 && b > 0 ? a / b : 16 / 6; };
  const ratioText = (n) => { const h = 1000, w = clamp(Math.round(n * h), 1, 9999); return `${w}/${h}`; };

  // ---- show the numbers on the page at once (no save), so a drag is smooth
  function apply(el) {
    if (!el || !m) return;
    if (m.has) { el.style.backgroundPosition = `${m.x}% ${m.y}%`; el.style.backgroundSize = m.z > 100 ? `${m.z}%` : 'cover'; }
    if (sel.kind === 'block') { el.style.width = m.w < 100 ? `${m.w}%` : ''; el.style.marginInline = m.w < 100 ? 'auto' : ''; el.style.aspectRatio = m.ratio; }
    place(el); sync();
  }
  function place(el) {
    if (!box || !el) return; const d = el.ownerDocument, w = d.defaultView, r = el.getBoundingClientRect();
    box.style.left = `${r.left + w.scrollX}px`; box.style.top = `${r.top + w.scrollY}px`; box.style.width = `${r.width}px`; box.style.height = `${r.height}px`;
    const bar = box.querySelector('.lv-bar'); if (bar) bar.classList.toggle('lv-up', r.bottom + w.scrollY + 190 > d.documentElement.scrollHeight && r.top > 200);
  }
  const save = () => { if (!sel || !m) return; if (sel.kind === 'slot') host.saveSlot(sel.id, { x: round(m.x), y: round(m.y), z: Math.round(m.z) }); else host.saveBlock(sel.id, { x: round(m.x), y: round(m.y), z: Math.round(m.z), w: Math.round(m.w), ratio: m.ratio }); };
  const change = (patch, key) => { if (!m) return; Object.assign(m, patch); m.x = clamp(m.x, 0, 100); m.y = clamp(m.y, 0, 100); m.z = clamp(m.z, 100, 400); m.w = clamp(m.w, 20, 100); refocus = key || refocus; apply(find(D(), sel)); save(); };

  // ---- how far the picture overflows its frame, so a drag moves it by the distance the pointer moved
  function overflow(el) {
    if (!el) return { ox: 0, oy: 0 };   // the page is between two drawings
    const cs = el.ownerDocument.defaultView.getComputedStyle(el), url = (/url\(["']?([^"')]+)["']?\)/.exec(cs.backgroundImage) || [])[1]; const r = el.getBoundingClientRect();
    if (url && !natural.has(url)) { natural.set(url, null); const im = new Image(); im.onload = () => natural.set(url, { w: im.naturalWidth, h: im.naturalHeight }); im.src = url; }
    const n = url && natural.get(url); if (!n) return { ox: r.width, oy: r.height };
    let iw, ih; if (m.z > 100) { iw = (r.width * m.z) / 100; ih = (iw * n.h) / n.w; } else { const k = Math.max(r.width / n.w, r.height / n.h); iw = n.w * k; ih = n.h * k; }
    return { ox: Math.max(0, iw - r.width), oy: Math.max(0, ih - r.height) };
  }

  // ---- the controls
  const btn = (d, label, key, o = {}) => { const b = d.createElement('button'); b.type = 'button'; b.className = 'lv-b' + (o.cls ? ' ' + o.cls : ''); b.dataset.k = key; b.textContent = o.text ?? label; b.setAttribute('aria-label', o.aria || label); if (o.pressed !== undefined) b.setAttribute('aria-pressed', String(!!o.pressed)); if (o.testid) b.dataset.testid = o.testid; return b; };
  const group = (d, label, ...kids) => { const g = d.createElement('span'); g.className = 'lv-grp'; g.setAttribute('role', 'group'); g.setAttribute('aria-label', label); const t = d.createElement('span'); t.textContent = label; g.append(t, ...kids.filter(Boolean)); return g; };
  function build(d) {
    box = d.createElement('div'); box.className = 'lv-sel'; box.dataset.testid = 'imgsel'; box.dataset.kind = sel.kind;
    const fr = d.createElement('div'); fr.className = 'lv-frame'; fr.tabIndex = 0; fr.dataset.k = 'frame'; fr.dataset.testid = 'imgsel-frame'; fr.setAttribute('role', 'group');
    fr.setAttribute('aria-label', `Selected picture${m.name ? ': ' + m.name : ''}. Drag to move the picture inside its frame. Arrow keys move it, plus and minus zoom, Escape closes.`);
    box.append(fr);
    for (const [h, name] of HANDLES) { const b = d.createElement('button'); b.type = 'button'; b.className = 'lv-h'; b.dataset.h = h; b.dataset.k = 'h-' + h; b.dataset.testid = 'imgsel-h-' + h; b.setAttribute('aria-label', `Resize from the ${name}. Arrow keys resize.`); box.append(b); }
    const bar = d.createElement('div'); bar.className = 'lv-bar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Picture size and position'); bar.dataset.testid = 'imgsel-bar';
    if (sel.kind === 'block') {
      bar.append(group(d, 'Size', ...PRESETS.map(([l, w]) => btn(d, l, 'p-' + w, { pressed: m.w === w, aria: `${l} width, ${w} percent`, testid: 'imgsel-preset-' + l.toLowerCase() }))));
      bar.append(group(d, 'Width', btn(d, 'Narrower', 'w-', { text: '−' }), num(d, 'w'), btn(d, 'Wider', 'w+', { text: '+' })));
      bar.append(group(d, 'Height', btn(d, 'Shorter', 'h-', { text: '−' }), btn(d, 'Taller', 'h+', { text: '+' }), btn(d, 'Lock shape', 'lock', { pressed: lock, aria: 'Lock shape: keep the frame\'s proportions when resizing', testid: 'imgsel-lock' })));
    }
    bar.append(group(d, 'Zoom', btn(d, 'Zoom out', 'z-', { text: '−' }), num(d, 'z'), btn(d, 'Zoom in', 'z+', { text: '+' })));
    const g9 = d.createElement('span'); g9.className = 'lv-g9'; for (const [l, x, y] of GRID) g9.append(btn(d, l, `g-${x}-${y}`, { text: '', aria: `Position: ${l.toLowerCase()}`, pressed: m.x === x && m.y === y, testid: `imgsel-pos-${x}-${y}` }));
    bar.append(group(d, 'Position', g9, btn(d, 'Reset Position', 'reset', { testid: 'imgsel-reset' })));
    const file = d.createElement('input'); file.type = 'file'; file.accept = TYPES.join(','); file.className = 'lv-file'; file.tabIndex = -1; file.setAttribute('aria-hidden', 'true'); file.dataset.testid = 'imgsel-file';
    file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; if (f) take(f, sel); });
    bar.append(group(d, 'Picture', btn(d, m.has ? 'Replace picture' : 'Upload picture', 'up', { testid: 'imgsel-upload' }), file), btn(d, 'Done', 'done', { testid: 'imgsel-done', aria: 'Done: close the picture controls' }));
    box.append(bar); d.body.append(box); sync();
  }
  const num = (d, key) => { const o = d.createElement('output'); o.className = 'lv-num'; o.dataset.num = key; o.dataset.testid = 'imgsel-' + key; o.setAttribute('aria-live', 'polite'); return o; };
  function sync() {
    if (!box || !m) return;
    for (const o of box.querySelectorAll('[data-num]')) o.textContent = `${Math.round(o.dataset.num === 'w' ? m.w : m.z)}%`;
    for (const b of box.querySelectorAll('.lv-b')) {
      const k = b.dataset.k;
      if (k.startsWith('p-')) b.setAttribute('aria-pressed', String(Math.round(m.w) === +k.slice(2)));
      if (k.startsWith('g-')) { const [, x, y] = k.split('-'); b.setAttribute('aria-pressed', String(Math.round(m.x) === +x && Math.round(m.y) === +y)); b.disabled = !m.has; }
      if (k === 'lock') b.setAttribute('aria-pressed', String(lock));
      if (k === 'h-' || k === 'h+') b.disabled = lock;
      if (k === 'z-' || k === 'z+' || k === 'reset') b.disabled = !m.has;
    }
  }
  function press(k) {
    if (k === 'done') return select(null);
    if (k === 'up') { const f = box.querySelector('.lv-file'); if (f) f.click(); return; }
    if (k === 'lock') { lock = !lock; sync(); return; }
    if (k === 'reset') return change({ x: 50, y: 50, z: 100 }, k);
    if (k.startsWith('p-')) return change({ w: +k.slice(2) }, k);
    if (k.startsWith('g-')) { const [, x, y] = k.split('-'); return change({ x: +x, y: +y }, k); }
    if (k === 'w-' || k === 'w+') return change({ w: m.w + (k === 'w+' ? 5 : -5) }, k);
    if (k === 'z-' || k === 'z+') return change({ z: m.z + (k === 'z+' ? 10 : -10) }, k);
    if (k === 'h-' || k === 'h+') return change({ ratio: ratioText(clamp(ratioNum(m.ratio) * (k === 'h+' ? 1 / 1.1 : 1.1), 0.4, 6)) }, k);
  }

  // ---- selecting, dragging, keys
  function select(next) {
    if (box) { box.remove(); box = null; } sel = next; drag = null; m = null;
    if (!sel) return;
    m = read(); const d = D(), el = find(d, sel); if (!m || !el) { sel = null; m = null; return; }
    build(d); place(el); box.querySelector('.lv-frame').focus({ preventScroll: true });
  }
  function resize(h, dx, dy, el, s) {
    if (sel.kind === 'slot' || !el) { const along = (h.includes('e') ? dx : h.includes('w') ? -dx : 0) + (h.includes('s') ? dy : h.includes('n') ? -dy : 0); return { z: s.z + (along / Math.max(120, s.fw)) * 200 }; }
    const col = s.fw / (s.w / 100); let w = s.w, ratio = s.ratio;   // a block is centred, so each side moves half as far as the frame grows
    const gx = h.includes('e') ? dx : h.includes('w') ? -dx : 0, gy = h.includes('s') ? dy : h.includes('n') ? -dy : 0;
    if (lock) { const grow = gx !== 0 || (h !== 'n' && h !== 's') ? gx * 2 : gy * ratioNum(s.ratio); w = clamp(s.w + (grow / col) * 100, 20, 100); }
    else { if (gx) w = clamp(s.w + ((gx * 2) / col) * 100, 20, 100); const fw = (col * w) / 100, fh = Math.max(30, s.fh + gy); ratio = ratioText(clamp(fw / fh, 0.4, 6)); if (!gy) ratio = ratioText(clamp(fw / s.fh, 0.4, 6)); }
    return { w, ratio };
  }
  function wire(d) {
    if (wiredDoc === d) return; wiredDoc = d;
    const st = d.createElement('style'); st.textContent = CSS_TEXT; d.head.append(st);
    const hit = (t) => (t && t.closest ? t.closest('[data-slot],[data-block]') : null);
    const ref = (el) => (el.dataset.slot ? { kind: 'slot', id: el.dataset.slot } : { kind: 'block', id: el.dataset.block });
    d.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('.lv-b'); if (b && box && box.contains(b)) { e.preventDefault(); if (!b.disabled) press(b.dataset.k); return; }
      if (box && box.contains(e.target)) return;
      const el = hit(e.target); if (!el || !el.classList.contains('lv-img') || (e.target.closest('a,button,input,select,textarea') && e.target !== el)) return;
      e.preventDefault(); select(ref(el));
    }, true);
    d.addEventListener('pointerdown', (e) => {
      if (!box || !box.contains(e.target) || e.button !== 0 || e.target.closest('.lv-bar')) return;
      const el = find(d, sel), h = e.target.dataset.h; if (!el) return; const r = el.getBoundingClientRect(); e.preventDefault(); e.target.focus({ preventScroll: true });
      drag = { h: h || '', x0: e.clientX, y0: e.clientY, s: { ...m, fw: r.width, fh: r.height }, of: h ? null : overflow(el), moved: false };
      if (!h) box.querySelector('.lv-frame').classList.add('lv-drag');
      try { e.target.setPointerCapture(e.pointerId); } catch { /* not every pointer can be captured */ }
    });
    d.addEventListener('pointermove', (e) => {
      if (!drag || !m) return; const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0, el = find(d, sel); if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
      if (drag.h) Object.assign(m, resize(drag.h, dx, dy, el, drag.s));
      else if (m.has) { const { ox, oy } = drag.of; if (ox > 0.5) m.x = drag.s.x - (dx / ox) * 100; if (oy > 0.5) m.y = drag.s.y - (dy / oy) * 100; }
      m.x = clamp(m.x, 0, 100); m.y = clamp(m.y, 0, 100); m.z = clamp(m.z, 100, 400); m.w = clamp(m.w, 20, 100); apply(el);
    });
    const end = () => { if (!drag) return; const moved = drag.moved, k = drag.h ? 'h-' + drag.h : 'frame'; drag = null; const fr = box && box.querySelector('.lv-frame'); if (fr) fr.classList.remove('lv-drag'); if (moved) { refocus = k; save(); } };
    d.addEventListener('pointerup', end); d.addEventListener('pointercancel', end);
    d.addEventListener('keydown', (e) => {
      const el = hit(e.target);
      if (el && e.target === el && el.classList.contains('lv-img') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(ref(el)); return; }
      if (!box || !box.contains(e.target) || !m) return;
      if (e.key === 'Escape') { e.preventDefault(); const back = find(d, sel); select(null); if (back) back.focus({ preventScroll: true }); return; }
      const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (e.target.classList.contains('lv-frame')) {
        if (arrow && m.has) { e.preventDefault(); const st2 = e.shiftKey ? 1 : 5; change({ x: m.x + arrow[0] * st2, y: m.y + arrow[1] * st2 }, 'frame'); }
        else if ((e.key === '+' || e.key === '=') && m.has) { e.preventDefault(); change({ z: m.z + 10 }, 'frame'); } else if (e.key === '-' && m.has) { e.preventDefault(); change({ z: m.z - 10 }, 'frame'); }
      } else if (e.target.classList.contains('lv-h') && arrow) {
        e.preventDefault(); const h = e.target.dataset.h, step = e.shiftKey ? 4 : 20, tgt = find(d, sel); if (!tgt) return; const r = tgt.getBoundingClientRect();
        change(resize(h, arrow[0] * step, arrow[1] * step, tgt, { ...m, fw: r.width, fh: r.height }), 'h-' + h);
      }
    });
    // dropping a picture file onto a slot or an image block replaces its picture, in place
    let over = null; const clear = () => { if (over) over.classList.remove('lv-drop'); over = null; };
    d.addEventListener('dragover', (e) => { const el = hit(e.target) || (box && box.contains(e.target) ? find(d, sel) : null); if (!el || !e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) { clear(); return; } e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; if (over !== el) { clear(); over = el; el.classList.add('lv-drop'); } });
    d.addEventListener('dragleave', (e) => { if (!e.relatedTarget) clear(); });
    d.addEventListener('drop', (e) => { const el = over || hit(e.target); clear(); const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (!el || !f) return; e.preventDefault(); take(f, ref(el)); });
    d.defaultView.addEventListener('resize', () => place(find(d, sel)));
  }
  function take(file, to) {
    if (!TYPES.includes(file.type)) { host.say('That file is not a PNG, JPEG, WebP or GIF picture.'); return; }
    refocus = 'frame'; sel = to; host.upload(to.kind, to.id, file);
  }

  return {
    /** Called each time the page inside the canvas has been drawn: mark the pictures, and put the controls back on the selected one. */
    painted(on) {
      const d = D(); box = null; if (!d || !d.body) return;
      for (const old of d.querySelectorAll('.lv-sel')) old.remove();
      if (!on) { sel = null; return; }
      wire(d);
      for (const el of d.querySelectorAll('[data-slot],[data-block]')) { if (el.dataset.block === '') continue; el.classList.add('lv-img'); if (!el.hasAttribute('tabindex')) el.tabIndex = 0; el.title = 'Select this picture to resize or reposition it. Drop a picture file here to replace it.'; }
      if (!sel) return; m = read(); const el = find(d, sel); if (!m || !el) { sel = null; return; }
      build(d); place(el);
      const again = refocus && box.querySelector(`[data-k="${refocus}"]`); (again || box.querySelector('.lv-frame')).focus({ preventScroll: true }); refocus = '';
    },
    selected: () => sel, select, clear() { select(null); },
  };
}
