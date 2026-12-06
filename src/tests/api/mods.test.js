// Mods on equipment: read from the official wording for every item (and the universal lists), set only by the GM (in the shop or on a
// carried item), and active whenever the item is equipped: Block adds up what the wording says, everything else is shown as official wording.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, makeTable } from './helpers.js';
import { equipmentCatalogue, attachable, blockEffect, readMods } from '../../server/mods.js';
import { armorBlock } from '../../server/armor.js';

let t;
before(async () => { t = await startApp(); });
after(async () => { await t.stop(); });

const table = () => makeTable(t, { charExtra: { inv: [{ name: 'Torch', qty: 1, burden: 1 }] } });
const cid = (T, i = 0) => T.ps[i].char.id;
const mine = async (T, i = 0) => (await T.ps[i].c.get(T.base)).body.characters.find((c) => c.id === cid(T, i));
const send = (T, body, c = T.gm, i = 0) => c.post(`${T.base}/characters/${cid(T, i)}/items`, body);
const setMods = (T, index, mods, c = T.gm, i = 0) => c.patch(`${T.base}/characters/${cid(T, i)}/mods`, { index, mods });
const equip = (T, body, c = T.ps[0].c, i = 0) => c.patch(`${T.base}/characters/${cid(T, i)}/equip`, body);
const names = (list) => list.map((m) => m.name);

test('every official item that lists mods has them read, with slot, points and the universal ones that fit', () => {
  const c = equipmentCatalogue(), by = Object.fromEntries(c.items.map((i) => [i.name, i]));
  assert.ok(c.items.length > 150, 'the catalogue is the official items without the crafting lists');
  assert.ok(!by['Universal Weapon Mods'], 'the crafting lists are not items you buy');
  assert.deepEqual(by['Armor (Medium)'].mods.map((m) => [m.name, m.slot, m.points]), [['Weak Point Protection', 'A', 20], ['Chain Links', 'B', 25], ['Flexible Armor', 'B', 50], ['Berserker Armor', 'Frame', 10]]);
  assert.equal(by['Armor (Medium)'].universal, 'armor'); assert.equal(by['Longsword (One-Handed/Two-Handed)'].universal, 'weapon');
  assert.equal(by['Blaster Weapon'].universal, 'artifice', 'artifice weapons take the Artifice list');
  assert.equal(by['Shield'].universal, '', 'the universal armor mods are for armor, not shields'); assert.equal(by['Armor Plates'].universal, '');
  const u = c.universal;
  assert.ok(names(u.armor.mods).includes('Hidden Armor') && names(u.weapon.mods).includes('Quickdraw') && names(u.artifice.mods).includes('Double Barrel'));
  const fire = u.armor.mods.find((m) => m.name === 'Fire Armor'); assert.deepEqual([fire.slot, fire.points, fire.needs], ['Frame', 20, '600 Salachar Polarity'], 'a Flamellon mod names what it needs');
  assert.ok(u.weapon.mods.some((m) => m.slot && m.needs && !/polarity/i.test(m.needs)), 'an alloy mod names its alloy');
  for (const it of c.items) if (/\(\d+\s*points?\)/i.test(it.text)) assert.ok(it.mods.length > 0, `${it.name} lists mods but none were read`);
  assert.ok(attachable('Armor (Medium)').length > 40, 'its own mods plus the universal armor mods');
  assert.deepEqual(attachable('Torch'), [], 'plain gear has no mods');
});

test('what a mod does to Block is read from its wording; anything else is flagged, not guessed', () => {
  assert.deepEqual(blockEffect('Increases the block gained from this armor by 4.'), { delta: 4 });
  assert.deepEqual(blockEffect('lose 1 guard and 2 block'), { delta: -2 });
  assert.deepEqual(blockEffect('No armor penalty, but no guard/block bonus.'), { zero: true });
  assert.deepEqual(blockEffect('When taking the Block action, it does not gain an increased guard'), { zero: true });
  assert.deepEqual(blockEffect('When taking the Block action, you still receive the normal bonus the armor would provide.'), {});
  assert.deepEqual(blockEffect('When you take the Dodge action, your next Block gains a +8 bonus.'), { manual: true });
  assert.deepEqual(blockEffect('When you take the Block action against an enemy attack, you heal for 3 HP.'), {}, 'a trigger is not a bonus');
  assert.deepEqual(readMods('Mods:\n\n- A mods:\n- One (10 points): First.\n\n- Frame mods\n- Two (A mod 20, 600 Gold Polarity): Second.').map((m) => [m.name, m.slot, m.points, m.needs]), [['One', 'A', 10, ''], ['Two', 'A', 20, '600 Gold Polarity']]);
});

