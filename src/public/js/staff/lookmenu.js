// staff/lookmenu.js (v0.5.13): the right-click menu of the web editor's page. On a tile's words it sets that text field's size, font,
// colour, columns and line-up; on any staff tile it sets the border and the picture behind the words. It is drawn inside the page being
// edited (the frame), so it sits exactly where the pointer is. Lists: rules/tilelook.js.
import { SIZES, FONTS, COLORS, ALIGNS, COLS, BORDERS, DIMS, HEX_RE, cssColor } from '../rules/tilelook.js';

export const MENU_CSS = `
.gv-menu{position:absolute;z-index:2147483000;width:320px;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);overflow:auto;display:flex;flex-direction:column;gap:8px;padding:12px;background:#14100a;color:#f4ecd8;border:1px solid #dfb858;border-radius:10px;box-shadow:0 14px 40px rgba(0,0,0,.6);font:13px/1.35 system-ui,sans-serif;text-align:left}
.gv-menu h4{margin:0;font:600 12px/1.2 system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#f5d37a}
.gv-menu .gv-ml{font-size:12px;color:#c9c0aa;margin:2px 0 -4px}
.gv-menu .gv-mr{display:flex;flex-wrap:wrap;gap:4px}
.gv-menu button{appearance:none;min-height:30px;padding:4px 9px;border-radius:6px;border:1px solid #5a4a26;background:#201a10;color:#f4ecd8;font:inherit;cursor:pointer}
.gv-menu button:hover,.gv-menu button:focus-visible{border-color:#f5d37a;outline:none}
.gv-menu button[aria-checked="true"]{background:#dfb858;color:#14100a;border-color:#dfb858;font-weight:600}
.gv-menu button.gv-sw{width:30px;padding:0;display:inline-flex;align-items:center;justify-content:center}
.gv-menu button.gv-sw i{width:16px;height:16px;border-radius:50%;border:1px solid rgba(255,255,255,.5)}
.gv-menu input[type=color]{width:38px;height:30px;padding:0;border:1px solid #5a4a26;border-radius:6px;background:#201a10;cursor:pointer}
.gv-menu hr{border:0;border-top:1px solid #3a2f1c;margin:2px 0}
`;
const GROUP = { title: 'Title', body: 'Words', line: 'One-line text', items: 'List' };
const SW = { '': 'transparent', bright: '#fff8ee', gold: '#dfb858', teal: '#5bb5a6', red: '#e07a6a', muted: '#a89c8a' };

/** Opens the menu in document d at page point (x, y). what: { id, group?, look: { tx, border, bg } }. act(kind, value) is told each choice. */
export function openLookMenu(d, x, y, what, act) {
  closeLookMenu(d);
  const m = d.createElement('div'); m.className = 'gv-menu'; m.setAttribute('role', 'menu'); m.setAttribute('aria-label', 'Text and tile look'); m.dataset.testid = 'gv-menu';
  const row = (label, kind, opts, cur) => {
    const l = d.createElement('div'); l.className = 'gv-ml'; l.textContent = label; m.appendChild(l);
    const r = d.createElement('div'); r.className = 'gv-mr'; r.setAttribute('role', 'group'); r.setAttribute('aria-label', label);
    for (const [v, text, sw] of opts) {
      const b = d.createElement('button'); b.type = 'button'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(String(cur ?? '') === String(v))); b.dataset.testid = `gv-m-${kind}-${v || 'default'}`;
      if (sw !== undefined) { b.className = 'gv-sw'; b.setAttribute('aria-label', text); b.title = text; const i = d.createElement('i'); i.style.background = sw; b.appendChild(i); } else b.textContent = text;
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); closeLookMenu(d); act(kind, v); }); r.appendChild(b);
    }
    m.appendChild(r); return r;
  };
  const head = (t) => { const h = d.createElement('h4'); h.textContent = t; m.appendChild(h); };
  const plain = (text, kind, id) => { const b = d.createElement('button'); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.textContent = text; b.dataset.testid = 'gv-m-' + id; b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); closeLookMenu(d); act(kind, ''); }); return b; };
  const look = what.look || {};
  if (what.group) {
    const st = (look.tx || {})[what.group] || {};
    head('Text: ' + (GROUP[what.group] || what.group));
    row('Size', 'size', Object.entries(SIZES).map(([k, v]) => [k === 'm' ? '' : k, v[0]]), st.size || '');
    row('Font', 'font', Object.entries(FONTS).map(([k, v]) => [k, v[0]]), st.font || '');
    const cr = row('Colour', 'color', Object.entries(COLORS).map(([k, v]) => [k, v[0], SW[k]]), HEX_RE.test(st.color || '') ? '#' : st.color || '');
    const pick = d.createElement('input'); pick.type = 'color'; pick.value = HEX_RE.test(st.color || '') ? st.color : '#dfb858'; pick.setAttribute('aria-label', 'Any colour'); pick.title = 'Any colour'; pick.dataset.testid = 'gv-m-color-any';
    pick.addEventListener('change', () => { const v = String(pick.value).toLowerCase(); closeLookMenu(d); if (cssColor(v)) act('color', v); }); cr.appendChild(pick);
    row('Columns', 'cols', COLS.map((n) => [n === 1 ? '' : n, String(n)]), st.cols > 1 ? st.cols : '');
    row('Line up', 'align', Object.entries(ALIGNS).map(([k, v]) => [k, v]), st.align || '');
    const r = d.createElement('div'); r.className = 'gv-mr'; r.appendChild(plain('Clear this text style', 'cleartx', 'cleartx')); m.appendChild(r);
    m.appendChild(d.createElement('hr'));
  }
  head('Tile');
  row('Border', 'border', Object.entries(BORDERS).map(([k, v]) => [k, v]), look.border || '');
  const l = d.createElement('div'); l.className = 'gv-ml'; l.textContent = 'Picture behind the words'; m.appendChild(l);
  const pr = d.createElement('div'); pr.className = 'gv-mr'; pr.appendChild(plain(look.bg ? 'Change picture' : 'Choose picture', 'bgpic', 'bgpic')); if (look.bg) pr.appendChild(plain('Remove picture', 'bgoff', 'bgoff')); m.appendChild(pr);
  if (look.bg) row('Darken the picture', 'dim', DIMS.map((n) => [n, n ? n + '%' : 'None']), look.bg.dim || 0);
  const ar = d.createElement('div'); ar.className = 'gv-mr'; ar.appendChild(plain('All settings', 'settings', 'settings')); m.appendChild(ar);
  d.body.appendChild(m);
  const w = d.defaultView, W = d.documentElement.clientWidth, H = w.innerHeight;
  m.style.left = Math.max(8, Math.min(x, w.scrollX + W - m.offsetWidth - 8)) + 'px';
  m.style.top = Math.max(w.scrollY + 8, Math.min(y, w.scrollY + H - m.offsetHeight - 8)) + 'px';
  const off = (e) => { if (!m.contains(e.target)) closeLookMenu(d); };
  const key = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeLookMenu(d); return; }
    if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key)) return; e.preventDefault(); e.stopPropagation();
    const all = [...m.querySelectorAll('button,input')], i = all.indexOf(d.activeElement); all[(i + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length].focus();
  };
  d.addEventListener('pointerdown', off, true); m.addEventListener('keydown', key);
  m._off = () => { d.removeEventListener('pointerdown', off, true); };
  const first = m.querySelector('button'); if (first) first.focus({ preventScroll: true });
  return m;
}
export function closeLookMenu(d) { const m = d && d.querySelector('.gv-menu'); if (m) { if (m._off) m._off(); m.remove(); } }
