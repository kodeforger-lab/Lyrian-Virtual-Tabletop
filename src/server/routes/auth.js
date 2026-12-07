// Health, session, sign-in, account, notifications, Patreon stub, dev clock.
// v0.5.20 sign-in: a name and a password, or Google or Discord once the owner has supplied keys. The developer sign-in exists for the
// test suites only (app.config.devAuth); the pretend Google and Discord sign-in that accepted any typed name is gone.
import { v } from '../lib/validate.js';
import { E, ApiError } from '../lib/http.js';
import crypto from 'node:crypto';
import { iso, jstr, nameKey, nameProblem, sha256, token, safeEq, newId } from '../lib/util.js';
import { hashPassword, verifyPassword, passwordProblem, PASSWORD_MAX } from '../passwords.js';
import { audit, notify } from '../common.js';
import { setRecoveryCode, makeResetCode, codeOpens, spendCodes, tidy, RESET_HOURS } from '../resetcodes.js';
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
    return { ok: true, apiVersion: API_VERSION, appVersion: APP_VERSION, build: BUILD_AT, time: iso(app.clock.now()), db: 'ok', devAuth: app.config.devAuth, simulation: app.config.devAuth };
  });

  r.get('/api/me', { auth: 'guest' }, (ctx) => (ctx.user ? { authenticated: true, user: meOut(app, ctx.user, ctx.sess.csrf) } : { authenticated: false, user: null }));

  r.get('/api/auth/providers', { auth: 'guest' }, () => ({
    providers: [
      { id: 'password', available: true },
      ...(app.config.devAuth ? [{ id: 'dev', available: true, simulated: true }] : []),
      ...['google', 'discord'].map((id) => (app.config.oauth[id].available ? { id, available: true } : { id, available: false, reason: 'Not set up yet.' })),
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

  // ---- a name and a password ----
  const password = () => v.str({ min: 1, max: PASSWORD_MAX });
  // Wrong guesses are counted per name as well as per address, so one name cannot be hammered from many places. Kept in memory; always on.
  const misses = new Map(); const MISS_MAX = 10, MISS_MS = 15 * 60 * 1000;
  const locked = (key) => { const a = (misses.get(key) || []).filter((t) => Date.now() - t < MISS_MS); misses.set(key, a); return a.length >= MISS_MAX; };
  const miss = (key) => { const a = misses.get(key) || []; a.push(Date.now()); misses.set(key, a); if (misses.size > 5000) for (const [k, val] of misses) if (!val.length || Date.now() - val[val.length - 1] > MISS_MS) misses.delete(k); };
  const tooMany = () => new ApiError(429, 'rate_limited', 'Too many wrong tries for that name. Wait 15 minutes and try again.').withHeaders({ 'Retry-After': String(MISS_MS / 1000) });

  r.post('/api/auth/signup', { auth: 'guest', schema: v.obj({ displayName: displayName(), password: password() }) }, async (ctx) => {
    signinLimit(ctx); app.rateLimit(ctx, 'signup', 10, 60 * 60 * 1000);
    const name = ctx.body.displayName.trim(); const why = passwordProblem(ctx.body.password, name);
    if (why) throw E.badRequest(why, [{ field: 'password', message: why }]);
    const taken = () => db.get('SELECT 1 AS x FROM users WHERE name_key = ?', nameKey(name));
    if (taken()) throw E.conflict('That name is taken. Choose another.', 'name_taken');
    const hash = await hashPassword(ctx.body.password); let recoveryCode = null;
    const user = db.tx(() => {
      if (taken()) throw E.conflict('That name is taken. Choose another.', 'name_taken');
      const id = newId('usr'); const now = app.clock.now();
      db.run('INSERT INTO users (id, display_name, name_key, created_at) VALUES (?,?,?,?)', id, name, nameKey(name), now);
      db.run('INSERT INTO credentials (user_id, hash, updated_at) VALUES (?,?,?)', id, hash, now);
      recoveryCode = setRecoveryCode(db, id, now);
      return userFromRow(db.get('SELECT * FROM users WHERE id = ?', id));
    });
    // The recovery code is shown this once. It is the person's own way back in if they forget the password (the site sends no email).
    return { ...signin(ctx, user), recoveryCode };
  });

  r.post('/api/auth/signin', { auth: 'guest', schema: v.obj({ displayName: v.str({ min: 1, max: 40 }), password: password() }) }, async (ctx) => {
    signinLimit(ctx);
    const key = nameKey(ctx.body.displayName); if (locked(key)) throw tooMany();
    const row = db.get('SELECT u.*, c.hash FROM users u JOIN credentials c ON c.user_id = u.id WHERE u.name_key = ? AND u.deleted_at IS NULL AND u.test_ws IS NULL', key);
    // The same answer, after the same work, whether the name is unknown or the password is wrong.
    if (!await verifyPassword(ctx.body.password, row ? row.hash : null)) { miss(key); throw new ApiError(401, 'bad_credentials', 'That name and password do not match.'); }
    misses.delete(key);
    return signin(ctx, userFromRow(row));
  });

  // Change the password, or set a first one on an account that signs in with Google or Discord. Every other device is signed out.
  r.post('/api/account/password', { auth: 'user', schema: v.obj({ current: v.opt(password()), next: password() }) }, async (ctx) => {
    app.rateLimit(ctx, `pw:${ctx.user.id}`, 10, 15 * 60 * 1000, { force: true });
    const cur = db.get('SELECT hash FROM credentials WHERE user_id = ?', ctx.user.id);
    if (cur && !await verifyPassword(ctx.body.current || '', cur.hash)) throw E.forbidden('Your current password is not right.', 'bad_credentials');
    const why = passwordProblem(ctx.body.next, ctx.user.displayName);
    if (why) throw E.badRequest(why, [{ field: 'next', message: why }]);
    const hash = await hashPassword(ctx.body.next);
    db.run('INSERT INTO credentials (user_id, hash, updated_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET hash = excluded.hash, updated_at = excluded.updated_at', ctx.user.id, hash, app.clock.now());
    const ended = db.run('DELETE FROM sessions WHERE user_id = ? AND id_hash != ?', ctx.user.id, ctx.session.idHash);
    return { ok: true, ended: Number(ended.changes) };
  });

  // ---- a forgotten password (v0.5.21) ----
  // The account's name and one code: its recovery code, or a reset code staff made for it. The same answer for an unknown name and a
  // wrong code, counted against the name like wrong passwords. On success every sign-in of the account ends, every reset code is spent,
  // and a new recovery code replaces the old one.
  r.post('/api/auth/reset', { auth: 'guest', schema: v.obj({ displayName: v.str({ min: 1, max: 40 }), code: v.str({ min: 1, max: 60 }), password: password() }) }, async (ctx) => {
    signinLimit(ctx);
    const key = nameKey(ctx.body.displayName); if (locked(key)) throw tooMany();
    const row = db.get('SELECT * FROM users WHERE name_key = ? AND deleted_at IS NULL AND test_ws IS NULL', key);
    if (!codeOpens(db, row ? row.id : null, ctx.body.code, app.clock.now()) || !row) { miss(key); throw new ApiError(401, 'bad_code', 'That name and code do not match, or the code has run out.'); }
    const why = passwordProblem(ctx.body.password, row.display_name);
    if (why) throw E.badRequest(why, [{ field: 'password', message: why }]);   // the code is not spent by a refused password
    const hash = await hashPassword(ctx.body.password);
    const recoveryCode = db.tx(() => {
      const now = app.clock.now();
      if (!codeOpens(db, row.id, ctx.body.code, now)) throw new ApiError(401, 'bad_code', 'That name and code do not match, or the code has run out.');   // used by another request meanwhile
      db.run('INSERT INTO credentials (user_id, hash, updated_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET hash = excluded.hash, updated_at = excluded.updated_at', row.id, hash, now);
      db.run('DELETE FROM sessions WHERE user_id = ?', row.id);
      spendCodes(db, row.id);
      notify(app, row.id, 'site', 'Your password was reset with a code. If this was not you, tell staff.', { href: '#/account' });
      return setRecoveryCode(db, row.id, now);
    });
    misses.delete(key);
    return { ...signin(ctx, userFromRow(row)), recoveryCode };
  });

  // A new recovery code for the signed-in account; the old one stops working. The current password is asked for again, so a person who
  // finds a signed-in browser cannot quietly take the way back in.
  r.post('/api/account/recovery-code', { auth: 'user', schema: v.obj({ current: v.opt(password()) }) }, async (ctx) => {
    app.rateLimit(ctx, `rc:${ctx.user.id}`, 10, 15 * 60 * 1000, { force: true });
    if (ctx.testSeat) throw E.forbidden('A test seat has no recovery code.', 'forbidden');
    const cur = db.get('SELECT hash FROM credentials WHERE user_id = ?', ctx.user.id);
    if (cur && !await verifyPassword(ctx.body.current || '', cur.hash)) throw E.forbidden('Your current password is not right.', 'bad_credentials');
    return { recoveryCode: setRecoveryCode(db, ctx.user.id, app.clock.now()) };
  });

  // An Admin makes a one-time reset code for one account and passes it on outside the site. It works once, for 24 hours. The Admin never
  // sees or sets the password. Every code made is in the audit log.
  r.post('/api/staff/reset-code', { auth: 'admin', schema: v.obj({ name: v.str({ min: 1, max: 40 }) }) }, (ctx) => db.tx(() => {
    app.rateLimit(ctx, `rstc:${ctx.user.id}`, 20, 60 * 60 * 1000, { force: true });
    const u = db.get('SELECT id, display_name FROM users WHERE name_key = ? AND deleted_at IS NULL AND test_ws IS NULL', nameKey(ctx.body.name));
    if (!u) throw new ApiError(404, 'no_such_account', 'No account has that name.');
    const made = makeResetCode(db, u.id, ctx.user.id, app.clock.now());
    audit(app, ctx.user, 'Made a password reset code', u.display_name);
    notify(app, u.id, 'site', 'Staff made a password reset code for your account. If you did not ask for one, tell staff.', { href: '#/account' });
    return { name: u.display_name, code: made.code, expiresAt: iso(made.expiresAt), hours: RESET_HOURS };
  }));

  // ---- the first Admin ----
  // While no Admin exists, the server window shows a one-time setup code. The signed-in account that sends it becomes the Admin.
  r.post('/api/auth/claim-admin', { auth: 'user', schema: v.obj({ code: v.str({ min: 1, max: 40 }) }) }, (ctx) => db.tx(() => {
    app.rateLimit(ctx, 'claim-admin', 5, 10 * 60 * 1000, { force: true });
    const code = app.refreshAdminSetup();
    if (!code) throw E.conflict('This site already has an Admin. Ask them for a staff role.', 'admin_exists');
    if (ctx.testSeat) throw E.forbidden('A test seat cannot become the Admin.', 'forbidden');
    const sent = tidy(ctx.body.code);
    if (!safeEq(sent, code)) {
      // Twenty wrong codes and this one is thrown away: a new one appears at the next start.
      if (++app.adminSetupTries >= 20) { app.adminSetupCode = `void-${token(24)}`; app.log('The Admin setup code was guessed wrong 20 times and is now void. Restart the server for a new one.'); }
      throw E.forbidden('That setup code is not right.', 'bad_code');
    }
    db.run("UPDATE users SET staff_level = 'admin', staff_role = NULL, staff_since = ? WHERE id = ?", app.clock.now(), ctx.user.id);
    app.adminSetupCode = null;
    audit(app, { ...ctx.user, staff: 'admin' }, 'Became the first Admin with the setup code', ctx.user.displayName);
    app.log(`${ctx.user.displayName} is now the Admin (setup code used).`);
    return { user: meOut(app, userFromRow(db.get('SELECT * FROM users WHERE id = ?', ctx.user.id)), ctx.sess.csrf) };
  }));

  // ---- Google and Discord (OAuth 2 authorization code with PKCE) ----
  // Offered only when the owner has set that provider's client ID and secret. The browser is sent to the provider and comes back with a
  // code; the server exchanges it and reads one thing, the account's id and name. No pretend version exists.
  const OAUTH_COOKIE = 'lvtt_oauth';
  const oauthCookie = (val, age) => `${OAUTH_COOKIE}=${val}; HttpOnly; SameSite=Lax; Path=/api/auth/oauth; Max-Age=${age}${app.config.secure ? '; Secure' : ''}`;
  const provider = (ctx) => { const p = app.config.oauth[ctx.params.provider]; if (!p || !Object.hasOwn(app.config.oauth, ctx.params.provider)) throw E.notFound('Unknown sign-in provider.'); if (!p.available) throw new ApiError(404, 'not_available', 'That sign-in is not set up yet.'); return p; };
  const callbackUrl = (ctx) => `${app.config.secure ? 'https' : 'http'}://${ctx.req.headers.host}/api/auth/oauth/${ctx.params.provider}/callback`;
  const go = (ctx, to, cookies = []) => { ctx.res.writeHead(302, { Location: to, 'Set-Cookie': cookies, 'Cache-Control': 'no-store' }); ctx.res.end(); };
  const readJson = async (url, init) => { const res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(10000) }); if (!res.ok) throw new Error(`answered ${res.status}`); return res.json(); };
  // A provider's name is made to fit the site's rules for names; if nothing usable is left, the account starts as "Adventurer".
  const cleanName = (s) => { const n = String(s || '').normalize('NFKC').replace(/[^\p{L}\p{N} _.'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 34); return n.length >= 2 && !nameProblem(n) ? n : 'Adventurer'; };

  // The request sent to the provider. linkFor: the account that asked to link (v0.5.22); it travels in the HttpOnly cookie with the state,
  // so the reply can only be used by the browser that asked, for the account that asked.
  const outbound = (ctx, p, linkFor = '') => {
    const state = token(24), verifier = token(48);
    const q = new URLSearchParams({ response_type: 'code', client_id: p.id, redirect_uri: callbackUrl(ctx), scope: p.scope, state, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
    return { url: `${p.authUrl}?${q}`, cookie: oauthCookie(`${ctx.params.provider}.${state}.${verifier}.${linkFor}`, 600) };
  };
  r.get('/api/auth/oauth/:provider/start', { auth: 'guest' }, (ctx) => {
    const p = provider(ctx); signinLimit(ctx);
    const out = outbound(ctx, p); go(ctx, out.url, [out.cookie]);
  });

  // ---- linking (v0.5.22): add Google or Discord to the account you are signed in to, or take it off again ----
  const realIdentities = (userId) => db.all('SELECT provider FROM identities WHERE user_id = ? AND simulated = 0', userId).map((x) => x.provider);
  // A change made by the signed-in person (so it carries the security token), answered with the address to go to.
  r.post('/api/account/link/:provider', { auth: 'user' }, (ctx) => {
    const p = provider(ctx); app.rateLimit(ctx, `link:${ctx.user.id}`, 20, 60 * 60 * 1000, { force: true });
    if (ctx.testSeat) throw E.forbidden('A test seat cannot link a sign-in.', 'forbidden');
    if (realIdentities(ctx.user.id).includes(ctx.params.provider)) throw E.conflict('That is already linked to this account. Unlink it first to link a different one.', 'already_linked');
    const out = outbound(ctx, p, ctx.user.id); ctx.res.setHeader('Set-Cookie', out.cookie);
    return { url: out.url };
  });
  // Unlinking never removes the last way in: the account must keep a password or another linked sign-in.
  r.del('/api/account/link/:provider', { auth: 'user' }, (ctx) => db.tx(() => {
    if (!Object.hasOwn(app.config.oauth, ctx.params.provider)) throw E.notFound('Unknown sign-in provider.');
    const mine = realIdentities(ctx.user.id);
    if (!mine.includes(ctx.params.provider)) throw new ApiError(404, 'not_linked', 'That is not linked to this account.');
    const hasPw = !!db.get('SELECT 1 AS x FROM credentials WHERE user_id = ?', ctx.user.id);
    if (!hasPw && mine.length < 2) throw E.conflict('That is the only way you sign in. Add a password first, then unlink it.', 'last_sign_in');
    db.run('DELETE FROM identities WHERE user_id = ? AND provider = ? AND simulated = 0', ctx.user.id, ctx.params.provider);
    notify(app, ctx.user.id, 'site', `${ctx.params.provider === 'google' ? 'Google' : 'Discord'} was unlinked from your account.`, { href: '#/account' });
    return { user: meOut(app, ctx.user, ctx.sess.csrf) };
  }));

  r.get('/api/auth/oauth/:provider/callback', { auth: 'guest' }, async (ctx) => {
    const p = provider(ctx); signinLimit(ctx);
    let linkFor = '';
    const failed = (why, tag = 'problem') => { app.log(`Sign-in with ${ctx.params.provider} did not finish: ${why}`); go(ctx, linkFor ? `/#/account?link=${tag}` : '/#/signin?problem=provider', [oauthCookie('', 0)]); };
    const [who, state, verifier, linkId = ''] = String((ctx.req.headers.cookie || '').split(/;\s*/).map((c) => c.split('=')).find(([k]) => k === OAUTH_COOKIE)?.[1] || '').split('.');
    linkFor = linkId;
    // A link reply counts only for the account that asked, still signed in, in the same browser.
    if (linkFor && (!ctx.user || ctx.user.id !== linkFor)) return failed('the account that asked to link is not the one signed in');
    if (who !== ctx.params.provider || !state || !verifier || typeof ctx.query.state !== 'string' || !safeEq(ctx.query.state, state)) return failed('the reply did not match the request that was sent');
    if (typeof ctx.query.code !== 'string' || !ctx.query.code || ctx.query.code.length > 2000) return failed(ctx.query.error ? 'the provider reported a refusal' : 'no code came back');
    let subject, name;
    try {
      const tok = await readJson(p.tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code: ctx.query.code, redirect_uri: callbackUrl(ctx), client_id: p.id, client_secret: p.secret, code_verifier: verifier }) });
      if (!tok || typeof tok.access_token !== 'string' || !tok.access_token) throw new Error('no access token');
      const me = await readJson(p.userUrl, { headers: { Authorization: `Bearer ${tok.access_token}`, Accept: 'application/json' } });
      subject = String((me && (me.sub ?? me.id)) ?? ''); name = me && (me.name || me.global_name || me.username);
    } catch (e) { return failed(`could not reach the provider (${e.message})`); }
    if (!/^[\w.:@-]{1,128}$/.test(subject)) return failed('the provider sent no usable account id');
    if (linkFor) {
      // Linking never merges two site accounts: an outside account that already signs in to another account is refused.
      const tag = db.tx(() => {
        const owner = db.get('SELECT user_id FROM identities WHERE provider = ? AND subject = ?', ctx.params.provider, subject);
        if (owner) return owner.user_id === linkFor ? 'done' : 'taken';
        if (realIdentities(linkFor).includes(ctx.params.provider)) return 'already';
        db.run('INSERT INTO identities (id, user_id, provider, subject, simulated, created_at) VALUES (?,?,?,?,0,?)', newId('idn'), linkFor, ctx.params.provider, subject, app.clock.now());
        notify(app, linkFor, 'site', `${ctx.params.provider === 'google' ? 'Google' : 'Discord'} was linked to your account. You can sign in with it now.`, { href: '#/account' });
        return 'done';
      });
      if (tag !== 'done') return failed(tag === 'taken' ? 'that outside account already signs in to another account here' : 'this account already has one linked', tag);
      return go(ctx, '/#/account?link=done', [oauthCookie('', 0)]);
    }
    const user = findOrCreateUser(app, { displayName: cleanName(name), provider: ctx.params.provider, subject, simulated: false });
    if (user.deleted) return failed('that account was deleted');
    const s = createSession(app, user.id);
    go(ctx, '/', [sessionCookie(app, s.raw), oauthCookie('', 0)]);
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
