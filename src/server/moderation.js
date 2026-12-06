// moderation.js (v0.4.0): the pieces of moderation several routes share.
// Restrictions (timed or until lifted, always with a reason), warnings, the account's moderation record, the watchlist,
// the word filter for public text and the spam guard. Routes stay thin and call these.
import { ApiError } from './lib/http.js';
import { newId, parseJson, jstr } from './lib/util.js';
import { notify, audit } from './common.js';

const DAY = 86400000;
export const ROLE_NAMES = { admin: 'Admin', editor: 'Web Page Editor', moderator: 'Moderator' };

// ---------------------------------------------------------------- small site_kv helpers
const kvGet = (app, k, def) => { const r = app.db.get('SELECT value FROM site_kv WHERE key = ?', k); return r ? parseJson(r.value, def) : def; };
const kvSet = (app, k, val) => app.db.run('INSERT INTO site_kv (key, value, version, updated_at) VALUES (?,?,1,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, version = site_kv.version + 1, updated_at = excluded.updated_at', k, jstr(val), app.clock.now());
export { kvGet, kvSet };

// ---------------------------------------------------------------- the moderation record
export function logAction(app, { userId = null, reportN = null, kind, text = '', by = null }) {
  app.db.run('INSERT INTO mod_actions (id, user_id, report_n, kind, text, by_id, by_name, at) VALUES (?,?,?,?,?,?,?,?)', newId('mod'), userId, reportN, kind, String(text).slice(0, 1000), by ? by.id : null, by ? by.displayName : 'System', app.clock.now());
}

/** Everyone who moderates (Admins and Moderators) gets a staff notice. */
export function notifyModerators(app, text, href = '#/staff/reports') {
  for (const u of app.db.all("SELECT id FROM users WHERE staff_level IS NOT NULL AND COALESCE(staff_role, staff_level) IN ('admin','moderator') AND deleted_at IS NULL AND test_ws IS NULL")) notify(app, u.id, 'staff', text, { href, ref: { type: 'staff', id: 'moderation' } });
}

// ---------------------------------------------------------------- restrictions
export const untilText = (until) => (until ? `until ${new Date(until).toISOString().slice(0, 10)}` : 'until lifted');

/** days: a whole number of days, or null for "until lifted". reason is required. */
export function restrictUser(app, staff, target, { days = null, reason, reportN = null }) {
  if (target.staff_level) throw new ApiError(403, 'forbidden', 'Staff accounts cannot be restricted.');
  const now = app.clock.now(); const until = days ? now + days * DAY : null;
  app.db.run('UPDATE users SET restricted = 1, restricted_until = ?, restricted_reason = ?, restricted_by = ?, restricted_at = ? WHERE id = ?', until, reason, staff.id, now, target.id);
  logAction(app, { userId: target.id, reportN, kind: 'restrict', text: `Restricted from public games ${untilText(until)}. Reason: ${reason}`, by: staff });
  notify(app, target.id, 'staff', `Your account is restricted from public games ${untilText(until)}. Your tables now show to your friends only. You can appeal from your account page.`, { href: '#/account', ref: { type: 'account', id: target.id } });
  audit(app, staff, 'Restricted an account', `${target.display_name}, ${days ? days + ' days' : 'until lifted'}: ${reason}`);
  return until;
}

export function liftRestriction(app, staff, target, why = 'Lifted by staff') {
  app.db.run('UPDATE users SET restricted = 0, restricted_until = NULL WHERE id = ?', target.id);
  logAction(app, { userId: target.id, kind: 'lift', text: why, by: staff });
  notify(app, target.id, 'staff', 'The restriction on your account was lifted.', { href: '#/account', ref: { type: 'account', id: target.id } });
  if (staff) audit(app, staff, 'Lifted a restriction', target.display_name);
  watch(app, target.id, 'Restriction ended', 30, null);
}

/** Timed restrictions end on their own. Runs at most once a minute, from the request path. */
export function sweepRestrictions(app) {
  const now = app.clock.now();
  if (app._lastSweep && now - app._lastSweep < 60000 && now >= app._lastSweep) return;
  app._lastSweep = now;
  const due = app.db.all('SELECT id, display_name FROM users WHERE restricted = 1 AND restricted_until IS NOT NULL AND restricted_until <= ?', now);
  for (const u of due) app.db.tx(() => liftRestriction(app, null, u, 'The timed restriction ended.'));
}

