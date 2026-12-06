// v0.5.0 (homebrew package HB-04): a token placed from an entry keeps a copy of its actions; the GM presses one and the server rolls it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique, makeTable } from './helpers.js';

let t; let gm; let player; let gid; let sid; let hb;
const SLASH = { name: 'Ink Slash', cost: { mana: 2 }, range: '5ft', effect: 'Leaves a stain.', roll: { type: 'custom', toHit: true, hitStat: 'Focus', count: 2, die: 'd6', dmgStat: 'Power', damageType: 'Dark', times: 2 } };
const ROAR = { name: 'Roar', cost: { ap: 1, rp: 1 }, choosePay: true, roll: { type: 'none', say: 'The cave shakes.' } };
before(async () => {
  t = await startApp(); const made = await makeTable(t); gm = made.gm; player = made.ps[0].c; gid = made.gid; sid = made.sid;
  await gm.patch(`/api/games/${gid}`, { settings: { homebrew: true } });
  hb = (await gm.post('/api/homebrew', { kind: 'Monster', name: unique('Inkbeast'), vis: 'private', main: { Focus: 3, Power: 2 }, derived: { HP: 30, Mana: 4, AP: 2 }, actions: [SLASH, ROAR] })).body.item;
});
after(async () => { await t.stop(); });
const place = (body = {}) => gm.post(`/api/games/${gid}/table/scenes/${sid}/tokens`, { name: 'Inkbeast', x: 100, y: 100, entryId: hb.id, ...body });

test('placing from an entry copies its hit points, pools and actions onto the token, for the GM only', async () => {
  const r = await place(); assert.equal(r.status, 200, JSON.stringify(r.body));
  const tok = r.body.token; assert.equal(tok.npc, true); assert.equal(tok.hp, 30); assert.equal(tok.max, 30);
  assert.deepEqual(tok.entry.pool, { mana: { cur: 4, max: 4 }, ap: { cur: 2, max: 2 } });
  assert.deepEqual(tok.entry.actions.map((a) => [a.name, a.dice, a.dmg, a.times]), [['Ink Slash', '1d20+3', '2d6+2', 2], ['Roar', '', '', 1]]);
  { const seen = (await player.get(`/api/games/${gid}/table`)).body.scenes.flatMap((s) => s.tokens).find((x) => x.id === tok.id); assert.ok(!seen || seen.entry === undefined, 'a player never receives the entry copy'); }
});

test('only the GM places from an entry, and only a monster or NPC this table can use', async () => {
  assert.equal((await place({ entryId: 'hb_nope' })).status, 400);
  const eq = (await gm.post('/api/homebrew', { kind: 'Equipment', name: unique('Blade'), vis: 'private' })).body.item;
  assert.equal((await place({ entryId: eq.id })).status, 400);
  const other = t.client(); await other.signIn(unique('stranger')); const theirs = (await other.post('/api/homebrew', { kind: 'Monster', name: unique('Theirs'), vis: 'private' })).body.item;
  assert.equal((await place({ entryId: theirs.id })).status, 400, 'a stranger\'s private entry is not at this table');
  assert.ok([403, 400].includes((await player.post(`/api/games/${gid}/table/scenes/${sid}/tokens`, { name: 'x', x: 100, y: 100, entryId: hb.id })).status));
});

test('pressing an action takes its cost from the pool and rolls on the server; a short pool refuses', async () => {
  const tok = (await place()).body.token; const slash = tok.entry.actions[0].id; const use = (body) => gm.post(`/api/games/${gid}/table/tokens/${tok.id}/actions/use`, body);
  const r = await use({ actionId: slash }); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.messages.length, 4, 'two attacks, each a roll to hit and a damage roll');
  assert.equal(r.body.messages[0].roll.formula, '1d20+3'); assert.match(r.body.messages[1].roll.label, /damage \(Dark\)/);
  assert.equal(r.body.pool.mana.cur, 2);
  assert.equal((await use({ actionId: slash })).status, 200);
  const short = await use({ actionId: slash }); assert.equal(short.status, 409); assert.equal(short.body.error.code, 'insufficient');
  assert.equal((await use({ actionId: slash, allowShort: true })).status, 200);
  assert.equal((await use({ actionId: 'act-nope' })).status, 404);
  assert.equal((await use({ actionId: slash, formula: '99d99' })).status, 400, 'the request cannot carry its own dice');
  assert.equal((await player.post(`/api/games/${gid}/table/tokens/${tok.id}/actions/use`, { actionId: slash })).status, 403);
});

test('an action with a choice of cost needs exactly one pick, and the GM can set or refill the pools', async () => {
  const tok = (await place()).body.token; const roar = tok.entry.actions[1].id; const use = (body) => gm.post(`/api/games/${gid}/table/tokens/${tok.id}/actions/use`, body);
  assert.equal((await use({ actionId: roar })).status, 400);
  const r = await use({ actionId: roar, picks: { ap: true } }); assert.equal(r.status, 200); assert.match(r.body.message.text, /uses Roar\. The cave shakes\./); assert.equal(r.body.pool.ap.cur, 1);
  const set = await gm.put(`/api/games/${gid}/table/tokens/${tok.id}/pool`, { mana: 1 }); assert.equal(set.body.pool.mana.cur, 1); assert.equal(set.body.pool.mana.max, 4);
  const full = await gm.put(`/api/games/${gid}/table/tokens/${tok.id}/pool`, { refill: true }); assert.deepEqual(full.body.pool, { mana: { cur: 4, max: 4 }, ap: { cur: 2, max: 2 } });
  const plain = (await gm.post(`/api/games/${gid}/table/scenes/${sid}/tokens`, { name: 'Plain', x: 50, y: 50, npc: true })).body.token;
  assert.equal((await gm.put(`/api/games/${gid}/table/tokens/${plain.id}/pool`, { refill: true })).status, 409);
});

test('a hidden token rolls hidden, and changing the entry later does not change tokens already placed', async () => {
  const tok = (await place({ hidden: true })).body.token;
  const r = await gm.post(`/api/games/${gid}/table/tokens/${tok.id}/actions/use`, { actionId: tok.entry.actions[0].id }); assert.ok(r.body.messages.every((m) => m.hidden));
  await gm.patch(`/api/homebrew/${hb.id}`, { actions: [] });
  const again = (await gm.get(`/api/games/${gid}/table`)).body.scenes.flatMap((s) => s.tokens).find((x) => x.id === tok.id); assert.equal(again.entry.actions.length, 2);
});
