// Data rights: export, clear, delete. Plus level-ups are in characters.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique, makeTable } from './helpers.js';

let t; let guest;
before(async () => { t = await startApp(); guest = t.client(); });
after(async () => { await t.stop(); });
const mk = async (p = 'Acc') => { const c = t.client(); await c.signIn(unique(p)); return c; };

test('export: everything the account owns, nothing it does not; needs a session; never cached', async () => {
  assert.equal((await guest.get('/api/account/export')).status, 401);
  const u = await mk(); const other = await mk('Else');
  const ch = (await u.post('/api/characters', { name: unique('Mine') })).body.character; await other.post('/api/characters', { name: 'Not Mine ' + unique() });
  const gm = await mk('GmX'); const g = (await gm.post('/api/games', { name: unique('Exp') })).body.game; await gm.patch(`/api/games/${g.id}`, { vis: 'public', open: true });
  await u.post(`/api/games/${g.id}/join`, {}); await u.put(`/api/games/${g.id}/journal/me`, { text: 'my private diary' }); await u.post(`/api/games/${g.id}/board`, { text: 'hello from me' });
  await gm.put(`/api/games/${g.id}/journal/party`, { text: 'shared notes', baseRev: 0 }).catch(() => {});
  const r = await u.get('/api/account/export');
  assert.equal(r.status, 200); assert.match(r.headers.get('cache-control'), /no-store/);
  assert.equal(r.body.format, 'lyrianvtt-export');
  assert.deepEqual(r.body.characters.map((c) => c.id), [ch.id]);
  assert.deepEqual(r.body.journals.map((j) => [j.kind, j.text, j.game.id]), [['me', 'my private diary', g.id]]);
  assert.equal(r.body.posts[0].text, 'hello from me');
  assert.ok(!r.text.includes('Not Mine') && !r.text.includes('shared notes'), 'nobody else’s data, and not the shared party journal');
  assert.ok(!/email|id_hash|csrf|session/i.test(JSON.stringify(Object.keys(r.body.account))), 'no secrets in the account block');
});

test('clear-data: needs an explicit confirm, removes characters, homebrew and journals, keeps the account, refuses mid-session', async () => {
  const u = await mk();
  assert.equal((await u.post('/api/account/clear-data', {})).status, 400);
  assert.equal((await u.post('/api/account/clear-data', { confirm: false })).status, 400);
  assert.equal((await u.post('/api/account/clear-data', { confirm: true, extra: 1 })).status, 400);
  await u.post('/api/characters', { name: unique('A') }); await u.post('/api/characters', { name: unique('B') });
  const gm = await mk('GmC'); const g = (await gm.post('/api/games', { name: unique('Clr') })).body.game; await gm.patch(`/api/games/${g.id}`, { vis: 'public', open: true });
  await u.post(`/api/games/${g.id}/join`, {}); await u.put(`/api/games/${g.id}/journal/me`, { text: 'diary' });
  const res = await u.post('/api/account/clear-data', { confirm: true });
  assert.equal(res.status, 200); assert.equal(res.body.removed.characters, 2); assert.equal(res.body.removed.journals, 1);
  assert.deepEqual((await u.get('/api/characters')).body.characters, []);
  assert.equal((await u.get('/api/me')).body.authenticated, true, 'the account is kept');
  assert.equal((await u.get(`/api/games/${g.id}/journal/me`)).body.text, '');
  // mid-session
  const T = await makeTable(t); const p = T.ps[0].c;
  const live = await p.post('/api/account/clear-data', { confirm: true });
  assert.equal(live.status, 409); assert.equal(live.body.error.code, 'locked_in_session');
  assert.equal((await p.get(`/api/characters/${T.ps[0].char.id}`)).status, 200, 'nothing was removed');
});

