import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique } from './helpers.js';

let t; let guest; let u; let mara; let dev;
before(async () => {
  t = await startApp({ rateLimit: false });
  guest = t.client(); u = t.client(); await u.signIn(unique('Comm'));
  mara = t.client(); await mara.signIn('Mara'); dev = t.client(); await dev.signIn('Dev');
});
after(async () => { await t.stop(); });

test('support requests: guests may write, validation, ids continue the sequence, owner sees their own', async () => {
  const g = await guest.post('/api/support', { kind: 'Question', text: 'How do I join a table?' });
  assert.equal(g.status, 200); assert.match(g.body.ticket.id, /^T-\d+$/);
  assert.ok(Number(g.body.ticket.id.slice(2)) >= 202, 'sequence continues after the seeded T-200/T-201');
  assert.equal((await guest.post('/api/support', { kind: 'Complaint', text: 'x' })).status, 400);
  assert.equal((await guest.post('/api/support', { kind: 'Bug', text: '' })).status, 400);
  assert.equal((await guest.post('/api/support', { kind: 'Bug', text: 'x'.repeat(2001) })).status, 400);
  const mine = await u.post('/api/support', { kind: 'Bug', text: 'Thing broke' });
  const list = (await u.get('/api/support/mine')).body.tickets;
  assert.deepEqual(list.map((x) => x.id), [mine.body.ticket.id]);
  assert.equal((await guest.get('/api/support/mine')).status, 401);
  assert.equal((await dev.get('/api/staff/support')).body.tickets.some((x) => x.id === g.body.ticket.id && x.by === 'A guest'), true);
});

test('reports: type enum, game attachment only for visible games, staff triage notifies the reporter', async () => {
  const r = await u.post('/api/reports', { type: 'Illicit content', about: 'Listing: Court of Glass', text: 'Bad banner', gameId: 'gam_glass' });
  assert.equal(r.status, 200); assert.match(r.body.report.id, /^R-\d+$/);
  assert.ok(Number(r.body.report.id.slice(2)) >= 1045);
  assert.equal((await u.post('/api/reports', { type: 'Spam', about: 'x', text: 'y' })).status, 400);
  const priv = await u.post('/api/reports', { type: 'Bug', about: 'Private game', text: 'probe', gameId: 'gam_ashes' });
  const rows = (await dev.get('/api/staff/reports')).body.reports;
  assert.equal(rows.find((x) => x.id === priv.body.report.id).game, null, 'a private game the reporter cannot see is not attached');
  assert.equal(rows.find((x) => x.id === r.body.report.id).game.name, 'Court of Glass');
  assert.equal(rows.find((x) => x.id === r.body.report.id).game.bannerRemoved, false);
  const p = await dev.patch(`/api/staff/reports/${r.body.report.id}`, { status: 'In progress', claim: true });
  assert.equal(p.body.report.status, 'In progress'); assert.equal(p.body.report.owner.displayName, 'Dev');
  assert.ok((await u.get('/api/notifications')).body.notifications.some((n) => n.text.includes(r.body.report.id)));
  assert.equal((await dev.patch('/api/staff/reports/R-99999', { status: 'Resolved' })).status, 404);
  assert.equal((await dev.patch(`/api/staff/reports/${r.body.report.id}`, { status: 'Done' })).status, 400);
  assert.equal((await u.patch(`/api/staff/reports/${r.body.report.id}`, { status: 'Resolved' })).status, 403);
  assert.equal((await guest.get('/api/staff/reports')).status, 401);
  assert.equal((await dev.get('/api/staff/reports?type=Bug&status=Received')).body.reports.every((x) => x.type === 'Bug' && x.status === 'Received'), true);
});

test('staff may remove a lobby banner without seeing private content; the GM is told', async () => {
  const rows = await dev.post('/api/staff/games/gam_glass/banner', { removed: true });
  assert.equal(rows.body.bannerRemoved, true);
  assert.equal((await guest.get('/api/games')).body.games.find((g) => g.id === 'gam_glass').banner.kind, 'removed');
  assert.equal((await u.post('/api/staff/games/gam_glass/banner', { removed: false })).status, 403);
  await dev.post('/api/staff/games/gam_glass/banner', { removed: false });
  assert.notEqual((await guest.get('/api/games')).body.games.find((g) => g.id === 'gam_glass').banner.kind, 'removed');
  assert.equal((await dev.post('/api/staff/games/gam_nope/banner', { removed: true })).status, 404);
});

