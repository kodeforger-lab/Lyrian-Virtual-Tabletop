// rules/lighting.js (v0.5.3): dynamic lighting at the game table. One set of pure functions, used by the server to decide what each
// person may be sent and by the browser to draw the dark. Nothing here invents a rule: every distance below is quoted from the rulebook
// data (0.13.3), and where the book gives no number (how far unaided eyes see at night) the owner ruled: SKY_SIGHT below.
//
// The rulebook has no chapter on vision. What it does say, word for word (QUOTES), is spread over items and abilities:
export const QUOTES = [
  { about: 'Nightstalker (key ability)', from: 'Key abilities: Nightstalker', text: 'If you already have darkvision, the range of it improves by 60ft.' },
  { about: 'Shared Darkness (key ability)', from: 'Key abilities: Shared Darkness', text: 'The range of your darkvision increases by 60ft.' },
  { about: 'Curse of Vampirism (breakthrough)', from: 'Breakthroughs: Curse of Vampirism', text: 'You also gain 60ft Darkvision.' },
  { about: 'Torch', from: 'Items: Torch', text: 'When ‘activated’, creates a light that emits light within 30 feet.' },
  { about: 'Northi Lantern', from: 'Items: Northi Lantern', text: 'The light can be easily turned on and off with the flick of a switch and provides clear and stable white light that emits up to 30 feet away.' },
  { about: 'Lumen Sphere (lantern B mod)', from: 'Items: Northi Lantern', text: 'Lumen Sphere (25 points): Increases the light emission to 60ft.' },
  { about: 'Shining Weapon (weapon A mod)', from: 'Items: Universal Weapon Mods', text: 'Shining Weapon (A mod, 10 points): Your weapon emits a bright light in a 60ft radius.' },
  { about: 'Luxflow Coating (armor A mod)', from: 'Items: Universal Armor Mods', text: 'Luxflow Coating (A mod 20 points, 600 Luxaeterna Polarity): You radiate a bright light that illuminates up to 60ft away.' },
  { about: 'Darkvision', from: 'Abilities: Darkvision (passive)', text: 'You gain 60ft darkvision, allowing you to see perfectly in the dark even without a source of light.' },
  { about: 'Nightvision', from: 'Abilities: Nightvision', text: 'As long as there is a source of weak light (even a weak moon) you do not suffer penalties to your vision due to darkness up to 120ft.' },
  { about: 'Night Vision Goggles', from: 'Items: Night Vision Goggles', text: 'Special goggles that grant the user night vision up to 120ft in addition to keeping the eyes protected from weather and impacts.' },
  { about: 'Line of sight', from: 'Rulebook: Abilities', text: 'In general, every ability that targets an ally or enemy requires you to have line of sight to that target unless it says otherwise.' },
  { about: 'Darkness (the ability)', from: 'Abilities: Darkness', text: 'In addition, any targets within the Darkness that do not have Darkvision or a similar ability that lets them see in darkness are considered Blinded 2 (nightvision does not apply).' },
  { about: 'Blinded', from: 'Keywords: Blinded', text: 'Blinded characters suffer a -X penalty to their accuracy rolls where X is the blinded value. If they are Blinded for 3 or higher, they cannot make any ranged attacks without first locating a target through another means than sight. If they are blinded for 5 or higher, they also cannot gain Sure Hit on their attacks.' },
];
// Illumination values, in feet, for equipment that casts light. Names are matched on the item, on what it counts as, and on its mods.
export const LIGHT_ITEMS = { Torch: 30, 'Northi Lantern': 30 };
export const LIGHT_MODS = { 'Lumen Sphere': 60, 'Shining Weapon': 60, 'Luxflow Coating': 60 };
export const VISION_ITEMS = { 'Night Vision Goggles': { night: 120 } };
export const PLACES = ['surface', 'enclosed'];
export const PLACE_LABEL = { surface: 'On the surface', enclosed: 'Dungeon, building or cave' };
export const SKIES = ['day', 'night', 'moon', 'full'];
export const SKY_LABEL = { day: 'Day', night: 'Night', moon: 'Low Moonlight', full: 'Full Moon' };
// The owner's ruling (2 December 2026), not from the rulebook: how far a character with no light and no special sight sees on the surface.
// Night: nothing. Low Moonlight: 30 ft. Full Moon: 90 ft. Inside a dungeon, building or cave: nothing.
export const SKY_SIGHT = { day: Infinity, night: 0, moon: 30, full: 90 };
export const unaidedFt = (l) => { const x = normLight(l); return !x.on ? Infinity : x.place === 'enclosed' ? 0 : SKY_SIGHT[x.sky]; };
// Sight a character has from what they are, not what they carry. Each line is quoted in QUOTES.
export const VISION_ABILITIES = { 'Darkvision (passive)': { dark: 60 }, Nightvision: { night: 120 }, 'Curse of Vampirism': { dark: 60 }, Nightstalker: { dark: 60, more: 60 }, 'Shared Darkness': { more: 60 } };
/** names: every ability, key ability and breakthrough name on the sheet. Returns { dark, night } in feet. */
export function abilityVision(names, base = { dark: 0, night: 0 }) {
  const has = new Set(names || []); let dark = base.dark || 0, night = base.night || 0, more = 0;
  for (const [n, v] of Object.entries(VISION_ABILITIES)) { if (!has.has(n)) continue; if (v.night) night = Math.max(night, v.night); if (v.dark && !v.more) dark = Math.max(dark, v.dark); }
  if (has.has('Nightstalker')) dark = dark > 0 ? dark + 60 : 60;   // "If you already have darkvision, the range of it improves by 60ft."
  if (has.has('Shared Darkness') && dark > 0) dark += 60;
  void more; return { dark, night };
}
/** Every name on a character's sheet that could grant sight. */
export const sheetNames = (data) => [...((data && data.abilities) || []).map((a) => a && a.name), ...((data && data.bt) || []), ...((data && data.keys) || []).map((k) => (typeof k === 'string' ? k : k && k.name))].filter(Boolean);
const MAX_FT = 600;

