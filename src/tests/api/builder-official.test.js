// The builder's tables follow the official copy (0.13.3): every official item and breakthrough is listed, keyed by the pack's indexId, with the
// official requirement and cost wording as written. Rules the builder enforces are only read from exact, simple requirement sentences.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startApp, unique } from './helpers.js';
import * as B from '../../public/js/rules/build.js';
import { mergeBreakthroughs, mergeItems, parseCost } from '../../server/data/builder-official.js';

let t; let guest; let D;
const pack = (f) => JSON.parse(fs.readFileSync(new URL('../../server/data/official/0.13.3/clean/' + f + '.json', import.meta.url), 'utf8'));
before(async () => { t = await startApp(); guest = t.client(); D = (await guest.get('/api/reference/builder')).body.data; });
after(async () => { await t.stop(); });
const base = (over = {}) => ({
  ...B.emptyBuild(), game: 'lyrian', race: 'Human', hb: { main: 'Toughness', sub: 'Fitness' },
  main: { Power: 5, Focus: 4, Agility: 4, Toughness: 3 }, sub: { Fitness: 5, Cunning: 4, Reason: 3, Awareness: 2, Presence: 1 }, name: 'Test Hero', ...over,
});
const bt = (n) => D.breakthroughs.find((x) => x.name === n);

test('every one of the 90 official breakthroughs is in the builder, tied to its indexId, and the order is by cost then name', () => {
  const raw = pack('breakthroughs'); assert.equal(raw.length, 90);
  assert.equal(D.breakthroughs.length, 90);
  assert.equal(new Set(D.breakthroughs.map((b) => b.name)).size, 90, 'names are unique');
  for (const r of raw) assert.ok(D.breakthroughs.some((b) => b.ref === r.indexId), 'listed by indexId: ' + r.name);
  assert.ok(D.breakthroughs.every((b) => /^[0-9a-f-]{36}$/.test(b.ref)));
  for (let i = 1; i < D.breakthroughs.length; i++) { const a = D.breakthroughs[i - 1], b = D.breakthroughs[i]; assert.ok(a.cost < b.cost || (a.cost === b.cost && a.name.localeCompare(b.name) <= 0), a.name + ' before ' + b.name); }
});

test('the names saved characters already use are unchanged, so older characters still load', () => {
  for (const n of ['Large Specimen', 'Fight and Flight', 'Wide Circuits I', 'Faerie-Chimera Hybrid (Race)', 'Light Armor Training', 'Skill Training', 'Secondary Stat Training']) assert.ok(bt(n), n);
  assert.equal(bt('Large Specimen').ref, pack('breakthroughs').find((b) => b.name.startsWith('Large Specimen')).indexId, 'matched to the renamed official record by its base name');
  assert.deepEqual(bt('Wide Circuits I').effect, { Mana: 1 });
  assert.deepEqual(bt('On the draw').effect, { Initiative: 1 });
});

test('the 58 breakthroughs the builder lacked are all there, with the official requirement wording word for word', () => {
  const had = new Set(['Divine\'s Chosen', 'Elixir Addict', 'Light Armor Training', 'Skill Training', 'Weapon Training', 'Bully', 'Medium Armor Training', 'Light Sleeper', 'Greatshield Training', 'Heavy Armor Training', 'Language Training', 'Large Specimen', 'On the draw', 'Organized Inventory', 'Speciality Weapon Training', 'Elemental Affinity', 'Fast Metabolism', 'Wide Circuits I', 'Faerie-Chimera Hybrid (Race)', 'Fearless', 'Fight and Flight', 'Kit Expert', 'Secondary Stat Training', 'The Unknown Paladin', 'Third Eye', 'Touched by Death', 'Curse of Vampirism', 'Divine Luck I', 'Dual Personality', 'Early Ascension', 'Rich Parents', 'Slow Starter']);
  const added = pack('breakthroughs').filter((r) => !had.has(r.name.trim()) && !r.name.startsWith('Large Specimen') && !r.name.startsWith('Fight and Flight'));
  assert.equal(added.length, 58);
  for (const r of added) {
    const b = bt(r.name.trim()); assert.ok(b, r.name);
    assert.equal(b.cost, Number(r.cost), r.name + ' cost');
    const reqText = r.requirements.trim();
    if (reqText && !/^-+$/.test(reqText)) assert.equal(D.btReq[b.name], reqText, r.name + ' requirement, as written'); else assert.equal(D.btReq[b.name], undefined, r.name);
  }
  for (const n of ['Summon Contract: Fortuna, Lady Luck', 'Summon Contract: Ixilune, The Swarm', 'Summon Contract: Pipoltr, The Gardener', 'Human-Chimera Hybrid (Race)', 'Wide Circuits II', 'Wide Circuits III', 'Wide Circuits IV', 'Organized Inventory II', 'Organized Inventory III', 'Divine Luck II', 'Primary Stat Training', 'Universal Training']) assert.ok(bt(n), n);
});

