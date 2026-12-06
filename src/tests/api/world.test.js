// The world map: staff-kept maps and fog, character positions shared from the sheet with a three-way visibility choice (v0.3.9),
// server-masked map pictures, and permanent death with Fallen memorials.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique, makeTable, PNG_1x1, openSse, until } from './helpers.js';
import { encodePng, decodePng } from '../../server/lib/pngmask.js';

let t; let admin; let mod;
before(async () => { t = await startApp(); admin = t.client(); await admin.signIn('Mara'); mod = t.client(); await mod.signIn('Dev'); });
after(async () => { await t.stop(); });
const person = async (p) => { const c = t.client(); await c.signIn(unique(p)); return c; };
const befriend = async (a, b) => { const q = (await a.post('/api/friends/requests', { userId: b.user.id })).body.request; await b.post(`/api/friends/requests/${q.id}/accept`); };
const region = async (name, extra = {}) => (await admin.post('/api/staff/regional-maps', { name, worldX: 300, worldY: 400, landmarks: [{ name: 'Old Gate', kind: 'town', x: 120, y: 640, note: 'The way in.' }], ...extra })).body.region;
const map = async (c) => (await c.get('/api/world-map')).body;

test('only an admin changes the world map and regional maps; everyone can read them', async () => {
  const user = await person('Wu');
  for (const c of [user, mod, t.client()]) {
    assert.ok([401, 403].includes((await c.patch('/api/staff/world-map', { title: 'Hijacked' })).status));
    assert.ok([401, 403].includes((await c.post('/api/staff/regional-maps', { name: 'Hijacked' })).status));
  }
  const up = await admin.post('/api/assets', { purpose: 'map', contentType: 'image/png', data: PNG_1x1.toString('base64') });
  assert.equal(up.status, 200, up.text); const assetId = up.body.asset.id;
  const w = await admin.patch('/api/staff/world-map', { title: 'Lyria', scaleLabel: '1 square = 10 miles', announcement: 'The northern pass is open.', theme: 'parchment', bgAssetId: assetId });
  assert.equal(w.status, 200, w.text); assert.equal(w.body.world.title, 'Lyria'); assert.match(w.body.world.bgUrl, /^\/api\/world-map\/image\/world\?v=[0-9a-f]{16}$/); assert.doesNotMatch(JSON.stringify(w.body), new RegExp(assetId), 'the stored picture is never named'); assert.equal(w.body.world.version, 1);
  assert.equal((await admin.patch('/api/staff/world-map', { announcement: 'Storms in the south.' })).body.world.version, 2);
  assert.equal((await admin.patch('/api/staff/world-map', { bgAssetId: 'nope' })).status, 400);
  assert.equal((await admin.patch('/api/staff/world-map', { theme: 'neon' })).status, 400);
  const a = await region('Saltmere', { description: 'A port town.', statusUpdate: 'Harbour closed for repairs.' });
  const b = await region('High Fen');
  assert.equal(a.slug, 'saltmere'); assert.equal(a.landmarks.length, 1); assert.ok(a.landmarks[0].id);
  assert.equal((await region('Saltmere')).slug !== 'saltmere', true, 'a second map of the same name gets its own address');
  // Edit: move the pin, post an update, add and remove landmarks.
  const ed = await admin.patch(`/api/staff/regional-maps/${a.id}`, { worldX: 610, statusUpdate: 'Harbour open again.', landmarks: [...a.landmarks, { name: 'Lighthouse', x: 900, y: 100 }] });
  assert.equal(ed.body.region.worldX, 610); assert.equal(ed.body.region.landmarks.length, 2); assert.equal(ed.body.region.landmarks[0].id, a.landmarks[0].id, 'an existing landmark keeps its id');
  assert.equal((await admin.patch(`/api/staff/regional-maps/${a.id}`, { landmarks: [{ name: 'Off the map', x: 1001, y: 5 }] })).status, 400);
  assert.equal((await mod.patch(`/api/staff/regional-maps/${a.id}`, { name: 'Nope' })).status, 403);
  assert.equal((await mod.del(`/api/staff/regional-maps/${a.id}`)).status, 403);
  // Reorder, then read as a guest.
  const all = (await map(admin)).regions.map((x) => x.id);
  assert.equal((await admin.post('/api/staff/regional-maps/order', { ids: [...all].reverse() })).status, 200);
  const guest = await map(t.client());
  assert.deepEqual(guest.regions.map((x) => x.id), [...all].reverse());
  assert.equal(guest.world.announcement, 'Storms in the south.'); assert.equal(guest.canEdit, false); assert.equal((await map(admin)).canEdit, true);
  assert.deepEqual([guest.characters, guest.memorials], [[], []]);
  assert.equal((await admin.del(`/api/staff/regional-maps/${b.id}`)).status, 200);
  assert.equal((await map(user)).regions.some((x) => x.id === b.id), false);
});

test('v0.3.9: session markers and "follow my session" are gone; nothing a GM does puts a marker on the world map', async () => {
  const reg = await region('Session Vale'); const T = await makeTable(t); const p0 = T.ps[0];
  for (const c of [T.gm, p0.c]) { assert.equal((await c.get(`/api/games/${T.gid}/world-location`)).status, 404); assert.equal((await c.patch(`/api/games/${T.gid}/world-location`, { regionId: reg.id })).status, 404); }
  assert.equal((await p0.c.patch(`/api/characters/${p0.char.id}/world-location`, { followSession: true })).status, 400, 'the follow switch is not a field any more');
  const m = await map(T.gm);
  assert.equal('sessions' in m, false);
  const loc = (await p0.c.get(`/api/characters/${p0.char.id}`)).body.character.worldLocation;
  assert.deepEqual(Object.keys(loc).sort(), ['locationLabel', 'note', 'regionId', 'sharedAt', 'shrouded', 'visibility', 'x', 'y']);
});

