import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique } from './helpers.js';

let t; let guest; let rook; let velka; let corvin; let quill; let ilya;
const ids = {};
before(async () => {
  t = await startApp();
  guest = t.client();
  for (const [k, n] of [['rook', 'Rook'], ['velka', 'Velka'], ['corvin', 'Corvin'], ['quill', 'Quill'], ['ilya', 'Ilya']]) { const c = t.client(); ids[k] = (await c.signIn(n)).id; if (k === 'rook') rook = c; if (k === 'velka') velka = c; if (k === 'corvin') corvin = c; if (k === 'quill') quill = c; if (k === 'ilya') ilya = c; }
});
after(async () => { await t.stop(); });

const newUser = async (p = 'Pl') => { const c = t.client(); await c.signIn(unique(p)); return c; };
const game = async (c, id) => (await c.get(`/api/games/${id}`)).body.game;

test('guest listing: public and friends tables show, private hidden, never joinable', async () => {
  const r = await guest.get('/api/games');
  assert.equal(r.status, 200);
  const names = r.body.games.map((g) => g.id).sort();
  assert.deepEqual(names, ['gam_archive', 'gam_dune', 'gam_glass', 'gam_marsh', 'gam_winter']);
  assert.ok(r.body.games.every((g) => g.canJoin === false && g.joinBlockedReason === 'signin' && g.me === null));
  assert.equal((await guest.get('/api/games/gam_ashes')).status, 404, 'private game existence is not leaked');
  assert.equal((await guest.get('/api/games?mine=1')).status, 401);
});

test('listing shows the right join state per viewer', async () => {
  const u = await newUser();
  const by = Object.fromEntries((await u.get('/api/games')).body.games.map((g) => [g.id, g]));
  assert.equal(by.gam_marsh.canJoin, true);
  assert.equal(by.gam_archive.joinBlockedReason, 'friends_only');
  assert.equal(by.gam_glass.joinBlockedReason, 'full');
  assert.equal(by.gam_dune.joinBlockedReason, 'closed');
  assert.equal(by.gam_marsh.players, 2); assert.equal(by.gam_marsh.max, 5);
  assert.equal(by.gam_dune.spectate, 'open');
  assert.equal(by.gam_marsh.gm.displayName, 'Velka');
  const open = (await u.get('/api/games?open=1')).body.games.map((g) => g.id);
  assert.ok(open.includes('gam_marsh') && !open.includes('gam_glass') && !open.includes('gam_dune'));
  const mine = (await ilya.get('/api/games?mine=1')).body.games.map((g) => g.id).sort();
  assert.deepEqual(mine, ['gam_archive', 'gam_ashes', 'gam_glass']);
  const q = (await u.get('/api/games?q=marsh')).body.games.map((g) => g.id);
  assert.deepEqual(q, ['gam_marsh']);
  assert.equal((await u.get('/api/games?q=' + encodeURIComponent('%'))).body.games.length, 0, 'LIKE wildcards are escaped');
});

test('create: private by default with an invite code; GM-only edits; validation', async () => {
  const gm = await newUser('Gm');
  const c = await gm.post('/api/games', { name: 'Test Table' });
  assert.equal(c.status, 200);
  const g = c.body.game;
  assert.equal(g.vis, 'private'); assert.equal(g.me.role, 'gm'); assert.equal(g.players, 1); assert.match(g.inviteCode, /^[A-HJ-NP-Z2-9]{10}$/, '10 characters, no look-alike letters');
  assert.equal((await gm.post('/api/games', { name: '' })).status, 400);
  assert.equal((await gm.post('/api/games', { name: 'x', gmId: 'usr_mara' })).status, 400);
  const other = await newUser();
  assert.equal((await other.get(`/api/games/${g.id}`)).status, 404, 'private is invisible to non-members');
  assert.equal((await other.patch(`/api/games/${g.id}`, { name: 'Hijack' })).status, 404);
  const pub = await gm.patch(`/api/games/${g.id}`, { vis: 'public', description: 'Hello', max: 3, spectate: 'open' });
  assert.equal(pub.body.game.vis, 'public');
  assert.equal((await other.patch(`/api/games/${g.id}`, { name: 'Hijack' })).status, 403);
  assert.equal((await other.patch(`/api/games/${g.id}`, { name: 'Hijack' })).body.error.code, 'not_gm');
  assert.equal((await other.get(`/api/games/${g.id}`)).body.game.inviteCode, undefined, 'only the GM sees the invite code');
  assert.equal((await gm.patch(`/api/games/${g.id}`, { max: 0 })).status, 400);
  assert.equal((await gm.patch(`/api/games/${g.id}`, { vis: 'everyone' })).status, 400);
  assert.equal((await gm.patch(`/api/games/${g.id}`, { banner: { kind: 'asset', assetId: 'ast_nope' } })).status, 400);
  assert.equal((await gm.patch(`/api/games/${g.id}`, { banner: { kind: 'preset', preset: 'marsh' } })).body.game.banner.preset, 'marsh');
});

