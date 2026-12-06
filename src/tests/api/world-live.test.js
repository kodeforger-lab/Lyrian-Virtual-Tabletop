// v0.5.19 the live world map: who a visible character is to the viewer (so a town can count and group them), 48-hour sightings with
// "no longer there" votes and the staff's number of votes, and an NPC's hometown and last seen region.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique } from './helpers.js';

let t; let admin; let mod;
before(async () => { t = await startApp(); admin = t.client(); await admin.signIn('Mara'); mod = t.client(); await mod.signIn('Dev'); });
after(async () => { await t.stop(); });
const person = async (p) => { const c = t.client(); await c.signIn(unique(p)); return c; };
const befriend = async (a, b) => { const q = (await a.post('/api/friends/requests', { userId: b.user.id })).body.request; await b.post(`/api/friends/requests/${q.id}/accept`); };
const region = async (name, extra = {}) => (await admin.post('/api/staff/regional-maps', { name: unique(name), worldX: 300, worldY: 400, ...extra })).body.region;
const map = async (c, q = '') => (await c.get('/api/world-map' + q)).body;
const hero = async (c, name, reg, visibility) => { const ch = (await c.post('/api/characters', { name, main: { Power: 3, Focus: 3, Agility: 3, Toughness: 3 } })).body.character; const r = await c.patch(`/api/characters/${ch.id}/world-location`, { regionId: reg.id, visibility }); assert.equal(r.status, 200, r.text); return ch; };

test('each visible character says what it is to the viewer: mine, friend or public; a private one is seen by its owner alone', async () => {
  const reg = await region('Count Town'); const me = await person('Lm'); const pal = await person('Lp'); const loud = await person('Ll'); const shy = await person('Ls');
  await befriend(me, pal);
  const mine = await hero(me, 'Mine One', reg, 'private'), friend = await hero(pal, 'Pal One', reg, 'friends'), pub = await hero(loud, 'Loud One', reg, 'public'), priv = await hero(shy, 'Shy One', reg, 'private');
  const rel = async (c, q) => Object.fromEntries((await map(c, q)).characters.filter((x) => x.regionId === reg.id).map((x) => [x.name, x.rel]));
  assert.deepEqual(await rel(me), { 'Mine One': 'mine', 'Pal One': 'friend', 'Loud One': 'public' }, 'a private stranger is neither named nor counted');
  assert.deepEqual(await rel(t.client()), { 'Loud One': 'public' }, 'a guest sees only public locations');
  assert.deepEqual(await rel(admin), { 'Loud One': 'public' }, 'staff are shown other people\'s characters by the same rule as anyone');
  assert.deepEqual(await rel(admin, '?as=player'), { 'Loud One': 'public' }, 'the player preview counts what a player would');
  assert.equal((await map(me)).signedIn, true); assert.equal((await map(t.client())).signedIn, false);
  void mine; void friend; void pub; void priv;
});