test('a player places their own living character and chooses who sees it: only me (the default), friends and party, or everyone', async () => {
  const reg = await region('Player Reach'); const a = await person('Ca'); const friend = await person('Cf'); const stranger = await person('Cs');
  const ch = (await a.post('/api/characters', { name: 'Wanderer', main: { Power: 3, Focus: 3, Agility: 3, Toughness: 3 } })).body.character;
  await befriend(a, friend);
  const loc = `/api/characters/${ch.id}/world-location`;
  assert.equal((await friend.patch(loc, { regionId: reg.id })).status, 404, 'only the owner places a character');
  const set = await a.patch(loc, { regionId: reg.id, landmarkId: reg.landmarks[0].id, note: 'Resting at the inn.' });
  assert.ok(set.body.location.sharedAt, 'the time the position was shared is kept');
  assert.deepEqual({ ...set.body.location, sharedAt: undefined }, { regionId: reg.id, locationLabel: 'Old Gate', x: 120, y: 640, note: 'Resting at the inn.', visibility: 'private', shrouded: false, sharedAt: undefined });
  const sees = async (c) => (await map(c)).characters.some((x) => x.id === ch.id);
  const who = async () => [await sees(a), await sees(friend), await sees(stranger), await sees(t.client())];
  assert.deepEqual(await who(), [true, false, false, false], 'private: only the owner');
  assert.equal((await a.patch(loc, { visibility: 'everyone' })).status, 400);
  assert.equal((await friend.patch(loc, { visibility: 'public' })).status, 404, 'only the owner chooses');
  assert.equal((await a.patch(loc, { visibility: 'friends' })).body.location.visibility, 'friends');
  assert.deepEqual(await who(), [true, true, false, false], 'friends and party');
  // "Party" is anyone at one of the same tables, friend or not.
  const g = (await a.post('/api/games', { name: 'Party ' + unique('') })).body.game; await a.patch(`/api/games/${g.id}`, { vis: 'public', open: true });
  assert.equal((await stranger.post(`/api/games/${g.id}/join`, {})).status, 200);
  assert.deepEqual(await who(), [true, true, true, false], 'a table-mate counts as party');
  assert.equal((await stranger.post(`/api/games/${g.id}/leave`, {})).status, 200);
  assert.deepEqual(await who(), [true, true, false, false]);
  await a.patch(loc, { visibility: 'public' });
  assert.deepEqual(await who(), [true, true, true, true], 'public: everyone, signed in or not');
  const seen = (await map(stranger)).characters.find((x) => x.id === ch.id);
  assert.equal(seen.visibility, undefined, 'the setting itself is told only to the owner'); assert.equal(seen.mine, false);
  assert.equal((await map(a)).characters.find((x) => x.id === ch.id).visibility, 'public');
  // A block either way hides even a public character from that person.
  await friend.post(`/api/blocks/${a.user.id}`);
  assert.equal(await sees(friend), false);
  await a.post(`/api/blocks/${stranger.user.id}`);
  assert.equal(await sees(stranger), false, 'the owner blocking someone hides it from them too');
  // The activity setting no longer decides this: it is the sheet's own choice.
  await a.patch('/api/account/social', { showOnlineStatus: false });
  assert.equal(await sees(t.client()), true);
  assert.equal((await a.patch(loc, { regionId: null })).body.location.regionId, null);
  assert.equal(await sees(a), false, 'a character with no place has no pin');
  assert.equal((await a.patch(loc, { reshare: true })).status, 400, 'nothing to share again');
});