test('banner image upload attaches to a game and is served', async () => {
  const gm = await newUser('Gm');
  const g = (await gm.post('/api/games', { name: 'Banner Table' })).body.game;
  const { PNG_1x1 } = await import('./helpers.js');
  const up = await gm.upload('banner', PNG_1x1);
  assert.equal(up.status, 200);
  const r = await gm.patch(`/api/games/${g.id}`, { banner: { kind: 'asset', assetId: up.body.asset.id, nw: 1, nh: 1, alt: 'Cover' } });
  assert.equal(r.body.game.banner.url, up.body.asset.url);
  assert.equal(r.body.game.banner.x, 50);
});

test('join, double join, seats, leave', async () => {
  const a = await newUser(); const b = await newUser();
  const j = await a.post('/api/games/gam_marsh/join', {});
  assert.equal(j.status, 200); assert.equal(j.body.game.me.role, 'player'); assert.equal(j.body.game.players, 3);
  assert.equal((await a.post('/api/games/gam_marsh/join', {})).body.error.code, 'already_member');
  assert.equal((await b.post('/api/games/gam_glass/join', {})).body.error.code, 'game_full');
  assert.equal((await b.post('/api/games/gam_dune/join', {})).body.error.code, 'game_closed');
  assert.equal((await b.post('/api/games/gam_archive/join', {})).body.error.code, 'friends_only');
  assert.equal((await b.post('/api/games/gam_nope/join', {})).status, 404);
  assert.equal((await b.post('/api/games/gam_ashes/join', {})).status, 404, 'private without invitation looks nonexistent');
  assert.equal((await guest.post('/api/games/gam_marsh/join', {})).status, 401);
  const lv = await a.post('/api/games/gam_marsh/leave', {});
  assert.equal(lv.status, 200);
  assert.equal((await game(b, 'gam_marsh')).players, 2);
  assert.equal((await a.post('/api/games/gam_marsh/leave', {})).status, 403, 'not a member any more');
  assert.equal((await velka.post('/api/games/gam_marsh/leave', {})).body.error.code, 'gm_cannot_leave');
});

test('seats fill up, then the table reports full', async () => {
  const gm = await newUser('Gm');
  const g = (await gm.post('/api/games', { name: 'Tiny' })).body.game;
  await gm.patch(`/api/games/${g.id}`, { vis: 'public', max: 2 });
  const p1 = await newUser(); const p2 = await newUser();
  assert.equal((await p1.post(`/api/games/${g.id}/join`, {})).status, 200);
  assert.equal((await p2.post(`/api/games/${g.id}/join`, {})).body.error.code, 'game_full');
  assert.equal((await gm.patch(`/api/games/${g.id}`, { max: 1 })).status, 400, 'cannot shrink below seated players');
  await gm.patch(`/api/games/${g.id}`, { open: false, max: 4 });
  assert.equal((await p2.post(`/api/games/${g.id}/join`, {})).body.error.code, 'game_closed');
});

test('blocked users cannot join, spectate or be invited', async () => {
  assert.equal((await game(corvin, 'gam_marsh')).joinBlockedReason, 'blocked');
  const j = await corvin.post('/api/games/gam_marsh/join', {});
  assert.equal(j.status, 403); assert.equal(j.body.error.code, 'blocked');
  const sp = await corvin.post('/api/games/gam_marsh/spectate', {});
  assert.equal(sp.status, 403); assert.equal(sp.body.error.code, 'blocked');
  assert.equal((await corvin.post('/api/games/gam_dune/spectate', {})).body.error.code, 'already_member');
});

