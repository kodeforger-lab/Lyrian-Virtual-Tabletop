// Dev Tools test mode (build brief, ticket 14): who may activate it, that the five seats are distinct identities running through the
// normal permission checks, and that a seat can never reach live data or outlive the operator's session.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.js';

const TM = '/api/dev/test-mode';
const as = (seat) => ({ headers: { 'x-test-seat': seat.token } });
async function activated(t) {
  const kode = t.client(); await kode.signIn('Kode');
  const r = await kode.post(`${TM}/activate`);
  assert.equal(r.status, 200, r.text);
  const seats = Object.fromEntries(r.body.seats.map((s) => [s.seat, s]));
  return { kode, st: r.body, seats, gid: r.body.gameId };
}

test('test mode is off unless the server turns it on, and never in production', async () => {
  const off = await startApp();
  try {
    const kode = off.client(); await kode.signIn('Kode');
    assert.equal((await kode.get(TM)).status, 404);
    assert.equal((await kode.post(`${TM}/activate`)).status, 404);
  } finally { await off.stop(); }
  const { testModeConfig } = await import('../../server/testmode.js');
  assert.equal(testModeConfig({}, { NODE_ENV: 'production', LYRIANVTT_TEST_MODE: '1' }).testMode, false, 'production never has test mode');
  assert.equal(testModeConfig({}, { LYRIANVTT_TEST_MODE: '1' }).testMode, true);
  assert.equal(testModeConfig({}, {}).testMode, false, 'off by default');
  assert.equal(testModeConfig({ testOperator: ' ' }, { LYRIANVTT_TEST_MODE: '1' }).testOperator, null, 'no operator configured: nobody is eligible');
  const noDev = await startApp({ testMode: true, devAuth: false });
  try { assert.equal((await noDev.client().get(TM)).status, 404); } finally { await noDev.stop(); }
});

test('only the Kode simulated sign-in sees or activates it; a same-named or staff account cannot', async () => {
  const t = await startApp({ testMode: true });
  try {
    assert.equal((await t.client().get(TM)).status, 404, 'signed out');
    const other = t.client(); await other.signIn('Morgan');
    assert.equal((await other.get(TM)).status, 404);
    assert.equal((await other.post(`${TM}/activate`)).status, 404);
    // Same display name through another provider is a different account, so it is not the operator.
    const twin = t.client(); await twin.signIn('Kode Twin');
    t.app.db.run("UPDATE users SET display_name = 'Kode' WHERE id = ?", twin.user.id);   // the same name shown, a different stored identity
    assert.equal((await twin.get('/api/me')).body.user.displayName, 'Kode'); assert.equal((await twin.get(TM)).status, 404);
    // An admin who is not the operator cannot either.
    const first = t.client(); await first.signIn('Avery');
    t.app.db.run("UPDATE users SET staff_level = 'admin' WHERE id = ?", first.user.id);
    assert.equal((await first.get(TM)).status, 404);
    const kode = t.client(); await kode.signIn('Kode');
    const st = await kode.get(TM);
    assert.equal(st.status, 200); assert.equal(st.body.eligible, true); assert.equal(st.body.active, false);
  } finally { await t.stop(); }
});

test('activating seeds one test table and five distinct seats that work at the same time without signing out', async () => {
  const t = await startApp({ testMode: true });
  try {
    const { kode, st, seats, gid } = await activated(t);
    assert.deepEqual(st.seats.map((s) => s.seat), ['gm', 'a', 'b', 'mod', 'admin']);
    assert.equal(new Set(st.seats.map((s) => s.userId)).size, 5);
    const who = {};
    for (const k of Object.keys(seats)) who[k] = (await kode.get('/api/me', as(seats[k]))).body.user;
    assert.equal(who.gm.displayName, 'Test GM'); assert.equal(who.a.displayName, 'Test Player A'); assert.equal(who.b.displayName, 'Test Player B');
    assert.equal(who.mod.staff, 'moderator'); assert.equal(who.admin.staff, 'admin'); assert.equal(who.gm.staff, null);
    assert.equal((await kode.get('/api/me')).body.user.displayName, 'Kode', 'the real sign-in is untouched');
    // The fixture: both players seated with tokens, a fogged area, a hidden creature and a hidden roll only the GM receives.
    const gmView = (await kode.get(`/api/games/${gid}/table`, as(seats.gm))).body;
    const aView = (await kode.get(`/api/games/${gid}/table`, as(seats.a))).body;
    const names = (v) => v.scenes.flatMap((s) => s.tokens.map((x) => x.name));
    assert.ok(names(gmView).includes('Hidden ambusher'));
    assert.ok(!JSON.stringify(aView).includes('Hidden ambusher'), 'a player seat never receives the hidden token');
    assert.ok(names(aView).includes('Test guard'));
    const chatGm = JSON.stringify((await kode.get(`/api/games/${gid}/table/chat`, as(seats.gm))).body);
    const chatA = JSON.stringify((await kode.get(`/api/games/${gid}/table/chat`, as(seats.a))).body);
    assert.ok(chatGm.includes('Hidden test save')); assert.ok(!chatA.includes('Hidden test save'));
    // Journals follow the normal rules under each seat.
    assert.equal((await kode.get(`/api/games/${gid}/journal/gm`, as(seats.a))).status, 403);
    assert.match((await kode.get(`/api/games/${gid}/journal/me`, as(seats.b))).body.text, /Player B/);
    // Mod and Admin are not table members.
    assert.equal((await kode.get(`/api/games/${gid}/table`, as(seats.mod))).status, 404, 'a private table does not even admit it exists');
    // Activating again changes nothing.
    assert.equal((await kode.post(`${TM}/activate`)).body.seats[0].token, seats.gm.token);
  } finally { await t.stop(); }
});