test('permanent death: confirmed by name, by the owner or the GM; then frozen, off the table, unseated, and remembered', async () => {
  const reg = await region('Last Stand'); const T = await makeTable(t); const p0 = T.ps[0], p1 = T.ps[1]; const cid = p0.char.id;
  await T.gm.patch(`/api/games/${T.gid}`, { vis: 'private' });
  assert.equal((await p0.c.post(`${T.base}/scenes/${T.sid}/tokens`, { characterId: cid, x: 100, y: 100 })).status, 200);
  await p0.c.patch(`/api/characters/${cid}/world-location`, { regionId: reg.id, landmarkId: reg.landmarks[0].id });
  // 0 HP is not death.
  const hp0 = await p0.c.post(`${T.base}/characters/${cid}/resources/adjust`, { key: 'hp', delta: -9999 });
  assert.equal(hp0.status, 200, hp0.text);
  assert.equal((await p0.c.get(`/api/characters/${cid}`)).body.character.lifeStatus, 'alive');
  const kill = `${T.base}/characters/${cid}/confirm-death`;
  // Who may confirm, and how.
  assert.equal((await p1.c.post(kill, { confirmName: p0.char.name })).status, 404, 'another player cannot');
  const out = await person('Do'); assert.equal((await out.post(`/api/characters/${cid}/confirm-death`, { confirmName: p0.char.name })).status, 404);
  assert.equal((await T.gm.post(kill, { confirmName: 'wrong name' })).status, 400);
  assert.equal((await T.gm.post(kill, {})).status, 400);
  assert.equal((await p0.c.get(`/api/characters/${cid}`)).body.character.lifeStatus, 'alive');
  const done = await T.gm.post(kill, { confirmName: p0.char.name, cause: 'Slain by the Hidden ambusher.' });
  assert.equal(done.status, 200, done.text); assert.equal(done.body.character.lifeStatus, 'dead');
  assert.equal((await T.gm.post(kill, { confirmName: p0.char.name })).status, 404, 'no longer seated, so the GM has no say over it any more');
  assert.equal((await p0.c.post(`/api/characters/${cid}/confirm-death`, { confirmName: p0.char.name })).body.error.code, 'character_dead');
  // The sheet: fallen, with when, why and where, still readable by its owner.
  const sheet = (await p0.c.get(`/api/characters/${cid}`)).body.character;
  assert.equal(sheet.lifeStatus, 'dead'); assert.equal(sheet.deathCause, 'Slain by the Hidden ambusher.'); assert.deepEqual(sheet.deathLocation, { regionId: reg.id, locationLabel: 'Old Gate' }); assert.ok(sheet.diedAt);
  // Off the table: the token is gone for everyone, the seat is free, the table was told.
  const snap = (await T.gm.get(T.base)).body;
  assert.equal(snap.scenes.flatMap((s) => s.tokens).some((x) => x.characterId === cid), false);
  const seat = (await T.gm.get(`/api/games/${T.gid}/members`)).body.members.find((m) => m.user.id === p0.c.user.id);
  assert.equal(seat.character, null); assert.equal(seat.ready, false);
  assert.ok((await p1.c.get(`${T.base}/chat`)).body.messages.some((m) => /has fallen/.test(m.text) && /Slain by the Hidden ambusher/.test(m.text)));
  // Frozen: every way of changing it answers 409, whoever asks.
  const refused = [
    await p0.c.patch(`/api/characters/${cid}`, { name: 'Risen' }),
    await p0.c.patch(`/api/characters/${cid}/world-location`, { regionId: reg.id }),
    await p0.c.put(`/api/games/${T.gid}/me/character`, { characterId: cid, saveMode: 'new' }),
    await p0.c.post(`/api/characters/${cid}/spend-ip`, { action: 'train' }),
  ];
  for (const r of refused) assert.equal(r.status, 409, r.text);
  assert.throws(() => t.app.db.run("UPDATE characters SET name = 'Risen', data = '{}' WHERE id = ?", cid), /character_dead/, 'the database itself refuses, so no route can forget to check');
  assert.throws(() => t.app.db.run("UPDATE characters SET life_status = 'alive' WHERE id = ?", cid), /character_dead/);
  assert.equal((await p0.c.get(`/api/characters/${cid}`)).body.character.name, p0.char.name);
  // No live pin any more; a memorial where the character last shared.
  const m = await map(p0.c);
  assert.equal(m.characters.some((x) => x.id === cid), false);
  const mem = m.memorials.find((x) => x.id === cid);
  assert.deepEqual([mem.regionId, mem.locationLabel, mem.x, mem.y, mem.cause, mem.mine], [reg.id, 'Old Gate', 120, 640, 'Slain by the Hidden ambusher.', true]);
  // Table-mates see the memorial. While the game is private an outsider and a guest do not.
  const sees = async (c) => (await map(c)).memorials.some((x) => x.id === cid);
  assert.equal(await sees(p1.c), true); assert.equal(await sees(T.gm), true); assert.equal(await sees(out), false); assert.equal(await sees(t.client()), false);
  // A block hides it from that person; the owner's own switch hides it from everyone but the owner.
  await p1.c.post(`/api/blocks/${p0.c.user.id}`);
  assert.equal(await sees(p1.c), false);
  assert.equal((await T.gm.patch(`/api/characters/${cid}/memorial`, { show: false })).status, 404, 'only the owner has the switch');
  assert.equal((await p0.c.patch(`/api/characters/${cid}/memorial`, { show: false })).body.showMemorial, false);
  assert.equal(await sees(T.gm), false); assert.equal(await sees(p0.c), true);
  // The player can now seat a replacement.
  const next = (await p0.c.post('/api/characters', { name: 'Successor', main: { Power: 3, Focus: 3, Agility: 3, Toughness: 3 } })).body.character;
  assert.equal((await T.gm.post(`/api/games/${T.gid}/session`, { action: 'stop' })).status, 200);
  assert.equal((await p0.c.put(`/api/games/${T.gid}/me/character`, { characterId: next.id, saveMode: 'new' })).status, 200);
});

test('an owner can confirm the death of a character that is in no game; friends see the memorial', async () => {
  const reg = await region('Lonely Road'); const a = await person('La'); const friend = await person('Lf'); const other = await person('Lo');
  const ch = (await a.post('/api/characters', { name: 'Hermit', main: { Power: 3, Focus: 3, Agility: 3, Toughness: 3 } })).body.character;
  await befriend(a, friend);
  await a.patch(`/api/characters/${ch.id}/world-location`, { regionId: reg.id, locationLabel: 'A roadside shrine', x: 333, y: 444 });
  assert.equal((await friend.post(`/api/characters/${ch.id}/confirm-death`, { confirmName: 'Hermit' })).status, 404);
  assert.equal((await a.post(`/api/characters/${ch.id}/confirm-death`, { confirmName: 'Hermit', cause: 'Old age.' })).status, 200);
  const mem = (await map(friend)).memorials.find((x) => x.id === ch.id);
  assert.deepEqual([mem.locationLabel, mem.x, mem.y], ['A roadside shrine', 333, 444]);
  assert.equal((await map(other)).memorials.some((x) => x.id === ch.id), false);
  // Removing the regional map takes the marker off the map but leaves the character's record as it was.
  await admin.del(`/api/staff/regional-maps/${reg.id}`);
  assert.equal((await map(a)).memorials.some((x) => x.id === ch.id), false);
  assert.equal((await a.get(`/api/characters/${ch.id}`)).body.character.deathLocation.locationLabel, 'A roadside shrine');
});