// ---------------------------------------------------------------- warnings
export function warnUser(app, staff, target, text, { template = '', reportN = null } = {}) {
  logAction(app, { userId: target.id, reportN, kind: 'warning', text: template ? `${template}: ${text}` : text, by: staff });
  notify(app, target.id, 'staff', `A message from LyrianVTT staff: ${text}`, { href: '#/account', ref: { type: 'warning', id: target.id } });
  audit(app, staff, 'Sent a warning', `${target.display_name}${template ? ` (${template})` : ''}`);
}
export const WARN_TEMPLATES = {
  'Respect at the table': 'A report says your messages at the table were hostile toward other players. Please keep table chat respectful. Further reports can lead to a restriction from public games.',
  'Spam or advertising': 'Please do not post the same message again and again. Repeated posts are removed and can lead to a restriction from public games.',
  'Unsuitable images': 'An image you shared breaks the content rules and has been removed. Please only share images suitable for every player.',
  "Leaving with other players' items": 'A report says you left a table taking shared loot. Please settle trades before you leave a table.',
};

// ---------------------------------------------------------------- watchlist
export function watch(app, userId, why, days, by) {
  const until = app.clock.now() + days * DAY;
  app.db.run('INSERT INTO mod_watch (user_id, why, until, by_id, at) VALUES (?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET why = excluded.why, until = MAX(mod_watch.until, excluded.until)', userId, why, until, by ? by.id : null, app.clock.now());
}
export const watchThreshold = (app) => kvGet(app, 'watch_threshold', 3);
/** Called when a report names an account: watch it once it passes the threshold, and tell staff when a watched account is reported. */
export function onReportAbout(app, targetId, reportN) {
  if (!targetId) return;
  const now = app.clock.now();
  const w = app.db.get('SELECT * FROM mod_watch WHERE user_id = ? AND until > ?', targetId, now);
  const name = (app.db.get('SELECT display_name FROM users WHERE id = ?', targetId) || {}).display_name || 'an account';
  if (w) notifyModerators(app, `New report R-${reportN} about ${name}, who is on the watchlist.`, '#/staff/reports');
  const n = app.db.get('SELECT COUNT(*) AS n FROM reports WHERE target_id = ? AND at >= ?', targetId, now - 30 * DAY).n;
  if (!w && n >= watchThreshold(app)) watch(app, targetId, `${n} reports in 30 days`, 30, null);
}

// ---------------------------------------------------------------- word filter (public text only, never private chat)
export const FILTER_ACTS = ['hold', 'hide', 'flag'];
export const filterTerms = (app) => kvGet(app, 'mod_terms', [{ t: 'free gold', act: 'hold' }, { t: 'discord.gg/', act: 'flag' }]);
/** The strongest action any listed term asks for: hide > hold > flag. */
export function checkText(app, text) {
  const low = String(text || '').toLowerCase(); if (!low) return { act: null, terms: [] };
  const hits = filterTerms(app).filter((x) => x.t && low.includes(String(x.t).toLowerCase()));
  if (!hits.length) return { act: null, terms: [] };
  const act = hits.some((h) => h.act === 'hide') ? 'hide' : hits.some((h) => h.act === 'hold') ? 'hold' : 'flag';
  const counts = kvGet(app, 'mod_term_hits', {}); for (const h of hits) counts[h.t] = (counts[h.t] || 0) + 1; kvSet(app, 'mod_term_hits', counts);
  return { act, terms: hits.map((h) => h.t) };
}
/**
 * Runs the filter on public text. "hide" refuses it; "hold" and "flag" record it for staff.
 * Returns 'hold' when the caller should keep the text out of public view until staff allow it.
 */
export function screenPublicText(app, user, kind, refId, text) {
  const r = checkText(app, text);
  if (!r.act) return null;
  if (r.act === 'hide') throw new ApiError(400, 'filtered', 'That text uses a word or phrase that is not allowed on LyrianVTT. Please change it.');
  app.db.run('INSERT INTO mod_held (id, kind, ref_id, user_id, text, terms, status, at) VALUES (?,?,?,?,?,?,?,?)', newId('held'), kind, refId, user ? user.id : null, String(text).slice(0, 500), r.terms.join(', '), r.act === 'hold' ? 'waiting' : 'flagged', app.clock.now());
  return r.act;
}

