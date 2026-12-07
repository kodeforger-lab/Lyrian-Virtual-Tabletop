import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique } from './helpers.js';
import * as B from '../../public/js/rules/build.js';

let t; let u; let guest; let D;
before(async () => { t = await startApp(); u = t.client(); await u.signIn(unique('Build')); guest = t.client(); D = (await guest.get('/api/reference/builder')).body.data; });
after(async () => { await t.stop(); });

const base = (over = {}) => ({
  ...B.emptyBuild(), game: 'lyrian', race: 'Human', hb: { main: 'Toughness', sub: 'Fitness' },
  main: { Power: 5, Focus: 4, Agility: 4, Toughness: 3 }, sub: { Fitness: 5, Cunning: 4, Reason: 3, Awareness: 2, Presence: 1 }, name: 'Test Hero', ...over,
});

test('reference data carries the full structure: 188 classes, 208 items, 6 races, 90 breakthroughs, no lore text', async () => {
  assert.equal(D.classes.length, 188); assert.equal(D.items.length, 208); assert.equal(D.races.length, 6); assert.equal(D.breakthroughs.length, 90);
  assert.deepEqual([1, 2, 3].map((n) => D.classes.filter((c) => c.tier === n).length), [28, 113, 47]);
  assert.equal(D.races.find((r) => r.name === 'Chimera').ancestries.length, 20);
  assert.equal(D.races.find((r) => r.name === 'Fae').ancestries.length, 13);
  assert.equal(D.races.find((r) => r.name === 'Youkai').ancestries.length, 11);
  assert.equal(D.races.find((r) => r.name === 'Demon').houses.length, 10);
  for (const c of D.classes) assert.ok(!('lore' in c) && !('desc' in c));
  assert.equal(JSON.stringify(D).includes('Fayto'), false);
  assert.equal((await t.client().get('/api/reference/builder')).status, 200, 'public');
});

test('derived stats follow the official formulas (example from the official builder)', () => {
  const d = B.derive(base(), D);
  assert.deepEqual(d, { HP: 60, Mana: 11, RP: 6, AP: 4, Evasion: 11, Guard: 4, Save: 4, Initiative: 4, Potency: 15, Speed: 20 });
  assert.equal(B.derive(base({ classes: [{ name: 'Fighter', level: 1, picks: [] }] }), D).HP, 65);
});

test('budgets: 300 breakthrough EXP, 1000 class EXP (+100 Human carries), 3 IP, 3000 Clim', () => {
  const b = B.budgets(base(), D);
  assert.equal(b.btTotal, 300); assert.equal(b.classTotal, 1100); assert.equal(b.ipTotal, 3); assert.equal(b.climTotal, 3000); assert.equal(b.carryExp, 100);
  const slow = B.budgets(base({ bt: ['Slow Starter'], race: 'Fae', ancestry: 'Pixie' }), D);
  assert.equal(slow.classTotal, 800);
  assert.equal(B.budgets(base({ bt: ['Rich Parents'] }), D).climTotal, 6000);
  assert.equal(B.budgets(base({ interlude: { job: 2, train: 1, other: 0 } }), D).climTotal, 3600);
});

test('class costs: unlock 100/200/300 plus 100 per level, mastered at level 8', () => {
  assert.equal(B.levelCost(D, 1, 1), 100); assert.equal(B.levelCost(D, 2, 1), 200); assert.equal(B.levelCost(D, 3, 1), 300);
  assert.equal(B.levelCost(D, 3, 8), 1000); assert.equal(B.levelCost(D, 1, 8), 800);
});