// ---------------------------------------------------------------- fog of unknown regions (v0.3.8, reshaped in v0.3.9)
const hero = async (c, name) => (await c.post('/api/characters', { name: name + ' ' + unique(''), main: { Power: 3, Focus: 3, Agility: 3, Toughness: 3 } })).body.character;
const clearFog = async () => { await admin.put('/api/staff/world-map/fog', { op: 'all', value: false }); };
const bytes = async (c, url) => { const res = await fetch(c.base + url, { headers: { cookie: c.cookie || '' } }); return { status: res.status, type: res.headers.get('content-type'), cache: res.headers.get('cache-control'), body: Buffer.from(await res.arrayBuffer()) }; };

test('fog of unknown regions: only an admin paints it; under it, regions, landmarks and other people\'s markers do not exist', async () => {
  await clearFog();
  const fogAt = (fog, cx, cy) => fog[cy * 40 + cx];
  const hidden = await region('Veiled Reach ' + unique(''), { worldX: 810, worldY: 810 });
  const open = await region('Open Vale ' + unique(''), { worldX: 110, worldY: 110, landmarks: [{ name: 'Known Well', x: 100, y: 100 }, { name: 'Lost Shrine', x: 900, y: 900 }] });
  const a = await person('Fa'); const b = await person('Fb');
  const ca = await hero(a, 'Fogwalker'); const cb = await hero(b, 'Wayfinder');
  const shrine = open.landmarks.find((l) => l.name === 'Lost Shrine');
  for (const [c, ch] of [[a, ca], [b, cb]]) assert.equal((await c.patch(`/api/characters/${ch.id}/world-location`, { regionId: open.id, landmarkId: shrine.id, visibility: 'public' })).status, 200);
  assert.equal((await map(a)).fogGrid, 40); assert.equal((await map(a)).world.fog.length, 1600);

  for (const c of [a, mod, t.client()]) assert.ok([401, 403].includes((await c.put('/api/staff/world-map/fog', { op: 'all', value: true })).status));
  assert.equal((await admin.put('/api/staff/world-map/fog', { op: 'set', value: true })).status, 400, 'set needs squares');
  assert.equal((await admin.put('/api/staff/world-map/fog', { op: 'set', value: true, cells: [[40, 0]] })).status, 400, 'squares must be on the grid');
  assert.equal((await admin.put('/api/staff/world-map/fog', { op: 'set', value: true, cells: [[1, 1]], role: 'admin' })).status, 400, 'no extra fields');
  assert.equal((await admin.put('/api/staff/world-map/fog', { regionId: 'reg_nope', op: 'all', value: true })).status, 404);

  // World fog over the far region's marker (810, 810 is square 32, 32).
  const w = await admin.put('/api/staff/world-map/fog', { op: 'set', value: true, cells: [[32, 32], [33, 32]] });
  assert.equal(w.status, 200, w.text); assert.equal(w.body.covered, 2); assert.equal(fogAt(w.body.fog, 32, 32), '1');
  for (const c of [a, t.client(), mod]) { const m = await map(c); assert.equal(m.regions.some((x) => x.id === hidden.id), false, 'an unknown region is not listed'); assert.equal(JSON.stringify(m).includes(hidden.name), false, 'nor named anywhere'); }
  assert.equal((await map(admin)).regions.some((x) => x.id === hidden.id), true, 'staff still see it');
  assert.equal((await a.patch(`/api/characters/${ca.id}/world-location`, { regionId: hidden.id })).status, 404, 'nobody can place themselves in an unknown region');

  // Regional fog over the shrine (900, 900 is square 36, 36).
  assert.equal((await admin.put('/api/staff/world-map/fog', { regionId: open.id, op: 'set', value: true, cells: [[36, 36]] })).status, 200);
  const ma = await map(a); const reg = ma.regions.find((x) => x.id === open.id);
  assert.deepEqual(reg.landmarks.map((l) => l.name), ['Known Well'], 'a landmark under the fog is left out');
  assert.equal(ma.characters.some((c) => c.id === cb.id), false, 'someone else standing under the fog is not shown, even if public');
  assert.equal((await map(admin)).regions.find((x) => x.id === open.id).landmarks.length, 2);
  assert.equal((await b.patch(`/api/characters/${cb.id}/world-location`, { regionId: open.id, landmarkId: shrine.id })).status, 400, 'a hidden landmark cannot be chosen');
  assert.equal((await b.patch(`/api/characters/${cb.id}/world-location`, { regionId: open.id, x: 910, y: 910, locationLabel: 'Somewhere' })).status, 400, 'nor a point under the fog');
  const well = open.landmarks.find((l) => l.name === 'Known Well');
  assert.equal((await b.patch(`/api/characters/${cb.id}/world-location`, { regionId: open.id, landmarkId: well.id })).status, 200);
  assert.equal((await map(a)).characters.some((c) => c.id === cb.id), true, 'back in the known part, they are shown again');

  assert.equal((await admin.put('/api/staff/world-map/fog', { regionId: open.id, op: 'all', value: false })).body.covered, 0);
  assert.equal((await admin.put('/api/staff/world-map/fog', { op: 'all', value: true })).body.covered, 1600);
  assert.equal((await map(a)).regions.length, 0, 'with the whole world covered, no region is known');
  await clearFog();
  assert.equal((await map(a)).regions.some((x) => x.id === hidden.id), true);
});

