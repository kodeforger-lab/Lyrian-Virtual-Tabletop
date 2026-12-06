// table/layout.js (0.4.0): the Open Map table. The map fills the screen and everything else is a floating panel each person arranges.
// This module knows which panels each role has, their smallest sizes, the starting presets (Default, Combat, Minimal), how a saved place is
// kept (anchored to the nearest corner, so a panel stays put when the window changes size), snapping, and loading and saving a layout.
// Layouts are saved to the account per table (PUT /table/my-layout); the GM's own arrangement can become the players' starting layout.

/** Every panel, in the order its z-index starts. Names are what the title bar and Table settings say. */
export const PANEL_NAMES = {
  tools: 'Tools', order: 'Turn order', chat: 'Chat', quick: 'Quick bar', units: 'Units', gm: 'GM controls', sheet: 'Character sheet',
  party: 'Party', scenes: 'Scenes', zoom: 'Zoom', comp: 'Compendium', journal: 'Journal', gmj: 'GM journal', rules: 'Rulebook', insp: 'Inspector', exp: 'Expedition',
};
/** The expedition planner's own panels (v0.5.5): only shown while planning, never in the tools or settings lists. */
export const PLAN_PANELS = ['insp', 'exp'];
export const PANEL_IDS = Object.keys(PANEL_NAMES);
/** Panels that can also open in their own browser window (table-window.html already draws these three). */
export const POPPABLE = ['sheet', 'gm', 'order'];
export const ROLE_PANELS = {
  gm: ['tools', 'order', 'chat', 'units', 'gm', 'sheet', 'party', 'scenes', 'zoom', 'comp', 'journal', 'gmj', 'rules', 'insp', 'exp'],
  player: ['tools', 'order', 'chat', 'quick', 'sheet', 'zoom', 'comp', 'journal', 'rules'],
  spectator: ['tools', 'order', 'chat', 'party', 'zoom', 'comp', 'rules'],
};
/** The smallest a panel may be (width, height). */
export const MINS = {
  tools: [64, 120], order: [260, 90], chat: [260, 240], quick: [300, 150], units: [300, 220], gm: [300, 220], sheet: [300, 220],
  party: [240, 80], scenes: [240, 80], zoom: [200, 60], comp: [300, 240], journal: [300, 220], gmj: [260, 200], rules: [300, 240], insp: [320, 300], exp: [300, 260],
};
/** Where a panel opens when it was closed in the preset: a sensible size, left of the chat. */
const OPEN_AT = {
  tools: [64, 480], order: [460, 150], chat: [340, 560], quick: [600, 190], units: [380, 420], gm: [380, 520], sheet: [380, 560],
  party: [420, 110], scenes: [420, 110], zoom: [300, 96], comp: [420, 520], journal: [420, 460], gmj: [360, 400], rules: [460, 520], insp: [360, 640], exp: [340, 460],
};
const M = 12; // the gap to the screen edge and between neighbours

/** A preset for a role on an area. Each panel: {open, min, x, y, w, h, ax, ay}: x, y are measured from the anchored edges. */
export function preset(role, name, area) {
  const W = Math.max(640, area.w), H = Math.max(420, area.h), chatW = Math.min(340, Math.round(W * 0.28)), right = M + chatW + M;
  const p = {}, put = (k, ax, ay, x, y, w, h, extra = {}) => { p[k] = { open: true, min: false, x, y, w, h, ax, ay, ...extra }; };
  put('chat', 'r', 't', M, M, chatW, H - 2 * M);
  if (role === 'gm') {
    const tw = name === 'minimal' ? 64 : 116, left = M + tw + M;
    put('tools', 'l', 't', M, M, tw, Math.min(H - 2 * M, tw > 64 ? 560 : 900));
    if (name === 'combat') put('order', 'l', 't', left, M, W - left - right, 116); else put('order', 'l', 't', left, M, 460, 150, { min: name === 'minimal' });
    const top = name === 'combat' ? M + 116 + M : M, gmH = Math.round((H - top - M) * 0.58);
    if (name !== 'minimal') {
      put('gm', 'r', 't', right, top, 380, gmH, { min: name === 'combat' });
      put('units', 'r', 't', right, top + (name === 'combat' ? 44 : gmH) + M, 380, H - top - (name === 'combat' ? 44 : gmH) - 2 * M);
      put('party', 'l', 'b', left, M, Math.min(420, W - left - right - 380 - M), 110);
    }
    put('zoom', 'l', 'b', left, name === 'minimal' ? M : M + 110 + M, 300, 96);
  } else if (role === 'player') {
    const left = M + 64 + M;
    put('tools', 'l', 't', M, M, 64, Math.min(H - 2 * M, 620));
    if (name === 'combat') put('order', 'l', 't', left, M, W - left - right, 116); else put('order', 'l', 't', left, M, 460, 150, { min: name === 'minimal' });
    const qw = Math.max(MINS.quick[0], Math.min(720, W - left - right - (name === 'minimal' ? 0 : 380 + M)));
    put('quick', 'l', 'b', left, M, qw, 236);
    if (name !== 'minimal') put('sheet', 'r', 't', right, name === 'combat' ? M + 116 + M : M, 380, H - (name === 'combat' ? 116 + 3 * M : 2 * M), { min: name === 'combat' });
    if (name !== 'minimal') put('zoom', 'l', 'b', left, M + 236 + M, 300, 96);
  } else {
    const left = M + 64 + M;
    put('tools', 'l', 't', M, M, 64, 300);
    if (name === 'combat') put('order', 'l', 't', left, M, W - left - right, 116); else put('order', 'l', 't', left, M, 460, 150, { min: name === 'minimal' });
    if (name !== 'minimal') { put('party', 'l', 'b', left, M, Math.min(640, W - left - right), 110); put('zoom', 'r', 'b', right, M, 300, 96); }
  }
  if (role === 'gm') { put('insp', 'r', 't', M, M, 360, H - 2 * M, { open: false }); put('exp', 'r', 't', M, M, 340, Math.min(480, H - 2 * M), { open: false }); }
  for (const k of ROLE_PANELS[role]) if (!p[k]) p[k] = { open: false, min: false, x: M + 140, y: M + 60, w: OPEN_AT[k][0], h: OPEN_AT[k][1], ax: 'l', ay: 't' };
  return p;
}

