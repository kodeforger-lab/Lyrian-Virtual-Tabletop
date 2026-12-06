// Homebrew v2 rules (integration package): the shared pure functions in public/js/rules/homebrew-v2.js, checked against the
// app's own server code and official data so they cannot drift: basic attacks against server/basics.js, every formula against
// server/dice.js, and the class track against all 188 official classes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basicMoves } from '../../server/basics.js';
import { parseFormula } from '../../server/dice.js';
import * as H from '../../public/js/rules/homebrew-v2.js';

const DATA = new URL('../../server/data/official/0.13.3/', import.meta.url);
const json = (p) => JSON.parse(readFileSync(new URL(p, DATA), 'utf8'));
const KEYWORDS = json('clean/keywords.json').map((k) => k.name);
const PROGRESSION = json('derived/class_progression.json');
const RANGES = ['Self', 'Touch', '30ft', '60ft', 'Sight', 'Melee Weapon Range', 'Ranged Weapon Range'];

test('basic attacks equal server/basics.js for every stat from 0 to 9', () => {
  for (let F = 0; F <= 9; F++) for (let P = 0; P <= 9; P++) {
    const main = { Focus: F, Power: P, Agility: 3, Toughness: 3 };
    const srv = Object.fromEntries(basicMoves({ main, derived: {} }).map((m) => [m.id, m]));
    const mine = H.basicAttacks(main);
    for (const id of H.BASIC_ATTACKS) {
      assert.equal(mine[id].dice, srv[id].dice, `${id} dice F${F}`);
      assert.equal(mine[id].dmg, srv[id].dmg, `${id} dmg P${P}`);
      assert.equal(mine[id].dmg2 || '', srv[id].dmg2 || '', `${id} dmg2`);
      assert.equal(mine[id].times, srv[id].times || 1, `${id} times`);
    }
  }
});

test('every official class follows the 8-level track the class builder fixes', () => {
  assert.equal(PROGRESSION.length, 188);
  for (const c of PROGRESSION) assert.deepEqual(c.levels.map((l) => [l.level, l.kind]), H.CLASS_TRACK.map((t) => [t.level, t.kind]), c.class);
});

test('formulas: built only in the shape server/dice.js accepts', () => {
  assert.equal(H.formula(['1d20', 3, 0, -1]), '1d20+3-1');
  assert.equal(H.formula(['2d4+2', '1d6']), '2d4+2+1d6');
  assert.equal(H.formula(['2d4+2', '+1d6']), '2d4+2+1d6');
  assert.equal(H.formula(['1d20', 0]), '1d20');
  for (const f of ['1d20+3-1', '2d4+2+1d6', '1d20']) assert.doesNotThrow(() => parseFormula(f));
});

test('resolveRoll: basic, custom and no roll, all parseable at the extremes of the stats', () => {
  for (const main of [{ Focus: 0, Power: 0 }, { Focus: 9, Power: 9 }, {}]) {
    for (const attack of H.BASIC_ATTACKS) {
      const r = H.resolveRoll({ type: 'basic', attack, extraAcc: -2, extraDmg: '1d6', damageType: 'Arcane' }, main);
      for (const f of [r.dice, r.dmg, r.dmg2].filter(Boolean)) assert.doesNotThrow(() => parseFormula(f), f);
      assert.equal(r.times, attack === 'double' ? 2 : 1);
    }
    const c = H.resolveRoll({ type: 'custom', toHit: true, hitStat: 'Focus', hitBonus: 1, count: 3, die: 'd6', dmgStat: 'Power x 2', dmgBonus: 0, damageType: 'Arcane', times: 2 }, main);
    for (const f of [c.dice, c.dmg]) assert.doesNotThrow(() => parseFormula(f), f);
    assert.equal(c.times, 2);
  }
  const s = H.resolveRoll({ type: 'custom', toHit: true, hitStat: 'Focus', hitBonus: 1, count: 3, die: '6', dmgStat: 'Power', dmgBonus: 0 }, { Focus: 3, Power: 2 });
  assert.equal(s.dice, '1d20+3+1'); assert.equal(s.dmg, '3d6+2');
  const n = H.resolveRoll({ type: 'none', say: 'marks a target with a Stroke.' }, {});
  assert.equal(n.dice, ''); assert.equal(n.say, 'marks a target with a Stroke.');
});

