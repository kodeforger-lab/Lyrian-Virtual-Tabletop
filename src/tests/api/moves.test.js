// The six basic moves on the quick bar (Light, Heavy, Double Heavy, Precise, Dodge, Block), worked out on the server from the character's
// current stats and equipped items, and the Armor Block Value read from the official items.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, makeTable } from './helpers.js';
import { basicMoves } from '../../server/basics.js';
import { armorChoices, armorBlock } from '../../server/armor.js';

let t;
before(async () => { t = await startApp(); });
after(async () => { await t.stop(); });

const inv = [{ name: 'Armor (Medium)', qty: 1, burden: 2 }, { name: 'Armor (Light)', qty: 1, burden: 1 }, { name: 'Shield (Great)', qty: 1, burden: 2 }, { name: 'Lucky Coin', qty: 1, burden: 0 }, { name: 'Armor (Clothing)', qty: 1, burden: 1 }, { name: 'Armor Plates', qty: 1, burden: 3 }];
const table = () => makeTable(t, { charExtra: { inv } });
const mine = async (T) => (await T.ps[0].c.get(T.base)).body.characters[0];
const use = (T, body) => T.ps[0].c.post(`${T.base}/abilities/use`, { characterId: T.ps[0].char.id, ...body });
const equip = (T, body, c = T.ps[0].c) => c.patch(`${T.base}/characters/${T.ps[0].char.id}/equip`, body);
// Mods are the GM's to set, never the player's.
const setMods = (T, index, mods, c = T.gm) => c.patch(`${T.base}/characters/${T.ps[0].char.id}/mods`, { index, mods });
const byId = (c, id) => c.abilities.find((a) => a.id === id);

test('the six moves are on the sheet in order, with the rulebook numbers worked out from the stats', async () => {
  const T = await table(); const c = await mine(T);
  assert.deepEqual(c.abilities.slice(0, 6).map((a) => a.id), ['light', 'heavy', 'double', 'precise', 'dodge', 'block']);
  assert.deepEqual([byId(c, 'light').dice, byId(c, 'light').dmg], ['1d20+3', '2d4+3']);
  assert.deepEqual([byId(c, 'heavy').dice, byId(c, 'heavy').dmg, byId(c, 'heavy').dmg2], ['1d20+3', '4d6+6', '5d6+6']);
  assert.deepEqual([byId(c, 'precise').dice, byId(c, 'precise').dmg], ['1d20+6', '2d4+3'], 'precise: Focus doubled to hit, and it has damage');
  assert.deepEqual(byId(c, 'light').costs, [['ap', 1]]); assert.deepEqual(byId(c, 'heavy').costs, [['ap', 2]]); assert.deepEqual(byId(c, 'precise').costs, [['ap', 2]]);
  assert.deepEqual(byId(c, 'double').costs, [['ap', 4]]); assert.equal(byId(c, 'double').times, 2);
  assert.deepEqual(byId(c, 'dodge').costs, [['rp', 1]]); assert.deepEqual(byId(c, 'block').costs, [['rp', 1]]);
  assert.equal(c.abilities.filter((a) => a.id === 'light').length, 1, 'no second copy of a basic');
});

test('changing a stat changes the moves at once (nothing is frozen at character creation)', async () => {
  const T = await table(); const p = T.ps[0].c;
  assert.equal((await p.patch(`${T.base}/characters/${T.ps[0].char.id}/stats`, { group: 'main', key: 'Power', value: 5 })).status, 200);
  assert.equal((await p.patch(`${T.base}/characters/${T.ps[0].char.id}/stats`, { group: 'main', key: 'Focus', value: 4 })).status, 200);
  const c = await mine(T);
  assert.equal(byId(c, 'light').dmg, '2d4+5'); assert.equal(byId(c, 'light').dice, '1d20+4');
  assert.equal(byId(c, 'heavy').dmg, '4d6+10'); assert.equal(byId(c, 'heavy').dmg2, '5d6+10'); assert.equal(byId(c, 'precise').dice, '1d20+8');
});

