// Presence (v0.3.4): who is active right now. Kept in memory only, never stored: a restart forgets it and everyone reads as offline
// until their browser checks in again. Nobody's presence is given out without passing resolvePresence, which applies blocks, the
// person's own "let friends see when I am active" setting, and whether the viewer has any business knowing (a friend or a table-mate).
import { isBlocked, isFriend } from './common.js';

export const ONLINE_MS = 2 * 60 * 1000;    // heard from within two minutes, with the tab in front
export const AWAY_MS = 10 * 60 * 1000;     // heard from within ten minutes, or connected but not looking

const SWEEP_MS = 10 * 60 * 1000;
export class Presence {
  // Presence lives only in this process's memory: nothing here is written to the database, and a restart starts everyone offline.
  constructor(clock) { this.clock = clock; this.users = new Map(); this.sweptAt = 0; }
  rec(id) { let r = this.users.get(id); if (!r) { r = { lastSeenAt: 0, lastActiveAt: 0, streams: 0, gameId: null }; this.users.set(id, r); } return r; }
  /** A browser tab checking in. active: the tab is visible and in front. */
  beat(userId, { active = true, gameId = null } = {}) {
    const r = this.rec(userId), now = this.clock.now();
    r.lastSeenAt = now; if (active) r.lastActiveAt = now;
    if (now - this.sweptAt > SWEEP_MS) { this.sweptAt = now; this.sweep(); }   // v0.5.6: people long gone are forgotten, so the map cannot grow for ever
    if (gameId !== undefined) r.gameId = gameId || (r.streams ? r.gameId : null);
    return r;
  }
  /** A live table or game-room stream opened; returns the function to call when it closes. */
  streamOpened(userId, gameId) {
    const r = this.rec(userId), now = this.clock.now();
    r.streams += 1; r.lastSeenAt = now; r.lastActiveAt = now; r.gameId = gameId;
    let closed = false;
    return () => { if (closed) return; closed = true; r.streams = Math.max(0, r.streams - 1); r.lastSeenAt = this.clock.now(); if (!r.streams) r.gameId = null; };
  }
  forget(userId) { this.users.delete(userId); }
  /** 'online' | 'away' | 'offline', with no privacy applied. Only resolvePresence may hand this to anyone else. */
  raw(userId) {
    const r = this.users.get(userId); if (!r) return { status: 'offline', gameId: null };
    const now = this.clock.now(), seen = now - r.lastSeenAt, active = now - r.lastActiveAt;
    if (active <= ONLINE_MS && (r.streams > 0 || seen <= ONLINE_MS)) return { status: 'online', gameId: r.gameId };
    if (r.streams > 0 || seen <= AWAY_MS) return { status: 'away', gameId: r.gameId };
    return { status: 'offline', gameId: null };
  }
  sweep() { const now = this.clock.now(); for (const [id, r] of this.users) if (!r.streams && now - r.lastSeenAt > AWAY_MS * 2) this.users.delete(id); }
}

/** What viewerId may know about targetId's presence: { status, activity } or null when it must not be shown at all. */
export function resolvePresence(app, viewerId, targetId) {
  const db = app.db;
  if (!viewerId || !targetId) return null;
  const raw = app.presence.raw(targetId);
  if (viewerId === targetId) return { status: raw.status, activity: raw.gameId ? 'At a table' : '' };
  if (isBlocked(db, viewerId, targetId)) return null;
  const u = db.get('SELECT show_online_status FROM users WHERE id = ? AND deleted_at IS NULL', targetId);
  if (!u || u.show_online_status === 0) return null;
  // Only a friend or someone at one of the same tables is shown presence. A stranger who merely finds a name in search is not.
  const shared = db.all('SELECT a.game_id FROM game_members a JOIN game_members b ON b.game_id = a.game_id AND b.user_id = ? WHERE a.user_id = ?', viewerId, targetId).map((x) => x.game_id);
  if (!isFriend(db, viewerId, targetId) && !shared.length) return null;
  // Which table someone is at is said only to a person at that same table; everyone else allowed just sees the status.
  return { status: raw.status, activity: raw.gameId && shared.includes(raw.gameId) ? 'At this table' : '' };
}