test('class requirements: mastery, tier, race, breakthrough and GM-checked clauses', () => {
  const none = base();
  assert.equal(B.classStatus(none, D, 'Fighter').state, 'ok');
  assert.equal(B.classStatus(none, D, 'Mage Knight').state, 'unmet');
  const mk = base({ classes: [{ name: 'Cavalier', level: 8, picks: [], soul: 'Power' }] });
  assert.equal(B.classStatus(mk, D, 'Mage Knight').state, 'ok');
  assert.equal(B.classStatus(none, D, 'Aeromancer').state, 'check', 'Wind mastery cannot be verified, so the GM confirms');
  assert.equal(B.classStatus(none, D, 'Arcanist').state, 'unmet');
  assert.equal(B.classStatus(base({ classes: [{ name: 'Fighter', level: 8, picks: [], soul: 'Power' }] }), D, 'Aeromancer').state, 'ok');
  assert.equal(B.classStatus(none, D, 'Acolyte').state, 'ok', 'Human satisfies Divine\'s Chosen or human');
  assert.equal(B.classStatus(base({ race: 'Fae', ancestry: 'Pixie' }), D, 'Acolyte').state, 'unmet');
  assert.equal(B.classStatus(base({ race: 'Fae', ancestry: 'Pixie', bt: ["Divine's Chosen"] }), D, 'Acolyte').state, 'ok');
  assert.equal(B.classStatus(none, D, 'Vampire').state, 'unmet');
  assert.equal(B.classStatus(base({ bt: ['Curse of Vampirism'] }), D, 'Vampire').state, 'ok');
  assert.equal(B.classStatus(mk, D, 'Evil Eye').state, 'check', 'eye slot cannot be verified in the builder');
  const t2 = base({ classes: [{ name: 'Cavalier', level: 8, soul: 'Power' }, { name: 'Mage Knight', level: 8, soul: 'Focus' }] });
  assert.equal(B.classStatus(t2, D, 'Trickster').state, 'ok');
  assert.equal(B.classStatus(t2, D, 'Great Knight').state, 'ok');
});

test('breakthrough status: needs, race limits, creation-only', () => {
  const bt = (n) => D.breakthroughs.find((x) => x.name === n);
  assert.equal(B.btStatus(base(), D, bt('Medium Armor Training')).state, 'unmet');
  assert.equal(B.btStatus(base({ bt: ['Light Armor Training'] }), D, bt('Medium Armor Training')).state, 'ok');
  assert.equal(B.btStatus(base(), D, bt('Fight and Flight')).state, 'unmet');
  assert.equal(B.btStatus(base({ race: 'Chimera', ancestry: 'Bearfolk' }), D, bt('Fight and Flight')).state, 'ok');
  assert.equal(B.btStatus(base({ race: 'Chimera', ancestry: 'Bearfolk' }), D, bt('Large Specimen')).state, 'ok');
  assert.equal(B.btStatus(base(), D, bt('Large Specimen')).state, 'unmet');
  assert.equal(B.btStatus(base({ race: 'Youkai', ancestry: 'Oni' }), D, bt('Large Specimen')).state, 'check', 'male Oni only');
  assert.equal(B.btStatus(base({ race: 'Youkai', ancestry: 'Nio' }), D, bt('Large Specimen')).state, 'ok');
});