test('a stranded character: when staff cover its place, the owner is told "Shrouded Territory" and nothing else, and can move to any revealed region', async () => {
  await clearFog();
  const lost = await region('Sunken Hold ' + unique(''), { worldX: 610, worldY: 210, description: 'Secret lore.', landmarks: [{ name: 'Drowned Vault', x: 300, y: 300, note: 'Do not tell.' }] });
  const safe = await region('Bright Meadow ' + unique(''), { worldX: 110, worldY: 510 });
  const a = await person('Sa'); const ch = await hero(a, 'Castaway'); const loc = `/api/characters/${ch.id}/world-location`;
  await a.patch(loc, { regionId: lost.id, landmarkId: lost.landmarks[0].id, note: 'Diving.', visibility: 'public' });
  // 1. The whole region becomes unknown (610, 210 is square 24, 8).
  await admin.put('/api/staff/world-map/fog', { op: 'set', value: true, cells: [[24, 8]] });
  const mine = (await map(a)).characters.find((x) => x.id === ch.id);
  assert.deepEqual([mine.regionId, mine.locationLabel, mine.x, mine.y, mine.shrouded, mine.mine], [null, 'Shrouded Territory', null, null, true, true]);
  const whole = JSON.stringify(await map(a));
  for (const secret of [lost.id, lost.name, 'Drowned Vault', 'Secret lore.', 'Do not tell.']) assert.equal(whole.includes(secret), false, `"${secret}" must not reach the player`);
  const sheet = (await a.get(`/api/characters/${ch.id}`)).body.character.worldLocation;
  assert.deepEqual([sheet.regionId, sheet.locationLabel, sheet.x, sheet.shrouded, sheet.note], [null, 'Shrouded Territory', null, true, 'Diving.']);
  assert.equal(JSON.stringify((await a.get('/api/characters')).body).includes('Drowned Vault'), false, 'nor through the character list');
  const other = await person('Sb');
  assert.equal((await map(other)).characters.some((x) => x.id === ch.id), false, 'nobody else sees a shrouded character');
  assert.equal((await map(admin)).characters.find((x) => x.id === ch.id).locationLabel, 'Drowned Vault', 'staff see the truth');
  // Still theirs to manage: share again, change who sees it, and leave.
  assert.equal((await a.patch(loc, { reshare: true })).body.location.shrouded, true);
  assert.equal((await a.patch(loc, { visibility: 'friends' })).body.location.locationLabel, 'Shrouded Territory');
  const moved = await a.patch(loc, { regionId: safe.id, locationLabel: 'By the stream' });
  assert.equal(moved.status, 200, moved.text); assert.deepEqual([moved.body.location.regionId, moved.body.location.locationLabel, moved.body.location.shrouded], [safe.id, 'By the stream', false]);
  // 2. Only the point inside a known region is covered: the region stays, the label is scrubbed.
  await clearFog();
  await a.patch(loc, { regionId: lost.id, landmarkId: lost.landmarks[0].id });
  await admin.put('/api/staff/world-map/fog', { regionId: lost.id, op: 'set', value: true, cells: [[12, 12]] });
  const pt = (await map(a)).characters.find((x) => x.id === ch.id);
  assert.deepEqual([pt.regionId, pt.locationLabel, pt.shrouded], [lost.id, 'Shrouded Territory', true]);
  assert.equal(JSON.stringify(await map(a)).includes('Drowned Vault'), false);
  await admin.put('/api/staff/world-map/fog', { regionId: lost.id, op: 'all', value: false });
  assert.equal((await map(a)).characters.find((x) => x.id === ch.id).locationLabel, 'Drowned Vault', 'revealed again, the place has its name back');
});

