// table/ctxmenu.js (v0.5.7): the right-click menu on the tabletop, for the GM and for players, and the fog tool's options (brush or
// area select, brush size). The menu only offers what its buttons elsewhere already do; the server still decides who may do each thing.
// It opens on right click, on a long press, and from the keyboard (the Menu key or Shift+F10 on a focused token or prop).
import { html, raw, confirmDialog, toast } from '../ui.js';
import { store, ui, snap, activeScene, isGm } from './context.js';
import { tokenDialog, addTokenAt } from './dialogs.js';
import { openProp } from './props.js';
import { openWin } from './winctl.js';

const call = async (m, p, b) => { try { return await store.call(m, p, b); } catch (e) { toast(e.message, 'error'); return null; } };
const E = encodeURIComponent;
const TOOLS = [['select', 'Move'], ['draw', 'Draw'], ['line', 'Line'], ['erase', 'Eraser'], ['measure', 'Measure']];
const GM_TOOLS = [['fogcover', 'Hide with fog'], ['fogreveal', 'Reveal fog'], ['zone', 'Zone']];
const SEARCH = ['Perception', 'Roguecraft', 'Magic'];
let menu = null, back = null;
export function closeMenu() { if (menu) { menu.remove(); menu = null; removeEventListener('pointerdown', outside, true); removeEventListener('keydown', keys, true); if (back && back.isConnected) back.focus(); back = null; } }
const outside = (e) => { if (menu && !menu.contains(e.target)) closeMenu(); };
function keys(e) {
  if (!menu) return; const rows = [...menu.querySelectorAll('[role="menuitem"]')], i = rows.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); rows[(i + 1) % rows.length].focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); rows[(i - 1 + rows.length) % rows.length].focus(); }
  else if (e.key === 'Home') { e.preventDefault(); rows[0].focus(); } else if (e.key === 'End') { e.preventDefault(); rows[rows.length - 1].focus(); }
  else if (e.key === 'Tab') closeMenu();
}
/** groups: [[heading, [[label, fn, { on, danger }]]]]. Drawn as a small list at x, y, kept on the screen. */
function show(x, y, title, groups, from) {
  closeMenu(); back = from || null;
  menu = document.createElement('div'); menu.className = 'ctxmenu'; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', title); menu.dataset.testid = 'ctx-menu';
  const acts = [];
  menu.innerHTML = html`<div class="ctxtitle">${title}</div>${groups.filter((g) => g[1].length).map(([head, rows]) => html`${head ? html`<div class="ctxhead" role="presentation">${head}</div>` : ''}${rows.map(([label, fn, o = {}]) => { acts.push(fn); return html`<button type="button" role="menuitem" class="ctxrow ${o.danger ? 'danger' : ''}" data-i="${acts.length - 1}" ${raw(o.on ? 'aria-current="true"' : '')}>${label}</button>`; })}`)}`.toString();
  menu.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (!b) return; const fn = acts[+b.dataset.i]; closeMenu(); fn(); });
  menu.addEventListener('contextmenu', (e) => e.preventDefault());
  document.body.appendChild(menu);
  const r = menu.getBoundingClientRect(); menu.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`; menu.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
  addEventListener('pointerdown', outside, true); addEventListener('keydown', keys, true);
  menu.querySelector('[role="menuitem"]').focus();
}
/** Install on the table's root. `render` redraws the page. */
export function installContextMenu(root, render) {
  const tool = (t) => () => { ui.tool = t; ui.sel = ''; render(); };
  const toolRows = (list) => list.map(([t, label]) => [label, tool(t), { on: ui.tool === t }]);
  root.addEventListener('contextmenu', (e) => {
    const area = e.target.closest && e.target.closest('#mapscroll'); if (!area || !snap()) return;
    const role = snap().me.role; if (role === 'spectator') return;
    const sc = activeScene(); if (!sc) return; e.preventDefault();
    const tokEl = e.target.closest('.tok[data-tid]'), propEl = e.target.closest('.mprop[data-pid]'), from = tokEl || propEl || null;
    const box = from ? from.getBoundingClientRect() : null, x = e.clientX || (box ? box.left + box.width / 2 : 200), y = e.clientY || (box ? box.top + box.height / 2 : 200);
    const m = area.querySelector('.map'), mr = m ? m.getBoundingClientRect() : null, k = mr ? mr.width / m.offsetWidth : 1;
    const at = mr ? { x: Math.max(0, Math.round((x - mr.left) / k)), y: Math.max(0, Math.round((y - mr.top) / k)) } : { x: 0, y: 0 };
    const gm = isGm(), me = snap().me;
    const mine = sc.tokens.find((t) => t.characterId && t.characterId === me.characterId);
    const search = !gm && mine ? SEARCH.map((s) => [`Search around your token: ${s}`, async () => { const r = await call('POST', `/scenes/${E(sc.id)}/props/search`, { skill: s }); if (r) { await store.reload(); toast(r.found.length ? `You find ${r.found.map((p) => p.name).join(', ')}. Only you can see ${r.found.length === 1 ? 'it' : 'them'}.` : 'You find nothing.'); render(); } }]) : [];
    if (tokEl) {
      const t = sc.tokens.find((q) => q.id === tokEl.dataset.tid); if (!t) return;
      if (gm) return show(x, y, t.name, [['', [['Open this token', () => { ui.sel = t.id; tokenDialog(t.id); }],
        [t.hidden ? 'Show to players' : 'Hide from players', async () => { if (await call('PATCH', `/tokens/${E(t.id)}`, { hidden: !t.hidden })) render(); }],
        ['Remove from the map', async () => { if (await confirmDialog({ title: `Remove ${t.name}?`, text: 'The token leaves the map. A character keeps its sheet.', yes: 'Remove', danger: true }) && await call('DELETE', `/tokens/${E(t.id)}`)) render(); }, { danger: true }]]]], tokEl);
      if (t.characterId && t.characterId === me.characterId) return show(x, y, t.name, [['', [['Open your character sheet', () => openWin('sheet')]]], ['Search', search]], tokEl);
    }
    if (propEl) {
      const p = (sc.props || []).find((q) => q.id === propEl.dataset.pid); if (!p) return;
      if (gm) return show(x, y, p.name, [['', [['Open this prop', () => openProp(p.id, render)],
        [p.hidden ? 'Show to players' : 'Hide from players', async () => { const r = await call('PATCH', `/props/${E(p.id)}`, { hidden: !p.hidden }); if (r) { await store.reload(); render(); } }],
        ['Remove from the map', async () => { if (await confirmDialog({ title: `Remove ${p.name}?`, text: 'This copy and what is inside it are removed from the map. The entry stays.', yes: 'Remove', danger: true }) && await call('DELETE', `/props/${E(p.id)}`)) { await store.reload(); render(); } }, { danger: true }]]]], propEl);
      return show(x, y, p.name, [['', [['Use it', () => openProp(p.id, render)]]], ['Search', search]], propEl);
    }
    if (gm) return show(x, y, 'Map', [['Here', [['Place from the compendium here', () => { ui.placeAt = { sceneId: sc.id, ...at }; openWin('comp'); toast('Choose what to place: press the place button beside it in the Compendium.'); render(); }], ['New blank token here', () => addTokenAt(at)]]], ['Tools', toolRows([...TOOLS, ...GM_TOOLS])]]);
    return show(x, y, 'Map', [['Tools', toolRows(TOOLS)], ['Search', search]]);
  });
}
/** The fog tool's options, shown over the map while a fog tool is picked: paint with a brush, or drag out an area; and how wide the brush is. */
export function fogOptions() {
  if (!isGm() || (ui.tool !== 'fogcover' && ui.tool !== 'fogreveal')) return '';
  const mode = ui.fogMode || 'brush', size = ui.fogSize || 1;
  return html`<div class="toolopts" data-testid="fog-opts" role="group" aria-label="Fog tool"><b>${ui.tool === 'fogcover' ? 'Hide with fog' : 'Reveal fog'}</b>
    <div class="seg" role="group" aria-label="How to paint">${[['brush', 'Brush'], ['area', 'Area select']].map(([k, l]) => html`<button type="button" data-act="fogmode" data-v="${k}" aria-pressed="${String(mode === k)}" data-testid="fog-${k}">${l}</button>`)}</div>
    ${mode === 'brush' ? html`<div class="seg" role="group" aria-label="Brush size in squares">${[1, 2, 3, 5].map((n) => html`<button type="button" data-act="fogsize" data-v="${n}" aria-pressed="${String(size === n)}" data-testid="fog-size-${n}">${n}</button>`)}</div><span class="sub">squares wide</span>` : html`<span class="sub">Drag a rectangle.</span>`}</div>`;
}
export const fogActions = (render) => ({ click: { fogmode(el) { ui.fogMode = el.dataset.v; render(); }, fogsize(el) { ui.fogSize = +el.dataset.v; render(); } } });