test('validation catches broken builds', () => {
  assert.deepEqual(B.validate(base(), D, { final: true }), []);
  assert.ok(B.validate(base({ main: { Power: 5, Focus: 5, Agility: 5, Toughness: 5 } }), D).some((e) => e.step === 'stats'));
  assert.ok(B.validate(base({ race: '' }), D).some((e) => e.step === 'race'));
  assert.ok(B.validate(base({ race: 'Chimera', ancestry: '' }), D).some((e) => e.msg.includes('ancestry')));
  assert.ok(B.validate(base({ bt: ['Rich Parents', 'Slow Starter', 'Early Ascension'] }), D).some((e) => e.step === 'bt'), '900 EXP of breakthroughs');
  assert.ok(B.validate(base({ bt: ['Light Armor Training', 'Light Armor Training'] }), D).some((e) => e.msg.includes('once')));
  assert.equal(B.validate(base({ bt: ['Skill Training', 'Skill Training'] }), D).filter((e) => e.step === 'bt').length, 0, 'repeatable');
  assert.ok(B.validate(base({ classes: [{ name: 'Fighter', level: 9 }] }), D).some((e) => e.step === 'classes'));
  assert.ok(B.validate(base({ classes: [{ name: 'Fighter', level: 8, soul: '' }] }), D).some((e) => e.msg.includes('+1 main stat')));
  assert.ok(B.validate(base({ classes: [{ name: 'Aeromaster', level: 1 }] }), D).some((e) => e.msg.includes('needs')));
  assert.ok(B.validate(base({ classes: ['Fighter', 'Rogue', 'Ranger', 'Medic'].map((name) => ({ name, level: 1 })) }), D).some((e) => e.msg.includes('interlude points')), '4 classes need 4 IP');
  assert.ok(B.validate(base({ classes: [{ name: 'Fighter', level: 8, soul: 'Power' }, { name: 'Rogue', level: 8, soul: 'Power' }] }), D).some((e) => e.msg.includes('EXP')), '1600 EXP of 1100');
  assert.ok(B.validate(base({ skills: { personal: { Athletics: 19 } } }), D).some((e) => e.step === 'skills'));
  assert.ok(B.validate(base({ skills: { 'c:Fighter': { Athletics: 1 } } }), D).some((e) => e.step === 'skills'), 'class skill source needs Lv 3');
  assert.ok(B.validate(base({ eq: [{ name: 'Wyvern', qty: 1 }] }), D).some((e) => e.step === 'equip'), '10000 Clim');
  assert.ok(B.validate(base({ eq: [{ name: 'Not an item', qty: 1 }] }), D).some((e) => e.step === 'equip'));
  assert.equal(B.validate(base({ name: '' }), D, { final: true }).some((e) => e.step === 'review'), true);
  assert.equal(B.validate(base({ bt: ['Rich Parents', 'Slow Starter', 'Early Ascension'], override: true }), D).length, 0, 'override lifts budget limits');
});

test('skill points and expertise exchange', () => {
  const b = base({ skills: { race: { Athletics: 3 }, personal: { Magic: 10, History: 8 } }, xp: { race: { Athletics: 2 } } });
  const bu = B.budgets(b, D);
  assert.equal(bu.sources.find((s) => s.key === 'race').left, 0); assert.equal(bu.sources.find((s) => s.key === 'personal').left, 0);
  const tt = B.skillTotals(b, D); assert.equal(tt.pts.Athletics, 3); assert.equal(tt.exp.Athletics, 4);
  assert.deepEqual(B.validate(b, D), []);
  const l3 = base({ classes: [{ name: 'Fighter', level: 3, picks: [] }] });
  assert.ok(B.budgets(l3, D).sources.some((s) => s.key === 'c:Fighter' && s.total === 5));
});

test('cleanBuild drops unknown keys and bounds sizes', () => {
  const raw = { ...base(), evil: { __proto__: { x: 1 } }, name: 'x'.repeat(500), bt: new Array(100).fill('Fearless'), eq: [{ name: 'Torch', qty: 99999 }], main: { Power: 5, Hax: 99 } };
  const c = B.cleanBuild(raw, D);
  assert.equal('evil' in c, false); assert.equal(c.name.length, 60); assert.equal(c.bt.length, 40); assert.equal(c.eq[0].qty, 99); assert.equal('Hax' in c.main, false);
  assert.deepEqual(B.cleanBuild('nope', D), B.emptyBuild());
});

test('POST /api/builder/check is public and agrees with the shared module', async () => {
  const ok = await guest.post('/api/builder/check', { build: base() });
  assert.equal(ok.status, 200); assert.equal(ok.body.ok, true); assert.equal(ok.body.summary.derived.HP, 60); assert.equal(ok.body.summary.budgets.classTotal, 1100);
  const bad = await guest.post('/api/builder/check', { build: base({ main: { Power: 1, Focus: 1, Agility: 1, Toughness: 1 } }) });
  assert.equal(bad.body.ok, false); assert.equal(bad.body.firstBadStep, 'stats');
  assert.equal((await guest.post('/api/builder/check', { nope: 1 })).status, 400);
});