test('map pictures: players never get the stored picture; theirs has the fog painted in on the server, and the raw address is closed', async () => {
  await clearFog();
  // A 40 by 40 picture, one pixel per fog square, every pixel a different colour, so each square can be checked exactly.
  const w = 40, h = 40, px = Buffer.alloc(w * h * 3); for (let i = 0; i < w * h; i++) { px[i * 3] = 50 + (i % 200); px[i * 3 + 1] = 60 + ((i * 7) % 190); px[i * 3 + 2] = 200; }
  const png = encodePng({ w, h, bpp: 3, px });
  const player = await person('Ia');
  assert.equal((await player.upload('worldmap', png)).status, 403, 'only an admin uploads a world map picture');
  const up = await admin.upload('worldmap', png); assert.equal(up.status, 200, up.text); const assetId = up.body.asset.id;
  assert.equal((await admin.patch('/api/staff/world-map', { bgAssetId: assetId })).status, 200);
  const raw = `/api/assets/${assetId}`;
  // The stored picture: staff only, and its id is in no answer a player gets.
  assert.equal((await bytes(admin, raw)).status, 200);
  for (const c of [player, mod, t.client()]) assert.equal((await bytes(c, raw)).status, 404, 'the raw picture is closed to everyone but staff');
  for (const c of [player, t.client()]) assert.equal(JSON.stringify(await map(c)).includes(assetId), false);
  // No fog: the player's picture is the picture.
  const u0 = (await map(player)).world.bgUrl; assert.match(u0, /^\/api\/world-map\/image\/world\?v=[0-9a-f]{16}&as=player$/);
  const p0 = await bytes(player, u0); assert.equal(p0.status, 200); assert.ok(decodePng(p0.body).px.equals(px)); assert.match(p0.cache, /private/); assert.match(p0.cache, /immutable/);
  // Cover two squares: the address changes, and those pixels are gone from the bytes.
  await admin.put('/api/staff/world-map/fog', { op: 'set', value: true, cells: [[3, 2], [39, 39]] });
  const u1 = (await map(player)).world.bgUrl; assert.notEqual(u1, u0, 'a new fog is a new address, so no stale copy is shown');
  const p1 = await bytes(player, u1); assert.equal(p1.status, 200); assert.equal(p1.type, 'image/png');
  const got = decodePng(p1.body).px;
  for (let i = 0; i < w * h; i++) { const covered = i === 2 * 40 + 3 || i === 39 * 40 + 39; const same = got.subarray(i * 3, i * 3 + 3).equals(px.subarray(i * 3, i * 3 + 3)); assert.equal(same, !covered, `pixel ${i}`); }
  assert.deepEqual([...got.subarray((2 * 40 + 3) * 3, (2 * 40 + 3) * 3 + 3)], [10, 12, 20]);
  // The old address now answers with the masked picture too (never the old bytes), and is not cached as current.
  const stale = await bytes(player, u0); assert.ok(stale.body.equals(p1.body)); assert.match(stale.cache, /no-cache/);
  assert.ok((await bytes(t.client(), u1)).body.equals(p1.body), 'a guest gets the same masked picture');
  // Staff get the stored picture, and the player's view when they ask for it.
  const su = (await map(admin)).world.bgUrl; assert.ok(decodePng((await bytes(admin, su)).body).px.equals(px));
  const pv = await admin.get('/api/world-map?as=player'); assert.equal(pv.body.preview, true); assert.equal(pv.body.canEdit, true);
  assert.ok((await bytes(admin, pv.body.world.bgUrl)).body.equals(p1.body), 'preview as player shows staff exactly what players get');
  assert.ok((await bytes(player, su)).body.equals(p1.body), 'a player who learns the staff address still gets the masked picture');
  // A regional map: its picture follows its own fog, and an unknown region has no picture at all.
  const reg = await region('Painted Fen ' + unique(''), { worldX: 510, worldY: 510, bgAssetId: assetId });
  await admin.put('/api/staff/world-map/fog', { regionId: reg.id, op: 'set', value: true, cells: [[0, 0]] });
  const ru = (await map(player)).regions.find((x) => x.id === reg.id).bgUrl;
  const rp = decodePng((await bytes(player, ru)).body).px; assert.deepEqual([...rp.subarray(0, 3)], [10, 12, 20]); assert.ok(rp.subarray(3).equals(px.subarray(3)));
  await admin.put('/api/staff/world-map/fog', { op: 'set', value: true, cells: [[20, 20]] });   // 510, 510: the region is now unknown
  assert.equal((await bytes(player, ru)).status, 404); assert.equal((await bytes(player, `/api/world-map/image/${reg.id}`)).status, 404);
  assert.equal((await bytes(admin, `/api/world-map/image/${reg.id}`)).status, 200);
  // A picture the server cannot repaint (a JPEG) is not sent at all while any of its map is covered.
  await clearFog();
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]), Buffer.from('JFIF\0'), Buffer.alloc(40)]);
  const ju = await admin.upload('worldmap', jpg, 'image/jpeg'); assert.equal(ju.status, 200, ju.text);
  await admin.patch('/api/staff/world-map', { bgAssetId: ju.body.asset.id });
  assert.equal((await bytes(player, (await map(player)).world.bgUrl)).status, 200, 'with no fog it is sent as it is');
  await admin.put('/api/staff/world-map/fog', { op: 'set', value: true, cells: [[0, 0]] });
  assert.equal((await map(player)).world.bgUrl, null, 'covered and unpaintable: players get the plain colours, never the art');
  assert.equal((await bytes(player, '/api/world-map/image/world')).status, 404);
  assert.ok((await map(admin)).world.bgUrl);
  await admin.patch('/api/staff/world-map', { bgAssetId: null }); await clearFog();
  assert.equal((await bytes(player, raw)).status, 404, 'still closed while a regional map uses it');
});

test('a character position carries the time it was last shared; re-share moves it, a visibility change does not', async () => {
  const reg = await region('Clockwork ' + unique('')); const a = await person('Ta'); const ch = await hero(a, 'Timekeeper'); const loc = `/api/characters/${ch.id}/world-location`;
  const first = (await a.patch(loc, { regionId: reg.id })).body.location.sharedAt;
  assert.ok(first);
  t.app.clock.advance(60000);
  assert.equal((await a.patch(loc, { visibility: 'friends' })).body.location.sharedAt, first, 'a setting change is not a new position');
  const again = (await a.patch(loc, { reshare: true })).body.location.sharedAt;
  assert.ok(Date.parse(again) > Date.parse(first));
  t.app.clock.advance(60000);
  const noted = (await a.patch(loc, { note: 'Moved on.' })).body.location.sharedAt;
  assert.ok(Date.parse(noted) > Date.parse(again));
  assert.equal((await map(a)).characters.find((c) => c.id === ch.id).sharedAt, noted);
});