test('sightings: a signed-in player drops up to three; everyone sees them; they leave after 48 hours', async () => {
  const a = await person('Sa'); const b = await person('Sb'); const guest = t.client();
  assert.equal((await guest.post('/api/world-map/sightings', { x: 100, y: 100, text: 'A caravan' })).status, 401);
  assert.equal((await a.post('/api/world-map/sightings', { x: 100, y: 100, text: '' })).status, 400);
  assert.equal((await a.post('/api/world-map/sightings', { x: 1001, y: 100, text: 'Off the map' })).status, 400);
  assert.equal((await a.post('/api/world-map/sightings', { x: 100, y: 100, text: 'x'.repeat(81) })).status, 400);
  assert.equal((await a.post('/api/world-map/sightings', { x: 100, y: 100, text: 'A caravan', ownerId: b.user.id })).status, 400, 'nothing but the place and the words is taken');
  assert.equal((await a.post('/api/world-map/sightings', { mapId: 'nope', x: 100, y: 100, text: 'A caravan' })).status, 404);
  const made = await a.post('/api/world-map/sightings', { x: 120, y: 340, text: 'A caravan heading north' });
  assert.equal(made.status, 200, made.text); const s = made.body.sighting;
  assert.deepEqual({ x: s.x, y: s.y, text: s.text, mine: s.mine, hoursLeft: s.hoursLeft, votes: s.votes, voted: s.voted, canVote: s.canVote, canRemove: s.canRemove }, { x: 120, y: 340, text: 'A caravan heading north', mine: true, hoursLeft: 48, votes: 0, voted: false, canVote: false, canRemove: true });
  const seen = async (c) => (await map(c)).sightings.find((x) => x.id === s.id);
  assert.equal((await seen(b)).mine, false); assert.equal((await seen(b)).canVote, true); assert.equal((await seen(b)).canRemove, false); assert.equal((await seen(b)).by, a.user.displayName);
  assert.equal((await seen(guest)).canVote, false, 'a guest sees it and cannot vote');
  assert.equal((await seen(admin)).canRemove, true);
  assert.deepEqual((await map(guest)).sightingRules, { hours: 48, max: 3, votesToClear: 5 });
  assert.doesNotMatch(JSON.stringify(await seen(b)), new RegExp(a.user.id), 'the owner is named, never identified by id');
  await a.post('/api/world-map/sightings', { x: 1, y: 1, text: 'Two' }); await a.post('/api/world-map/sightings', { x: 2, y: 2, text: 'Three' });
  const fourth = await a.post('/api/world-map/sightings', { x: 3, y: 3, text: 'Four' }); assert.equal(fourth.status, 409); assert.equal(fourth.body.error.code, 'limit_reached');
  // only the owner or an admin removes one
  assert.equal((await b.del(`/api/world-map/sightings/${s.id}`)).status, 403); assert.equal((await mod.del(`/api/world-map/sightings/${s.id}`)).status, 403); assert.equal((await guest.del(`/api/world-map/sightings/${s.id}`)).status, 401);
  // 48 hours: one that is 47 hours old is still there with an hour left; at 48 it is gone, and its place in the owner's three is free
  t.app.db.run('UPDATE world_sightings SET created_at = ? WHERE id = ?', t.app.clock.now() - 47 * 3600000 - 60000, s.id);
  assert.equal((await seen(b)).hoursLeft, 1);
  t.app.db.run('UPDATE world_sightings SET created_at = ? WHERE id = ?', t.app.clock.now() - 48 * 3600000, s.id);
  assert.equal(await seen(b), undefined); assert.equal((await b.put(`/api/world-map/sightings/${s.id}/vote`, { gone: true })).status, 404);
  assert.equal((await a.post('/api/world-map/sightings', { x: 3, y: 3, text: 'Four' })).status, 200);
  for (const x of (await map(a)).sightings.filter((q) => q.mine)) assert.equal((await a.del(`/api/world-map/sightings/${x.id}`)).status, 200);
});