test('friends-only tables open to friends; friend request flow', async () => {
  const u = await newUser('Fr');
  const search = await u.get('/api/users/search?q=Rook');
  const rookId = search.body.users[0].id;
  assert.equal(rookId, ids.rook);
  assert.equal((await u.post('/api/friends/requests', { userId: rookId })).status, 200);
  assert.equal((await u.post('/api/friends/requests', { userId: rookId })).body.error.code, 'conflict');
  const inc = (await rook.get('/api/friends')).body.incoming;
  const mine = inc.find((x) => x.from.id === u.user.id);
  assert.ok(mine);
  assert.equal((await u.post(`/api/friends/requests/${mine.id}/accept`, {})).status, 404, 'only the recipient can accept');
  assert.equal((await rook.post(`/api/friends/requests/${mine.id}/accept`, {})).status, 200);
  assert.equal((await game(u, 'gam_archive')).canJoin, true);
  assert.equal((await u.post('/api/games/gam_archive/join', {})).status, 200);
  assert.equal((await rook.del(`/api/friends/${u.user.id}`)).status, 200);
});

test('blocking removes the friendship and shuts the door', async () => {
  const u = await newUser('Bl');
  await u.post('/api/friends/requests', { userId: ids.velka });
  const req = (await velka.get('/api/friends')).body.incoming.find((x) => x.from.id === u.user.id);
  await velka.post(`/api/friends/requests/${req.id}/accept`, {});
  assert.ok((await u.get('/api/friends')).body.friends.some((f) => f.id === ids.velka));
  assert.equal((await velka.post(`/api/blocks/${u.user.id}`, {})).status, 200);
  assert.ok(!(await u.get('/api/friends')).body.friends.some((f) => f.id === ids.velka));
  assert.equal((await u.post('/api/games/gam_marsh/join', {})).body.error.code, 'blocked');
  assert.equal((await u.post('/api/friends/requests', { userId: ids.velka })).status, 403);
  assert.equal((await velka.del(`/api/blocks/${u.user.id}`)).status, 200);
  assert.equal((await velka.post(`/api/blocks/${ids.velka}`, {})).status, 400, 'cannot block yourself');
});

test('invite code: private table joins with code, rotating kills the old code', async () => {
  const u = await newUser();
  assert.equal((await u.post('/api/games/join-by-code', { code: 'ZZZZZZ' })).status, 404);
  assert.equal((await u.get('/api/games/gam_ashes/invite')).status, 404);
  assert.equal((await ilya.get('/api/games/gam_ashes/invite')).status, 403, 'members who are not GM cannot read the code');
  assert.equal((await quill.get('/api/games/gam_ashes/invite')).body.code, 'ABC123');
  const j = await u.post('/api/games/join-by-code', { code: 'lyrianvtt/invite/abc123' });
  assert.equal(j.status, 200, 'accepts a pasted link, case-insensitive');
  assert.equal(j.body.game.id, 'gam_ashes');
  const rot = await quill.post('/api/games/gam_ashes/invite/rotate', {});
  assert.notEqual(rot.body.code, 'ABC123');
  const late = await newUser();
  assert.equal((await late.post('/api/games/join-by-code', { code: 'ABC123' })).status, 404);
  assert.equal((await late.post('/api/games/join-by-code', { code: rot.body.code })).status, 200);
  await quill.patch('/api/games/gam_ashes', { max: 4 });
  const full = await newUser();
  assert.equal((await full.post('/api/games/join-by-code', { code: rot.body.code })).status, 409, 'invite does not bypass full');
});