test('the live channel: anyone with the map open is told when fog or a position changes, and the event carries nothing but a time', async () => {
  const reg = await region('Signal Hill ' + unique('')); const a = await person('La'); const ch = await hero(a, 'Beacon');
  const guest = await openSse(t.client(), '/api/world-map/events'); const user = await openSse(a, '/api/world-map/events');
  assert.equal(guest.status, 200); assert.equal(user.status, 200);
  await until(() => guest.of('hello').length && user.of('hello').length);
  await a.patch(`/api/characters/${ch.id}/world-location`, { regionId: reg.id });
  await until(() => guest.of('world_map').length === 1 && user.of('world_map').length === 1);
  await admin.put('/api/staff/world-map/fog', { op: 'set', value: true, cells: [[5, 5]] });
  await until(() => guest.of('world_map').length === 2);
  await admin.patch(`/api/staff/regional-maps/${reg.id}`, { statusUpdate: 'Beacons lit.' });
  await until(() => guest.of('world_map').length === 3);
  for (const e of guest.of('world_map')) assert.deepEqual(Object.keys(e.json), ['at'], 'the event says only that something changed');
  assert.equal(guest.raw.includes(reg.name) || guest.raw.includes(ch.id), false);
  guest.abort(); user.abort(); await clearFog();
});

test('v0.4.0 points of interest: hidden ones never reach players; players: false cannot be chosen; flags round-trip for staff', async () => {
  const r = await region('Flag Vale ' + unique(''), { landmarks: [
    { name: 'Open Inn', kind: 'town', x: 100, y: 100 },
    { name: 'Sunken Bell', kind: 'ruin', x: 200, y: 200, hidden: true },
    { name: 'Guard Post', kind: 'fort', x: 300, y: 300, players: false, expedition: true },
  ] });
  const p = await person('Wanderer');
  const seen = (await map(p)).regions.find((x) => x.id === r.id);
  assert.deepEqual(seen.landmarks.map((l) => l.name).sort(), ['Guard Post', 'Open Inn']);
  assert.ok(!JSON.stringify(await map(p)).includes('Sunken Bell'));
  const staffSee = (await map(admin)).regions.find((x) => x.id === r.id).landmarks;
  const post = staffSee.find((l) => l.name === 'Guard Post');
  assert.equal(post.players, false); assert.equal(post.expedition, true); assert.equal(staffSee.find((l) => l.name === 'Open Inn').expedition, false);
  const ch = (await p.post('/api/characters', { name: 'Walker ' + unique(''), main: { Power: 3, Focus: 3, Agility: 3, Toughness: 3 } })).body.character;
  assert.equal((await p.patch(`/api/characters/${ch.id}/world-location`, { regionId: r.id, landmarkId: post.id })).status, 400);
  assert.equal((await p.patch(`/api/characters/${ch.id}/world-location`, { regionId: r.id, landmarkId: staffSee.find((l) => l.name === 'Open Inn').id })).status, 200);
});

test('v0.5.6 the masked picture cache: keyed by map, picture and fog; a change to a map drops that map\'s entries at once', async () => {
  const w = 40, h = 40, px = Buffer.alloc(w * h * 3, 120); const png = encodePng({ w, h, bpp: 3, px });
  const player = await person('Mc'); const C = t.app.worldMaskCache;
  const asset = (await admin.upload('worldmap', png)).body.asset.id; await admin.patch('/api/staff/world-map', { bgAssetId: asset });
  await admin.put('/api/staff/world-map/fog', { op: 'all', value: false }); await admin.put('/api/staff/world-map/fog', { op: 'set', value: true, cells: [[1, 1]] });
  const reg = await region(unique('Cache region'), { bgAssetId: asset, worldX: 900, worldY: 900 }); await admin.put('/api/staff/world-map/fog', { regionId: reg.id, op: 'set', value: true, cells: [[5, 5]] });
  const m = await map(player); await player.get(m.world.bgUrl); await player.get(m.regions.find((x) => x.id === reg.id).bgUrl);
  const world0 = C.keys().filter((k) => k.startsWith('world|')), reg0 = C.keys().filter((k) => k.startsWith(`${reg.id}|`));
  assert.equal(world0.length, 1); assert.equal(reg0.length, 1); assert.ok(world0[0].includes(`|${asset}|`), 'the key names the map, the picture and the fog state');
  assert.notEqual(world0[0].split('|')[2], reg0[0].split('|')[2], 'the same picture under two fogs is two entries');
  // the world's fog changes: its entry goes now; the region's stays
  await admin.put('/api/staff/world-map/fog', { op: 'set', value: true, cells: [[2, 2]] });
  assert.equal(C.keys().filter((k) => k.startsWith('world|')).length, 0); assert.deepEqual(C.keys().filter((k) => k.startsWith(`${reg.id}|`)), reg0);
  // the region is changed, then removed: its entries go too
  await admin.put(`/api/staff/regional-maps/${reg.id}`, { name: 'Renamed' }).catch(() => null); await admin.patch(`/api/staff/regional-maps/${reg.id}`, { name: 'Renamed' }).catch(() => null);
  assert.equal(C.keys().filter((k) => k.startsWith(`${reg.id}|`)).length, 0);
  // never more than twelve repaints are kept
  for (let i = 0; i < 16; i++) { await admin.put('/api/staff/world-map/fog', { op: 'set', value: i % 2 === 0, cells: [[10 + i, 10]] }); await player.get((await map(player)).world.bgUrl); }
  assert.ok(C.size() <= 12);
  await admin.put('/api/staff/world-map/fog', { op: 'all', value: false });
});