test('compileAbility + resolveSheetAbility: a record the table route can use, recomputed from current stats', () => {
  const rec = H.compileAbility({ name: 'First Stroke', cost: { mana: 1, ap: 2, rp: '' }, choosePay: true, range: 'Melee Weapon Range', keywords: ['Combo', 'Inkbound'], roll: { type: 'basic', attack: 'light', extraDmg: '1d6', damageType: 'Physical' } });
  assert.deepEqual(rec.costs, [['mana', 1], ['ap', 2]]);
  assert.equal(rec.choice, true); assert.equal(rec.id, 'hb-first-stroke'); assert.equal(rec.group, 'Homebrew');
  const lo = H.resolveSheetAbility(rec, { Focus: 3, Power: 2 }); const hi = H.resolveSheetAbility(rec, { Focus: 5, Power: 4 });
  assert.equal(lo.dice, '1d20+3'); assert.equal(lo.dmg, '2d4+2+1d6');
  assert.equal(hi.dice, '1d20+5'); assert.equal(hi.dmg, '2d4+4+1d6');
  const one = H.compileAbility({ name: 'Blot Out', cost: { rp: 1 }, choosePay: true });
  assert.equal(one.choice, undefined, 'one cost is not a choice');
  assert.equal(H.resolveSheetAbility({ id: 'x', name: 'Old', dice: '1d6', costs: [] }, {}).dice, '1d6', 'records without a roll pass through');
});

test('checkAbility: custom range warns, custom keyword needs its one line, bad dice block the save', () => {
  const base = { name: 'Rift Pounce', cost: { mana: 2, ap: 3 }, range: '30ft', keywords: ['Teleport', 'Daze'], roll: { type: 'custom', toHit: true, hitStat: 'Focus', hitBonus: 0, count: 2, die: 'd8', dmgStat: 'Power', dmgBonus: 0 } };
  const ok = H.checkAbility(base, { keywords: KEYWORDS, ranges: RANGES, parseDice: parseFormula });
  assert.deepEqual(ok.errors, []); assert.deepEqual(ok.warnings, []);
  const custom = H.checkAbility({ ...base, range: 'Anywhere the ink has touched', keywords: ['Teleport', 'Inkbound'] }, { keywords: KEYWORDS, ranges: RANGES, parseDice: parseFormula });
  assert.equal(custom.warnings.length, 1); assert.match(custom.errors[0].message, /Inkbound/);
  const noted = H.checkAbility({ ...base, keywords: ['Inkbound'], keywordNotes: { Inkbound: 'Strokes stay when the target moves away.' } }, { keywords: KEYWORDS, ranges: RANGES, parseDice: parseFormula });
  assert.deepEqual(noted.errors, []);
  const bad = H.checkAbility({ ...base, roll: { ...base.roll, count: 200 } }, { keywords: KEYWORDS, ranges: RANGES, parseDice: parseFormula });
  assert.ok(bad.errors.some((x) => x.field === 'ability.roll.die'));
  const nothing = H.checkAbility({ ...base, roll: { type: 'custom', toHit: false, count: 0 } }, { keywords: KEYWORDS });
  assert.ok(nothing.errors.some((x) => /rolls nothing/.test(x.message)));
  assert.ok(H.checkAbility({ name: '', cost: { ap: 1.5 } }).errors.length >= 2);
});

test('vocabulary: official values keep their own spelling; ranges read distances', () => {
  assert.deepEqual(H.classify('  lock on ', KEYWORDS), { value: 'Lock On', official: true });
  assert.deepEqual(H.classifyKeywords('combo, Combo, Inkbound', KEYWORDS).map((k) => [k.value, k.official]), [['Combo', true], ['Inkbound', false]]);
  assert.equal(H.parseRange('35 ft').feet, 35); assert.equal(H.parseRange('35ft.').measurable, true);
  assert.equal(H.parseRange('melee weapon range', RANGES).text, 'Melee Weapon Range');
  assert.equal(H.parseRange('Wherever the ink is').kind, 'custom');
});

test('stat bonus lines and ancestry bonuses', () => {
  assert.equal(H.statBonusLine(['Fitness']), 'You gain +1 Fitness.');
  assert.equal(H.statBonusLine(['Presence', 'Cunning']), 'You gain +1 to Presence or Cunning.');
  assert.equal(H.statBonusLine(['Power', 'Focus', 'Agility', 'Toughness']), 'You gain +1 to Power, Focus, Agility or Toughness.');
  assert.deepEqual(H.ancestryBonuses('Chimera'), { main: 'Toughness', sub: 'Awareness', choice: false, homebrew: false });
  assert.equal(H.ancestryBonuses('Human').choice, true);
  assert.deepEqual(H.ancestryBonuses('Mirefolk', { Mirefolk: ['Cunning', 'Fitness'] }), { main: 'Cunning', sub: 'Fitness', choice: false, homebrew: true });
  assert.equal(H.ancestryBonuses('Nobody'), null);
});