test('Heavy Attack: 4d6 normally, 5d6 when the Two-Handed box is ticked; costs 2 AP either way', async () => {
  const T = await table();
  const one = await use(T, { abilityId: 'heavy' });
  assert.equal(one.status, 200); assert.equal(one.body.resources.ap.cur, 2); assert.equal(one.body.messages.length, 2);
  assert.equal(one.body.messages[0].roll.formula, '1d20+3'); assert.equal(one.body.messages[1].roll.formula, '4d6+6'); assert.match(one.body.messages[1].roll.label, /Heavy Attack damage/);
  const two = await use(T, { abilityId: 'heavy', twoHanded: true });
  assert.equal(two.body.messages[1].roll.formula, '5d6+6'); assert.match(two.body.messages[1].roll.label, /Two-Handed/); assert.equal(two.body.resources.ap.cur, 0);
  const light = await use(T, { abilityId: 'light', twoHanded: true, allowShort: undefined });
  assert.equal(light.status, 409, 'no AP left');
  assert.equal((await T.gm.post(`${T.base}/abilities/use`, { characterId: T.ps[0].char.id, abilityId: 'light', twoHanded: true, allowShort: true })).body.messages[1].roll.formula, '2d4+3', 'the box changes only the Heavy damage');
});

test('Double Heavy Attack: two heavy rolls at once for 4 AP (two accuracy rolls, two damage rolls)', async () => {
  const T = await table();
  const d = await use(T, { abilityId: 'double' });
  assert.equal(d.status, 200); assert.equal(d.body.resources.ap.cur, 0);
  assert.deepEqual(d.body.messages.map((m) => m.roll.formula), ['1d20+3', '4d6+6', '1d20+3', '4d6+6']);
  assert.match(d.body.messages[0].roll.label, /1 of 2/); assert.match(d.body.messages[2].roll.label, /2 of 2/);
  assert.equal((await use(T, { abilityId: 'double' })).status, 409, 'not enough AP for a second one');
  await T.ps[0].c.post(`${T.base}/new-turn`, { characterId: T.ps[0].char.id });
  const dt = await use(T, { abilityId: 'double', twoHanded: true });
  assert.deepEqual(dt.body.messages.map((m) => m.roll.formula), ['1d20+3', '5d6+6', '1d20+3', '5d6+6']);
});

test('Precise Attack rolls its damage; Dodge and Block post their numbers and cost 1 RP', async () => {
  const T = await table();
  const pr = await use(T, { abilityId: 'precise' });
  assert.deepEqual(pr.body.messages.map((m) => m.roll.formula), ['1d20+6', '2d4+3']);
  const dg = await use(T, { abilityId: 'dodge' });
  assert.equal(dg.body.resources.rp.cur, 3); assert.match(dg.body.messages[0].text, /Evasion is increased to 20 \+ Agility = 23/);
  const bl = await use(T, { abilityId: 'block' });
  assert.equal(bl.body.resources.rp.cur, 2); assert.match(bl.body.messages[0].text, /\(2 x Toughness\) \+ Armor Block Value = 6 \+ 0 = 6/);
});

test('Block adds the equipped armor, its mod, plates and a shield, read from the official items', async () => {
  const T = await table();
  assert.equal((await equip(T, { index: 0, equip: true })).status, 200);
  let c = await mine(T); assert.equal(c.block.total, 8); assert.equal(c.inv[0].equip, true);
  assert.match(byId(c, 'block').say, /= 6 \+ 8 = 14/);
  assert.equal((await setMods(T, 0, ['Chain Links'])).status, 200);
  c = await mine(T); assert.equal(c.block.total, 12, 'Chain Links: +4 block');
  assert.equal((await equip(T, { index: 5, equip: true })).status, 200);
  assert.equal((await mine(T)).block.total, 14, 'armor plates +2');
  assert.equal((await equip(T, { index: 2, equip: true })).status, 200);
  c = await mine(T); assert.equal(c.block.total, 22, 'a great shield adds 8');
  assert.deepEqual(c.block.parts.map((p) => p.what), ['Armor (Medium)', 'Chain Links', 'Armor Plates', 'Shield (Great)']);
  const bl = await use(T, { abilityId: 'block' });
  assert.match(bl.body.messages[0].text, /= 6 \+ 22 = 28/); assert.match(bl.body.messages[0].text, /Armor \(Medium\) 8, Chain Links 4, Armor Plates 2, Shield \(Great\) 8/);
  assert.equal((await equip(T, { index: 2, equip: false })).status, 200); assert.equal((await mine(T)).block.total, 14);
});