test('v0.5.10 several world maps: each has its own picture, fog and regional maps; one map\'s fog never hides another map\'s regions', async () => {
  await admin.put('/api/staff/world-map/fog', { op: 'all', value: false });
  const player = await person('Wm'); const base = await map(player); assert.deepEqual(base.worlds[0], { id: 'default', title: base.world.title }); assert.equal(base.world.id, 'default');
  assert.equal((await player.post('/api/staff/world-maps', { title: 'Mirane' })).status, 403);
  const made = await admin.post('/api/staff/world-maps', { title: 'Mirane' }); assert.equal(made.status, 200, JSON.stringify(made.body)); const wid = made.body.world.id; assert.notEqual(wid, 'default');
  assert.deepEqual((await map(player)).worlds.map((w) => w.title).slice(-1), ['Mirane']);
  // a regional map on each
  const here = await region(unique('Home region'), { worldX: 100, worldY: 100 }); const there = await region(unique('Mirane region'), { worldX: 100, worldY: 100, worldId: wid });
  assert.equal(here.worldId, 'default'); assert.equal(there.worldId, wid);
  assert.equal((await admin.post('/api/staff/regional-maps', { name: 'Nowhere', worldId: 'wm_nope' })).status, 404);
  // asking for a world map gives that map; every region says which world map it is on
  const m2 = (await player.get(`/api/world-map?map=${wid}`)).body; assert.equal(m2.world.id, wid); assert.equal(m2.world.title, 'Mirane'); assert.equal(m2.regions.find((x) => x.id === there.id).worldId, wid);
  assert.equal((await player.get('/api/world-map?map=wm_nope')).body.world.id, 'default', 'an unknown map falls back to the first');
  // cover the same square on Mirane only: Mirane's region is gone for players, the first map's region is not
  assert.equal((await admin.put('/api/staff/world-map/fog', { mapId: wid, op: 'all', value: true })).status, 200);
  const after = await map(player); assert.equal(after.regions.some((x) => x.id === there.id), false); assert.equal(after.regions.some((x) => x.id === here.id), true);
  assert.equal(JSON.stringify(after).includes(there.id), false); assert.equal((await map(admin)).regions.some((x) => x.id === there.id), true, 'staff still see it');
  assert.equal((await admin.get(`/api/world-map?map=${wid}`)).body.world.fog.includes('0'), false); assert.equal((await map(admin)).world.fog.includes('1'), false, 'the first map\'s fog is untouched');
  // its own picture, masked for players, under its own address
  const png = encodePng({ w: 40, h: 40, bpp: 3, px: Buffer.alloc(40 * 40 * 3, 90) }); const asset = (await admin.upload('worldmap', png)).body.asset.id;
  assert.equal((await admin.patch('/api/staff/world-map', { mapId: wid, bgAssetId: asset, title: 'Mirane' })).status, 200);
  await admin.put('/api/staff/world-map/fog', { mapId: wid, op: 'all', value: false }); await admin.put('/api/staff/world-map/fog', { mapId: wid, op: 'set', value: true, cells: [[0, 0]] });
  const url = (await player.get(`/api/world-map?map=${wid}`)).body.world.bgUrl; assert.match(url, new RegExp(`^/api/world-map/image/${wid}\\?v=`));
  const pic = await bytes(player, url); assert.equal(pic.status, 200); assert.deepEqual([...decodePng(pic.body).px.subarray(0, 3)], [10, 12, 20], 'the covered corner is painted out');
  assert.equal((await bytes(player, `/api/assets/${asset}`)).status, 404, 'the stored picture stays closed');
  assert.equal((await map(player)).world.bgUrl === url, false, 'the first map keeps its own picture');
  // moving a region to another world map; removing a world map
  assert.equal((await admin.patch(`/api/staff/regional-maps/${here.id}`, { worldId: wid })).body.region.worldId, wid);
  assert.equal((await admin.del(`/api/staff/world-maps/${wid}`)).status, 409, 'not while regional maps are on it'); assert.equal((await admin.del('/api/staff/world-maps/default')).status, 409);
  for (const x of [here, there]) await admin.patch(`/api/staff/regional-maps/${x.id}`, { worldId: 'default' });
  assert.equal((await player.del(`/api/staff/world-maps/${wid}`)).status, 403); assert.equal((await admin.del(`/api/staff/world-maps/${wid}`)).status, 200);
  assert.equal((await map(player)).worlds.some((w) => w.id === wid), false);
});

test('v0.5.11: a 4K world map picture is taken whole, and a player still gets it with the fog painted in', async () => {
  await clearFog();
  const w = 3840, h = 2160, px = Buffer.alloc(w * h * 3); for (let i = 0; i < px.length; i++) px[i] = (i * 7 + (i >> 9)) & 255;
  const up = await admin.upload('worldmap', encodePng({ w, h, bpp: 3, px })); assert.equal(up.status, 200, up.text);
  assert.equal(up.body.asset.w, 3840); assert.equal(up.body.asset.h, 2160);
  assert.equal((await admin.patch('/api/staff/world-map', { bgAssetId: up.body.asset.id })).status, 200);
  assert.equal((await admin.put('/api/staff/world-map/fog', { op: 'set', value: true, cells: [[0, 0]] })).status, 200);
  const player = await person(unique('Fk'));
  const got = await bytes(player, (await map(player)).world.bgUrl); assert.equal(got.status, 200);
  const d = decodePng(got.body); assert.equal(d.w, 3840); assert.equal(d.h, 2160);
  assert.deepEqual([d.px[0], d.px[1], d.px[2]], [10, 12, 20], 'the covered corner is painted over');
  const far = (2159 * w + 3839) * 3; assert.equal(d.px[far], px[far], 'the far corner is the picture, at full size');
  await clearFog();
});
