// layout.js: arranges a page's tiles on a 12 column grid from a layout record { order[], span{}, rows{}, start{}, hide[] }.
// Tile ids are stable strings ("home:open-tables", "x-t7K2" for staff tiles, "sec-s1" for section breaks), never scraped from headings.
// Section breaks are markers in the order: the tiles from a break to the next break sit on that section's backdrop (a band).
import { SEPARATORS, SCROLLS, GAPS } from './rules/tilelook.js';
import { html, raw, esc } from './ui.js';

export const emptyLayout = () => ({ order: [], span: {}, rows: {}, start: {}, off: {}, hide: [] });
export const norm = (l) => Object.assign(emptyLayout(), l || {});

export const SCOL = { none: 'transparent', panel: 'var(--surface-1)', gold: 'rgba(217,178,90,.12)', ink: 'var(--surface-deep)', teal: 'rgba(79,183,168,.14)', ember: 'rgba(217,104,74,.14)' };
export const SPAD = { none: 0, sm: 16, md: 36, lg: 72, xl: 110, xxl: 160 };
/** CSS for a section backdrop (image from an uploaded asset, darkening, colour, position, fixed). Values are whitelisted. */
export function bgCss(s) {
  const dk = Math.min(0.8, Math.max(0, (+s.dark || 0) / 100));
  const id = String(s.assetId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const pos = ['center', 'top', 'bottom'].includes(s.pos) ? s.pos : 'center';
  return `background-color:${SCOL[s.color] || SCOL.none};${id ? `background-image:linear-gradient(rgba(10,12,20,${dk}),rgba(10,12,20,${dk})),url("/api/assets/${id}");background-size:cover;background-position:${pos};background-repeat:no-repeat;${s.fixed ? 'background-attachment:fixed;' : ''}` : ''}`;
}

/**
 * tiles: [{ id, html:Safe, span?:1..12, req?:bool, label?:string }]
 * sections: [{id,name,page?,...}] (non-page ones become break markers)
 * opt: { edit } (edit shows break markers and ghosts of hidden tiles; used by the staff preview)
 * returns [{ id, sec?, html }] in display order. Hidden tiles are dropped unless opt.edit.
 */
export function arrange(tiles, layout, device, sections = [], opt = {}) {
  const L = norm(layout);
  const all = tiles.concat(sections.filter((s) => !s.page).map((s) => ({ id: 'sec-' + s.id, req: true, span: 12, sec: s })));
  const pos = (id) => { const k = L.order.indexOf(id); return k < 0 ? 1e6 : k; };
  const T = all.map((t, i) => ({ ...t, i })).sort((a, b) => pos(a.id) - pos(b.id) || a.i - b.i);
  return T.map((t) => {
    if (t.sec) return { id: t.id, sec: t.sec, html: opt.edit ? html`<div class="tile-cell secmark" data-tid="${t.id}" data-req="1" style="grid-column:1/-1"><div class="note"><b>Section break: ${t.sec.name}</b> Everything below, until the next break, sits on this backdrop.</div></div>` : '' };
    const hid = L.hide.includes(t.id) && !t.req;
    if (hid && !opt.edit) return null;
    const def = t.span || 12;
    let n = Math.min(12, Math.max(1, L.span[t.id] || def));
    if (device === 'tablet' && n < 12) n = n >= 8 ? 12 : 6;
    if (device === 'phone') n = 12;
    const st = device === 'phone' ? 0 : L.start && L.start[t.id];
    const rows = device === 'phone' ? 1 : L.rows[t.id] || 1;
    const col = st ? `${Math.min(st, 13 - n)} / span ${n}` : `span ${n}`;
    // v0.5.1: free placement. A sideways offset in columns (a fraction allowed); one column step is the cell's width plus one gap, over its span.
    const off = device === 'phone' ? 0 : Math.max(-11, Math.min(11, Number(L.off && L.off[t.id]) || 0));
    const style = `grid-column:${col};${rows > 1 ? `grid-row:span ${rows};` : ''}${off ? `transform:translateX(calc((100% + 16px) * ${Math.round(off * 100) / 100} / ${n}));` : ''}`;
    return { id: t.id, html: html`<div class="tile-cell ${hid ? 'ghost' : ''}" data-tid="${t.id}" data-req="${t.req ? '1' : ''}" data-keep="${t.keep ? '1' : ''}" data-hidden="${hid ? '1' : ''}" data-label="${t.label || ''}" data-span="${Math.min(12, Math.max(1, L.span[t.id] || def))}" data-def="${def}" data-n="${n}" data-start="${st || ''}" data-rows="${rows}" data-off="${off || ''}" style="${style}">${t.html}</div>` };
  }).filter(Boolean);
}

export function grid(children, extraClass = '') {
  return html`<div class="wrap tiled ${extraClass}">${children.map((c) => c.html)}</div>`;
}

/** Cells -> page markup: tiles before the first break sit on the page; each break starts a band. */
export function bands(cells, sections, extraClass = '') {
  const groups = [{ sec: null, cells: [] }];
  for (const c of cells) { if (c.sec) groups.push({ sec: c.sec, cells: [c] }); else groups[groups.length - 1].cells.push(c); }
  return html`${groups.map((g, i) => {
    const real = g.cells.filter((c) => !c.sec && c.html);
    if (!g.sec) return real.length || g.cells.length ? html`<div class="wrap tiled ${extraClass} ${groups.length > 1 ? 'before-band' : ''}">${g.cells.map((c) => c.html)}</div>` : '';
    if (!real.length && !g.cells.some((c) => c.html)) return '';
    const pad = SPAD[g.sec.pad] ?? SPAD.md, gap = GAPS[g.sec.gap] ? GAPS[g.sec.gap][1] : 0, tall = g.sec.tall ? 'tall' : '', st = `${bgCss(g.sec)}--sec-pad:${pad}px${gap && !SEPARATORS[g.sec.sep] ? `;margin-top:${gap}px` : ''}`;
    // v0.5.14: the separator staff chose for this section break, drawn just above the band
    const sep = SEPARATORS[g.sec.sep] && g.sec.sep ? html`<div class="secsep sep-${g.sec.sep}" role="separator" data-testid="secsep-${g.sec.id}" style="${gap ? `margin:${Math.round(gap / 2)}px 0` : ''}"></div>` : '';
    return g.sec.width === 'box'
      ? html`${sep}<div class="wrap secbox-wrap"><div class="secband box ${tall}" style="${st}" data-sec="${g.sec.id}"><div class="tg">${g.cells.map((c) => c.html)}</div></div></div>`
      : html`${sep}<div class="secband ${tall}" style="${st}" data-sec="${g.sec.id}"><div class="wrap tiled">${g.cells.map((c) => c.html)}</div></div>`;
  })}`;
}
/** The page-wide background section (page:true) as inline style for #view. */
export const pageBg = (sections) => { const s = (sections || []).find((x) => x.page); return s ? bgCss(s) : ''; };

/** v0.5.15: the mark staff chose for a page's scroll pips ('' for none). */
export const pageScroll = (sections) => { const s = (sections || []).find((x) => x.page); return s && SCROLLS[s.scroll] && s.scroll ? s.scroll : ''; };
let pips = null, pipSig = '', pipList = [];
const pipSpot = (it) => (it.top ? null : document.querySelector(it.sel));
function pipNow() {
  if (!pips) return; const line = window.innerHeight * 0.4; let cur = 0;
  pipList.forEach((it, i) => { const el = pipSpot(it); if (el && el.getBoundingClientRect().top <= line) cur = i; });
  if (window.scrollY < 8) cur = 0;
  [...pips.children].forEach((b, i) => { if (i === cur) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
}
/**
 * Scroll pips for the page being shown: one for the top of the page and one for each named section (root is the page; sections its
 * section list). Where a page has no named sections, its titled tiles stand in. Called after every paint; k = '' takes them off.
 */
export function setPagePips(k, root, sections) {
  const list = [];
  if (k && root) {
    for (const s of (sections || []).filter((x) => !x.page && x.name)) if (root.querySelector(`[data-sec="${CSS.escape(s.id)}"]`)) list.push({ name: s.name, sel: `[data-sec="${CSS.escape(s.id)}"]` });
    if (!list.length) for (const el of [...root.querySelectorAll('.ctile[data-tile]')].slice(0, 12)) { const h = el.querySelector('h2:not(.sr)'); if (h && h.textContent.trim()) list.push({ name: h.textContent.trim().slice(0, 40), sel: `[data-tile="${CSS.escape(el.dataset.tile)}"]` }); }
    if (list.length) list.unshift({ name: 'Top', top: true });
  }
  const sig = k + '|' + list.map((x) => x.name + x.sel).join('|');
  if (sig === pipSig && !!pips === !!list.length) { pipNow(); return; }
  pipSig = sig; pipList = list;
  if (!list.length) { if (pips) { pips.remove(); pips = null; } return; }
  if (!pips) { pips = document.createElement('nav'); pips.setAttribute('aria-label', 'Sections of this page'); pips.dataset.testid = 'pips'; document.body.appendChild(pips); window.addEventListener('scroll', pipNow, { passive: true }); window.addEventListener('resize', pipNow); }
  pips.className = 'pips sc-' + k; pips.textContent = '';
  const calm = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
  list.forEach((it) => {
    const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', it.name); b.dataset.name = it.name;
    b.addEventListener('click', () => { const el = pipSpot(it); if (it.top) window.scrollTo({ top: 0, behavior: calm() }); else if (el) el.scrollIntoView({ behavior: calm(), block: 'start' }); });
    pips.appendChild(b);
  });
  pipNow();
}