// ---------------------------------------------------------------- spam guard
export const SPAM_KINDS = {
  lfg: { name: 'LFG posts', unit: 'posts per hour', window: 3600000, def: 6, help: 'Extra posts wait until the hour is up.' },
  invite: { name: 'Table invites', unit: 'invites per day', window: DAY, def: 20, help: 'Stops invite floods to strangers.' },
  friend: { name: 'Friend requests', unit: 'requests per day', window: DAY, def: 30, help: 'Requests past the limit are refused.' },
  whisper: { name: 'Whispers', unit: 'whispers per hour', window: 3600000, def: 40, help: 'Whispers at the table, counted per sender.' },
  report: { name: 'Reports sent', unit: 'reports per day', window: DAY, def: 10, help: 'Stops one person flooding the report queue.' },
};
const COUNTERS = {
  lfg: (db, id, since) => db.get('SELECT COUNT(*) AS n FROM lfg WHERE user_id = ? AND at >= ?', id, since).n,
  invite: (db, id, since) => db.get('SELECT COUNT(*) AS n FROM invitations WHERE from_id = ? AND at >= ?', id, since).n,
  friend: (db, id, since) => db.get('SELECT COUNT(*) AS n FROM friend_requests WHERE from_id = ? AND at >= ?', id, since).n,
  whisper: (db, id, since) => db.get("SELECT COUNT(*) AS n FROM chat_messages WHERE from_id = ? AND kind = 'whisper' AND at >= ?", id, since).n,
  report: (db, id, since) => db.get('SELECT COUNT(*) AS n FROM reports WHERE by_id = ? AND at >= ?', id, since).n,
};
export function spamSettings(app) {
  const s = kvGet(app, 'spam_limits', {});
  return { newHalf: s.newHalf !== false, limits: Object.fromEntries(Object.entries(SPAM_KINDS).map(([k, d]) => [k, { on: s[k] ? s[k].on !== false : true, n: s[k] && s[k].n ? s[k].n : d.def }])) };
}
const today = (app) => new Date(app.clock.now()).toISOString().slice(0, 10);
export function spamHits(app) { const h = kvGet(app, 'spam_hits', {}); return h.day === today(app) ? h : { day: today(app) }; }
/** Throws a friendly 429 when the user is over the limit for this kind. Staff are never limited. */
export function spamGuard(app, user, kind) {
  // Off with the general rate limiter (load and QA runs); staff are never limited.
  if (!user || user.staff || !app.config.rateLimit) return;
  const cfg = spamSettings(app); const lim = cfg.limits[kind]; if (!lim || !lim.on) return;
  const d = SPAM_KINDS[kind]; const now = app.clock.now();
  const row = app.db.get('SELECT created_at FROM users WHERE id = ?', user.id);
  const max = cfg.newHalf && row && now - row.created_at < DAY ? Math.max(1, Math.floor(lim.n / 2)) : lim.n;
  if (COUNTERS[kind](app.db, user.id, now - d.window) < max) return;
  const h = spamHits(app); h[kind] = h[kind] || {}; h[kind][user.id] = 1; kvSet(app, 'spam_hits', h);
  throw new ApiError(429, 'rate_limited', `That is the most ${d.name.toLowerCase()} allowed right now (${max} ${d.unit}). Please try again later.`).withHeaders({ 'Retry-After': String(Math.ceil(d.window / 1000)) });
}

// ---------------------------------------------------------------- the chat a reporter attaches
/**
 * A frozen copy of the last 25 table messages the reporter could see when they reported, with the lines they picked marked.
 * Staff never open the table's chat itself: only this copy, made from what the reporter was already shown.
 * Whispers between other people, hidden GM rolls and the other half of a split party are never included.
 */
export function snapshotChat(app, gameId, reporter, flagIds = []) {
  if (!gameId || !reporter) return [];
  const m = app.db.get('SELECT role FROM game_members WHERE game_id = ? AND user_id = ?', gameId, reporter.id);
  if (!m) return [];
  const gm = m.role === 'gm'; const flag = new Set(flagIds);
  const rows = app.db.all('SELECT id, kind, from_id, from_name, to_id, hidden, scene_id, text, at FROM chat_messages WHERE game_id = ? ORDER BY seq DESC LIMIT 200', gameId)
    .filter((x) => (x.kind === 'whisper' || x.kind === 'ping' ? x.from_id === reporter.id || x.to_id === reporter.id : true) && (!x.hidden || gm) && (gm || !x.scene_id))
    .slice(0, 25).reverse();
  return rows.map((x) => ({ id: x.id, at: x.at, who: x.from_name, kind: x.kind, text: String(x.text).slice(0, 500), flag: flag.has(x.id) }));
}

// ---------------------------------------------------------------- picture check
export const pictureSettings = (app) => ({ on: true, days: 7, ...kvGet(app, 'pic_hold', {}) });
/** True when this upload must wait for staff: the account is younger than the setting. Records it for the Picture check. */
export function pictureHold(app, user, kind, refId, label) {
  const cfg = pictureSettings(app); if (!cfg.on || !user || user.staff) return false;
  const row = app.db.get('SELECT created_at FROM users WHERE id = ?', user.id);
  if (!row || app.clock.now() - row.created_at >= cfg.days * DAY) return false;
  app.db.run("DELETE FROM mod_held WHERE kind = ? AND ref_id = ? AND status = 'waiting'", kind, refId);
  app.db.run("INSERT INTO mod_held (id, kind, ref_id, user_id, text, status, at) VALUES (?,?,?,?,?,'waiting',?)", newId('held'), kind, refId, user.id, String(label || '').slice(0, 200), app.clock.now());
  return true;
}
