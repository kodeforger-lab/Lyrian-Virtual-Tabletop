// Support requests, reports, looking-for-group, friends, blocks, user search.
import { v } from '../lib/validate.js';
import { E } from '../lib/http.js';
import { resolvePresence } from '../presence.js';
import { newId, iso, nameKey, parseJson } from '../lib/util.js';
import { userPub, getUserPub, notify, isFriend, isBlocked, listLimit, likeEscape, member } from '../common.js';
import { spamGuard, screenPublicText, snapshotChat, onReportAbout } from '../moderation.js';

export function register(app) {
  const r = app.router;
  const db = app.db;
  const tid = (n) => `T-${n}`;
  const rid = (n) => `R-${n}`;
  const byName = (ctx, guestLabel = 'A guest') => (ctx.user ? ctx.user.displayName : guestLabel);

  // ---------- support ----------
  r.post('/api/support', { auth: 'guest', schema: v.obj({ kind: v.oneOf(['Question', 'Bug', 'Feedback', 'Account or storage']), text: v.str({ min: 1, max: 2000, trim: true }) }) }, (ctx) => {
    app.rateLimit(ctx, 'support', 10, 10 * 60 * 1000);
    const res = db.run('INSERT INTO tickets (user_id, by_name, kind, text, status, at) VALUES (?,?,?,?,?,?)', ctx.user ? ctx.user.id : null, byName(ctx), ctx.body.kind, ctx.body.text, 'Received', app.clock.now());
    return { ticket: { id: tid(Number(res.lastInsertRowid)), kind: ctx.body.kind, status: 'Received' } };
  });
  r.get('/api/support/mine', { auth: 'user' }, (ctx) => ({
    tickets: db.all('SELECT * FROM tickets WHERE user_id = ? ORDER BY n DESC LIMIT 50', ctx.user.id).map((t) => ({ id: tid(t.n), kind: t.kind, text: t.text, status: t.status, at: iso(t.at) })),
  }));

  // ---------- reports ----------
  r.post('/api/reports', {
    auth: 'guest',
    schema: v.obj({ type: v.oneOf(['Bug', 'Player or GM', 'Illicit content', 'Chat']), about: v.str({ min: 1, max: 120 }), text: v.str({ min: 1, max: 2000 }), gameId: v.opt(v.str({ max: 60 })),
      // v0.4.0: who the report is about (an account id) and, from a table, the chat lines the reporter points at. The last lines they could see are copied with it.
      targetId: v.opt(v.str({ max: 60 })), chatIds: v.opt(v.arr(v.str({ max: 60 }), { max: 25 })), attachChat: v.opt(v.bool()) }),
  }, (ctx) => {
    app.rateLimit(ctx, 'report', 10, 10 * 60 * 1000);
    spamGuard(app, ctx.user, 'report');
    let gameId = null;
    if (ctx.body.gameId) {
      // Only attach a game the reporter could actually see.
      const g = db.get('SELECT id, vis FROM games WHERE id = ?', ctx.body.gameId);
      if (g && (g.vis !== 'private' || (ctx.user && member(db, g.id, ctx.user.id)))) gameId = g.id;
    }
    const target = ctx.body.targetId ? db.get('SELECT id FROM users WHERE id = ? AND deleted_at IS NULL', ctx.body.targetId) : null;
    const wantsChat = gameId && ctx.user && (ctx.body.attachChat || ctx.body.type === 'Chat' || (ctx.body.chatIds && ctx.body.chatIds.length));
    const chat = wantsChat ? snapshotChat(app, gameId, ctx.user, ctx.body.chatIds || []) : [];
    const res = db.run('INSERT INTO reports (type, by_id, by_name, about, text, status, game_id, at, target_id, chat) VALUES (?,?,?,?,?,?,?,?,?,?)', ctx.body.type, ctx.user ? ctx.user.id : null, byName(ctx), ctx.body.about, ctx.body.text, 'Received', gameId, app.clock.now(), target ? target.id : null, JSON.stringify(chat));
    const n = Number(res.lastInsertRowid);
    if (target) onReportAbout(app, target.id, n);
    return { report: { id: rid(n), status: 'Received', chatLines: chat.length } };
  });

  // ---------- looking for group ----------
  const lfgOut = (p, user) => ({ id: p.id, held: !!p.held, kind: p.kind, by: userPub({ id: p.user_id, display_name: p.display_name }), text: p.text, at: iso(p.at), canRemove: !!(user && (user.staff || user.id === p.user_id)) });
  r.get('/api/lfg', { auth: 'guest' }, (ctx) => {
    const { limit, offset } = listLimit(ctx.query, 50);
    // A post the word filter is holding shows only to its author until staff allow it.
    const rows = db.all('SELECT p.*, u.display_name FROM lfg p JOIN users u ON u.id = p.user_id WHERE p.held = 0 OR p.user_id = ? ORDER BY p.at DESC LIMIT ? OFFSET ?', ctx.user ? ctx.user.id : '', limit, offset);
    return { posts: rows.map((p) => lfgOut(p, ctx.user)) };
  });
  r.post('/api/lfg', { auth: 'user', schema: v.obj({ kind: v.oneOf(['Looking for a game', 'Looking for players']), text: v.str({ min: 1, max: 140 }) }) }, (ctx) => {
    app.rateLimit(ctx, 'lfg', 20, 10 * 60 * 1000);
    spamGuard(app, ctx.user, 'lfg');
    const id = newId('lfg');
    const held = screenPublicText(app, ctx.user, 'lfg', id, ctx.body.text) === 'hold' ? 1 : 0;
    db.run('INSERT INTO lfg (id, user_id, kind, text, at, held) VALUES (?,?,?,?,?,?)', id, ctx.user.id, ctx.body.kind, ctx.body.text, app.clock.now(), held);
    return { post: lfgOut({ ...db.get('SELECT * FROM lfg WHERE id = ?', id), display_name: ctx.user.displayName }, ctx.user) };
  });
  r.del('/api/lfg/:id', { auth: 'user' }, (ctx) => {
    const p = db.get('SELECT * FROM lfg WHERE id = ?', ctx.params.id);
    if (!p) throw E.notFound('No such post.');
    if (p.user_id !== ctx.user.id && !ctx.user.staff) throw E.forbidden('You can only remove your own posts.');
    db.run('DELETE FROM lfg WHERE id = ?', p.id);
    return { ok: true };
  });

  // ---------- friends ----------
  const live = (id) => db.get('SELECT id, display_name FROM users WHERE id = ? AND deleted_at IS NULL', id);
  // Social preferences (v0.3.3): who may send this person a friend request, their default homebrew sharing, and whether friends may see them as active.
  const POLICIES = ['anyone', 'friends_of_friends', 'nobody'];
  const prefsOf = (id) => { const u = db.get('SELECT friend_policy, default_homebrew_share, show_online_status FROM users WHERE id = ?', id) || {}; return { friendPolicy: POLICIES.includes(u.friend_policy) ? u.friend_policy : 'anyone', defaultHomebrewShare: u.default_homebrew_share === 'none' ? 'none' : 'friends', showOnlineStatus: u.show_online_status !== 0 }; };
  const mutual = (a, b) => !!db.get('SELECT 1 AS x FROM friends f1 JOIN friends f2 ON f2.user_id = f1.friend_id AND f2.friend_id = ? WHERE f1.user_id = ? LIMIT 1', b, a);
  const canRequest = (from, to) => { const p = prefsOf(to).friendPolicy; return p === 'anyone' || (p === 'friends_of_friends' && mutual(from, to)); };
  r.patch('/api/account/social', { auth: 'user', schema: v.obj({ friendPolicy: v.oneOf(POLICIES), defaultHomebrewShare: v.oneOf(['none', 'friends']), showOnlineStatus: v.bool() }, { partial: true }) }, (ctx) => {
    const b = ctx.body, cur = prefsOf(ctx.user.id);
    db.run('UPDATE users SET friend_policy = ?, default_homebrew_share = ?, show_online_status = ? WHERE id = ?', b.friendPolicy ?? cur.friendPolicy, b.defaultHomebrewShare ?? cur.defaultHomebrewShare, (b.showOnlineStatus ?? cur.showOnlineStatus) ? 1 : 0, ctx.user.id);
    return { prefs: prefsOf(ctx.user.id) };
  });
  // How many of that friend's homebrew entries this person may see right now.
  const sharedCount = (me, friendId) => db.all("SELECT * FROM homebrew WHERE owner_id = ?", friendId).filter((h) => app.canViewHomebrew && app.canViewHomebrew(h, me)).length;
  // A signed-in browser tab checks in here about once a minute while it is in front, and once when it is hidden or shown.
  r.post('/api/me/presence', { auth: 'user', schema: v.obj({ active: v.opt(v.bool()), gameId: v.opt(v.nul(v.str({ max: 60 }))) }) }, (ctx) => {
    const gid = ctx.body.gameId && member(db, ctx.body.gameId, ctx.user.id) ? ctx.body.gameId : null;   // a table is only believed if you are at it
    app.presence.beat(ctx.user.id, { active: ctx.body.active !== false, gameId: gid });
    return { presence: resolvePresence(app, ctx.user.id, ctx.user.id), shownToFriends: prefsOf(ctx.user.id).showOnlineStatus };
  });
  r.get('/api/users/search', { auth: 'user' }, (ctx) => {
    const q = String(ctx.query.q || '').trim();
    if (q.length < 2) throw E.badRequest('Type at least 2 characters.', [{ field: 'q', message: 'must be at least 2 characters' }]);
    const rows = db.all("SELECT id, display_name FROM users WHERE deleted_at IS NULL AND id != ? AND display_name LIKE ? ESCAPE '\\' AND id NOT IN (SELECT blocker_id FROM blocks WHERE blocked_id = ?) ORDER BY display_name LIMIT 20", ctx.user.id, `%${likeEscape(q.slice(0, 40))}%`, ctx.user.id);
    return { users: rows.map((u) => ({ ...userPub(u), presence: resolvePresence(app, ctx.user.id, u.id), requests: canRequest(ctx.user.id, u.id) ? 'open' : 'closed', friend: isFriend(db, ctx.user.id, u.id), blocked: !!db.get('SELECT 1 AS x FROM blocks WHERE blocker_id = ? AND blocked_id = ?', ctx.user.id, u.id) })) };
  });
  r.get('/api/friends', { auth: 'user' }, (ctx) => ({
    friends: db.all('SELECT u.id, u.display_name, f.since FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ? AND u.deleted_at IS NULL ORDER BY u.display_name', ctx.user.id).map((u) => ({ ...userPub(u), since: iso(u.since), sharedHomebrew: sharedCount(ctx.user.id, u.id), presence: resolvePresence(app, ctx.user.id, u.id) })),
    blocked: db.all('SELECT b.blocked_id, b.at FROM blocks b WHERE b.blocker_id = ? ORDER BY b.at DESC', ctx.user.id).map((b) => ({ user: getUserPub(db, b.blocked_id), at: iso(b.at) })),
    prefs: prefsOf(ctx.user.id),
    // What you look like to a friend right now: your own status, or hidden when you have turned activity off.
    me: { presence: resolvePresence(app, ctx.user.id, ctx.user.id), shownToFriends: prefsOf(ctx.user.id).showOnlineStatus },
    incoming: db.all("SELECT q.id, q.from_id FROM friend_requests q WHERE q.to_id = ? AND q.status = 'pending' ORDER BY q.at DESC", ctx.user.id).map((q) => ({ id: q.id, from: getUserPub(db, q.from_id) })),
    outgoing: db.all("SELECT q.id, q.to_id FROM friend_requests q WHERE q.from_id = ? AND q.status = 'pending' ORDER BY q.at DESC", ctx.user.id).map((q) => ({ id: q.id, to: getUserPub(db, q.to_id) })),
  }));
  const makeFriends = (a, b) => {
    const now = app.clock.now();
    db.run('INSERT OR IGNORE INTO friends (user_id, friend_id, since) VALUES (?,?,?)', a, b, now);
    db.run('INSERT OR IGNORE INTO friends (user_id, friend_id, since) VALUES (?,?,?)', b, a, now);
  };
  r.post('/api/friends/requests', { auth: 'user', schema: v.obj({ userId: v.str({ min: 1, max: 60 }) }) }, (ctx) => db.tx(() => {
    const me = ctx.user.id; const to = live(ctx.body.userId);
    if (!to) throw E.notFound('No such user.');
    if (to.id === me) throw E.badRequest('You cannot add yourself.');
    if (isBlocked(db, me, to.id)) throw E.forbidden('You cannot send a request to that person.', 'blocked');
    if (isFriend(db, me, to.id)) throw E.conflict('You are already friends.', 'conflict');
    spamGuard(app, ctx.user, 'friend');
    // A request they sent you can always be answered; otherwise their own setting decides.
    if (!db.get("SELECT 1 AS x FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'pending'", to.id, me) && !canRequest(me, to.id)) throw E.forbidden('That person is not taking friend requests.', 'requests_closed');
    const rev = db.get("SELECT id FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'pending'", to.id, me);
    if (rev) { db.run("UPDATE friend_requests SET status = 'accepted' WHERE id = ?", rev.id); makeFriends(me, to.id); notify(app, to.id, 'social', `${ctx.user.displayName} is now your friend.`, { href: '#/friends', ref: { type: 'friend', id: ctx.user.id } }); return { request: { id: rev.id, status: 'accepted' } }; }
    const dup = db.get("SELECT id FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'pending'", me, to.id);
    if (dup) throw E.conflict('You already sent a request.', 'conflict');
    const id = newId('frq');
    db.run('INSERT INTO friend_requests (id, from_id, to_id, status, at) VALUES (?,?,?,?,?)', id, me, to.id, 'pending', app.clock.now());
    notify(app, to.id, 'social', `${ctx.user.displayName} sent you a friend request.`, { ref: { type: 'friend_request', id }, href: '#/friends' });
    return { request: { id, status: 'pending' } };
  }));
  const reqFor = (ctx) => {
    const q = db.get("SELECT * FROM friend_requests WHERE id = ? AND to_id = ? AND status = 'pending'", ctx.params.id, ctx.user.id);
    if (!q) throw E.notFound('No such request.');
    return q;
  };
  r.post('/api/friends/requests/:id/accept', { auth: 'user' }, (ctx) => db.tx(() => {
    const q = reqFor(ctx);
    if (isBlocked(db, q.from_id, ctx.user.id)) throw E.forbidden('That request cannot be accepted.', 'blocked');
    db.run("UPDATE friend_requests SET status = 'accepted' WHERE id = ?", q.id);
    makeFriends(q.from_id, ctx.user.id);
    notify(app, q.from_id, 'social', `${ctx.user.displayName} accepted your friend request.`, { href: '#/friends', ref: { type: 'friend', id: ctx.user.id } });
    return { ok: true };
  }));
  r.post('/api/friends/requests/:id/decline', { auth: 'user' }, (ctx) => { const q = reqFor(ctx); db.run("UPDATE friend_requests SET status = 'declined' WHERE id = ?", q.id); return { ok: true }; });
  // Only the sender can take back a request that is still waiting.
  r.post('/api/friends/requests/:id/cancel', { auth: 'user' }, (ctx) => {
    const q = db.get("SELECT id FROM friend_requests WHERE id = ? AND from_id = ? AND status = 'pending'", ctx.params.id, ctx.user.id);
    if (!q) throw E.notFound('No such request.');
    db.run('DELETE FROM friend_requests WHERE id = ?', q.id);
    return { ok: true };
  });
  r.del('/api/friends/:userId', { auth: 'user' }, (ctx) => {
    unshare(ctx.user.id, ctx.params.userId);
    db.run('DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)', ctx.user.id, ctx.params.userId, ctx.params.userId, ctx.user.id);
    return { ok: true };
  });

  // ---------- blocks (outside a game, block is all that exists; counts feed staff alerts without naming blockers) ----------
  r.get('/api/blocks', { auth: 'user' }, (ctx) => ({
    blocks: db.all('SELECT b.blocked_id, b.at FROM blocks b WHERE b.blocker_id = ? ORDER BY b.at DESC', ctx.user.id).map((b) => ({ user: getUserPub(db, b.blocked_id), at: iso(b.at) })),
  }));
  // Takes each person off the other's "selected friends" lists, so a later re-friending does not quietly bring old sharing back.
  function unshare(a, b) {
    for (const [owner, other] of [[a, b], [b, a]]) for (const h of db.all("SELECT id, data FROM homebrew WHERE owner_id = ? AND data LIKE '%sharedWith%'", owner)) {
      const d = parseJson(h.data, {}); if (!Array.isArray(d.sharedWith) || !d.sharedWith.includes(other)) continue;
      d.sharedWith = d.sharedWith.filter((x) => x !== other); db.run('UPDATE homebrew SET data = ? WHERE id = ?', JSON.stringify(d), h.id);
    }
  }
  r.post('/api/blocks/:userId', { auth: 'user' }, (ctx) => db.tx(() => {
    const target = live(ctx.params.userId);
    if (!target) throw E.notFound('No such user.');
    if (target.id === ctx.user.id) throw E.badRequest('You cannot block yourself.');
    db.run('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, at) VALUES (?,?,?)', ctx.user.id, target.id, app.clock.now());
    unshare(ctx.user.id, target.id);
    db.run('DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)', ctx.user.id, target.id, target.id, ctx.user.id);
    db.run("UPDATE friend_requests SET status = 'declined' WHERE status = 'pending' AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))", ctx.user.id, target.id, target.id, ctx.user.id);
    return { ok: true };
  }));
  r.del('/api/blocks/:userId', { auth: 'user' }, (ctx) => { db.run('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?', ctx.user.id, ctx.params.userId); return { ok: true }; });
  void nameKey;
}
