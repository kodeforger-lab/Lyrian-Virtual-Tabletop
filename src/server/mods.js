// server/mods.js: the mods the rulebook lists for each piece of equipment, read from the official item wording when it is loaded.
//   - an item's own mods are the lines in its own wording:   "- Chain Links (25 points): Increases the block gained from this armor by 4."
//   - the "Universal Weapon / Armor / Artifice Mods" entries list mods that fit every item of that kind (armor: not shields or plates;
//     artifice weapons take the Artifice list). Alloy and Flamellon mods inside them name what they need ("Arcanium", "600 Salachar Polarity").
// A mod is active on an item when its name is in the item's `mods` list. Only the GM sets that list (see routes/table/characters.js).
// What a mod does to Block is read from its own wording (blockEffect). Every other effect stays official wording on the sheet: the app shows it, it does not guess it.
import { official, nameKey } from './data/official.js';

export const UNIVERSAL = { weapon: 'Universal Weapon Mods', armor: 'Universal Armor Mods', artifice: 'Universal Artifice Mods' };

/** Which universal list fits this official item: 'weapon', 'armor', 'artifice' or ''. */
export function universalKind(it) {
  if (!it) return '';
  if (it.type === 'Equipment' && it.subType === 'Armor' && /^armor \(/i.test(it.name)) return 'armor';
  if (it.type === 'Equipment' && /weapon/i.test(it.subType || '')) return 'weapon';
  if (it.type === 'Artifice') return 'artifice';
  return '';
}

/** What a mod's own wording does to the Block value: { delta } a number to add, { zero } the armor gives nothing, { manual } read it, or {}. */
export function blockEffect(text) {
  const body = String(text || '');
  const inc = /increases the block gained from this armor by (\d+)/i.exec(body), lose = /lose (\d+) guard and (\d+) block/i.exec(body);
  if (inc) return { delta: +inc[1] };
  if (lose) return { delta: -+lose[2] };
  if (/no guard\/block bonus/i.test(body) || /does not gain an increased guard/i.test(body)) return { zero: true };
  if (/you still receive the normal bonus/i.test(body)) return {};
  if (/\bblock\b[^.]*\b(bonus|increase|reduce|\+\d)|\b(bonus|increase|reduce|\+\d)[^.]*\bblock\b/i.test(body)) return { manual: true };
  return {};
}

const SLOT = /^(A|B|C|Frame)\s+mods?\s*:?\s*$/i;
const slotOf = (s) => (/^frame/i.test(s) ? 'Frame' : String(s).toUpperCase());
// "- Name (25 points): wording"   and   "- Name (B mod, 80 points, 4000 Salachar Polarity): wording" (the official lists are a little uneven: "(A mod 35, 1000 X Polarity)")
const PLAIN = /^-\s+(.+?)\s*\((\d+)\s*points?\)\s*:\s*(.*)$/i;
const TAGGED = /^-\s+(.+?)\s*\((A|B|C|Frame)\s*mod\b[ ,.]*(\d+)\s*(?:points?)?\s*[,.]?\s*([^)]*)\)\s*:\s*(.*)$/i;

/** Every mod line in one item's wording, in order: [{ name, points, slot, needs, text }]. */
export function readMods(text) {
  const out = []; let slot = '', section = '', head = '';
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim(); if (!line || line === '-') continue;
    let m;
    if ((m = SLOT.exec(line.replace(/^-\s*/, '')))) { slot = slotOf(m[1]); continue; }
    if ((m = /^(Base|Alloy|Flamellon) Mods\s*:?\s*$/i.exec(line))) { section = m[1].toLowerCase(); slot = ''; head = ''; continue; }
    if ((m = TAGGED.exec(line))) {
      const needs = m[4].trim() ? m[4].trim().replace(/\s+/g, ' ') : (section === 'alloy' && head ? `${head} alloy` : '');
      out.push({ name: m[1].trim(), points: +m[3], slot: slotOf(m[2]), needs, text: m[5].trim() });
      continue;
    }
    if ((m = PLAIN.exec(line))) { out.push({ name: m[1].trim(), points: +m[2], slot, needs: '', text: m[3].trim() }); continue; }
    if ((section === 'alloy' || section === 'flamellon') && (m = /^-\s+([^():]+?)\s*(?:\([^)]*\))?\s*:?\s*$/.exec(line))) head = m[1].trim();
  }
  return out;
}

let last = null, byKey = new Map(), universal = {}, catalogue = [];

function build() {
  const o = official(); byKey = new Map(); universal = {}; catalogue = [];
  const named = new Map(o.items.map((i) => [i.name, i]));
  for (const [k, title] of Object.entries(UNIVERSAL)) { const it = named.get(title); universal[k] = it ? readMods(it.text).map((x) => ({ ...x, from: title })) : []; }
  for (const it of o.items) {
    if (it.type === 'Crafting') continue;
    const own = readMods(it.text).map((x) => ({ ...x, from: it.name })), u = universalKind(it);
    const all = [...own, ...(u ? universal[u] : [])].map((x) => ({ ...x, fx: blockEffect(x.text) }));
    byKey.set(nameKey(it.name), { item: it, own: all.filter((x) => x.from === it.name), universal: u, all });
    catalogue.push(it.name);
  }
  last = o;
}
const ready = () => { if (official() !== last) build(); };

/** The official item with this name (any type except the crafting lists), or null. */
export const officialItem = (name) => { ready(); const e = byKey.get(nameKey(name || '')); return e ? e.item : null; };

/** Every mod that can be put on this official item: its own and the universal ones that fit. [] when none or unknown. */
export const attachable = (name) => { ready(); const e = byKey.get(nameKey(name || '')); return e ? e.all : []; };

/** A mod of this item by name, or undefined. */
export const modOf = (itemName, modName) => attachable(itemName).find((m) => m.name === modName);

/** The active mod names of an item as stored: `mods`, or the single `mod` an older save used. */
export const itemMods = (it) => (it && Array.isArray(it.mods) ? it.mods : it && it.mod ? [it.mod] : []);

const burdenOf = (it) => { const n = parseInt(it && it.burden, 10); return Number.isFinite(n) ? Math.max(0, Math.min(99, n)) : 0; };
export { burdenOf };

/** What the compendium Equipment tab and the GM shop show: every official item except the crafting lists, plus each universal list once. */
export function equipmentCatalogue() {
  ready(); const o = official();
  const items = catalogue.map((n) => { const e = byKey.get(nameKey(n)), it = e.item; return { name: it.name, type: it.type, subType: it.subType || '', cost: it.cost || '', burden: it.burden || '', text: it.text || '', universal: e.universal, mods: e.own.map(({ from, ...m }) => m) }; });
  return { version: o.version, items, universal: Object.fromEntries(Object.entries(universal).map(([k, list]) => [k, { title: UNIVERSAL[k], mods: list.map(({ from, ...m }) => ({ ...m, fx: blockEffect(m.text) })) }])) };
}
