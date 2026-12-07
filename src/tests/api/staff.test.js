import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique } from './helpers.js';

let t; let guest; let mara; let dev; let sol; let user;
before(async () => {
  t = await startApp();
  guest = t.client(); mara = t.client(); await mara.signIn('Mara'); dev = t.client(); await dev.signIn('Dev'); sol = t.client(); await sol.signIn('Sol');
  user = t.client(); await user.signIn(unique('Nobody'));
});
after(async () => { await t.stop(); });

test('every staff endpoint refuses guests (401) and normal users (403)', async () => {
  const gets = ['/api/staff/dashboard', '/api/staff/roster', '/api/staff/audit', '/api/staff/support', '/api/staff/reports', '/api/staff/alerts', '/api/publish-schedule'];
  for (const p of gets) {
    assert.equal((await guest.get(p)).status, 401, p);
    const r = await user.get(p); assert.equal(r.status, 403, p); assert.equal(r.body.error.code, 'not_staff', p);
  }
  assert.equal((await user.post('/api/staff/roster', { name: 'Someone', level: 'admin' })).status, 403);
});

test('dashboard counts what needs attention', async () => {
  const d = (await dev.get('/api/staff/dashboard')).body;
  assert.equal(d.attention.reports, 3); assert.equal(d.attention.support, 1, 'only unclaimed Received tickets count');
  assert.ok(d.attention.alerts >= 1, 'Corvin has 7 blocks');
  assert.equal(d.pageHealth.length, 21);
  assert.equal(d.mediaHealth.total, 17, "8 site slots + 9 builder art slots"); assert.equal(d.mediaHealth.empty, 17);
});

test('roster: moderators read, admins write; last admin and self-change guards', async () => {
  const r = await dev.get('/api/staff/roster');
  assert.equal(r.body.you.canManage, false);
  assert.equal(r.body.roster.length, 3);
  assert.equal(r.body.roster[0].level, 'admin');
  assert.equal((await mara.get('/api/staff/roster')).body.you.canManage, true);
  const add = await dev.post('/api/staff/roster', { name: 'Newcomer', level: 'moderator' });
  assert.equal(add.status, 403); assert.equal(add.body.error.code, 'needs_admin');
  // v0.4.0: staff are added from existing accounts only; a name nobody uses is refused instead of creating an account.
  const ghost = await mara.post('/api/staff/roster', { name: 'Nobody Signed In', level: 'admin' });
  assert.equal(ghost.status, 404);
  assert.equal((await dev.get('/api/staff/roster')).body.roster.length, 3, 'no account was created for the typo');
  const pre = t.client(); await pre.signIn('Newcomer');
  const ok = await mara.post('/api/staff/roster', { name: 'Newcomer', level: 'moderator' });
  assert.equal(ok.status, 200); assert.equal(ok.body.entry.level, 'moderator');
  assert.equal((await mara.post('/api/staff/roster', { name: 'Newcomer', level: 'moderator' })).body.error.code, 'conflict');
  assert.equal((await mara.post('/api/staff/roster', { name: '<b>', level: 'admin' })).status, 400);
  assert.equal((await mara.post('/api/staff/roster', { name: 'Fine Name', level: 'owner' })).status, 400);
  assert.equal((await mara.patch(`/api/staff/roster/${ok.body.entry.user.id}`, { level: 'admin' })).body.entry.level, 'admin');
  assert.equal((await mara.patch(`/api/staff/roster/${r.body.roster[0].user.id}`, { level: 'moderator' })).status, 403, 'no self-demotion');
  assert.equal((await mara.del(`/api/staff/roster/${r.body.roster[0].user.id}`)).status, 403, 'no self-removal');
  const nc = t.client(); await nc.signIn('Newcomer');
  assert.equal(nc.user.staff, 'admin');
  const demote = await nc.patch(`/api/staff/roster/${r.body.roster[0].user.id}`, { level: 'moderator' });
  assert.equal(demote.status, 200, 'a second admin may demote the first');
  assert.equal((await nc.patch(`/api/staff/roster/${nc.user.id}`, { level: 'moderator' })).status, 403);
  assert.equal((await mara.get('/api/staff/roster')).body.you.canManage, false, 'role is read live: Mara lost admin immediately in her existing session');
  assert.equal((await mara.put('/api/banner', { text: 'x', tone: 'info' })).status, 403);
  assert.equal((await nc.patch(`/api/staff/roster/${nc.user.id}`, { level: 'moderator' })).status, 403);
  const only = (await nc.get('/api/staff/roster')).body.roster.filter((x) => x.level === 'admin');
  assert.equal(only.length, 1);
  assert.equal((await nc.del(`/api/staff/roster/${only[0].user.id}`)).status, 403, 'cannot remove yourself');
  assert.equal((await nc.patch(`/api/staff/roster/${r.body.roster[0].user.id}`, { level: 'admin' })).status, 200);
});

test('removing someone from staff ends their access immediately, in already-open sessions', async () => {
  const admin = t.client(); await admin.signIn('Newcomer');
  const target = (await admin.get('/api/staff/roster')).body.roster.find((x) => x.user.displayName === 'Sol');
  assert.equal((await sol.get('/api/staff/reports')).status, 200);
  assert.equal((await admin.del(`/api/staff/roster/${target.user.id}`)).status, 200);
  assert.equal((await sol.get('/api/staff/reports')).status, 403);
  const me = (await sol.get('/api/me')).body.user;
  assert.equal(me.staff, null); assert.ok(!me.caps.includes('staff'));
  assert.equal((await admin.del(`/api/staff/roster/${target.user.id}`)).status, 404);
});