const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo; };
/** A scene's lighting, with every part filled in. Off unless the GM turned it on. */
export function normLight(l) {
  const x = l && typeof l === 'object' ? l : {};
  return { on: !!x.on, place: PLACES.includes(x.place) ? x.place : 'surface', sky: SKIES.includes(x.sky) ? x.sky : 'day' };
}
/** Is the scene dark? Only when dynamic lighting is on, and it is enclosed or the sky is not Day. The sky does not reach indoors. */
export const isDark = (l) => { const x = normLight(l); return x.on && (x.place === 'enclosed' || x.sky !== 'day'); };
/** "As long as there is a source of weak light (even a weak moon)": Low Moonlight on the surface, or any light burning in the scene. */
export const weakLight = (l, sources) => { const x = normLight(l); return (x.place === 'surface' && (x.sky === 'moon' || x.sky === 'full')) || (sources || []).some((s) => s.ft > 0); };

const modNames = (item) => (item.mods || []).map((m) => (typeof m === 'string' ? m : (m && (m.name || m.n)) || '')).filter(Boolean);
/** How far one inventory item throws light, in feet (0: it casts none). An item may carry its own value (homebrew equipment). */
export function itemLight(item) {
  if (!item) return 0;
  let ft = Math.max(num(item.light, 0, MAX_FT), LIGHT_ITEMS[item.name] || 0, LIGHT_ITEMS[item.as] || 0);
  for (const m of modNames(item)) ft = Math.max(ft, LIGHT_MODS[m] || 0);
  return Math.round(ft);
}
/** The light a character carries: the furthest-reaching light source among the items they have equipped. */
export function carriedLight(inv) {
  let best = { ft: 0, name: '' };
  for (const i of inv || []) { if (!i.equip) continue; const ft = itemLight(i); if (ft > best.ft) best = { ft, name: i.name }; }
  return best;
}
/** Vision a character gets from what they have equipped (the goggles). Abilities are set on the token by the GM. */
export function carriedVision(inv) {
  const out = { dark: 0, night: 0 };
  for (const i of inv || []) { if (!i.equip) continue; const v = VISION_ITEMS[i.name] || VISION_ITEMS[i.as]; if (!v) continue; const mods = modNames(i); const r = (v.night || 0) + (mods.includes('Increased Range') ? 60 : 0); if (mods.includes('Darkvision Goggles')) out.dark = Math.max(out.dark, r); else out.night = Math.max(out.night, r); }
  return out;
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// Cover and smoke (the owner's ruling): a prop marked "blocks sight" stops sight and light at the prop. What is beyond it is not seen.
// A blocker is { id, x, y, w, h, rot } in feet, centred on x,y, turned rot degrees.
function crosses(a, b, k) {
  const r = (-(k.rot || 0) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const loc = (p) => ({ x: (p.x - k.x) * c - (p.y - k.y) * s, y: (p.x - k.x) * s + (p.y - k.y) * c });
  const A = loc(a), B = loc(b), hw = k.w / 2, hh = k.h / 2; let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [[A.x, B.x - A.x, -hw, hw], [A.y, B.y - A.y, -hh, hh]]) {
    if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) return false; continue; }
    let u0 = (lo - p) / d, u1 = (hi - p) / d; if (u0 > u1) [u0, u1] = [u1, u0];
    t0 = Math.max(t0, u0); t1 = Math.min(t1, u1); if (t0 >= t1) return false;
  }
  return true;
}
/** Is the straight line from a to b free of anything that blocks sight? `skip`: the id of a blocker that is itself being looked at. */
export const clearLine = (a, b, blockers, skip) => !(blockers || []).some((k) => k.id !== skip && crosses(a, b, k));
/**
 * Can this viewer see the spot? Everything in feet.
 *   light    the scene's lighting
 *   sources  [{ x, y, ft }] every light burning in the scene (carried lights and lit props)
 *   viewer   { x, y, dark, night } the viewer's own character, or null (a spectator, or a player with no token here)
 *   p        { x, y }
 *   blockers props that block sight; skip: the id of the one being looked at
 * A lit spot is seen by everyone with a clear line to it: the light is for the whole party, from the one carrying it. Darkvision,
 * nightvision and what the moon allows are the viewer's own.
 */
export function seen(light, sources, viewer, p, blockers = [], skip = null) {
  const L = normLight(light); if (!L.on) return true;
  if (viewer && !clearLine(viewer, p, blockers, skip)) return false;
  if (!isDark(L)) return true;
  for (const s of sources || []) if (s.ft > 0 && dist(s, p) <= s.ft && clearLine(s, p, blockers, skip)) return true;
  if (!viewer) return false;
  const d = dist(viewer, p);
  if (d <= unaidedFt(L)) return true;
  if (viewer.dark > 0 && d <= viewer.dark) return true;
  if (viewer.night > 0 && d <= viewer.night && weakLight(light, sources)) return true;
  return false;
}

// Nothing in this file keeps state, reads the clock or touches the page: the same question always gets the same answer. The tables are frozen so no caller can change a rule for everyone else.
const deep = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deep); } return o; };
[QUOTES, LIGHT_ITEMS, LIGHT_MODS, VISION_ITEMS, PLACES, PLACE_LABEL, SKIES, SKY_LABEL, SKY_SIGHT, VISION_ABILITIES].forEach(deep);
