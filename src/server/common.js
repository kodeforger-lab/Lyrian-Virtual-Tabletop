// Helpers shared by route modules: audit, notifications, user/friend/block lookups, game access checks.
import { newId, iso, parseJson } from './lib/util.js';
import { E } from './lib/http.js';

export const userPub = (r) => (r ? { id: r.id, displayName: r.display_name } : null);
export const getUserPub = (db, id) => userPub(db.get('SELECT id, display_name FROM users WHERE id = ?', id));

export function audit(app, user, action, detail = '') {
  const level = user ? ({ admin: 'Admin', editor: 'Web Page Editor', moderator: 'Moderator' }[user.staff] || 'Moderator') : 'System';
  app.db.run('INSERT INTO audit (at, who_id, who_name, level, action, detail) VALUES (?,?,?,?,?,?)', app.clock.now(), user ? user.id : null, user ? user.displayName : 'System', level, action, String(detail).slice(0, 200));
}

// pref: which notification preference gates this message (invites, awards, sessions, mentions, patreon, site) or null = always.
// ref: {type,id} names what the row is about; href is a hash route the client can link to (defaults to the game room when gameId is set).
export function notify(app, userId, kind, text, { gameId = null, pref = null, ref = null, href = null } = {}) {
  const u = app.db.get('SELECT prefs FROM users WHERE id = ? AND deleted_at IS NULL', userId);
  if (!u) return;
  if (pref) { const p = parseJson(u.prefs, {}); if (p.notify && p.notify[pref] === false) return; if (pref === 'site' && !(p.notify && p.notify.site)) return; }
  const to = href || (gameId ? `#/room/${gameId}` : null);
  app.db.run('INSERT INTO notifications (id, user_id, kind, text, game_id, ref_type, ref_id, href, read, at) VALUES (?,?,?,?,?,?,?,?,0,?)', newId('ntf'), userId, kind, String(text).slice(0, 300), gameId, ref ? ref.type : (gameId ? 'game' : null), ref ? String(ref.id) : gameId, to, app.clock.now());
}

export const isFriend = (db, a, b) => !!db.get('SELECT 1 AS x FROM friends WHERE user_id = ? AND friend_id = ?', a, b);
export const isBlocked = (db, a, b) => !!db.get('SELECT 1 AS x FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)', a, b, b, a);

export const member = (db, gameId, userId) => (userId ? db.get('SELECT * FROM game_members WHERE game_id = ? AND user_id = ?', gameId, userId) : null);
export const seatsUsed = (db, gameId) => db.get("SELECT COUNT(*) AS n FROM game_members WHERE game_id = ? AND role IN ('gm','player')", gameId).n;

// Load a game the caller may see at all. Private games the caller is not in answer 404 (not 403) so their existence is not leaked.
export function loadGameVisible(db, gameId, user) {
  const g = db.get('SELECT * FROM games WHERE id = ?', gameId);
  if (!g) throw E.notFound('That game does not exist.');
  if (g.vis === 'private') {
    const m = user ? member(db, gameId, user.id) : null;
    if (!m) throw E.notFound('That game does not exist.');
  }
  return g;
}
export function requireMember(db, gameId, user, { allowSpectator = true } = {}) {
  const g = db.get('SELECT * FROM games WHERE id = ?', gameId);
  if (!g) throw E.notFound('That game does not exist.');
  const m = member(db, gameId, user.id);
  // A private game the caller is not part of looks nonexistent (404), exactly like a game id that was never created.
  if (!m && g.vis === 'private') throw E.notFound('That game does not exist.');
  if (!m || (!allowSpectator && m.role === 'spectator')) throw E.forbidden('You are not at this table.', 'not_member');
  return { g, m };
}
export function requireGm(db, gameId, user) {
  const g = db.get('SELECT * FROM games WHERE id = ?', gameId);
  if (!g) throw E.notFound('That game does not exist.');
  if (g.gm_id !== user.id) {
    // Do not reveal private games to non-members.
    if (g.vis === 'private' && !member(db, gameId, user.id)) throw E.notFound('That game does not exist.');
    throw E.forbidden('Only the GM can do that.', 'not_gm');
  }
  return g;
}
export const listLimit = (q, def = 100, max = 200) => {
  const limit = Math.min(max, Math.max(1, parseInt(q.limit, 10) || def));
  const offset = Math.min(1e9, Math.max(0, parseInt(q.offset, 10) || 0));   // an absurd offset is an empty page, not a database error
  return { limit, offset };
};
export const likeEscape = (s) => String(s).replace(/[\\%_]/g, (c) => '\\' + c);
export { iso };