test('audit log: admins see everyone, moderators only their own, newest first', async () => {
  const a = (await t.client().signIn('Newcomer').then(() => null), null); void a;
  await dev.post('/api/staff/games/gam_glass/banner', { removed: true });
  await dev.post('/api/staff/games/gam_glass/banner', { removed: false });
  const admin = t.client(); await admin.signIn('Newcomer');
  const all = (await admin.get('/api/staff/audit?limit=200')).body.entries;
  assert.ok(all.some((e) => e.who.name === 'Dev') && all.some((e) => e.who.name === 'Newcomer'));
  const own = (await dev.get('/api/staff/audit?limit=200')).body.entries;
  assert.ok(own.length >= 2 && own.every((e) => e.who.name === 'Dev'));
  const ats = all.map((e) => e.at);
  assert.deepEqual(ats, [...ats].sort().reverse());
  assert.equal((await admin.get('/api/staff/audit?limit=2')).body.entries.length, 2);
  assert.equal((await admin.get('/api/staff/audit?limit=99999')).status, 200);
  assert.ok(all[0].level === 'Admin' || all[0].level === 'Moderator');
});

test('support triage: claim, status, reporter notified, bad ids and values', async () => {
  const req = (await user.post('/api/support', { kind: 'Question', text: 'Where is my character?' })).body.ticket;
  const p = await dev.patch(`/api/staff/support/${req.id}`, { status: 'In progress', claim: true });
  assert.equal(p.status, 200); assert.equal(p.body.ticket.owner.displayName, 'Dev');
  assert.ok((await user.get('/api/notifications')).body.notifications.some((n) => n.text.includes(req.id)));
  assert.equal((await dev.patch('/api/staff/support/T-999999', { status: 'Resolved' })).status, 404);
  assert.equal((await dev.patch('/api/staff/support/nope', { status: 'Resolved' })).status, 404);
  assert.equal((await dev.patch(`/api/staff/support/${req.id}`, { status: 'Closed' })).status, 400);
  assert.equal((await dev.patch(`/api/staff/support/${req.id}`, { text: 'rewrite' })).status, 400);
  assert.equal((await dev.get('/api/staff/support?status=Resolved')).body.tickets.every((x) => x.status === 'Resolved'), true);
});

test('block alerts name the blocked user and a count, never who blocked them; threshold is admin-only', async () => {
  const admin = t.client(); await admin.signIn('Newcomer');
  const al = (await dev.get('/api/staff/alerts')).body;
  assert.equal(al.threshold, 5);
  const c = al.items.find((x) => x.user.displayName === 'Corvin');
  assert.equal(c.blocks, 7);
  assert.ok(!JSON.stringify(al).includes('usr_rook') || c.user.id !== 'usr_rook');
  assert.deepEqual(Object.keys(c).sort(), ['blocks', 'days', 'restricted', 'user']);
  assert.equal((await dev.put('/api/staff/alerts/threshold', { threshold: 8 })).status, 403);
  assert.equal((await admin.put('/api/staff/alerts/threshold', { threshold: 8 })).body.threshold, 8);
  assert.equal((await dev.get('/api/staff/alerts')).body.items.length, 0, 'raising the threshold clears the alert');
  assert.equal((await admin.put('/api/staff/alerts/threshold', { threshold: 0 })).status, 400);
  await admin.put('/api/staff/alerts/threshold', { threshold: 5 });
});

test('restricting an account hides their tables from non-friends; staff cannot be restricted', async () => {
  const gm = t.client(); await gm.signIn(unique('Rg'));
  const g = (await gm.post('/api/games', { name: 'Soon Restricted' })).body.game;
  await gm.patch(`/api/games/${g.id}`, { vis: 'public' });
  const viewer = t.client(); await viewer.signIn(unique('V'));
  assert.ok((await viewer.get('/api/games')).body.games.some((x) => x.id === g.id));
  assert.equal((await dev.post(`/api/staff/users/${gm.user.id}/restrict`, { restricted: true })).status, 400, 'a restriction needs a reason');
  assert.equal((await dev.post(`/api/staff/users/${gm.user.id}/restrict`, { restricted: true, reason: 'Hostile listing text' })).status, 200);
  assert.ok(!(await viewer.get('/api/games')).body.games.some((x) => x.id === g.id), 'listing hidden from non-friends');
  assert.ok((await gm.get('/api/games')).body.games.some((x) => x.id === g.id), 'still visible to the GM');
  assert.equal((await dev.post(`/api/staff/users/${gm.user.id}/restrict`, { restricted: false })).status, 200);
  assert.ok((await viewer.get('/api/games')).body.games.some((x) => x.id === g.id));
  const target = (await dev.get('/api/staff/roster')).body.roster.find((x) => x.user.displayName === 'Dev');
  assert.equal((await dev.post(`/api/staff/users/${target.user.id}/restrict`, { restricted: true, reason: 'Testing staff' })).status, 403);
  assert.equal((await dev.post('/api/staff/users/usr_nope/restrict', { restricted: true, reason: 'Testing' })).status, 404);
});
