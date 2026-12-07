// Sessions and user shaping. Cookie holds a random token; the DB stores only its sha256.
import { token, sha256, newId, iso, parseJson, jstr, nameKey } from './lib/util.js';

export const COOKIE = 'lvtt_sid';
const SESSION_MS = 30 * 24 * 3600 * 1000;
export const SESSION_MAX_AGE_MS = 90 * 24 * 3600 * 1000;   // however often it is used, a sign-in ends after 90 days
export const SESSIONS_PER_USER = 20;                 // the newest 20 stay; signing in on a 21st device ends the oldest

export const DEFAULT_PREFS = { notify: { invites: true, awards: true, sessions: true, mentions: true, patreon: true, site: false }, theme: 'dark', textSize: 'normal', flow: 'hearth', tableLayout: 'classic', motion: 'auto', railLabels: true, shortcuts: true, popout: { sheet: false, gm: false, chat: false, order: false },
  // Game table look and accessibility (0.4.0): follow the account to every table.
  table: { frame: 'A', panel: '#0d0f1a', trim: '#dfb858', alpha: 92, cb: 'off', shapes: false, stillBg: false } };

export function userFromRow(r) {
  if (!r) return null;
  const prefs = parseJson(r.prefs, {});
  return {
    id: r.id, displayName: r.display_name, email: r.email || null, staff: r.staff_level ? (r.staff_role || r.staff_level) : null,
    restricted: !!r.restricted, trustedGm: !!r.trusted_gm,
    prefs: { ...DEFAULT_PREFS, ...prefs, notify: { ...DEFAULT_PREFS.notify, ...(prefs.notify || {}) }, popout: { ...DEFAULT_PREFS.popout, ...(prefs.popout || {}) }, table: { ...DEFAULT_PREFS.table, ...(prefs.table || {}) } },
    onboarding: (() => { const o = parseJson(r.onboarding, {}); return { disp: !!o.disp, safe: !!o.safe }; })(),
    createdAt: iso(r.created_at), deleted: !!r.deleted_at,
  };
}

export function createSession(app, userId) {
  const raw = token(32);
  const csrf = token(16);
  const now = app.clock.now();
  app.db.run('INSERT INTO sessions (id_hash, user_id, csrf, created_at, last_seen, expires_at) VALUES (?,?,?,?,?,?)', sha256(raw), userId, csrf, now, now, now + SESSION_MS);
  app.db.run('DELETE FROM sessions WHERE user_id = ? AND id_hash NOT IN (SELECT id_hash FROM sessions WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?)', userId, userId, SESSIONS_PER_USER);
  return { raw, csrf };
}

export function loadSession(app, raw) {
  if (typeof raw !== 'string' || raw.length < 20 || raw.length > 100) return null;
  const now = app.clock.now();
  const row = app.db.get('SELECT s.id_hash, s.csrf, s.user_id, s.last_seen, s.expires_at, s.created_at FROM sessions s WHERE s.id_hash = ?', sha256(raw));
  if (!row) return null;
  if (row.expires_at < now || now - row.created_at > SESSION_MAX_AGE_MS) { app.db.run('DELETE FROM sessions WHERE id_hash = ?', row.id_hash); return null; }
  const u = userFromRow(app.db.get('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', row.user_id));
  if (!u) return null;
  // Sliding 30-day expiry; write at most hourly to keep reads cheap.
  if (now - row.last_seen > 3600 * 1000) app.db.run('UPDATE sessions SET last_seen = ?, expires_at = ? WHERE id_hash = ?', now, now + SESSION_MS, row.id_hash);
  return { user: u, csrf: row.csrf, session: { idHash: row.id_hash } };
}

export function sessionCookie(app, raw) {
  return `${COOKIE}=${raw}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}${app.config.secure ? '; Secure' : ''}`;
}
export const clearCookie = () => `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;

export function caps(app, user) {
  const c = [];
  if (user.staff) c.push('staff');
  if (user.staff === 'admin' || user.staff === 'moderator') c.push('staff.mod');
  if (user.staff === 'admin' || user.staff === 'editor') c.push('staff.editor');
  if (user.staff === 'admin') c.push('staff.admin');
  if (app.db.get('SELECT 1 AS x FROM games WHERE gm_id = ? LIMIT 1', user.id)) c.push('gm');
  return c;
}

export function meOut(app, user, csrf) {
  const providers = app.db.all('SELECT provider, simulated FROM identities WHERE user_id = ?', user.id).map((p) => ({ provider: p.provider, simulated: !!p.simulated }));
  // Called nameSignIn, not by the word for the secret: nothing about the secret itself is ever sent.
  const nameSignIn = !!app.db.get('SELECT 1 AS x FROM credentials WHERE user_id = ?', user.id);
  if (nameSignIn) providers.unshift({ provider: 'name', simulated: false });
  // Dev Tools shows only for the configured test operator identity, and only when the server has test mode on.
  const op = app.config.testMode && app.config.devAuth ? app.config.testOperator : null;
  const devTools = !!(op && app.db.get('SELECT 1 AS x FROM identities WHERE user_id = ? AND provider = ? AND subject = ?', user.id, op.provider, op.subject));
  return {
    devTools, nameSignIn, recoveryCode: !!app.db.get('SELECT 1 AS x FROM recovery_codes WHERE user_id = ?', user.id), adminSetup: !!(app.refreshAdminSetup && app.refreshAdminSetup()),
    id: user.id, displayName: user.displayName, email: user.email, staff: user.staff, caps: caps(app, user), csrf,
    restricted: user.restricted, trustedGm: user.trustedGm, providers, createdAt: user.createdAt, prefs: user.prefs, onboarding: user.onboarding,
  };
}

// Find or create an account by display name (dev sign-in) or by provider subject (simulated SSO).
export function findOrCreateUser(app, { displayName, provider, subject, email, simulated = true }) {
  const db = app.db;
  const now = app.clock.now();
  return db.tx(() => {
    let id = null;
    const ident = db.get('SELECT user_id FROM identities WHERE provider = ? AND subject = ?', provider, subject);
    if (ident) id = ident.user_id;
    if (!id && provider === 'dev') {
      const u = db.get('SELECT id FROM users WHERE name_key = ? AND deleted_at IS NULL', nameKey(displayName));
      if (u) id = u.id;
    }
    if (!id) {
      id = newId('usr');
      let name = displayName;
      // Different provider, same display name: make the new account's name unique instead of merging accounts.
      let n = 2;
      while (db.get('SELECT 1 AS x FROM users WHERE name_key = ?', nameKey(name))) name = `${displayName.slice(0, 34)} ${n++}`;
      db.run('INSERT INTO users (id, display_name, name_key, email, created_at) VALUES (?,?,?,?,?)', id, name, nameKey(name), email || null, now);
    }
    if (!ident) db.run('INSERT OR IGNORE INTO identities (id, user_id, provider, subject, simulated, created_at) VALUES (?,?,?,?,?,?)', newId('idn'), id, provider, subject, simulated ? 1 : 0, now);
    return userFromRow(db.get('SELECT * FROM users WHERE id = ?', id));
  });
}

export const savePrefs = (db, userId, prefs) => db.run('UPDATE users SET prefs = ? WHERE id = ?', jstr(prefs), userId);