test('the compendium and the shop read the equipment from a guest route', async () => {
  const r = await t.client().get('/api/official/equipment');
  assert.equal(r.status, 200); assert.ok(r.body.version);
  const med = r.body.items.find((i) => i.name === 'Armor (Medium)');
  assert.equal(med.mods.find((m) => m.name === 'Chain Links').fx.delta, 4); assert.match(med.text, /Chain Links/, 'the official wording comes with it');
  assert.ok(r.body.universal.armor.mods.length > 20 && r.body.universal.weapon.title === 'Universal Weapon Mods');
});

test('the GM sends an item with its mods; equipped, the mods count and the sheet lists their wording', async () => {
  const T = await table();
  const r = await send(T, { item: 'Armor (Medium)', mods: ['Chain Links', 'Hidden Armor'] });
  assert.equal(r.status, 200);
  const it = r.body.inv.find((i) => i.name === 'Armor (Medium)');
  assert.deepEqual([it.mods, it.burden, it.qty, !!it.equip], [['Chain Links', 'Hidden Armor'], 2, 1, false], 'the item arrives with its mods, not equipped');
  let c = await mine(T); assert.equal(c.block.total, 0, 'carried is not worn'); assert.deepEqual(c.block.active, []);
  assert.equal((await equip(T, { index: 1, equip: true })).status, 200);
  c = await mine(T);
  assert.equal(c.block.total, 12, 'Armor (Medium) 8 + Chain Links 4; Hidden Armor changes nothing about Block');
  assert.deepEqual(c.block.parts.map((p) => p.what), ['Armor (Medium)', 'Chain Links']);
  assert.deepEqual(names(c.block.active[0].mods), ['Chain Links', 'Hidden Armor']);
  assert.match(c.block.active[0].mods[1].text, /looks like normal clothing/); assert.equal(c.block.active[0].mods[0].effect, '+4 Block');
  const chat = (await T.gm.get(`${T.base}/chat`)).body.messages || [];
  assert.ok(chat.some((m) => /sends Armor \(Medium\) \(mods: Chain Links, Hidden Armor\) to /.test(m.text)), 'the table sees what the GM handed over');
});