test('votes: one each, never on your own, taken back freely; at the staff\'s number the sighting leaves the map; only an admin sets the number', async () => {
  const owner = await person('Vo'); const v1 = await person('V1'); const v2 = await person('V2'); const v3 = await person('V3');
  const s = (await owner.post('/api/world-map/sightings', { x: 500, y: 500, text: 'Smoke over the ridge' })).body.sighting; const vote = `/api/world-map/sightings/${s.id}/vote`;
  assert.equal((await t.client().put(vote, { gone: true })).status, 401);
  const own = await owner.put(vote, { gone: true }); assert.equal(own.status, 409); assert.equal(own.body.error.code, 'own_sighting');
  assert.equal((await v1.put(vote, { gone: 'yes' })).status, 400);
  assert.deepEqual((await v1.put(vote, { gone: true })).body, { cleared: false, votes: 1, votesToClear: 5 });
  assert.equal((await v1.put(vote, { gone: true })).body.votes, 1, 'a second vote from the same player counts once');
  assert.equal((await v1.put(vote, { gone: false })).body.votes, 0); assert.equal((await v1.put(vote, { gone: true })).body.votes, 1);
  const as = async (c) => (await map(c)).sightings.find((x) => x.id === s.id);
  assert.equal((await as(v1)).voted, true); assert.equal((await as(v2)).voted, false); assert.equal((await as(v2)).votes, 1);
  for (const c of [owner, mod, t.client()]) assert.ok([401, 403].includes((await c.patch('/api/staff/world-map/sightings', { votesToClear: 2 })).status));
  for (const bad of [1, 51, 2.5, '3']) assert.equal((await admin.patch('/api/staff/world-map/sightings', { votesToClear: bad })).status, 400);
  assert.deepEqual((await admin.patch('/api/staff/world-map/sightings', { votesToClear: 3 })).body, { votesToClear: 3, cleared: 0 });
  assert.equal((await as(v2)).votesToClear, 3);
  assert.equal((await v2.put(vote, { gone: true })).body.cleared, false);
  assert.deepEqual((await v3.put(vote, { gone: true })).body, { cleared: true, votes: 3, votesToClear: 3 });
  assert.equal(await as(owner), undefined, 'cleared by votes');
  // lowering the number clears a sighting that already has that many
  const s2 = (await owner.post('/api/world-map/sightings', { x: 500, y: 500, text: 'Riders at the ford' })).body.sighting;
  await v1.put(`/api/world-map/sightings/${s2.id}/vote`, { gone: true }); await v2.put(`/api/world-map/sightings/${s2.id}/vote`, { gone: true });
  assert.equal((await admin.patch('/api/staff/world-map/sightings', { votesToClear: 2 })).body.cleared, 1);
  assert.equal((await map(owner)).sightings.some((x) => x.id === s2.id), false);
  assert.equal((await admin.patch('/api/staff/world-map/sightings', { votesToClear: 5 })).status, 200);
});

test('sightings and the rest of the rules: none under the fog, none across a block, each world map has its own, an admin removes any', async () => {
  const a = await person('Fa'); const b = await person('Fb');
  const w2 = (await admin.post('/api/staff/world-maps', { title: unique('Second') })).body.world;
  const on2 = (await a.post('/api/world-map/sightings', { mapId: w2.id, x: 10, y: 10, text: 'On the second map' })).body.sighting;
  assert.equal((await map(b)).sightings.some((x) => x.id === on2.id), false); assert.equal((await map(b, `?map=${w2.id}`)).sightings.some((x) => x.id === on2.id), true);
  // fog: a player cannot drop one under it; one already there is hidden from other players, kept for its owner and staff
  const s = (await a.post('/api/world-map/sightings', { mapId: w2.id, x: 990, y: 990, text: 'Lights in the dark' })).body.sighting;
  await admin.put('/api/staff/world-map/fog', { mapId: w2.id, op: 'set', value: true, cells: [[39, 39]] });
  assert.equal((await b.post('/api/world-map/sightings', { mapId: w2.id, x: 990, y: 990, text: 'Under the fog' })).status, 400);
  const sees = async (c, q = '') => (await map(c, `?map=${w2.id}${q}`)).sightings.some((x) => x.id === s.id);
  assert.deepEqual([await sees(a), await sees(b), await sees(t.client()), await sees(admin), await sees(admin, '&as=player')], [true, false, false, true, false]);
  assert.equal((await b.put(`/api/world-map/sightings/${s.id}/vote`, { gone: true })).status, 404, 'what a player cannot see, they cannot vote on');
  await admin.put('/api/staff/world-map/fog', { mapId: w2.id, op: 'all', value: false });
  // a block either way hides it
  assert.equal(await sees(b), true); const blk = await b.post(`/api/blocks/${a.user.id}`); assert.equal(blk.status, 200, blk.text);
  assert.equal(await sees(b), false); assert.equal((await b.put(`/api/world-map/sightings/${s.id}/vote`, { gone: true })).status, 404);
  // an admin removes any sighting; removing the world map takes its sightings with it
  assert.equal((await admin.del(`/api/world-map/sightings/${s.id}`)).status, 200); assert.equal(await sees(a), false);
  assert.equal((await admin.del(`/api/staff/world-maps/${w2.id}`)).status, 200);
  assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM world_sightings WHERE world_id = ?', w2.id).n, 0);
});