test('invitations: private tables, accept/decline, duplicate and blocked checks', async () => {
  const gm = await newUser('Gm'); const p = await newUser('Inv');
  const g = (await gm.post('/api/games', { name: 'Invite Only' })).body.game;
  assert.equal((await p.post('/api/invitations', { gameId: g.id, toUserId: gm.user.id })).status, 404, 'non-members cannot even see a private table, let alone invite to it');
  const inv = await gm.post('/api/invitations', { gameId: g.id, toUserId: p.user.id });
  assert.equal(inv.status, 200);
  assert.equal((await gm.post('/api/invitations', { gameId: g.id, toUserId: p.user.id })).body.error.code, 'conflict');
  assert.equal((await gm.post('/api/invitations', { gameId: g.id, toUserId: gm.user.id })).status, 400);
  const mine = (await p.get('/api/invitations')).body.invitations;
  assert.equal(mine.length, 1); assert.equal(mine[0].game.name, 'Invite Only');
  assert.ok((await p.get('/api/notifications')).body.notifications.some((n) => /invited you/.test(n.text)));
  assert.equal((await gm.post(`/api/invitations/${inv.body.invitation.id}/accept`, {})).status, 404, 'only the invitee accepts');
  const acc = await p.post(`/api/invitations/${inv.body.invitation.id}/accept`, {});
  assert.equal(acc.status, 200); assert.equal(acc.body.game.me.role, 'player');
  assert.equal((await p.get('/api/invitations')).body.invitations.length, 0);
  const p2 = await newUser('Inv');
  const i2 = await gm.post('/api/invitations', { gameId: g.id, toUserId: p2.user.id });
  assert.equal((await p2.post(`/api/invitations/${i2.body.invitation.id}/decline`, {})).status, 200);
  assert.equal((await p2.post(`/api/invitations/${i2.body.invitation.id}/decline`, {})).status, 404);
  assert.equal((await p2.post(`/api/games/${g.id}/join`, {})).status, 404, 'declined invitation does not open the door');
  const i3 = await gm.post('/api/invitations', { gameId: g.id, toUserId: p2.user.id });
  assert.equal((await p2.post(`/api/games/${g.id}/join`, {})).status, 200, 'a pending invitation lets you join by game id');
  void i3;
  assert.equal((await rook.post('/api/invitations', { gameId: 'gam_archive', toUserId: ids.corvin })).body.error.code, 'blocked');
});

test('spectating: request/approve, open, off, and what spectators can see', async () => {
  const u = await newUser('Sp');
  const open = await u.post('/api/games/gam_dune/spectate', {});
  assert.equal(open.body.status, 'approved');
  assert.equal((await game(u, 'gam_dune')).me.role, 'spectator');
  assert.equal((await u.get('/api/games/gam_dune/members')).body.members.every((m) => m.role !== 'spectator'), true);
  const w = await newUser('Sp');
  const req = await w.post('/api/games/gam_archive/spectate', {});
  assert.equal(req.body.status, 'pending');
  assert.equal((await w.post('/api/games/gam_archive/spectate', {})).body.status, 'pending', 'idempotent');
  assert.equal((await game(w, 'gam_archive')).spectateStatus, 'pending');
  assert.equal((await w.get('/api/games/gam_archive/spectate-requests')).status, 403);
  const list = (await rook.get('/api/games/gam_archive/spectate-requests')).body.requests;
  const mine = list.find((x) => x.user.id === w.user.id);
  assert.equal(mine.status, 'pending');
  assert.equal((await rook.post(`/api/games/gam_archive/spectate-requests/${mine.id}`, { decision: 'maybe' })).status, 400);
  assert.equal((await rook.post(`/api/games/gam_archive/spectate-requests/${mine.id}`, { decision: 'accept' })).body.request.status, 'approved');
  assert.equal((await rook.post(`/api/games/gam_archive/spectate-requests/${mine.id}`, { decision: 'accept' })).body.error.code, 'not_pending');
  assert.equal((await game(w, 'gam_archive')).me.role, 'spectator');
  assert.ok((await rook.get('/api/games/gam_archive/members')).body.members.some((m) => m.role === 'spectator'), 'the GM sees spectators');
  assert.equal((await w.put('/api/games/gam_archive/me/ready', { ready: true })).status, 403, 'spectators have no ready state');
  const off = await newUser('Gm');
  const g = (await off.post('/api/games', { name: 'No Watchers' })).body.game;
  await off.patch(`/api/games/${g.id}`, { vis: 'public', spectate: 'off' });
  assert.equal((await u.post(`/api/games/${g.id}/spectate`, {})).body.error.code, 'spectate_off');
});

