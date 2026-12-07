// Account data rights: export everything the account owns, clear it, or delete the account. All three are the user's own and need no staff.
// Deleting is a soft delete of the user row (so history keeps a stable id) after everything personal is removed or anonymised.
import { v } from '../lib/validate.js';
import { E } from '../lib/http.js';
import { iso, parseJson, jstr } from '../lib/util.js';
import { audit, notify } from '../common.js';
import { charOut } from '../characters.js';
import { clearCookie } from '../auth.js';

const confirmed = v.obj({ confirm: v.bool() });

export function register(app) {
  const r = app.router; const db = app.db;
  const gameRef = (id) => { const g = db.get('SELECT id, name FROM games WHERE id = ?', id); return g ? { id: g.id, name: g.name } : { id, name: null }; };
  const mustConfirm = (ctx) => { if (ctx.body.confirm !== true) throw E.badRequest('Send {"confirm":true} to do this.', [{ field: 'confirm', message: 'must be true' }]); };
  const inSession = (userId) => db.get("SELECT g.name FROM game_members m JOIN games g ON g.id = m.game_id WHERE m.user_id = ? AND m.role = 'player' AND m.character_id IS NOT NULL AND g.session != 'off' LIMIT 1", userId);

  r.get('/api/account/export', { auth: 'user' }, (ctx) => {
    app.rateLimit(ctx, `acct-export:${ctx.user.id}`, 5, 60 * 60 * 1000);
    const u = ctx.user;
    ctx.res.setHeader('Cache-Control', 'no-store');
    return {
      format: 'lyrianvtt-export', version: 1, exportedAt: iso(app.clock.now()),
      account: { displayName: u.displayName, createdAt: u.createdAt, prefs: u.prefs },
      characters: db.all('SELECT * FROM characters WHERE owner_id = ? ORDER BY created_at LIMIT 200', u.id).map((c) => charOut(c, undefined, app.worldLoc)),
      journals: db.all("SELECT game_id, kind, text, updated_at FROM journals WHERE user_id = ? AND kind IN ('me','gm') ORDER BY updated_at DESC LIMIT 200", u.id).map((j) => ({ game: gameRef(j.game_id), kind: j.kind, text: j.text, updatedAt: iso(j.updated_at) })),
      posts: db.all('SELECT game_id, text, act, at FROM board_posts WHERE user_id = ? ORDER BY at DESC LIMIT 500', u.id).map((p) => ({ game: gameRef(p.game_id), text: p.text, at: iso(p.at) })),
      safetyNotes: db.all('SELECT game_id, text, at FROM safety_notes WHERE user_id = ? ORDER BY at DESC LIMIT 200', u.id).map((n) => ({ game: gameRef(n.game_id), text: n.text, at: iso(n.at) })),
      homebrew: db.all('SELECT * FROM homebrew WHERE owner_id = ? ORDER BY created_at LIMIT 500', u.id).map((h) => ({ id: h.id, kind: h.kind, name: h.name, region: h.region, ...parseJson(h.data, {}), createdAt: iso(h.created_at) })),
    };
  });

  // The removal both routes share. Returns counts for the response.
  function wipeOwned(userId, { keepAccepted }) {
    const chars = db.all('SELECT id FROM characters WHERE owner_id = ?', userId);
    for (const c of chars) {
      db.run("UPDATE game_members SET character_id = NULL, save_mode = 'new', save_pending = 0, ready = 0 WHERE character_id = ?", c.id);
      db.run('DELETE FROM table_tokens WHERE character_id = ?', c.id);
      db.run('DELETE FROM characters WHERE id = ?', c.id);
    }
    const hb = db.run(`DELETE FROM homebrew WHERE owner_id = ? ${keepAccepted ? "AND id NOT IN (SELECT homebrew_id FROM submissions WHERE status = 'accepted')" : ''}`, userId);
    const jr = db.run("DELETE FROM journals WHERE user_id = ? AND kind IN ('me','gm')", userId);
    db.run('DELETE FROM table_layouts WHERE user_id = ?', userId); // their own panel arrangements at every table
    return { characters: chars.length, homebrew: Number(hb.changes), journals: Number(jr.changes) };
  }

  r.post('/api/account/clear-data', { auth: 'user', schema: confirmed }, (ctx) => db.tx(() => {
    mustConfirm(ctx);
    app.rateLimit(ctx, `acct-clear:${ctx.user.id}`, 5, 60 * 60 * 1000);
    const live = inSession(ctx.user.id);
    if (live) throw E.conflict(`Your character is in a running session at "${live.name}". Clear your data after the session.`, 'locked_in_session');
    return { ok: true, removed: wipeOwned(ctx.user.id, { keepAccepted: true }) };
  }));

  // Everything that goes when an account goes. Used by the person deleting their own account and, at a normal start, for pretend
  // accounts left by an older version (server/purge.js). The caller holds the transaction.
  function eraseAccount(u, { quiet = false } = {}) {
    const id = u.id; const now = app.clock.now();
    // Games this account runs: a table nobody else sits at is removed; a table with players is closed and made private, and they are told.
    for (const g of db.all('SELECT * FROM games WHERE gm_id = ?', id)) {
      const others = db.all("SELECT user_id FROM game_members WHERE game_id = ? AND user_id != ? AND role IN ('player','spectator')", g.id, id);
      if (!others.length) { db.run('DELETE FROM games WHERE id = ?', g.id); continue; }
      db.run("UPDATE games SET open = 0, vis = 'private', session = 'off' WHERE id = ?", g.id);
      for (const o of others) notify(app, o.user_id, 'game', `The GM of "${g.name}" deleted their account. The table is closed.`, { gameId: g.id, ref: { type: 'game', id: g.id } });
    }
    // Seats at other tables.
    for (const m of db.all("SELECT * FROM game_members WHERE user_id = ? AND role != 'gm'", id)) {
      const gm = db.get('SELECT * FROM games WHERE id = ?', m.game_id);
      if (app.onMemberLeft && gm) app.onMemberLeft(gm, u, m);
    }
    db.run("DELETE FROM game_members WHERE user_id = ? AND role != 'gm'", id);
    wipeOwned(id, { keepAccepted: false });
    // Accepted community entries stay, with no owner.
    db.run("UPDATE homebrew SET owner_id = '' WHERE owner_id = ?", id);
    // Records of what the account said at tables: the words stay for the people who played, the identity goes.
    db.run("UPDATE chat_messages SET from_id = NULL, from_name = 'Deleted user' WHERE from_id = ? AND kind != 'whisper'", id);
    db.run("DELETE FROM chat_messages WHERE kind IN ('whisper','ping') AND (from_id = ? OR to_id = ?)", id, id);
    db.run('UPDATE table_tokens SET owner_id = NULL WHERE owner_id = ?', id);
    for (const t of ['board_posts', 'poll_votes', 'event_rsvps', 'safety_signals', 'safety_notes', 'lfg', 'notifications', 'sessions', 'identities', 'spectate_requests', 'compendium_used']) db.run(`DELETE FROM ${t} WHERE user_id = ?`, id);
    db.run('DELETE FROM friends WHERE user_id = ? OR friend_id = ?', id, id);
    db.run('DELETE FROM friend_requests WHERE from_id = ? OR to_id = ?', id, id);
    db.run('DELETE FROM invitations WHERE from_id = ? OR to_id = ?', id, id);
    db.run('DELETE FROM blocks WHERE blocker_id = ? OR blocked_id = ?', id, id);
    db.run("UPDATE tickets SET user_id = NULL, by_name = 'Deleted user' WHERE user_id = ?", id);
    db.run("UPDATE reports SET by_id = NULL, by_name = 'Deleted user' WHERE by_id = ?", id);
    if (!u.staff) db.run('DELETE FROM assets WHERE owner_id = ?', id);
    if (u.staff && !quiet) audit(app, u, 'Deleted an account', u.displayName);
    db.run("UPDATE users SET deleted_at = ?, display_name = 'Deleted user', name_key = ?, email = NULL, staff_level = NULL, staff_since = NULL, restricted = 0, trusted_gm = 0, prefs = '{}', onboarding = '{}' WHERE id = ?", now, `deleted:${id}`, id);
    db.run('DELETE FROM credentials WHERE user_id = ?', id); db.run('DELETE FROM recovery_codes WHERE user_id = ?', id); db.run('DELETE FROM reset_codes WHERE user_id = ?', id);
  }
  app.eraseAccount = eraseAccount;

  r.del('/api/account', { auth: 'user', schema: confirmed }, (ctx) => db.tx(() => {
    mustConfirm(ctx);
    app.rateLimit(ctx, `acct-delete:${ctx.user.id}`, 3, 60 * 60 * 1000, { force: true });
    const u = ctx.user; const id = u.id;
    if (u.staff === 'admin' && db.get("SELECT COUNT(*) AS n FROM users WHERE staff_level = 'admin' AND deleted_at IS NULL AND test_ws IS NULL").n <= 1) throw E.conflict('You are the last admin. Add another admin first.', 'last_admin');
    const live = inSession(id);
    if (live) throw E.conflict(`Your character is in a running session at "${live.name}". Delete your account after the session.`, 'locked_in_session');

    eraseAccount(u);
    ctx.res.setHeader('Set-Cookie', clearCookie());
    return { ok: true };
  }));
  void jstr;
}
