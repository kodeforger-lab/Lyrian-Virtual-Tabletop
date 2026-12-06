// Presence (v0.3.4): online, away and offline from check-ins and live streams, and who is allowed to see it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique, makeTable, openSse } from './helpers.js';

let t;
before(async () => { t = await startApp(); });
after(async () => { await t.stop(); });
const person = async (p) => { const c = t.client(); await c.signIn(unique(p)); return c; };
const befriend = async (a, b) => { const q = (await a.post('/api/friends/requests', { userId: b.user.id })).body.request; await b.post(`/api/friends/requests/${q.id}/accept`); };
const seen = async (viewer, target) => (await viewer.get('/api/friends')).body.friends.find((f) => f.id === target.user.id).presence;
const tick = (ms) => t.app.clock.advance(ms);

test('a check-in makes you online, a hidden tab or silence makes you away, long silence offline', async () => {
  const a = await person('Pa'); const b = await person('Pb'); await befriend(a, b);
  assert.deepEqual(await seen(b, a), { status: 'offline', activity: '' });
  assert.equal((await t.client().post('/api/me/presence', {})).status, 401);
  const r = await a.post('/api/me/presence', { active: true });
  assert.equal(r.status, 200); assert.deepEqual(r.body, { presence: { status: 'online', activity: '' }, shownToFriends: true });
  assert.equal((await seen(b, a)).status, 'online');
  await a.post('/api/me/presence', { active: false });
  assert.equal((await seen(b, a)).status, 'online', 'a tab that just went to the background is still online for two minutes');
  tick(3 * 60 * 1000);
  assert.equal((await seen(b, a)).status, 'away');
  tick(11 * 60 * 1000);
  assert.equal((await seen(b, a)).status, 'offline');
  // The body is strict, and nobody can check in as someone else.
  assert.equal((await a.post('/api/me/presence', { active: 'yes' })).status, 400);
  assert.equal((await a.post('/api/me/presence', { userId: b.user.id })).status, 400);
  await a.post('/api/me/presence', {}); assert.equal((await seen(a, b)).status, 'offline', 'checking in changes only your own presence');
  // Signing out reads as offline straight away.
  await a.post('/api/auth/signout');
  assert.equal((await seen(b, a)).status, 'offline');
});

test('presence is shown only to friends and table-mates, never past a block or the person\'s own setting', async () => {
  const a = await person('Qa'); const friend = await person('Qf'); const stranger = await person('Qs');
  await befriend(a, friend);
  await a.post('/api/me/presence', {});
  const find = async (viewer) => (await viewer.get(`/api/users/search?q=${a.user.displayName}`)).body.users.find((u) => u.id === a.user.id);
  assert.equal((await find(friend)).presence.status, 'online');
  assert.equal((await find(stranger)).presence, null, 'a stranger who finds the name learns nothing about activity');
  // The person turns activity off: friends get nothing at all, not even "offline".
  assert.equal((await a.patch('/api/account/social', { showOnlineStatus: false })).status, 200);
  assert.equal(await seen(friend, a), null);
  assert.equal((await find(friend)).presence, null);
  const own = (await a.get('/api/friends')).body.me;
  assert.equal(own.shownToFriends, false); assert.equal(own.presence.status, 'online', 'you always see your own status');
  await a.patch('/api/account/social', { showOnlineStatus: true });
  assert.equal((await seen(friend, a)).status, 'online');
  // A block in either direction ends it (and the friendship).
  const other = await person('Qo'); await befriend(a, other);
  assert.equal((await seen(other, a)).status, 'online');
  await other.post(`/api/blocks/${a.user.id}`);
  await a.post('/api/me/presence', {});
  assert.equal((await find(other)).presence, null, 'the blocker can still find the name, but sees no activity');
  assert.equal((await a.get(`/api/users/search?q=${other.user.displayName}`)).body.users.length, 0);
});

test('a live table stream makes you online at once, table-mates see it, and it ends when the stream closes', async () => {
  const T = await makeTable(t); const p0 = T.ps[0].c, p1 = T.ps[1].c;
  const members = async (viewer) => Object.fromEntries((await viewer.get(`/api/games/${T.gid}/members`)).body.members.map((m) => [m.user.id, m.presence]));
  assert.equal((await members(p1))[p0.user.id].status, 'offline');
  const sse = await openSse(p0, `${T.base}/events`);
  assert.deepEqual((await members(p1))[p0.user.id], { status: 'online', activity: 'At this table' });
  assert.equal((await members(T.gm))[p0.user.id].status, 'online');
  // A friend who is not at this table sees "online" but not which table.
  const pal = await person('Rp'); await befriend(pal, p0);
  assert.deepEqual(await seen(pal, p0), { status: 'online', activity: '' });
  // A check-in cannot claim a table you are not at.
  const out = await person('Ro'); await out.post('/api/me/presence', { gameId: T.gid });
  assert.equal(t.app.presence.raw(out.user.id).gameId, null);
  // Someone outside the table cannot read its member list at all.
  assert.ok([403, 404].includes((await out.get(`/api/games/${T.gid}/members`)).status));
  sse.abort(); await new Promise((r) => setTimeout(r, 150));
  tick(3 * 60 * 1000);
  assert.equal((await members(p1))[p0.user.id].status, 'away');
  // A player who turned activity off shows no presence to table-mates either.
  await p0.patch('/api/account/social', { showOnlineStatus: false });
  assert.equal((await members(p1))[p0.user.id], null);
});

test('v0.5.6: presence is kept in memory only, and people long gone are swept out of it', async () => {
  const { Presence } = await import('../../server/presence.js');
  let now = 1_000_000; const P = new Presence({ now: () => now });
  P.beat('a'); P.beat('b'); const close = P.streamOpened('c', 'g1'); assert.equal(P.users.size, 3);
  now += 3 * 60 * 60 * 1000; P.beat('d');   // hours later someone checks in: the sweep runs
  assert.deepEqual([...P.users.keys()].sort(), ['c', 'd'], 'a and b are forgotten; c still has a stream open');
  close(); now += 3 * 60 * 60 * 1000; P.beat('d'); assert.deepEqual([...P.users.keys()], ['d']);
  assert.equal(P.raw('a').status, 'offline');
  const src = (await import('node:fs')).readFileSync(new URL('../../server/presence.js', import.meta.url), 'utf8');
  assert.equal(/db\.run|INSERT|UPDATE /.test(src), false, 'presence writes nothing to the database');
});