test('session control: legal transitions only; players notified; characters lock', async () => {
  const gm = await newUser('Gm'); const p = await newUser('Pl');
  const g = (await gm.post('/api/games', { name: 'Session Table' })).body.game;
  await gm.patch(`/api/games/${g.id}`, { vis: 'public' });
  await p.post(`/api/games/${g.id}/join`, {});
  const s = (a, c = gm) => c.post(`/api/games/${g.id}/session`, { action: a });
  assert.equal((await s('pause')).body.error.code, 'bad_transition');
  assert.equal((await s('resume')).body.error.code, 'bad_transition');
  assert.equal((await s('stop')).body.error.code, 'bad_transition');
  assert.equal((await s('start', p)).status, 403, 'players cannot run the session');
  assert.equal((await s('explode')).status, 400);
  assert.equal((await s('start')).body.session, 'on');
  assert.equal((await s('start')).body.error.code, 'bad_transition');
  assert.equal((await game(p, g.id)).session, 'on');
  assert.ok((await p.get('/api/notifications')).body.notifications.some((n) => /started the session/.test(n.text)));
  assert.equal((await s('pause')).body.session, 'paused');
  assert.equal((await s('resume')).body.session, 'on');
  assert.equal((await s('stop')).body.session, 'off');
});

test('character pick, save approval, ready, and lock during a session', async () => {
  const gm = await newUser('Gm'); const p = await newUser('Pl');
  const g = (await gm.post('/api/games', { name: 'Char Table' })).body.game;
  await gm.patch(`/api/games/${g.id}`, { vis: 'public' });
  await p.post(`/api/games/${g.id}/join`, {});
  assert.equal((await p.put(`/api/games/${g.id}/me/ready`, { ready: true })).body.error.code, 'no_character');
  const mine = (await p.post('/api/characters', { name: 'Test Hero' })).body.character;
  const other = await newUser(); const theirs = (await other.post('/api/characters', { name: 'Not Mine' })).body.character;
  assert.equal((await p.put(`/api/games/${g.id}/me/character`, { characterId: theirs.id, saveMode: 'new' })).status, 400);
  assert.equal((await gm.put(`/api/games/${g.id}/me/character`, { characterId: mine.id, saveMode: 'new' })).status, 403, 'the GM does not pick a character');
  const pick = await p.put(`/api/games/${g.id}/me/character`, { characterId: mine.id, saveMode: 'shared' });
  assert.equal(pick.body.member.savePending, true);
  assert.equal((await p.put(`/api/games/${g.id}/me/ready`, { ready: true })).body.error.code, 'save_pending');
  assert.equal((await p.post(`/api/games/${g.id}/members/${p.user.id}/save-decision`, { decision: 'approve' })).status, 403);
  assert.equal((await gm.post(`/api/games/${g.id}/members/${p.user.id}/save-decision`, { decision: 'approve' })).body.member.savePending, false);
  assert.equal((await gm.post(`/api/games/${g.id}/members/${p.user.id}/save-decision`, { decision: 'approve' })).body.error.code, 'not_pending');
  assert.equal((await p.put(`/api/games/${g.id}/me/ready`, { ready: true })).body.member.ready, true);
  const sheet = (await p.get(`/api/characters/${mine.id}`)).body.character;
  assert.ok(sheet.saves.some((s) => /Shared save/.test(s.where)));
  assert.equal((await gm.get(`/api/characters/${mine.id}`)).status, 200, 'the GM can read the sheet of a character in their game');
  assert.equal((await gm.patch(`/api/characters/${mine.id}`, { name: 'Edited by GM' })).status, 404);
  assert.equal((await gm.post(`/api/games/${g.id}/session`, { action: 'start' })).body.session, 'on');
  assert.equal((await p.put(`/api/games/${g.id}/me/character`, { characterId: null, saveMode: 'new' })).body.error.code, 'locked_in_session');
  assert.equal((await p.patch(`/api/characters/${mine.id}`, { name: 'Renamed' })).body.error.code, 'locked_in_session');
  assert.equal((await p.del(`/api/characters/${mine.id}`)).body.error.code, 'locked_in_session');
  await gm.post(`/api/games/${g.id}/session`, { action: 'stop' });
  assert.equal((await gm.post(`/api/games/${g.id}/members/${p.user.id}/remove-character`, {})).status, 200);
  assert.equal((await p.get(`/api/games/${g.id}/members`)).body.members.find((m) => m.user.id === p.user.id).character, null);
  assert.equal((await p.patch(`/api/characters/${mine.id}`, { name: 'Renamed' })).body.character.name, 'Renamed');
});

