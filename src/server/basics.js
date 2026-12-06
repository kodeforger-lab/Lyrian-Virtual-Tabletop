// server/basics.js: the basic moves of the rulebook, worked out from a character's CURRENT stats every time they are shown or used,
// so a changed Power, Focus, Agility or Toughness (or armor) is never out of date. The numbers follow the rulebook's Basic Actions
// and Combat chapters:
//   Light Attack  1 AP   1d20 + Focus,        2d4 + Power
//   Heavy Attack  2 AP   1d20 + Focus,        4d6 + (2 x Power), or 5d6 + (2 x Power) with a Two-Handed melee weapon making a melee attack
//   Precise       2 AP   1d20 + (Focus x 2),  2d4 + Power
//   Double Heavy  4 AP   two Heavy Attacks at once (two accuracy rolls, two damage rolls)
//   Dodge         1 RP   Evasion is increased to 20 + Agility
//   Block         1 RP   Guard is increased to (2 x Toughness) + Armor Block Value
export const MOVES = ['light', 'heavy', 'double', 'precise', 'dodge', 'block'];
export const BASIC_IDS = [...MOVES, 'save', 'init'];

import { armorBlock } from './armor.js';

const stat = (o, k) => (o && Number.isFinite(+o[k]) ? +o[k] : 2);

/** The basic abilities for a sheet ({ main, derived, inv, armor }). The Armor Block Value comes from the equipped items (server/armor.js). */
export function basicMoves(sheet) {
  const main = (sheet && sheet.main) || {}, derived = (sheet && sheet.derived) || {};
  const P = stat(main, 'Power'), F = stat(main, 'Focus'), A = stat(main, 'Agility'), T = stat(main, 'Toughness');
  const blk = armorBlock(sheet), armor = blk.total, detail = blk.parts.length ? ` (${blk.parts.map((p) => `${p.what} ${p.value}`).join(', ')})` : '';
  const init = Number.isFinite(+derived.Initiative) ? +derived.Initiative : 0;
  const heavy = { dice: `1d20+${F}`, dmg: `4d6+${P * 2}`, dmg2: `5d6+${P * 2}` };
  return [
    { id: 'light', name: 'Light Attack', group: 'Basic', dice: `1d20+${F}`, dmg: `2d4+${P}`, mod: `Focus ${F}, damage Power ${P}`, costs: [['ap', 1]] },
    { id: 'heavy', name: 'Heavy Attack', group: 'Basic', ...heavy, mod: `Focus ${F}, damage Power x 2 (${P * 2})`, costs: [['ap', 2]] },
    { id: 'double', name: 'Double Heavy Attack', group: 'Basic', ...heavy, times: 2, mod: 'Two Heavy Attacks at once', costs: [['ap', 4]] },
    { id: 'precise', name: 'Precise Attack', group: 'Basic', dice: `1d20+${F * 2}`, dmg: `2d4+${P}`, mod: `Focus x 2 (${F * 2}), damage Power ${P}`, costs: [['ap', 2]] },
    { id: 'dodge', name: 'Dodge', group: 'Basic', dice: '', mod: `Evasion becomes 20 + Agility (${20 + A})`, say: `Evasion is increased to 20 + Agility = ${20 + A} against the triggering attack.`, costs: [['rp', 1]] },
    { id: 'block', name: 'Block', group: 'Basic', dice: '', mod: `Guard becomes (2 x Toughness) + Armor Block Value (${Math.max(0, 2 * T + armor)})`, say: `Guard is increased to (2 x Toughness) + Armor Block Value = ${2 * T} + ${armor} = ${Math.max(0, 2 * T + armor)}.${detail ? ` Armor Block Value ${armor}${detail}.` : ''}${blk.notes.length ? ' ' + blk.notes.join(' ') : ''}`, costs: [['rp', 1]] },
    { id: 'save', name: 'Save', group: 'Basic', dice: `2d10+${T}`, mod: `Toughness ${T}`, costs: [], pin: true },
    { id: 'init', name: 'Initiative', group: 'Basic', dice: `1d4+${init}`, mod: `Initiative ${init}`, costs: [], pin: true },
  ];
}

/** Every ability a character has: the basics worked out fresh, then whatever else is stored on the sheet. */
export function withBasics(sheet) {
  const kept = ((sheet && sheet.abilities) || []).filter((a) => !(a.group === 'Basic' && BASIC_IDS.includes(a.id)));
  return [...basicMoves(sheet), ...kept];
}
