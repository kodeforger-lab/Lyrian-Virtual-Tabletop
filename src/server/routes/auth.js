// Health, session, sign-in (dev + simulated SSO), account, notifications, Patreon stub, dev clock.
import { v } from '../lib/validate.js';
import { E, ApiError } from '../lib/http.js';
import { iso, jstr, nameKey, nameProblem, sha256 } from '../lib/util.js';
import { API_VERSION, APP_VERSION, BUILD_AT } from '../app.js';
import { createSession, sessionCookie, clearCookie, meOut, findOrCreateUser, userFromRow, savePrefs, DEFAULT_PREFS, SESSION_MAX_AGE_MS } from '../auth.js';
import { listLimit } from '../common.js';

const NAME_RX = /^[\p{L}\p{N} _.'\-]+$/u;
const displayName = () => v.str({ min: 2, max: 40, pattern: NAME_RX, patternMessage: 'may use letters, numbers, spaces and . _ \' -', check: nameProblem });
const EMAIL_RX = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

export function register(app) {
  const r = app.router;
  const db = app.db;

  r.get('/api/health', { auth: 'guest' }, () => {
    db.get('SELECT 1 AS ok');
    return { ok: true, apiVersion: API_VERSION, appVersion: APP_VERSION, build: BUILD_AT, time: iso(app.clock.now()), db: 'ok', devAuth: app.config.devAuth, simulation: true };
  });

  r.get('/api/me', { auth: 'guest' }, (ctx) => (ctx.user ? { authenticated: true, user: meOut(app, ctx.user, ctx.sess.csrf) } : { authenticated: false, user: null }));

  r.get('/api/auth/providers', { auth: 'guest' }, () => ({
    providers: [
      { id: 'dev', available: app.config.devAuth, simulated: true },
      { id: 'google', available: true, simulated: true },
      { id: 'discord', available: true, simulated: true },
      { id: 'patreon', available: false, reason: 'Patreon linking is not available yet.' },
    ],
  }));

  // Sign-ins are limited per address so nobody can flood the database with accounts and sessions (the general limiter switch applies).
  const signinLimit = (ctx) => app.rateLimit(ctx, 'signin', 40, 10 * 60 * 1000);
  // Expired sign-ins are removed in the background, not only when someone presents one.
  (app.tickHandlers = app.tickHandlers || []).push(() => { const now = app.clock.now(); db.run('DELETE FROM sessions WHERE expires_at < ? OR created_at < ?', now, now - SESSION_MAX_AGE_MS); });

  const signin = (ctx, user) => {
    const s = createSession(app, user.id);
    ctx.res.setHeader('Set-Cookie', sessionCookie(app, s.raw));
    return { user: meOut(app, user, s.csrf) };
  };

  r.post('/api/auth/dev-signin', { auth: 'guest', schema: v.obj({ displayName: displayName() }) }, (ctx) => {
    if (!app.config.devAuth) throw E.notFound('No such endpoint.');
    signinLimit(ctx);
    // A disposable test seat is reached only through Dev Tools, never by signing in under its name.
    if (db.get('SELECT 1 AS x FROM users WHERE name_key = ? AND test_ws IS NOT NULL AND deleted_at IS NULL', nameKey(ctx.body.displayName))) throw E.conflict('That name belongs to a test seat. Choose another name.', 'name_taken');
    const user = findOrCreateUser(app, { displayName: ctx.body.displayName, provider: 'dev', subject: nameKey(ctx.body.displayName), simulated: true });
    return signin(ctx, user);
  });

  r.post('/api/auth/sim/:provider', { auth: 'guest', schema: v.obj({ displayName: displayName(), email: v.opt(v.str({ max: 254, pattern: EMAIL_RX, patternMessage: 'must be an email address' })) }) }, (ctx) => {
    const provider = ctx.params.provider;
    if (provider !== 'google' && provider !== 'discord') throw E.notFound('Unknown sign-in provider.');
    signinLimit(ctx);
    // SIMULATION: no external service is contacted. The subject is derived from the email or name.
    const subject = sha256(`${provider}:${(ctx.body.email || ctx.body.displayName).toLowerCase()}`).slice(0, 24);
    const user = findOrCreateUser(app, { displayName: ctx.body.displayName, provider, subject, email: ctx.body.email, simulated: true });
    return { ...signin(ctx, user), simulated: true };
  });

  r.post('/api/auth/signout', { auth: 'user' }, (ctx) => {
    db.run('DELETE FROM sessions WHERE id_hash = ?', ctx.session.idHash);
    ctx.res.setHeader('Set-Cookie', clearCookie());
    app.presence.forget(ctx.user.id);   // signed out reads as offline at once; another device still signed in checks in again within a minute
    return { ok: true };
  });
  r.post('/api/auth/signout-others', { auth: 'user' }, (ctx) => {
    const res = db.run('DELETE FROM sessions WHERE user_id = ? AND id_hash != ?', ctx.user.id, ctx.session.idHash);
    return { ok: true, ended: Number(res.changes) };
  });

  // ---- account ----
  r.get('/api/account', { auth: 'user' }, (ctx) => {
    const u = ctx.user;
    const chars = db.get('SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(data)),0) AS b FROM characters WHERE owner_id = ?', u.id);
    const camps = db.get("SELECT COUNT(*) AS n FROM game_members WHERE user_id = ? AND role != 'spectator'", u.id);
    const files = db.get('SELECT COUNT(*) AS n, COALESCE(SUM(size),0) AS b FROM assets WHERE owner_id = ? AND purpose != ?', u.id, 'banner');
    const mb = (b) => Math.round((b / 1048576) * 10) / 10;
    const sessions = db.get('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', u.id).n;
    let journals = { count: 0, mb: 0 };
    try { const j = db.get('SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(text)),0) AS b FROM journals WHERE owner_id = ?', u.id); journals = { count: j.n, mb: mb(j.b) }; } catch { /* table arrives in v0.2 */ }
    return {
      user: meOut(app, u, ctx.sess.csrf), sessions,
      storage: { characters: { count: chars.n, mb: mb(chars.b) }, campaigns: { count: camps.n, mb: 0 }, files: { count: files.n, mb: mb(files.b) }, journals },
      patreon: { linked: false, available: false },
    };
  });

  r.patch('/api/account', { auth: 'user', schema: v.obj({ displayName: displayName(), email: v.nul(v.str({ max: 254, pattern: EMAIL_RX, patternMessage: 'must be an email address' })) }, { partial: true }) }, (ctx) => {
    const b = ctx.body;
    if (b.displayName !== undefined) {
      const taken = db.get('SELECT id FROM users WHERE name_key = ? AND id != ?', nameKey(b.displayName), ctx.user.id);
      if (taken) throw E.conflict('That display name is already taken.', 'name_taken');
      db.run('UPDATE users SET display_name = ?, name_key = ? WHERE id = ?', b.displayName, nameKey(b.displayName), ctx.user.id);
    }
    if (b.email !== undefined) db.run('UPDATE users SET email = ? WHERE id = ?', b.email, ctx.user.id);
    const fresh = userFromRow(db.get('SELECT * FROM users WHERE id = ?', ctx.user.id));
    return { user: meOut(app, fresh, ctx.sess.csrf) };
  });

  r.put('/api/me/prefs', {
    auth: 'user',
    schema: v.obj({
      notify: v.obj({ invites: v.bool(), awards: v.bool(), sessions: v.bool(), mentions: v.bool(), patreon: v.bool(), site: v.bool() }, { partial: true }),
      theme: v.oneOf(['dark', 'light', 'system']), textSize: v.oneOf(['normal', 'large', 'xl']),
      flow: v.oneOf(['hearth', 'chronicle', 'workbench']), tableLayout: v.oneOf(['classic', 'command', 'theater']), motion: v.oneOf(['auto', 'reduce']),
      railLabels: v.bool(), shortcuts: v.bool(), popout: v.obj({ sheet: v.bool(), gm: v.bool(), chat: v.bool(), order: v.bool() }, { partial: true }),
      table: v.obj({ frame: v.oneOf(['A', 'B', 'C', 'D', 'E']), panel: v.str({ pattern: /^#[0-9a-f]{6}$/i, max: 7 }), trim: v.str({ pattern: /^#[0-9a-f]{6}$/i, max: 7 }), alpha: v.int({ min: 55, max: 100 }), cb: v.oneOf(['off', 'rg', 'by']), shapes: v.bool(), stillBg: v.bool() }, { partial: true }),
    }, { partial: true }),
  }, (ctx) => {
    const cur = ctx.user.prefs;
    const next = { ...cur, ...ctx.body, notify: { ...cur.notify, ...(ctx.body.notify || {}) }, popout: { ...(cur.popout || {}), ...(ctx.body.popout || {}) }, table: { ...(cur.table || {}), ...(ctx.body.table || {}) } };
    savePrefs(db, ctx.user.id, next);
    return { prefs: { ...DEFAULT_PREFS, ...next } };
  });

  // ---- notifications ----
  r.get('/api/notifications', { auth: 'user' }, (ctx) => {
    const { limit, offset } = listLimit(ctx.query, 50);
    const where = ctx.query.unread === '1' ? 'AND read = 0' : '';
    const rows = db.all(`SELECT * FROM notifications WHERE user_id = ? ${where} ORDER BY at DESC LIMIT ? OFFSET ?`, ctx.user.id, limit, offset);
    const unread = db.get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0', ctx.user.id).n;
    return { notifications: rows.map((n) => ({ id: n.id, kind: n.kind, text: n.text, gameId: n.game_id, href: n.href || null, ref: n.ref_type ? { type: n.ref_type, id: n.ref_id } : null, read: !!n.read, at: iso(n.at) })), unread };
  });
  r.post('/api/notifications/read-all', { auth: 'user' }, (ctx) => { db.run('UPDATE notifications SET read = 1 WHERE user_id = ?', ctx.user.id); return { ok: true }; });
  r.post('/api/notifications/:id/read', { auth: 'user' }, (ctx) => {
    const res = db.run('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?', ctx.params.id, ctx.user.id);
    if (!res.changes) throw E.notFound('No such notification.');
    return { ok: true };
  });

  // ---- Patreon: stub until credentials exist ----
  r.get('/api/patreon/status', { auth: 'guest' }, () => ({ available: false, reason: 'Patreon linking is not available yet.' }));
  r.post('/api/patreon/link', { auth: 'user' }, () => { throw E.notAvailable('Patreon linking is not available yet.'); });

  // ---- dev clock: shifts the server clock so scheduled publishes and banner windows can be tested ("simulate one day") ----
  r.post('/api/dev/clock', { auth: 'admin', schema: v.obj({ advanceMs: v.opt(v.int({ min: 0, max: 90 * 86400000 })), reset: v.opt(v.bool()) }) }, (ctx) => {
    if (!app.config.devAuth) throw E.notFound('No such endpoint.');
    if (ctx.body.reset) app.clock.reset();
    if (ctx.body.advanceMs) app.clock.advance(ctx.body.advanceMs);
    app.tick();
    return { now: iso(app.clock.now()) };
  });
  void jstr; void ApiError;
}