test('class track: kinds are fixed, Heart and Soul need ticked stats', () => {
  const good = H.CLASS_TRACK.map((t) => ({ ...t, name: 'X', stats: t.kind === 'heart' ? ['Presence', 'Cunning'] : t.kind === 'soul' ? ['Agility'] : undefined, skills: t.kind === 'skills' ? ['Art'] : undefined }));
  assert.deepEqual(H.checkClassTrack(good).errors, []);
  const moved = good.map((l) => (l.level === 5 ? { ...l, kind: 'soul' } : l));
  assert.match(H.checkClassTrack(moved).errors[0].message, /always heart/);
  assert.ok(H.checkClassTrack(good.filter((l) => l.level !== 8)).errors.some((e) => /missing/.test(e.message)));
});

test('NPC classes: 8 per class, 20 in all, abilities come from the levels and go with them', () => {
  const track = (name) => PROGRESSION.find((c) => c.class === name).levels;
  const classes = [{ name: 'Fighter', level: 8, track: track('Fighter') }, { name: 'Merchant', level: 6, track: track('Merchant') }, { name: 'Brushblade', source: 'homebrew', level: 3, track: H.CLASS_TRACK.map((t) => ({ ...t, name: ['Ink and Steel', 'First Stroke', '', 'Blot Out', '', 'Cherry Petal Step', '', 'Masterwork'][t.level - 1] })) }];
  assert.equal(H.checkClassLevels(classes).total, 17); assert.deepEqual(H.checkClassLevels(classes).errors, []);
  const ab = H.npcClassAbilities(classes);
  assert.deepEqual(ab.filter((a) => a.className === 'Fighter').map((a) => a.name), ["Fighter's Journey", 'Charge', 'Power Strike', 'Slam', 'Defensive Flexibility']);
  assert.equal(ab.length, 5 + 4 + 2);
  const lowered = H.npcClassAbilities(classes.map((c) => (c.name === 'Fighter' ? { ...c, level: 2 } : c)));
  assert.equal(lowered.filter((a) => a.className === 'Fighter').length, 2);
  assert.match(H.checkClassLevels([...classes, { name: 'Duelist', level: 4 }]).errors.at(-1).message, /21 class levels/);
  assert.ok(H.checkClassLevels([{ name: 'Fighter', level: 9 }]).errors.length);
  assert.ok(H.checkClassLevels([{ name: 'Fighter', level: 1 }, { name: 'fighter', level: 1 }]).errors.length);
  assert.deepEqual(H.statPicksOwed(classes).map((p) => `${p.className}:${p.kind}`), ['Fighter:heart', 'Fighter:soul', 'Merchant:heart']);
});

test('props: each placed copy keeps its own contents; container loot is private until shown', () => {
  const crate = { id: 'hb-crate', width: 10, depth: 5, contents: [{ name: 'Healing Potion', qty: 2 }, { name: 'Coin', qty: 350 }] };
  const a = H.placeProp(crate, { id: 'p1', sceneId: 's1', x: 3, y: 4 }); const b = H.placeProp(crate, { id: 'p2', sceneId: 's1', x: 8, y: 4 });
  const a2 = H.setCopyContents(a, [{ name: 'Healing Potion', qty: 1 }, { name: "Smuggler's Ledger", qty: 1 }]);
  assert.equal(H.isEdited(a2, crate), true); assert.equal(H.isEdited(b, crate), false);
  assert.equal(crate.contents.length, 2, 'the entry is untouched'); assert.equal(H.isEdited(H.resetCopyContents(a2, crate), crate), false);
  const { copy, loot } = H.openContainer(a2, { characterId: 'rhea', at: 1 });
  assert.equal(loot.length, 2); assert.equal(copy.state, 'opened'); assert.deepEqual(copy.contents, []);
  assert.equal(H.lootFor(copy, { role: 'player', characterId: 'thorne' }).length, 0, 'nobody else sees it yet');
  assert.equal(H.lootFor(copy, { role: 'gm' }).length, 2, 'the GM always sees it');
  assert.throws(() => H.decideLoot(copy, loot[0].key, { characterId: 'thorne', choice: 'take' }), /Only the one who opened/);
  let c = H.decideLoot(copy, loot[0].key, { characterId: 'rhea', choice: 'take' });
  c = H.decideLoot(c, loot[1].key, { characterId: 'rhea', choice: 'show' });
  assert.equal(H.lootFor(c, { role: 'player', characterId: 'thorne' }).length, 2, 'taken and shown items are public');
  c = H.decideLoot(c, loot[1].key, { characterId: 'thorne', choice: 'claim' });
  assert.throws(() => H.decideLoot(c, loot[1].key, { characterId: 'rhea', choice: 'claim' }), /already took/);
  assert.throws(() => H.openContainer({ ...b, locked: true }, { characterId: 'rhea' }), /locked/);
  assert.throws(() => H.openContainer({ ...b, hidden: true }, { characterId: 'rhea' }), /not there/);
});

