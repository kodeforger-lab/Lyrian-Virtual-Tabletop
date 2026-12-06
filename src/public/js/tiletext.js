// tiletext.js (v0.5.13): finds a staff tile's own words on the drawn page and dresses them.
// A tile's words are its title, its paragraph (cfg.body), its one-line text (cfg.line) and every piece of its list (cfg.items, one row per
// line, pieces split by "|"). Tiles draw themselves in sixty different ways, so the words are found by what they say: a piece of text on the
// page that says exactly what a field says is that field. Each is marked data-gvt="<field>". The web editor uses the marks to put the cursor
// in the words (staff/gridedit.js); every page uses them to apply the text styles staff chose (tile.tx).
import { TYPES, lines } from './tiles.js';
import { SIZES, FONTS, cssColor } from './rules/tilelook.js';

/** { field: words } for a tile record. Fields: title, cfg.body, cfg.line, items.<row>.<piece>. */
export function fieldsOf(t) {
  const out = {}, c = t.cfg || {};
  if (t.title) out.title = t.title;
  if (typeof c.body === 'string' && c.body.trim()) out['cfg.body'] = c.body; else if (((TYPES[t.type] || {}).f || []).includes('body')) out['cfg.body'] = '';
  if (typeof c.line === 'string' && c.line.trim()) out['cfg.line'] = c.line;
  lines(c.items).forEach((row, i) => row.forEach((piece, j) => { if (piece && !/^ast_[0-9a-f]{6,40}$/.test(piece)) out[`items.${i}.${j}`] = piece; }));
  return out;
}
/** Which style group a field belongs to: title, body, line or items. */
export const groupOf = (f) => (f === 'title' || f === 'head' ? 'title' : f.startsWith('items.') ? 'items' : f === 'cfg.line' ? 'line' : 'body');

// Words on a button (a tab's label, a poll's choice) count too: they are wrapped so the button itself is not what is typed into.
const SKIP = '.sr,.gv-sel,.gv-menu,select,option,textarea,input,script,style,svg,label';
/** Marks the elements in box that hold the words of texts ({ field: words }). Safe to run again after every paint. */
export function mark(box, texts, keep) {
  if (!box) return;
  box.querySelectorAll('[data-gvt]').forEach((el) => { if (el !== keep) el.removeAttribute('data-gvt'); });
  const want = new Map(); let blank = '';
  for (const [f, v] of Object.entries(texts || {})) { const k = String(v).trim(); if (!k) { blank = blank || f; continue; } if (!want.has(k)) want.set(k, []); want.get(k).push(f); }
  if (blank) { const el = [...box.querySelectorAll('p')].find((x) => !x.textContent.trim() && !x.children.length && !x.closest(SKIP)); if (el) el.setAttribute('data-gvt', blank); }
  if (!want.size) return;
  const d = box.ownerDocument, walk = d.createTreeWalker(box, 4 /* text */), found = [];
  for (let n = walk.nextNode(); n; n = walk.nextNode()) { const k = n.nodeValue.trim(); if (k && want.has(k) && n.parentElement && !n.parentElement.closest(SKIP)) found.push(n); }
  for (const n of found) {
    const q = want.get(n.nodeValue.trim()); if (!q || !q.length) continue; let el = n.parentElement;
    if (el === keep || (keep && keep.contains(n))) continue;
    if (el.hasAttribute('data-gvt')) continue;
    const alone = [...el.childNodes].every((c) => c === n || (c.nodeType === 3 && !c.nodeValue.trim()) || (c.nodeType === 1 && c.tagName === 'BR'));
    if (!alone || el === box || el.tagName === 'BUTTON') { const s = d.createElement('span'); n.replaceWith(s); s.appendChild(n); el = s; }
    el.setAttribute('data-gvt', q.shift());
  }
}

function style(el, st) {
  if (!el || !st) return; const s = el.style;
  if (st.size && SIZES[st.size] && SIZES[st.size][1]) { s.fontSize = SIZES[st.size][1]; s.lineHeight = '1.25'; }
  if (st.font && FONTS[st.font] && FONTS[st.font][1]) s.fontFamily = FONTS[st.font][1];
  const c = cssColor(st.color); if (c) s.color = c;
  if (st.align) s.textAlign = st.align;
}
/** After a page is drawn: mark each staff tile's words and apply its text styles. root is the page; tiles are the page's tile records. */
export function dress(root, tiles) {
  for (const t of tiles || []) {
    const box = root.querySelector(`[data-tile="x-${CSS.escape(String(t.id))}"]`); if (!box) continue;
    mark(box, fieldsOf(t));
    const tx = t.tx; if (!tx) continue;
    for (const el of box.querySelectorAll('[data-gvt]')) {
      const g = groupOf(el.dataset.gvt), st = tx[g]; if (!st) continue; style(el, st);
      if (g !== 'items' && st.cols > 1) { el.style.columnCount = String(st.cols); el.style.columnGap = '1.6em'; }
    }
    const it = tx.items;
    if (it && (it.cols > 1 || it.align)) {   // a list takes its columns and its line on the one box that holds all its pieces
      const els = [...box.querySelectorAll('[data-gvt^="items."]')]; let top = els[0] && els[0].parentElement;
      while (top && top !== box && !els.every((e) => top.contains(e))) top = top.parentElement;
      if (top && top !== box) { if (it.cols > 1) { top.style.display = 'block'; top.style.columnCount = String(it.cols); top.style.columnGap = '1.6em'; } if (it.align) top.style.textAlign = it.align; }
    }
  }
}