test('requirements are enforced only where the sentence is an exact simple pattern; everything else is left for the GM with the official wording', () => {
  assert.deepEqual(bt('Wide Circuits II').needs, ['Wide Circuits I']);
  assert.deepEqual(bt('Wide Circuits III').needs, ['Wide Circuits II']);
  assert.deepEqual(bt('Organized Inventory II').needs, ['Organized Inventory']);
  assert.deepEqual(bt('Divine Luck II').needs, ['Divine Luck I']);
  assert.deepEqual(bt('Blend In II (Slimefolk)').needs, ['Blend In (Slimefolk)']);
  assert.deepEqual(bt('Navy Seal (Selkie)').ancestries, ['Selkie']);
  assert.deepEqual(bt('Mystic Eyes of Faerie Light (Fae)').races, ['Fae']);
  assert.equal(bt('Small Specimen (Cowfolk)').creation, true);
  // not exact: shown as the official sentence, state "check", never blocked
  const words = (n) => pack('breakthroughs').find((r) => r.name.trim() === n).requirements.trim();
  for (const n of ['Fast Movement (Centaur)', 'Become Wind (Sylph)', 'Slime Summoner', 'Become Lightning (Raijin)']) assert.equal(bt(n).check, words(n), n + ' keeps the official sentence exactly as written');
  assert.ok(!bt('Fast Movement (Centaur)').ancestries && !bt('Fast Movement (Centaur)').races && !bt('Fast Movement (Centaur)').needs);
  const spider = base({ race: 'Chimera', ancestry: 'Spiderfolk' });
  assert.equal(B.btStatus(spider, D, bt('Fast Movement (Centaur)')).state, 'check', 'a Spiderfolk is not turned away by the Centaur tag');
  assert.equal(B.btStatus(base({ race: 'Fae', ancestry: 'Selkie' }), D, bt('Navy Seal (Selkie)')).state, 'ok');
  assert.equal(B.btStatus(base({ race: 'Fae', ancestry: 'Pixie' }), D, bt('Navy Seal (Selkie)')).state, 'unmet');
  assert.equal(B.btStatus(base(), D, bt('Wide Circuits II')).state, 'unmet');
  assert.equal(B.btStatus(base({ bt: ['Wide Circuits I'] }), D, bt('Wide Circuits II')).state, 'ok');
});

test('upgrades that add Mana or Burden count, repeatable ones repeat, and a cost that rises with each take is summed as the wording says', () => {
  assert.deepEqual(bt('Wide Circuits II').effect, { Mana: 1 }); assert.deepEqual(bt('Wide Circuits IV').effect, { Mana: 1 });
  assert.deepEqual(bt('Organized Inventory III').effect, { Burden: 1 });
  for (const n of ['Wide Circuits IV', 'Organized Inventory III', 'Primary Stat Training', 'Universal Training', 'Blend In II (Slimefolk)']) assert.equal(bt(n).repeat, true, n);
  assert.notEqual(bt('Wide Circuits III').repeat, true);
  assert.notEqual(bt('Fae Flash Acrobat (Fae)').repeat, true, '"teleport multiple times" is not "take multiple times"');
  assert.deepEqual(bt('Primary Stat Training').costStep, { add: 100, max: 700 });
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => B.btCost(bt('Primary Stat Training'), n)), [400, 900, 1500, 2200, 2900, 3600]);
  assert.equal(B.btCost(bt('Skill Training'), 3), 75);
  assert.equal(B.btCost(bt('Human-Chimera Hybrid (Race)'), 1), 0, 'a hybrid is paid for in the Race step');
  const two = base({ bt: ['Primary Stat Training', 'Primary Stat Training'], override: true });
  assert.equal(B.budgets(two, D).btSpent, 900);
  assert.equal(B.budgets(base({ bt: ['Wide Circuits I', 'Wide Circuits II'] }), D).btSpent, 325);
  assert.equal(B.derive(base({ bt: ['Wide Circuits I', 'Wide Circuits II'] }), D).Mana, B.derive(base(), D).Mana + 2, 'Wide Circuits I and II add 2 Mana');
});

test('the Human-Chimera hybrid is an automatic Race-step breakthrough like the Faerie-Chimera one', () => {
  const h = bt('Human-Chimera Hybrid (Race)');
  assert.equal(h.auto, 'Human-Chimera Hybrid'); assert.deepEqual(h.races, ['Human', 'Chimera']);
  assert.ok(B.validate(base({ bt: ['Human-Chimera Hybrid (Race)'] }), D).some((e) => e.msg.includes('Race step')), 'cannot be picked from the list');
});

test('items: all 208 are listed with indexId, the 7 missing ones are added, and cost wording that says more than a number is kept', () => {
  const raw = pack('item_details'); assert.equal(raw.length, 208); assert.equal(D.items.length, 208);
  for (const r of raw) assert.ok(D.items.some((i) => i.ref === r.indexId), r.name);
  const added = D.items.filter((i) => i.added).map((i) => i.name).sort();
  assert.deepEqual(added, ['Ghostblade', 'Polaris Pair', 'Timeworn Katana', 'Universal Armor Mods', 'Universal Artifice Mods', 'Universal Crafting Mods', 'Universal Weapon Mods']);
  assert.equal(D.items.find((i) => i.name === 'Ghostblade').category, 'Weapons');
  assert.equal(D.items.find((i) => i.name === 'Universal Weapon Mods').category, 'Crafting');
  assert.equal(D.items.find((i) => i.name === 'Adjustable Lens Refractor Gun').costText, 'Original Weapon + 3000');
  assert.equal(D.items.find((i) => i.name === 'Memory Bubble').costText, '2000/4000/10000 Clim');
  assert.equal(D.items.find((i) => i.name === 'Backpack').costText, undefined, '"50 Clim" is just the number again');
  assert.equal(new Set(D.items.map((i) => i.name)).size, 208);
});