test('only one armor is worn at a time; clothing and an Agile Weave mod take Block away as the book says', async () => {
  const T = await table();
  await equip(T, { index: 0, equip: true }); await equip(T, { index: 1, equip: true });
  let c = await mine(T); assert.deepEqual(c.inv.map((i) => !!i.equip), [false, true, false, false, false, false], 'wearing the second armor takes the first off');
  assert.equal(c.block.total, 4, 'light armor: 4');
  await setMods(T, 1, ['Agile Weave']); c = await mine(T); assert.equal(c.block.total, 0, 'Agile Weave: no Block bonus');
  await equip(T, { index: 4, equip: true }); await setMods(T, 4, ['Mage Robes']);
  c = await mine(T); assert.equal(c.block.total, -2, 'Mage Robes lose 2 block'); assert.match(byId(c, 'block').say, /= 6 \+ -2 = 4/);
});

test('equipping is checked: not an armor, wrong mod, unknown armor, someone else\'s sheet', async () => {
  const T = await table();
  assert.equal((await equip(T, { index: 3, equip: true })).status, 400, 'a lucky coin is not armor');
  assert.equal((await setMods(T, 0, ['Weighted Greaves'])).status, 400, 'that is a heavy armor mod');
  assert.equal((await setMods(T, 0, ['Chain Links'], T.ps[0].c)).status, 403, 'a player cannot set mods, not even on their own armor');
  assert.equal((await equip(T, { index: 3, as: 'Armor (Dragon)' })).status, 400);
  assert.equal((await equip(T, { index: 59, equip: true })).status, 404);
  assert.equal((await equip(T, { index: 99, equip: true })).status, 400, 'an index the sheet could never hold');
  assert.equal((await equip(T, { index: 3, as: 'Armor (Light)' })).status, 200, 'the player can say what a custom item counts as');
  assert.equal((await equip(T, { index: 3, equip: true })).status, 200); assert.equal((await mine(T)).block.total, 4);
  assert.equal((await equip(T, { index: 0, equip: true }, T.ps[1].c)).status, 403, 'not their character');
  assert.equal((await T.ps[0].c.patch(`${T.base}/characters/${T.ps[0].char.id}/armor`, { value: 3 })).status, 200);
  assert.equal((await mine(T)).block.total, 7, 'equipped 4 plus a typed extra 3');
  assert.equal((await T.ps[0].c.patch(`${T.base}/characters/${T.ps[0].char.id}/armor`, { value: 100 })).status, 400);
});

test('the official armor numbers are read from the official wording', () => {
  const by = Object.fromEntries(armorChoices().map((a) => [a.name, a]));
  assert.deepEqual(['Armor (Light)', 'Armor (Medium)', 'Armor (Heavy)', 'Armor (Clothing)', 'Shield', 'Shield (Great)', 'Armor Plates'].map((n) => by[n].block), [4, 8, 12, 0, 4, 8, 2]);
  assert.equal(by['Armor (Medium)'].mods.find((m) => m.name === 'Chain Links').block, 4);
  assert.equal(by['Armor (Medium)'].mods.find((m) => m.name === 'Flexible Armor').manual, true, 'a mod that changes Block another way is flagged, not guessed');
  assert.equal(armorBlock({ inv: [{ name: 'Armor (Medium)', equip: true, mods: ['Flexible Armor'] }] }).notes.length, 1);
  assert.equal(armorBlock({ inv: [{ name: 'Armor (Medium)', equip: true, mod: 'Chain Links' }] }).total, 12, 'a save from 0.2.15 with a single mod still counts');
  assert.equal(armorBlock({ inv: [{ name: 'Armor (Heavy)' }] }).total, 0, 'carried is not worn');
  assert.equal(basicMoves({ main: { Power: 0, Focus: 0, Agility: 0, Toughness: 0 } })[1].dmg, '4d6+0');
});