/** The panel's box on the screen now, from its anchored place, kept inside the area and at least its smallest size. */
export function rectOf(k, s, area) {
  const [mw, mh] = MINS[k] || [200, 100];
  const w = Math.max(mw, Math.min(s.w || OPEN_AT[k][0], area.w)), h = Math.max(mh, Math.min(s.h || OPEN_AT[k][1], area.h));
  let x = s.ax === 'r' ? area.w - w - (s.x || 0) : (s.x || 0), y = s.ay === 'b' ? area.h - h - (s.y || 0) : (s.y || 0);
  x = Math.max(0, Math.min(x, area.w - Math.min(w, area.w))); y = Math.max(0, Math.min(y, area.h - (s.min ? 40 : Math.min(h, area.h))));
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}
/** The saved form of a box: anchored to the nearest corner, so it keeps that distance when the window changes size. */
export function anchorOf(r, area) {
  const ax = r.x + r.w / 2 > area.w / 2 ? 'r' : 'l', ay = r.y + r.h / 2 > area.h / 2 ? 'b' : 't';
  return { ax, ay, x: Math.round(ax === 'r' ? area.w - r.x - r.w : r.x), y: Math.round(ay === 'b' ? area.h - r.y - r.h : r.y), w: Math.round(r.w), h: Math.round(r.h) };
}
/** Snapping while dragging: to the area's edges (12 px in) and 8 px from the edges of other open panels, within 12 px. */
export function snapRect(r, others, area) {
  const G = 8, S = 12; let { x, y } = r, hit = false;
  if (Math.abs(x - M) < S) { x = M; hit = true; } if (Math.abs(area.w - (x + r.w) - M) < S) { x = area.w - r.w - M; hit = true; }
  if (Math.abs(y - M) < S) { y = M; hit = true; } if (Math.abs(area.h - (y + r.h) - M) < S) { y = area.h - r.h - M; hit = true; }
  for (const o of others) {
    const ovY = y < o.y + o.h && y + r.h > o.y, ovX = x < o.x + o.w && x + r.w > o.x;
    if (ovY && Math.abs(x - (o.x + o.w + G)) < S) { x = o.x + o.w + G; hit = true; }
    if (ovY && Math.abs(x + r.w - (o.x - G)) < S) { x = o.x - G - r.w; hit = true; }
    if (ovX && Math.abs(y - (o.y + o.h + G)) < S) { y = o.y + o.h + G; hit = true; }
    if (ovX && Math.abs(y + r.h - (o.y - G)) < S) { y = o.y - G - r.h; hit = true; }
  }
  return { x, y, hit };
}

/** The panels state for this person: their saved layout, else the GM's starting layout (players and spectators), else the role preset. */
export function initialPanels(role, snap, area) {
  const base = preset(role, 'default', area), mine = snap.myLayout && snap.myLayout.panels, gmStart = role !== 'gm' && snap.layout && snap.layout.panels;
  const from = mine || gmStart || null, out = {};
  for (const k of ROLE_PANELS[role]) {
    const b = base[k], s = from && from[k] ? { ...b, ...from[k] } : b;
    out[k] = { open: !!s.open, min: !!s.min, pin: !!s.pin, x: s.x, y: s.y, w: s.w, h: s.h, ax: s.ax || 'l', ay: s.ay || 't', z: 0, popped: false };
  }
  return { panels: out, preset: (snap.myLayout && snap.myLayout.preset) || 'default', lock: !!(snap.myLayout && snap.myLayout.lock), fromGm: !mine && !!gmStart };
}
/** What is saved: only the places, sizes and states (never pop-out or stacking order). */
export const savable = (panels) => Object.fromEntries(Object.entries(panels).map(([k, s]) => [k, { open: !!s.open, min: !!s.min, pin: !!s.pin, x: Math.round(s.x || 0), y: Math.round(s.y || 0), w: Math.round(s.w || 0), h: Math.round(s.h || 0), ax: s.ax || 'l', ay: s.ay || 't' }]));