test('declining a shared save reverts to a separate save and the member may ready up', async () => {
  const gm = await newUser('Gm'); const p = await newUser('Pl');
  const g = (await gm.post('/api/games', { name: 'Decline Table' })).body.game;
  await gm.patch(`/api/games/${g.id}`, { vis: 'public' });
  await p.post(`/api/games/${g.id}/join`, {});
  const c = (await p.post('/api/characters', { name: 'Decliner' })).body.character;
  await p.put(`/api/games/${g.id}/me/character`, { characterId: c.id, saveMode: 'master' });
  const d = await gm.post(`/api/games/${g.id}/members/${p.user.id}/save-decision`, { decision: 'deny' });
  assert.equal(d.body.member.saveMode, 'new'); assert.equal(d.body.member.savePending, false);
  assert.equal((await p.put(`/api/games/${g.id}/me/ready`, { ready: true })).status, 200);
});

test('leaving removes the character from the roster; deleting a character frees the seat choice', async () => {
  const gm = await newUser('Gm'); const p = await newUser('Pl');
  const g = (await gm.post('/api/games', { name: 'Leave Table' })).body.game;
  await gm.patch(`/api/games/${g.id}`, { vis: 'public' });
  await p.post(`/api/games/${g.id}/join`, {});
  const c = (await p.post('/api/characters', { name: 'Leaver' })).body.character;
  await p.put(`/api/games/${g.id}/me/character`, { characterId: c.id, saveMode: 'new' });
  assert.equal((await p.post(`/api/games/${g.id}/leave`, { characterSave: 'keep' })).status, 200);
  assert.equal((await p.get('/api/characters')).body.characters.length, 1, 'the character stays in the account');
  assert.equal((await p.post(`/api/games/${g.id}/leave`, { characterSave: 'erase' })).status, 403, 'no longer a member: refused before the body is looked at');
  const p2 = await newUser('Pl'); await p2.post(`/api/games/${g.id}/join`, {});
  assert.equal((await p2.post(`/api/games/${g.id}/leave`, { characterSave: 'erase' })).status, 400);
});

test('restricted accounts cannot host or join public tables but can join friends/private ones', async () => {
  const admin = t.client(); await admin.signIn('Mara');
  const u = await newUser('Rs');
  assert.equal((await admin.post(`/api/staff/users/${u.user.id}/restrict`, { restricted: true, reason: 'Test restriction' })).status, 200);
  const j = await u.post('/api/games/gam_marsh/join', {});
  assert.equal(j.status, 403); assert.equal(j.body.error.code, 'restricted');
  const g = (await u.post('/api/games', { name: 'Restricted Host' })).body.game;
  assert.equal((await u.patch(`/api/games/${g.id}`, { vis: 'public' })).body.error.code, 'restricted');
  assert.equal((await u.patch(`/api/games/${g.id}`, { vis: 'friends' })).status, 200);
});

test('listing carries readyCount and last so Home does not need a second call', async () => {
  const mine = (await ilya.get('/api/games?mine=1')).body.games;
  assert.equal(mine.find((g) => g.id === 'gam_archive').readyCount, 1);
  assert.equal(mine.filter((g) => g.last).length, 1, 'exactly one table is the "continue" table');
  assert.ok(mine.every((g) => typeof g.readyCount === 'number'));
  assert.ok((await guest.get('/api/games')).body.games.every((g) => g.last === false));
  const d = (await ilya.get('/api/games/gam_archive')).body.game;
  assert.equal(typeof d.last, 'boolean'); assert.equal(d.readyCount, 1);
});