test('reach is set per prop (D5) and gathering goes straight to the gatherer, with an optional tool (D17, D18, D19)', () => {
  const crate = { x: 10, y: 10, w: 5, h: 5 };   // one 5ft square at grid 10,10 (5ft per grid unit)
  assert.equal(H.withinReach(crate, { x: 11.5, y: 10.5 }, '5ft'), true, 'next square');
  assert.equal(H.withinReach(crate, { x: 12.5, y: 10.5 }, '5ft'), false, 'two squares away');
  assert.equal(H.withinReach(crate, { x: 12.5, y: 10.5 }, '10ft'), true);
  assert.equal(H.withinReach(crate, { x: 90, y: 90 }, 'anywhere'), true);
  const vein = { id: 'v1', gather: { who: 'either', classes: ['Miner'], tool: 'Pickaxe' }, usesLeft: 1, contents: [{ name: 'Iron Ore', qty: 3 }] };
  assert.throws(() => H.gatherFrom(vein, { characterId: 'rhea', classes: ['Miner'], inventory: [] }), /need a Pickaxe/);
  const pick = [{ name: 'pickaxe' }];
  assert.throws(() => H.gatherFrom(vein, { characterId: 'rhea', classes: ['Fighter'], inventory: pick }), /check was not passed/);
  const { copy, items } = H.gatherFrom(vein, { characterId: 'rhea', classes: ['Miner'], inventory: pick });
  assert.deepEqual(items, [{ name: 'Iron Ore', qty: 3 }]); assert.equal(copy.usesLeft, 0);
  assert.throws(() => H.gatherFrom(copy, { characterId: 'thorne', checkPassed: true, inventory: pick }), /Nothing is left/);
  const classOnly = { ...vein, gather: { who: 'class', classes: ['Miner', 'Excavator'] } };
  assert.throws(() => H.gatherFrom(classOnly, { characterId: 'x', checkPassed: true }), /Only a Miner or Excavator/);
  const refill = { ...vein, gather: { who: 'check' }, usesLeft: null };
  assert.equal(H.gatherFrom(refill, { characterId: 'x', checkPassed: true }).copy.usesLeft, null, 'until the GM refills');
});

test('an ancestry may sit under a friend-shared homebrew race (D2), with the bonuses copied in', () => {
  assert.deepEqual(H.ancestryBonuses('Ashwalker', { Ashwalker: ['Power', 'Awareness'] }), { main: 'Power', sub: 'Awareness', choice: false, homebrew: true });
});

test('compendium: region suggestions from the 84 official habitats, and table copies without private fields', () => {
  const mons = json('clean/monster_details.json');
  const got = mons.map((m) => H.regionFromHabitat(m.habitat));
  const named = got.filter((r) => r && r !== 'Anywhere').length, anywhere = got.filter((r) => r === 'Anywhere').length, none = got.filter((r) => !r).length;
  assert.equal(named + anywhere + none, 84);
  assert.ok(named + anywhere >= 45, `${named + anywhere} matched`);   // 49 when this package was made; staff tag the rest
  assert.equal(H.regionFromHabitat('Usually found in a forest.'), 'Easter');
  assert.equal(H.regionFromHabitat('Can be found anywhere.'), 'Anywhere');
  assert.equal(H.regionFromHabitat('x'), null);
  const npc = { id: 'n1', kind: 'NPC', name: 'Odile Varne', secret: 'Sold the route', gmNote: 'Watch her', sharedWith: ['u2'] };
  const forPlayer = H.entryForTable(npc, { role: 'player' });
  assert.equal(forPlayer.secret, undefined); assert.equal(forPlayer.gmNote, undefined); assert.equal(forPlayer.sharedWith, undefined);
  assert.equal(forPlayer.canPlace, false); assert.equal(forPlayer.readOnly, true);
  const forGm = H.entryForTable(npc, { role: 'gm' });
  assert.equal(forGm.secret, 'Sold the route'); assert.equal(forGm.canPlace, true);
  assert.equal(H.entryForTable({ kind: 'Race', name: 'Astrakin' }, { role: 'gm' }).canPlace, false, 'races are looked up, not placed');
  assert.equal(npc.secret, 'Sold the route', 'the stored entry is untouched');
});