test('POST /api/characters/build: needs an account, computes stats on the server, rejects illegal builds', async () => {
  assert.equal((await guest.post('/api/characters/build', { build: base() })).status, 401);
  const full = base({
    race: 'Chimera', ancestry: 'Bearfolk', hb: { main: '', sub: '' }, bt: ['Light Armor Training', 'Wide Circuits I'],
    classes: [{ name: 'Fighter', level: 3, picks: ['Axes', 'Bow'], picksDone: true }],
    skills: { race: { Athletics: 5 }, personal: { Perception: 18 }, 'c:Fighter': { Survival: 5 } },
    eq: [{ name: 'Healing Potion', qty: 2 }, { name: 'Armor (Light)', qty: 1 }, { name: 'Mining Bag', qty: 1 }], name: 'Brannoc',
    // a tampered client also sends fake derived stats; they must be ignored
    derived: { HP: 9999 },
  });
  const r = await u.post('/api/characters/build', { build: full });
  assert.equal(r.status, 200, r.text);
  const c = r.body.character;
  assert.equal(c.name, 'Brannoc'); assert.equal(c.line, 'Chimera · Bearfolk');
  assert.equal(c.main.Toughness, 4); assert.equal(c.sub.Awareness, 3);
  assert.equal(c.derived.HP, 20 + 4 * 10 + 5); assert.equal(c.derived.Mana, 6 + 5 + 1);
  assert.deepEqual(c.classes, [['Fighter', 3]]);
  assert.ok(c.bt.includes('Wide Circuits I')); assert.equal(c.skills.Perception, 18); assert.equal(c.skills.Athletics, 5);
  assert.equal(c.inv.length, 3); assert.equal(c.exp, 0);
  assert.ok(c.traits.includes('Hibernate'));
  assert.equal(c.resources.hp.max, c.derived.HP);
  assert.equal((await u.get(`/api/characters/${c.id}`)).body.character.name, 'Brannoc');
  const illegal = await u.post('/api/characters/build', { build: base({ classes: [{ name: 'Aeromaster', level: 1 }] }) });
  assert.equal(illegal.status, 400); assert.equal(illegal.body.error.code, 'validation_failed');
  assert.equal((await u.post('/api/characters/build', { build: base({ name: '' }) })).status, 400);
  assert.equal((await u.post('/api/characters/build', { build: base({ bt: ['Rich Parents', 'Slow Starter', 'Early Ascension'] }) })).status, 400);
});

test('override builds are accepted but flagged for GM approval', async () => {
  const r = await u.post('/api/characters/build', { build: base({ override: true, bt: ['Rich Parents', 'Slow Starter', 'Early Ascension'], name: 'Overridden' }) });
  assert.equal(r.status, 200); assert.match(r.body.character.src, /needs GM approval/);
});

test('human carry-over EXP and interlude train actions land on the sheet', async () => {
  const r = await u.post('/api/characters/build', { build: base({ name: 'Carry', interlude: { job: 0, train: 2, other: 0 } }) });
  assert.equal(r.body.character.exp, 100 + 50);
});

test('.aschar export reads back through the importer (round trip)', async () => {
  const b = base({ name: 'Roundtrip', classes: [{ name: 'Fighter', level: 2, picks: [] }], bt: ['Light Armor Training'], skills: { personal: { Athletics: 4 } }, eq: [{ name: 'Torch', qty: 3 }] });
  const file = B.toAschar(b, D, 'vault-rt-1');
  assert.equal(file.format, 'angelssword-character'); assert.equal(file.character.derivedStats.hp, 65);
  const imp = await u.post('/api/characters/import', { file });
  assert.equal(imp.status, 200, imp.text);
  const c = imp.body.character;
  assert.equal(c.name, 'Roundtrip'); assert.equal(c.derived.HP, B.derive(b, D).HP); assert.deepEqual(c.classes, [['Fighter', 2]]); assert.equal(c.skills.Athletics, 4);
  const again = await u.post('/api/characters/import', { file });
  assert.equal(again.body.created, false, 'same vault id updates in place');
});

