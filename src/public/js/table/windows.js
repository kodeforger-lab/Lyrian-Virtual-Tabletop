// table/windows.js: where the floating windows go. Placement is automatic and never overlaps: each window takes the first free
// spot scanning from the right edge to the left, top to bottom. A window the person has moved is "pinned" and keeps its place.
// On phones the CSS turns every window into a bottom sheet and none of this is used.
export const GAP = 10, STEP = 16, MIN_W = 240, MIN_H = 160;
export const sheetMode = () => matchMedia('(max-width:820px), (max-height:520px)').matches;

const hit = (a, b) => a.x < b.x + b.w + GAP && a.x + a.w + GAP > b.x && a.y < b.y + b.h + GAP && a.y + a.h + GAP > b.y;

/** wins: { key: {open, popped, pinned, x, y, w, h} }; area: {w, h}. Returns { key: rect } for every open floating window. */
export function placeAll(wins, order, area) {
  const out = {}, placed = [];
  const keys = order.filter((k) => wins[k] && wins[k].open && !wins[k].popped);
  const size = (k) => ({ w: Math.max(MIN_W, Math.min(wins[k].w, area.w - GAP * 2)), h: Math.max(MIN_H, Math.min(wins[k].h, area.h - GAP * 2)) });
  for (const k of keys.filter((q) => wins[q].pinned)) {
    const s = size(k);
    const r = { x: Math.max(0, Math.min(wins[k].x, area.w - s.w)), y: Math.max(0, Math.min(wins[k].y, area.h - 40)), ...s };
    out[k] = r; placed.push(r);
  }
  for (const k of keys.filter((q) => !wins[q].pinned)) {
    const s = size(k); let r = null;
    // first the normal size, then narrower, then narrower and shorter; the first free spot wins
    const tries = [s, { w: Math.max(280, Math.min(s.w, 300)), h: s.h }, { w: Math.max(280, Math.min(s.w, 300)), h: Math.max(160, Math.floor(s.h / 2)) }];
    for (const t of tries) {
      for (let x = area.w - t.w - GAP; x >= GAP && !r; x -= STEP) {
        for (let y = GAP; y + t.h <= area.h - GAP && !r; y += STEP) {
          const c = { x, y, ...t };
          if (!placed.some((p) => hit(c, p))) r = c;
        }
      }
      if (r) break;
    }
    // no free spot at all: cascade over the others rather than hide the window (the person can float, pop out or close one)
    if (!r) r = { x: Math.max(GAP, area.w - s.w - GAP - placed.length * 24), y: GAP + placed.length * 24, ...s, cramped: true };
    out[k] = r; placed.push(r);
  }
  return out;
}