test('a build that buys an added item and takes a new breakthrough passes the same rule check as the browser', async () => {
  const r = await guest.post('/api/builder/check', { build: base({ bt: ['Organized Inventory', 'Organized Inventory II'], eq: [{ name: 'Ghostblade', qty: 1, price: 0 }] }) });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.errors.filter((e) => e.step === 'bt' || e.step === 'equip'), []);
  const bad = await guest.post('/api/builder/check', { build: base({ bt: ['Wide Circuits II'] }) });
  assert.ok(bad.body.errors.some((e) => e.step === 'bt' && /Needs Wide Circuits I/.test(e.msg)), JSON.stringify(bad.body.errors));
});

test('merging reads the pack the way its notes say: trims names, keeps the original wording, never trusts a slug, falls back to "check"', () => {
  const hand = [{ name: 'Wide Circuits I', cost: 150, effect: { Mana: 1 } }];
  const off = { breakthroughs: [
    { ref: 'A1', name: 'Wide Circuits I', base: 'Wide Circuits I', cost: 150, requirements: '-', text: 'Your maximum mana increases by 1.' },
    { ref: 'B2', name: 'Wide Circuits II', base: 'Wide Circuits II', cost: 175, requirements: 'Must have the Wide Circuits breakthrough.', text: 'Your maximum Mana is increased by 1.' },
    { ref: 'C3', name: 'Odd One', base: 'Odd One', cost: null, requirements: 'Must be a Wibble. Needs the moon.', text: 'x' },
    { ref: 'D4', name: 'Weird Need', base: 'Weird Need', cost: 10, requirements: 'Must have the Nonexistent breakthrough.', text: 'You gain +1 bonus to Power.' },
  ] };
  const r = mergeBreakthroughs(hand, off, { raceNames: ['Fae'], ancestryNames: ['Selkie'], hybrids: [] });
  assert.deepEqual(r.list.map((b) => b.name), ['Odd One', 'Weird Need', 'Wide Circuits I', 'Wide Circuits II'], 'ordered by cost, then name');
  const by = Object.fromEntries(r.list.map((b) => [b.name, b]));
  assert.equal(by['Wide Circuits I'].ref, 'A1'); assert.deepEqual(by['Wide Circuits I'].effect, { Mana: 1 }, 'the hand-written rules are untouched');
  assert.deepEqual(by['Wide Circuits II'].needs, ['Wide Circuits I']);
  assert.equal(by['Odd One'].check, 'The official cost is not a number. Ask your GM. Must be a Wibble. Needs the moon.', 'unrecognised sentences are kept as written');
  assert.equal(by['Weird Need'].needs, undefined); assert.match(by['Weird Need'].check, /^Must have the Nonexistent breakthrough\. Not applied by the builder/);
  assert.equal(r.req['Wide Circuits II'], 'Must have the Wide Circuits breakthrough.');
  assert.equal(r.req['Wide Circuits I'], undefined, 'a "-" placeholder is not a requirement');
});

test('item merging keeps the builder price, adds missing records, and parses costs defensively', () => {
  assert.equal(parseCost('1500 Clim'), 1500); assert.equal(parseCost('1,500'), 1500); assert.equal(parseCost('Original Weapon + 3000'), null); assert.equal(parseCost('-'), null); assert.equal(parseCost(''), null);
  const out = mergeItems([{ name: 'Rope', type: 'Basic', category: 'Adventuring', cost: 50, mods: 0 }], { items: [
    { ref: 'R1', name: ' Rope ', type: 'Basic', cost: '50 Clim', burden: '1' },
    { ref: 'R2', name: 'Moon Blade', type: 'Astra Relic', cost: '-', burden: '1' },
    { ref: 'R3', name: 'Odd Gun', type: 'Weapon', cost: 'Original Weapon + 100', burden: 'Original Weapon' },
  ] }, () => 'Adventuring');
  assert.deepEqual(out.map((i) => i.name), ['Moon Blade', 'Odd Gun', 'Rope']);
  const by = Object.fromEntries(out.map((i) => [i.name, i]));
  assert.equal(by.Rope.ref, 'R1'); assert.equal(by.Rope.cost, 50); assert.equal(by.Rope.costText, undefined);
  assert.equal(by['Moon Blade'].cost, null); assert.equal(by['Moon Blade'].category, 'Weapons'); assert.equal(by['Moon Blade'].added, true);
  assert.equal(by['Odd Gun'].costText, 'Original Weapon + 100');
});