test('an NPC has a hometown; away from it, a last seen region. Only an admin sets either, and a region players do not know is never named', async () => {
  const home = await region('Hearth'), away = await region('Farport'), dark = await region('Unknown Vale', { worldX: 990, worldY: 990 });
  const id = `npc_${unique('n')}`; t.app.db.run("INSERT INTO approved_entries (id, kind, name, region, data, approved_at) VALUES (?, 'NPC', 'Odile Varne', ?, '{}', ?)", id, home.name, t.app.clock.now());
  const npc = async (c, q = '') => (await map(c, q)).npcs.find((n) => n.id === id);
  const p = await person('Np');
  // with no staff setting, the region on the NPC's entry is the hometown
  assert.deepEqual((({ regionId, homeRegionId, seenRegionId, away: aw }) => ({ regionId, homeRegionId, seenRegionId, aw }))(await npc(p)), { regionId: home.id, homeRegionId: home.id, seenRegionId: null, aw: false });
  const put = (c, body) => c.put(`/api/staff/world-map/npcs/${id}`, body);
  for (const c of [p, mod, t.client()]) assert.ok([401, 403].includes((await put(c, { homeRegionId: home.id, seenRegionId: away.id })).status));
  assert.equal((await put(admin, { homeRegionId: 'nope', seenRegionId: null })).status, 404);
  assert.equal((await put(admin, { homeRegionId: home.id })).status, 400); assert.equal((await put(admin, { homeRegionId: home.id, seenRegionId: null, name: 'Renamed' })).status, 400);
  assert.equal((await admin.put('/api/staff/world-map/npcs/nope', { homeRegionId: home.id, seenRegionId: null })).status, 404);
  // away: listed where last seen, flagged away, and the hometown is still told
  assert.deepEqual((await put(admin, { homeRegionId: home.id, seenRegionId: away.id })).body.npc, { id, homeRegionId: home.id, seenRegionId: away.id, away: true });
  let n = await npc(p); assert.deepEqual([n.regionId, n.homeRegionId, n.seenRegionId, n.away], [away.id, home.id, away.id, true]); assert.equal(n.placed, undefined, 'staff-only detail');
  // last seen in the hometown is simply at home
  assert.deepEqual((await put(admin, { homeRegionId: home.id, seenRegionId: home.id })).body.npc, { id, homeRegionId: home.id, seenRegionId: null, away: false });
  // a hometown under the fog is not named to players; an NPC whose current region is under the fog is left out
  await admin.put('/api/staff/world-map/fog', { op: 'set', value: true, cells: [[39, 39]] });
  await put(admin, { homeRegionId: dark.id, seenRegionId: away.id });
  n = await npc(p); assert.deepEqual([n.regionId, n.homeRegionId, n.away], [away.id, null, true]); assert.doesNotMatch(JSON.stringify(await map(p)), new RegExp(dark.id));
  await put(admin, { homeRegionId: home.id, seenRegionId: dark.id });
  assert.equal(await npc(p), undefined); assert.equal((await npc(admin)).regionId, dark.id); assert.equal(await npc(admin, '?as=player'), undefined);
  await admin.put('/api/staff/world-map/fog', { op: 'all', value: false });
  // deleting a region forgets it as a hometown or a last seen place
  await put(admin, { homeRegionId: home.id, seenRegionId: away.id }); assert.equal((await admin.del(`/api/staff/regional-maps/${away.id}`)).status, 200);
  n = await npc(p); assert.deepEqual([n.regionId, n.away], [home.id, false]);
});