test('draft: save, read, replace, delete, and each account has its own', async () => {
  assert.equal((await guest.get('/api/builder/draft')).status, 401);
  assert.equal((await u.get('/api/builder/draft')).body.draft, null);
  assert.equal((await u.put('/api/builder/draft', { build: base({ name: 'Draft One' }) })).status, 200);
  assert.equal((await u.get('/api/builder/draft')).body.draft.name, 'Draft One');
  await u.put('/api/builder/draft', { build: base({ name: 'Draft Two' }) });
  assert.equal((await u.get('/api/builder/draft')).body.draft.name, 'Draft Two');
  const other = t.client(); await other.signIn(unique('Other'));
  assert.equal((await other.get('/api/builder/draft')).body.draft, null);
  await u.del('/api/builder/draft');
  assert.equal((await u.get('/api/builder/draft')).body.draft, null);
  await u.put('/api/builder/draft', { build: base({ name: 'Cleared on create' }) });
  await u.post('/api/characters/build', { build: base({ name: 'Made' }) });
  assert.equal((await u.get('/api/builder/draft')).body.draft, null, 'creating clears the draft');
});

test('hybrid race and demon house rules', () => {
  const h = base({ race: 'Special', hybrid: 'Faerie-Chimera Hybrid', base: 'Chimera', ancestry: 'Catfolk' });
  assert.deepEqual(B.validate(h, D), []);
  assert.equal(B.budgets(h, D).btSpent, 200); assert.equal(B.allBt(h, D)[0], 'Faerie-Chimera Hybrid (Race)');
  assert.equal(B.budgets(base({ race: 'Special', hybrid: 'Human-Chimera Hybrid', base: 'Human', hb: { main: 'Power', sub: 'Fitness' } }), D).classTotal, 1000, 'no extra EXP');
  const d = base({ race: 'Demon', ancestry: 'House Wi', hb: { main: '', sub: '' } });
  assert.deepEqual(B.validate(d, D), []);
  assert.ok(B.validate(base({ race: 'Demon', ancestry: 'Mixed House', hb: { main: '', sub: '' } }), D).some((e) => e.msg.includes('second house')));
  assert.deepEqual(B.validate(base({ race: 'Demon', ancestry: 'Mixed House', house2: 'House Lir', hb: { main: '', sub: '' } }), D), []);
});

test('finishing an unrelated new build can preserve the older draft', async () => {
  const p = t.client(); await p.signIn(unique('Keep draft'));
  assert.equal((await p.put('/api/builder/draft', { build: base({ name: 'Older draft' }) })).status, 200);
  const r = await p.post('/api/characters/build', { build: base({ name: 'Fresh character' }), keepDraft: true });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.character.name, 'Fresh character');
  assert.equal((await p.get('/api/builder/draft')).body.draft.name, 'Older draft');
  assert.equal((await p.post('/api/characters/build', { build: base({ name: 'Finish the draft' }) })).status, 200);
  assert.equal((await p.get('/api/builder/draft')).body.draft, null);
});

test('a newer explicit save survives completion and save attempts from an older tab', async () => {
  const tabA = t.client();
  const name = unique('Two tabs');
  await tabA.signIn(name);
  const tabB = t.client(); await tabB.signIn(name);
  const wroteA = await tabA.put('/api/builder/draft', { build: base({ name: 'Draft A' }), expectedRevision: 'none' });
  assert.equal(wroteA.status, 200, wroteA.text);
  const openedA = (await tabA.get('/api/builder/draft')).body;
  const wroteB = await tabB.put('/api/builder/draft', { build: base({ name: 'Draft B' }), expectedRevision: openedA.revision });
  assert.equal(wroteB.status, 200, wroteB.text);
  assert.notEqual(wroteB.body.revision, openedA.revision);

  const staleSave = await tabA.put('/api/builder/draft', { build: openedA.draft, expectedRevision: openedA.revision });
  assert.equal(staleSave.status, 409);
  assert.equal(staleSave.body.error.code, 'draft_changed');
  const first = await tabA.post('/api/characters/build', { build: openedA.draft, draftRevision: openedA.revision, keepDraft: false });
  assert.equal(first.status, 200, first.text);
  assert.equal(first.body.character.name, 'Draft A');
  const remaining = (await tabB.get('/api/builder/draft')).body;
  assert.equal(remaining.draft.name, 'Draft B');
  assert.equal(remaining.revision, wroteB.body.revision);
  const second = await tabB.post('/api/characters/build', { build: remaining.draft, draftRevision: remaining.revision, keepDraft: false });
  assert.equal(second.status, 200, second.text);
  assert.equal((await tabB.get('/api/builder/draft')).body.draft, null);
});
