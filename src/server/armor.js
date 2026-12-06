// server/armor.js: the Armor Block Value of a character, looked up from the official item entries (never typed into the app by hand).
// A character's items can be marked Equipped. An equipped armor or shield is matched to its official entry ("Armor (Medium)", "Shield",
// "Shield (Great)", "Armor Plates", "Armor (Clothing)") and the mods the GM made active on it are added. The numbers are read from the official
// wording itself when the data is loaded, so a new rulebook version changes them without a code change:
//   "Increases your Guard by 2 and your Block by 8 ..."            -> armor: 8
//   "Gives a +4 Shield bonus to your Block."                        -> shield: 4
//   "When taking the Block action, this Shield bonus is increased to 8." -> great shield: 8
//   "Gives the armor ... +1 Guard (and +2 block) ..."               -> armor plates: 2
//   Mods (server/mods.js): "Increases the block gained from this armor by 4." (+4), "lose 1 guard and 2 block" (-2), "no guard/block bonus" (the armor gives 0).
// A mod that mentions Block in any other way (for example a bonus that only lasts until your next turn) is not added up; the app says so.
// Every equipped item of any kind (weapons, artifice, ...) lists its active mods in `active`, with the official wording.
import { official, nameKey } from './data/official.js';
import { attachable, officialItem, itemMods } from './mods.js';

let lastOfficial = null, table = new Map();

const kindOf = (name) => (/^armor plates$/i.test(name) ? 'plates' : /^shield \(great\)$/i.test(name) ? 'greatshield' : /^shield$/i.test(name) ? 'shield' : /^armor\b/i.test(name) ? 'armor' : '');

function build() {
  const o = official(); table = new Map();
  for (const it of o.items || []) {
    const kind = kindOf(it.name); if (!kind) continue;
    const t = it.text || ''; let base = 0, ok = true;
    if (kind === 'armor') { const m = /your Block by (\d+)/i.exec(t); base = m ? +m[1] : 0; ok = !!m || /does not provide any bonuses/i.test(t); }
    else if (kind === 'shield') { const m = /\+(\d+) Shield bonus to your Block/i.exec(t); base = m ? +m[1] : 0; ok = !!m; }
    else if (kind === 'greatshield') { const m = /Shield bonus is increased to (\d+)/i.exec(t); base = m ? +m[1] : 0; ok = !!m; }
    else if (kind === 'plates') { const m = /\(and \+(\d+) block\)/i.exec(t); base = m ? +m[1] : 0; ok = !!m; }
    table.set(nameKey(it.name), { name: it.name, kind, base, ok });
  }
  lastOfficial = o;
}
const entries = () => { if (official() !== lastOfficial) build(); return table; };

/** The official armor, shield and plate entries, with every mod that fits them. */
export function armorChoices() {
  return [...entries().values()].map((e) => ({ name: e.name, kind: e.kind, block: e.base, mods: attachable(e.name).map((m) => ({ name: m.name, points: m.points, slot: m.slot, block: m.fx.zero ? 'none' : m.fx.delta || 0, manual: !!m.fx.manual })) }));
}

/** Which official item this item counts as: what was chosen for it, or its own name when that is an official name. '' when none. */
export const countsAs = (item) => { const it = officialItem((item && (item.as || item.name)) || ''); return it ? it.name : ''; };

/** Can an item with this official name be marked Equipped? Armor, shields and plates always; anything else when the rulebook lists mods for it. */
export const equippable = (name) => { const it = officialItem(name); return !!it && (!!kindOf(it.name) || attachable(it.name).length > 0); };

/** The equipment slot an official item takes: 'armor', 'shield', 'plates', or '' (no limit). Equipping a second item of a slot puts the first away. */
export const slotOf = (name) => { const k = kindOf(name || ''); return k === 'greatshield' || k === 'shield' ? 'shield' : k; };

/**
 * The Armor Block Value from the items marked Equipped (and the typed extra, if any).
 * Returns { total, extra, parts: [{ what, value }], notes: [], active: [{ item, mods: [{ name, slot, points, text, effect }] }] }.
 * Only one armor and one shield count; armor plates do not stack.
 */
export function armorBlock(sheet) {
  const t = entries(), parts = [], notes = [], active = [];
  const extra = Math.max(0, Math.min(99, Math.round(+(sheet && sheet.armor)) || 0));
  const on = ((sheet && sheet.inv) || []).filter((i) => i && i.equip).map((i) => ({ item: i, name: countsAs(i) })).filter((x) => x.name).map((x) => ({ ...x, e: t.get(nameKey(x.name)) }));
  const armor = on.find((x) => x.e && x.e.kind === 'armor'), shield = on.find((x) => x.e && (x.e.kind === 'shield' || x.e.kind === 'greatshield')), plates = on.find((x) => x.e && x.e.kind === 'plates');
  const modsOf = (x) => itemMods(x.item).map((n) => attachable(x.name).find((m) => m.name === n)).filter(Boolean);
  for (const x of on) {
    const ms = modsOf(x);
    if (ms.length) active.push({ item: x.item.name, as: x.name, mods: ms.map((m) => ({ name: m.name, slot: m.slot, points: m.points, needs: m.needs, text: m.text, effect: m.fx.zero ? 'no Block bonus' : m.fx.delta ? `${m.fx.delta > 0 ? '+' : ''}${m.fx.delta} Block` : m.fx.manual ? 'changes Block: read it' : '' })) });
  }
  if (armor) {
    const ms = modsOf(armor), zero = ms.find((m) => m.fx.zero);
    parts.push({ what: armor.e.name, value: zero ? 0 : armor.e.base });
    for (const m of ms) {
      if (m.fx.delta) parts.push({ what: m.name, value: m.fx.delta });
      else if (m.fx.zero) parts.push({ what: `${m.name} (no Block bonus)`, value: 0 });
    }
  }
  if (plates) parts.push({ what: plates.e.name, value: plates.e.base });
  if (shield) parts.push({ what: shield.e.name, value: shield.e.base });
  // Any equipped item with an active mod that changes Block in a way the app does not add up: say so, once per mod.
  for (const x of on) for (const m of modsOf(x)) if (m.fx.manual) notes.push(`${m.name} (on ${x.item.name}) also changes Block. Read the mod; the app does not add it up.`);
  if (extra) parts.push({ what: 'Extra Block value (typed)', value: extra });
  return { total: parts.reduce((s, p) => s + p.value, 0), extra, parts, notes, active };
}