test('delete account: removes personal data, closes or removes games it ran, ends the session, frees nothing for impersonation', async () => {
  const u = await mk('Gone'); const name = u.user.displayName; const id = u.user.id;
  assert.equal((await u.del('/api/account')).status, 400); // body-less: confirm required
  assert.equal((await u.raw('DELETE', '/api/account', { body: { confirm: false } })).status, 400);
  const friend = await mk('Pal'); await u.post('/api/friends/requests', { userId: friend.user.id }); const rq = (await friend.get('/api/friends')).body; const fr = (rq.requests || rq.incoming || [])[0]; if (fr) await friend.post(`/api/friends/requests/${fr.id}/accept`, {});
  await u.post('/api/characters', { name: unique('Bye') });
  const empty = (await u.post('/api/games', { name: unique('Empty') })).body.game;                // nobody else: removed
  const busy = (await u.post('/api/games', { name: unique('Busy') })).body.game; await u.patch(`/api/games/${busy.id}`, { vis: 'public', open: true });
  const pl = await mk('Stay'); await pl.post(`/api/games/${busy.id}/join`, {});                      // has a player: closed
  const elsewhere = (await friend.post('/api/games', { name: unique('Else') })).body.game; await friend.patch(`/api/games/${elsewhere.id}`, { vis: 'public', open: true });
  await u.post(`/api/games/${elsewhere.id}/join`, {}); await u.post(`/api/games/${elsewhere.id}/board`, { text: 'a post' }); await u.put(`/api/games/${elsewhere.id}/journal/me`, { text: 'mine' });
  await u.post('/api/lfg', { kind: 'Looking for a game', text: 'anyone?' });
  const del = await u.raw('DELETE', '/api/account', { body: { confirm: true } });
  assert.equal(del.status, 200); assert.match(del.headers.get('set-cookie') || '', /Max-Age=0/, 'the cookie is cleared');
  assert.equal((await u.get('/api/me')).body.authenticated, false, 'the session is gone');
  const db = t.app.db;
  assert.equal(db.get('SELECT COUNT(*) AS n FROM characters WHERE owner_id = ?', id).n, 0);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM games WHERE id = ?', empty.id).n, 0, 'a table with nobody else is removed');
  const closed = db.get('SELECT open, vis, session FROM games WHERE id = ?', busy.id); assert.deepEqual([closed.open, closed.vis, closed.session], [0, 'private', 'off']);
  assert.ok((await pl.get('/api/notifications')).body.notifications.some((n) => /deleted their account/.test(n.text)), 'players are told');
  for (const tbl of ['board_posts', 'journals', 'lfg', 'sessions', 'identities', 'game_members']) assert.equal(db.get(`SELECT COUNT(*) AS n FROM ${tbl} WHERE user_id = ?`, id).n, tbl === 'game_members' ? 1 : 0, tbl); // the GM seat of the closed game remains
  assert.equal(db.get('SELECT COUNT(*) AS n FROM friends WHERE user_id = ? OR friend_id = ?', id, id).n, 0);
  const row = db.get('SELECT display_name, name_key, email, deleted_at FROM users WHERE id = ?', id); assert.equal(row.display_name, 'Deleted user'); assert.ok(row.deleted_at); assert.equal(row.email, null);
  assert.notEqual(row.name_key, name.toLowerCase());
  // the name is free to take again, and is a different account
  const again = t.client(); const me = await again.signIn(name); assert.notEqual(me.id, id);
  assert.equal((await t.client().get(`/api/users/search?q=${encodeURIComponent(name.slice(0, 6))}`)).status, 401);
  assert.ok(!(await friend.get('/api/friends')).text.includes(id), 'gone from friend lists');
});

test('delete account: the last admin cannot go; a running session blocks it', async () => {
  const solo = await startApp(); const mara = solo.client(); await mara.signIn('Mara');
  try {
    for (const n of ['Dev', 'Sol']) solo.app.db.run("UPDATE users SET staff_level = 'moderator' WHERE display_name = ?", n);
    const res = await mara.raw('DELETE', '/api/account', { body: { confirm: true } });
    assert.equal(res.status, 409); assert.equal(res.body.error.code, 'last_admin');
    assert.equal((await mara.get('/api/me')).body.authenticated, true);
  } finally { await solo.stop(); }
  const T = await makeTable(t); const res = await T.ps[0].c.raw('DELETE', '/api/account', { body: { confirm: true } });
  assert.equal(res.status, 409); assert.equal(res.body.error.code, 'locked_in_session');
});