test('the same rule holds for every kind of equipment: a weapon with mods is equipped and lists them; a Block mod on it is flagged', async () => {
  const T = await table();
  const r = await send(T, { item: 'Longsword (One-Handed/Two-Handed)', mods: ['War Sword', 'Quickdraw', 'Heavy Crossguard'] });
  assert.equal(r.status, 200);
  const i = r.body.inv.findIndex((x) => x.name.startsWith('Longsword'));
  assert.equal((await equip(T, { index: i, equip: true })).status, 200);
  const c = await mine(T);
  assert.equal(c.block.total, 0, 'a weapon adds no Block of its own');
  assert.deepEqual(names(c.block.active[0].mods), ['War Sword', 'Quickdraw', 'Heavy Crossguard']);
  assert.equal(c.block.notes.length, 1); assert.match(c.block.notes[0], /Heavy Crossguard \(on Longsword.*also changes Block/);
  assert.equal((await send(T, { item: 'Blaster Weapon', mods: ['Double Barrel'] })).status, 200, 'an artifice takes the universal artifice mods');
  assert.equal((await send(T, { item: 'Blaster Weapon', mods: ['Quickdraw'] })).status, 400, 'but not the universal weapon list');
});

test('only the GM sets mods; a bad mod, a bad item or the wrong kind of item is refused', async () => {
  const T = await table();
  assert.equal((await send(T, { item: 'Armor (Medium)' }, T.ps[0].c)).status, 403, 'a player cannot send themselves items');
  assert.equal((await send(T, { item: 'Armor (Medium)' }, T.spec)).status, 403);
  assert.equal((await send(T, { item: 'Armor (Medium)', mods: ['Weighted Greaves'] })).status, 400, 'a heavy armor mod on medium armor');
  assert.equal((await send(T, { item: 'Shield', mods: ['Hidden Armor'] })).status, 400, 'the universal armor mods are not for shields');
  assert.equal((await send(T, { item: 'Armor (Dragon)' })).status, 404);
  assert.equal((await send(T, { item: 'Armor Plates', mods: ['Chain Links'] })).status, 400);
  await send(T, { item: 'Armor (Medium)', mods: ['Chain Links'] });
  assert.equal((await setMods(T, 1, ['Chain Links'], T.ps[0].c)).status, 403, 'players ask the GM for changes');
  assert.equal((await setMods(T, 1, ['Chain Links'], T.ps[1].c)).status, 403);
  assert.equal((await setMods(T, 0, ['Quickdraw'])).status, 400, 'a Torch is not official equipment with mods');
  assert.equal((await setMods(T, 5, [])).status, 404);
  assert.equal((await send(T, { item: 'Armor (Medium)' }, T.outsider)).status, 404, 'someone outside the game does not even learn it exists');
});

test('the GM can change the mods on a carried item; the player cannot work round it by changing what it counts as', async () => {
  const T = await table();
  await send(T, { item: 'Armor (Medium)', mods: ['Chain Links'] }); await equip(T, { index: 1, equip: true });
  assert.equal((await mine(T)).block.total, 12);
  assert.equal((await setMods(T, 1, ['Chain Links', 'Chain Links', 'Weak Point Protection'])).status, 200);
  let c = await mine(T); assert.deepEqual(c.inv[1].mods, ['Chain Links', 'Weak Point Protection'], 'no mod twice');
  assert.equal((await equip(T, { index: 1, as: 'Armor (Light)' })).status, 403, 'mods are set: what it counts as is locked');
  assert.equal((await equip(T, { index: 1, mod: 'Agile Weave' })).status, 400, 'the player route no longer takes a mod');
  assert.deepEqual((await mine(T)).inv[1].mods, ['Chain Links', 'Weak Point Protection']);
  assert.equal((await setMods(T, 1, [])).status, 200);
  c = await mine(T); assert.equal(c.block.total, 8); assert.equal(c.inv[1].mods, undefined, 'cleared');
  assert.equal((await equip(T, { index: 1, as: 'Armor (Light)' })).status, 200, 'with no mods set, a player may say what a custom item counts as');
});

test('mods stay with the item: it does not stack, and giving it away keeps them; Equipped never travels', async () => {
  const T = await table();
  await send(T, { item: 'Armor (Light)', mods: ['Sleek'] }); await send(T, { item: 'Armor (Light)', mods: ['Sleek'] }); await send(T, { item: 'Armor (Light)' }); await send(T, { item: 'Armor (Light)' });
  let c = await mine(T);
  assert.deepEqual(c.inv.filter((i) => i.name === 'Armor (Light)').map((i) => [i.qty, i.mods || null]), [[1, ['Sleek']], [1, ['Sleek']], [2, null]], 'the plain ones stack, the modded ones do not');
  await equip(T, { index: 1, equip: true });
  const g = await T.ps[0].c.post(`${T.base}/characters/${cid(T)}/give`, { itemIndex: 1, toCharacterId: cid(T, 1) });
  assert.equal(g.status, 200);
  const other = await mine(T, 1), got = other.inv.find((i) => i.name === 'Armor (Light)');
  assert.deepEqual([got.mods, !!got.equip], [['Sleek'], false]);
  c = await mine(T); assert.equal(c.inv.filter((i) => i.name === 'Armor (Light)' && i.mods).length, 1, 'one left with the giver');
});

test('equipping other gear: any number of weapons, but still one armor and one shield', async () => {
  const T = await table();
  for (const item of ['Armor (Light)', 'Armor (Heavy)', 'Shield', 'Shield (Great)', 'Katana (One-Handed)', 'Hori']) await send(T, { item });
  const base = (await mine(T)).inv.length - 6;
  const ix = (n) => base + n;
  for (const n of [0, 1, 2, 3, 4, 5]) assert.equal((await equip(T, { index: ix(n), equip: true })).status, 200);
  const c = await mine(T);
  assert.deepEqual(c.inv.slice(base).map((i) => !!i.equip), [false, true, false, true, true, true], 'the second armor and the second shield replaced the first; both weapons stay equipped');
  assert.equal(c.block.total, 12 + 8);
  assert.equal(armorBlock({ inv: [{ name: 'Torch', equip: true }] }).total, 0, 'plain gear is not equipment');
  // v0.5.3: a light source can be equipped (it lights the map from whoever carries it); it is still not armor. Other plain gear cannot.
  assert.equal((await equip(T, { index: 0, equip: true })).status, 200, 'a Torch can be equipped since 0.5.3'); assert.equal((await mine(T)).block.total, 12 + 8);
  await send(T, { item: 'Antidote Shot Potion' }); const potion = (await mine(T)).inv.findIndex((i) => i.name === 'Antidote Shot Potion');
  assert.equal((await equip(T, { index: potion, equip: true })).status, 400, 'a potion cannot be equipped');
});