test('a lower seat cannot do a higher seat\'s action by calling the route directly', async () => {
  const t = await startApp({ testMode: true });
  try {
    const { kode, seats, gid } = await activated(t);
    const base = `/api/games/${gid}/table`;
    const snap = (await kode.get(base, as(seats.gm))).body; const sid = snap.live[0];
    assert.equal((await kode.put(`${base}/scenes/${sid}/fog`, { op: 'all', value: false }, as(seats.a))).status, 403, 'a player cannot clear fog');
    assert.equal((await kode.post(`${base}/roll`, { formula: '1d20', hidden: true }, as(seats.a))).status, 403, 'a player cannot roll hidden');
    const bTok = snap.scenes[0].tokens.find((x) => x.name === 'Test Hero B');
    assert.equal((await kode.patch(`${base}/tokens/${bTok.id}`, { x: 10, y: 10 }, as(seats.a))).status, 403, 'Player A cannot move Player B');
    assert.equal((await kode.get('/api/staff/reports', as(seats.a))).status, 403, 'a player is not staff');
    assert.equal((await kode.get('/api/staff/reports', as(seats.mod))).status, 200, 'the moderator seat can read reports');
    assert.equal((await kode.post('/api/staff/roster', { name: 'Someone Else', level: 'moderator' }, as(seats.mod))).status, 403, 'a moderator is not an admin');
  } finally { await t.stop(); }
});

test('seats cannot reach live data, Dev Tools, or the live staff roster', async () => {
  const t = await startApp({ testMode: true });
  try {
    const live = t.client(); await live.signIn('LiveGm');
    const liveGame = (await live.post('/api/games', { name: 'Real table' })).body.game;
    await live.patch(`/api/games/${liveGame.id}`, { vis: 'public', open: true, max: 8 });
    const { kode, seats } = await activated(t);
    assert.equal((await kode.post(`/api/games/${liveGame.id}/join`, {}, as(seats.a))).status, 403, 'a seat cannot join a real game');
    assert.equal((await kode.post('/api/games', { name: 'Escape' }, as(seats.gm))).status, 403, 'a seat cannot make games outside its fixtures');
    // The Admin seat may look, but cannot change live staff or site data.
    assert.equal((await kode.get('/api/staff/roster', as(seats.admin))).status, 200);
    const w = await kode.post('/api/staff/roster', { name: 'LiveGm', level: 'admin' }, as(seats.admin));
    assert.equal(w.status, 403); assert.equal(w.body.error.code, 'test_seat');
    assert.equal((await kode.put('/api/banner', { text: 'Hello' }, as(seats.admin))).status, 403);
    assert.equal(t.app.db.get('SELECT staff_level FROM users WHERE id = ?', live.user.id).staff_level, null);
    // Seat accounts never show on the live roster, and nobody can sign in under a seat's name.
    const roster = JSON.stringify((await kode.get('/api/staff/roster', as(seats.admin))).body);
    assert.ok(!roster.includes('Test Admin') && !roster.includes('Test Moderator'));
    assert.equal((await t.client().post('/api/auth/dev-signin', { displayName: 'Test Admin' })).status, 409);
    // Dev Tools always answers the real account, so a seat header cannot be used to act on it as someone else.
    assert.equal((await kode.get(TM, as(seats.a))).body.eligible, true);
    assert.equal((await kode.post('/api/auth/signout', {}, as(seats.a))).status, 403, 'a seat cannot sign the operator out');
  } finally { await t.stop(); }
});

test('a seat token is useless without the operator session, and exit or sign-out ends every seat', async () => {
  const t = await startApp({ testMode: true });
  try {
    const { kode, seats, gid } = await activated(t);
    const stranger = t.client(); await stranger.signIn('Morgan');
    assert.equal((await stranger.get('/api/me', as(seats.gm))).status, 401, 'another account cannot use the token');
    assert.equal((await t.client().get(`/api/games/${gid}/table`, as(seats.gm))).status, 401, 'signed out cannot use the token');
    assert.equal((await kode.get('/api/me', { headers: { 'x-test-seat': 'x'.repeat(48) } })).status, 401, 'an unknown seat fails closed, it does not fall back to Kode');
    // Exit: fixtures go, seats stop, the real account and other data stay.
    const users = t.app.db.get('SELECT COUNT(*) AS n FROM users WHERE deleted_at IS NULL').n;
    const out = await kode.post(`${TM}/exit`);
    assert.equal(out.body.active, false);
    assert.equal((await kode.get('/api/me', as(seats.gm))).status, 401);
    assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM games WHERE id = ?', gid).n, 0);
    assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM users WHERE deleted_at IS NULL').n, users - 5);
    assert.equal((await kode.get('/api/me')).body.user.displayName, 'Kode');
    // A fresh activation gives new seats; signing out ends them.
    const again = await activated(t);
    assert.notEqual(again.seats.gm.token, seats.gm.token);
    const cookie = again.kode.cookie;
    await again.kode.post('/api/auth/signout');
    const ghost = t.client(); ghost.cookie = cookie;
    assert.equal((await ghost.get('/api/me', as(again.seats.gm))).status, 401);
  } finally { await t.stop(); }
});