test('LFG: list is public, posting needs sign-in, 140 chars, removal by owner or staff only', async () => {
  const before = (await guest.get('/api/lfg')).body.posts.length;
  assert.ok(before >= 1, 'seeded posts');
  assert.equal((await guest.post('/api/lfg', { kind: 'Looking for a game', text: 'hi' })).status, 401);
  assert.equal((await u.post('/api/lfg', { kind: 'Looking for a game', text: 'x'.repeat(141) })).status, 400);
  assert.equal((await u.post('/api/lfg', { kind: 'Selling stuff', text: 'hi' })).status, 400);
  const p = await u.post('/api/lfg', { kind: 'Looking for players', text: 'Two seats open Friday' });
  assert.equal(p.status, 200); assert.equal(p.body.post.canRemove, true);
  assert.equal((await guest.get('/api/lfg')).body.posts.length, before + 1);
  assert.equal((await guest.get('/api/lfg')).body.posts.every((x) => x.canRemove === false), true);
  const stranger = t.client(); await stranger.signIn(unique('Str'));
  assert.equal((await stranger.del(`/api/lfg/${p.body.post.id}`)).status, 403);
  assert.equal((await dev.del(`/api/lfg/${p.body.post.id}`)).status, 200, 'staff can remove');
  assert.equal((await u.del(`/api/lfg/${p.body.post.id}`)).status, 404);
  const own = await u.post('/api/lfg', { kind: 'Looking for a game', text: 'mine' });
  assert.equal((await u.del(`/api/lfg/${own.body.post.id}`)).status, 200);
});

test('text is stored verbatim (no HTML interpretation) and returned as JSON', async () => {
  const text = '<script>alert(1)</script> & "quotes"';
  const p = await u.post('/api/lfg', { kind: 'Looking for a game', text });
  assert.equal(p.body.post.text, text);
  const raw = await guest.get('/api/lfg');
  assert.match(raw.headers.get('content-type'), /^application\/json/);
});

test('rate limiting kicks in per client when enabled', async () => {
  const lim = await (await import('./helpers.js')).startApp({ rateLimit: true });
  try {
    const c = lim.client(); let last;
    for (let i = 0; i < 12; i++) last = await c.post('/api/support', { kind: 'Question', text: 'spam ' + i });
    assert.equal(last.status, 429); assert.equal(last.body.error.code, 'rate_limited');
    assert.ok(Number(last.headers.get('retry-after')) > 0);
  } finally { await lim.stop(); }
});

test('user search needs 2+ chars, hides people who blocked you, never returns emails', async () => {
  assert.equal((await u.get('/api/users/search?q=a')).status, 400);
  assert.equal((await guest.get('/api/users/search?q=Rook')).status, 401);
  const r = await u.get('/api/users/search?q=Rook');
  assert.equal(r.body.users[0].displayName, 'Rook');
  assert.deepEqual(Object.keys(r.body.users[0]).sort(), ['blocked', 'displayName', 'friend', 'id', 'presence', 'requests']);   // requests: whether this person takes friend requests (v0.3.3)
  const corvin = t.client(); await corvin.signIn('Corvin');
  assert.equal((await corvin.get('/api/users/search?q=Rook')).body.users.length, 0, 'Rook blocked Corvin');
});

test('notification preferences gate delivery', async () => {
  const gm = t.client(); await gm.signIn(unique('Gm'));
  const g = (await gm.post('/api/games', { name: 'Pref Table' })).body.game;
  await gm.patch(`/api/games/${g.id}`, { vis: 'public' });
  const pl = t.client(); await pl.signIn(unique('Pl'));
  const prefs = await gm.put('/api/me/prefs', { notify: { sessions: false } });
  assert.equal(prefs.status, 200);
  await pl.post(`/api/games/${g.id}/join`, {});
  assert.equal((await gm.get('/api/notifications')).body.notifications.some((n) => /joined/.test(n.text)), false, 'muted category is not delivered');
  await gm.put('/api/me/prefs', { notify: { sessions: true } });
  const pl2 = t.client(); await pl2.signIn(unique('Pl'));
  await pl2.post(`/api/games/${g.id}/join`, {});
  assert.equal((await gm.get('/api/notifications')).body.notifications.some((n) => /joined/.test(n.text)), true);
  assert.equal((await gm.put('/api/me/prefs', { notify: { bogus: true } })).status, 400);
  const n = (await gm.get('/api/notifications')).body;
  assert.ok(n.unread >= 1);
  assert.equal((await gm.post('/api/notifications/read-all', {})).status, 200);
  assert.equal((await gm.get('/api/notifications')).body.unread, 0);
});
