// v0.4.9 (homebrew package HB-10): active actions built in the ability editor. The server checks each one with the same rules module
// the editor uses, keeps them on Monster and NPC entries only, and serves the lists the pick-or-type fields read.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique } from './helpers.js';

let t; let a;
before(async () => { t = await startApp(); a = t.client(); await a.signIn(unique('smith')); });
after(async () => { await t.stop(); });
const BASIC = { name: 'Ink Slash', cost: { mana: 1, ap: 2 }, range: 'Melee Weapon Range', keywords: ['Rapid'], effect: 'Make a Light attack.', roll: { type: 'basic', attack: 'light', extraDmg: '1d6', damageType: 'Dark' } };
const CUSTOM = { name: 'Tide Burst', cost: { mana: 3 }, range: '35ft', roll: { type: 'custom', toHit: true, hitStat: 'Focus', count: 2, die: 'd8', dmgStat: 'Power', dmgBonus: 2, times: 2 } };
const make = (over = {}) => a.post('/api/homebrew', { kind: 'Monster', name: unique('Inkbeast'), vis: 'private', ...over });

test('the reference lists are served to signed-in people only, with the rulebook keywords, ranges and damage types', async () => {
  assert.equal((await t.client().get('/api/reference/homebrew')).status, 401);
  const r = await a.get('/api/reference/homebrew'); assert.equal(r.status, 200);
  assert.ok(r.body.keywords.length >= 90 && r.body.keywords.every((k) => k.name && typeof k.text === 'string'));
  assert.ok(r.body.ranges.includes('Touch') && r.body.damageTypes.includes('Fire'));
  assert.deepEqual(r.body.basicAttacks, ['light', 'heavy', 'precise', 'double']);
});

test('a monster keeps its built actions, and an NPC can have them too', async () => {
  const m = await make({ actions: [BASIC, CUSTOM] }); assert.equal(m.status, 200, JSON.stringify(m.body));
  const got = (await a.get('/api/homebrew')).body.items.find((x) => x.id === m.body.item.id);
  assert.equal(got.actions.length, 2); assert.deepEqual(got.actions[0].roll, BASIC.roll); assert.equal(got.actions[1].roll.times, 2);
  const n = await a.post('/api/homebrew', { kind: 'NPC', name: unique('Scribe'), vis: 'private', actions: [BASIC] }); assert.equal(n.status, 200);
  const p = await a.patch(`/api/homebrew/${m.body.item.id}`, { actions: [CUSTOM] }); assert.equal(p.status, 200); assert.equal(p.body.item.actions.length, 1);
});

test('other kinds have no actions, and unknown fields inside an action are refused', async () => {
  const r = await a.post('/api/homebrew', { kind: 'Race', name: unique('Folk'), vis: 'private', actions: [BASIC] });
  assert.equal(r.status, 400); assert.equal(r.body.error.details[0].field, 'actions');
  assert.equal((await make({ actions: [{ ...BASIC, dice: '99d99' }] })).status, 400);
  assert.equal((await make({ actions: [{ ...BASIC, roll: { type: 'basic', attack: 'light', formula: '1d20' } }] })).status, 400);
});

test('the server refuses a roll it could not make, a custom keyword with no meaning, and two actions with one name', async () => {
  const bad = async (ab, field) => { const r = await make({ actions: [ab] }); assert.equal(r.status, 400, JSON.stringify(r.body)); assert.ok(r.body.error.details.some((f) => f.field.startsWith(field)), JSON.stringify(r.body.error)); };
  await bad({ ...BASIC, roll: { type: 'basic', attack: 'light', extraDmg: 'lots' } }, 'actions.0.roll');
  await bad({ ...BASIC, roll: { type: 'basic' } }, 'actions.0.roll');
  await bad({ ...CUSTOM, roll: { type: 'custom', toHit: false, count: 0, die: 'd6' } }, 'actions.0.roll');
  await bad({ ...BASIC, keywords: ['Inkbound'] }, 'actions.0.keywords');
  assert.equal((await make({ actions: [{ ...BASIC, keywords: ['Inkbound'], keywordNotes: { Inkbound: 'Cannot be healed until the ink dries.' } }] })).status, 200);
  const dup = await make({ actions: [BASIC, { ...CUSTOM, name: 'ink slash' }] }); assert.equal(dup.status, 400); assert.equal(dup.body.error.details[0].field, 'actions.1.name');
  assert.equal((await make({ actions: Array.from({ length: 13 }, (_, i) => ({ ...BASIC, name: `A${i}` })) })).status, 400);
});

test('an approved entry carries its actions into the compendium', async () => {
  const admin = t.client(); await admin.signIn('Mara');
  const m = await make({ actions: [BASIC] }); const id = m.body.item.id;
  assert.equal((await a.post(`/api/homebrew/${id}/submit`)).status, 200);
  const ok = await admin.post(`/api/staff/homebrew/${id}/approve`, {}); assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const entry = (await a.get('/api/compendium?category=monsters')).body.entries.find((e) => e.name === m.body.item.name);
  assert.ok(entry && entry.actions && entry.actions[0].name === 'Ink Slash', JSON.stringify(entry));
});
