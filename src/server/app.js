// Application assembly: database, router, session resolution, static files, SSE hub, scheduler.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Db } from './db.js';
import { Presence } from './presence.js';
import { testModeConfig, resolveSeat, guardSeat, registerTestMode } from './testmode.js';
import { purgeFakeAccounts } from './purge.js';
import { seedIfNeeded } from './seed.js';
import { Hub } from './hub.js';
import { Router, ApiError, E, sendJson, sendJsonRevalidated, etagList, parseCookies, parseBody } from './lib/http.js';
import { Clock, sha256, safeEq, inviteCode } from './lib/util.js';
import { loadSession, userFromRow } from './auth.js';
import { sweepRestrictions } from './moderation.js';
import { feedFromBase } from './official-sync.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const API_VERSION = '0.2.0';
// The app version is the one in package.json; the build time is the newest file under public/ and server/, so "which build am I looking at" has one answer.
const root = path.resolve(here, '..');
export const APP_VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version || '0.0.0'; } catch { return '0.0.0'; } })();
export const BUILD_AT = (() => {
  let newest = 0;
  const walk = (d) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) { const f = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'data' || d !== path.join(root, 'server')) walk(f); } else { try { newest = Math.max(newest, fs.statSync(f).mtimeMs); } catch { /* gone */ } } } };
  walk(path.join(root, 'public')); walk(path.join(root, 'server'));
  return newest ? new Date(newest).toISOString() : '';
})();

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json',
};

export const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com https://player.twitch.tv https://discord.com; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',   // other sites cannot embed our files or images
  'X-Permitted-Cross-Domain-Policies': 'none',
};

// Which Host headers this server answers to. A web page on another site can point its own name at 127.0.0.1 ("DNS rebinding") and then
// talk to a local server as if it were its own page, so any Host that is not us is refused. Hosting later adds its name with LYRIANVTT_ALLOWED_HOSTS.
export const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const HOST_SHAPE = /^([a-z0-9.-]+|\[[0-9a-f:]+\])(:\d{1,5})?$/i;
export function hostAllowed(hostHeader, extra = []) {
  if (hostHeader === undefined) return true;          // a browser always sends one; only plain tools leave it out
  const h = String(hostHeader).trim();
  if (!HOST_SHAPE.test(h)) return false;
  const name = h.replace(/:\d{1,5}$/, '').toLowerCase();
  return LOOPBACK_HOSTS.includes(name) || extra.includes(name);
}

// Keys come from the environment (never from a file in the repository). A provider with no keys is simply not offered.
const OAUTH = {
  google: { authUrl: 'https://accounts.google.com/o/oauth2/v2/auth', tokenUrl: 'https://oauth2.googleapis.com/token', userUrl: 'https://openidconnect.googleapis.com/v1/userinfo', scope: 'openid profile', env: 'GOOGLE' },
  discord: { authUrl: 'https://discord.com/oauth2/authorize', tokenUrl: 'https://discord.com/api/oauth2/token', userUrl: 'https://discord.com/api/users/@me', scope: 'identify', env: 'DISCORD' },
};
function oauthConfig(over) {
  const out = {};
  for (const [name, p] of Object.entries(OAUTH)) {
    const o = (over && over[name]) || {};
    const id = String(o.id ?? process.env[`LYRIANVTT_${p.env}_CLIENT_ID`] ?? '').trim(), secret = String(o.secret ?? process.env[`LYRIANVTT_${p.env}_CLIENT_SECRET`] ?? '').trim();
    out[name] = { ...p, authUrl: o.authUrl || p.authUrl, tokenUrl: o.tokenUrl || p.tokenUrl, userUrl: o.userUrl || p.userUrl, id, secret, available: !!(id && secret) };
  }
  return out;
}

export async function createApp(opts = {}) {
  const config = {
    dbFile: opts.dbFile || process.env.LYRIANVTT_DB || path.join(process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(here, '..', 'data'), 'lyrianvtt.db'),
    publicDir: opts.publicDir || path.join(here, '..', 'public'),
    // Where official data versions rolled in from the staff screen are kept (next to the database). Null for an in-memory database.
    officialDir: opts.officialDir !== undefined ? opts.officialDir : (opts.dbFile === ':memory:' ? null : path.join(path.dirname(path.resolve(opts.dbFile || process.env.LYRIANVTT_DB || path.join(process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(here, '..', 'data'), 'lyrianvtt.db'))), 'official')),
    // The official feed. LVTT_OFFICIAL_FEED (loopback addresses only) points it at a stand-in for tests. officialFetch and officialWaitScale are for tests too.
    officialFeed: opts.officialFeed || feedFromBase(process.env.LVTT_OFFICIAL_FEED),
    officialFetch: opts.officialFetch || null,
    officialWaitScale: opts.officialWaitScale,
    // v0.5.20: the developer sign-in and the sample accounts are for the test suites only. They are on only when the code that builds
    // the app asks for them (tests/support/server.mjs, tests/api/helpers.js). No environment setting turns them on, and never in production.
    devAuth: opts.devAuth === true && process.env.NODE_ENV !== 'production',
    samples: opts.samples === true && opts.devAuth === true && process.env.NODE_ENV !== 'production',
    // Real Google and Discord sign-in: off until the owner supplies keys (docs/SIGN-IN.md). The addresses are fixed; tests pass stand-ins.
    oauth: oauthConfig(opts.oauth),
    // Dev Tools test mode (ticket 14): off unless LYRIANVTT_TEST_MODE=1, never in production, and only for the configured operator.
    ...testModeConfig(opts),
    quiet: !!opts.quiet,
    allowedHosts: (opts.allowedHosts || String(process.env.LYRIANVTT_ALLOWED_HOSTS || '').split(',')).map((x) => String(x).trim().toLowerCase()).filter(Boolean),
    autoBackup: opts.autoBackup ?? !['off', '0', 'false'].includes(String(process.env.LYRIANVTT_AUTO_BACKUP || '').toLowerCase()),   // one copy a day, newest 7 kept
    maxStreams: opts.maxStreams ?? 400,          // live table connections across the whole server (each user also has their own cap)
    secure: process.env.LYRIANVTT_SECURE_COOKIE === '1',
    tickMs: opts.tickMs ?? 30000,
    // LYRIANVTT_RATE_LIMIT=off (or LVTT_RATE_LIMIT=off) disables the in-memory limiter for load/QA runs.
    rateLimit: opts.rateLimit ?? !['off', '0', 'false'].includes(String(process.env.LYRIANVTT_RATE_LIMIT || process.env.LVTT_RATE_LIMIT || '').toLowerCase()),
  };
  const app = { config, clock: opts.clock || new Clock(), router: new Router(), hub: new Hub(), db: null, server: null, timer: null };
  app.log = (...a) => { if (!config.quiet) console.log(new Date().toISOString(), ...a); };
  app.db = new Db(config.dbFile);
  if (config.dbFile !== ':memory:') {
    const problems = app.db.quickCheck();
    if (problems.length) {
      app.db.close();
      throw Object.assign(new Error(`The database file ${config.dbFile} is damaged (${problems.slice(0, 3).join('; ')}). Nothing was changed. Restore a backup with scripts/restore.mjs (see docs/OPERATIONS.md).`), { code: 'db_damaged' });
    }
  }
  try { app.db.migrate(); } catch (e) { app.db.close(); throw e; }
  if (app.db.lastBackup) app.log('Kept a copy of the database before updating its tables:', app.db.lastBackup);
  seedIfNeeded(app.db, app.clock, { samples: config.samples });
  // Minimal in-memory sliding-window limiter for anonymous/abuse-prone endpoints (full policy is a v0.3 item).
  const hits = new Map();
  // force: security limits (invite-code guessing) stay on even when the general limiter is switched off for load or QA runs.
  app.rateLimit = (ctx, key, max, windowMs, { force = false } = {}) => {
    if (!config.rateLimit && !force) return;
    const id = `${key}:${ctx.req.socket.remoteAddress}`;
    const now = Date.now();
    const arr = (hits.get(id) || []).filter((t) => now - t < windowMs);
    if (arr.length >= max) throw new ApiError(429, 'rate_limited', 'Too many requests. Please wait a bit and try again.').withHeaders({ 'Retry-After': String(Math.max(1, Math.ceil((arr[0] + windowMs - now) / 1000))) });
    arr.push(now);
    hits.set(id, arr);
    if (hits.size > 5000) for (const [k, val] of hits) if (!val.length || now - val[val.length - 1] > windowMs) hits.delete(k);
  };

  // ---- feature modules register their routes ----
  const modules = await Promise.all([
    import('./routes/auth.js'), import('./routes/site.js'), import('./routes/games.js'), import('./routes/characters.js'), import('./routes/builder.js'),
    import('./routes/content.js'), import('./routes/community.js'), import('./routes/staff.js'), import('./routes/official.js'), import('./routes/world.js'), import('./routes/catalog.js'),
  ]);
  app.presence = new Presence(app.clock);
  for (const m of modules) m.register(app);
  registerTestMode(app);
  for (const name of ['./routes/gamecontent.js', './routes/leveling.js', './routes/table/index.js', './routes/search.js', './routes/me.js', './routes/account.js', './routes/staffcontent.js', './routes/homebrewrandom.js', './routes/officialsource.js', './routes/officialsync.js', './routes/sitepages.js', './routes/modtools.js']) {
    if (fs.existsSync(path.join(here, name))) (await import(name)).register(app);
  }

  // ---- scheduler tick: scheduled publishes ----
  app.tick = () => { const m = app.tickHandlers || []; for (const f of m) { try { f(); } catch (e) { app.log('tick error', e.message); } } };
  app.tickHandlers = app.tickHandlers || [];
  if (config.tickMs > 0) { app.timer = setInterval(() => app.tick(), config.tickMs); app.timer.unref(); }
  // v0.5.20: a normal start has no pretend accounts. Any left by an older version are erased (a copy of the database is kept first).
  if (!config.devAuth) {
    const gone = purgeFakeAccounts(app, userFromRow);
    if (gone.accounts && !config.quiet) console.log(`Removed ${gone.accounts} sample or test account${gone.accounts === 1 ? '' : 's'} left by an older version.${gone.backup ? ` A copy of the database as it was: ${gone.backup}` : ''}`);
  }
  // No Admin yet: a one-time setup code lets the owner's own account become the Admin (routes/auth.js). It is printed by the start-up, never sent to a browser.
  app.adminSetupCode = null; app.adminSetupTries = 0;
  app.refreshAdminSetup = () => {
    const has = !!app.db.get("SELECT 1 AS x FROM users WHERE staff_level = 'admin' AND deleted_at IS NULL AND test_ws IS NULL LIMIT 1");
    if (has) app.adminSetupCode = null;
    else if (!app.adminSetupCode) { const g = () => inviteCode().slice(0, 5); app.adminSetupCode = `${g()}-${g()}-${g()}-${g()}`; app.adminSetupTries = 0; }
    return app.adminSetupCode;
  };
  app.refreshAdminSetup();
  (await import('./autobackup.js')).register(app);

  // ---- request handling ----
  const handler = async (req, res) => {
    const started = Date.now();
    try {
      for (const [k, val] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, val);
      if (config.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
      if (!hostAllowed(req.headers.host, config.allowedHosts)) throw new ApiError(421, 'bad_host', 'This server only answers to localhost.');
      const url = new URL(req.url, 'http://localhost');
      let pathname;
      try { pathname = decodeURIComponent(url.pathname); } catch { throw E.badRequest('Bad URL encoding.'); }
      if (pathname === '/api' || pathname.startsWith('/api/')) {
        res.setHeader('X-API-Version', API_VERSION);
        await handleApi(req, res, url, pathname);
      } else {
        serveStatic(req, res, pathname);
      }
    } catch (err) {
      respondError(res, err);
    } finally {
      if (!config.quiet && process.env.LYRIANVTT_LOG_REQUESTS === '1') app.log(req.method, req.url.split('?')[0], res.statusCode, Date.now() - started, 'ms');
    }
  };

  function respondError(res, err) {
    if (res.headersSent) { try { res.end(); } catch { /* ignore */ } return; }
    if (err instanceof ApiError) {
      const body = { error: { code: err.code, message: err.message } };
      if (err.details) body.error.details = err.details;
      return sendJson(res, err.status, body, err.headers);
    }
    // The database refuses any change to a fallen character (migration 11); say so plainly instead of as a server fault.
    if (err && /character_dead/.test(String(err.message))) return sendJson(res, 409, { error: { code: 'character_dead', message: 'That character has fallen and can no longer be changed.' } });
    app.log('INTERNAL', err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : String(err));
    return sendJson(res, 500, { error: { code: 'internal', message: 'Something went wrong on the server.' } });
  }

  async function handleApi(req, res, url, pathname) {
    const method = req.method;
    const { route, params, pathHit } = app.router.match(method, pathname);
    if (!route) {
      if (pathHit) throw new ApiError(405, 'method_not_allowed', 'That method is not allowed here.').withHeaders({ Allow: app.router.allowed(pathname).join(', ') });
      throw E.notFound('No such endpoint.');
    }
    // Timed restrictions from public games end on their own (at most one check a minute).
    try { sweepRestrictions(app); } catch (e) { app.log('restriction sweep failed:', e.message); }
    const cookies = parseCookies(req.headers.cookie);
    const sess = cookies.lvtt_sid ? loadSession(app, cookies.lvtt_sid) : null;
    let user = sess ? sess.user : null;
    const o = route.opts;
    // A test seat (Dev Tools): this tab acts as its disposable seat account for this request. A stream cannot send headers, so it names its seat in the address.
    const seat = resolveSeat(app, sess, req.headers['x-test-seat'] || (o.sse ? url.searchParams.get('seat') : null), pathname);
    if (seat) { user = seat.user; guardSeat(seat, method, pathname, route, params); }

    // Mutating requests: same-origin check, optional CSRF token (required from v0.3).
    if (method !== 'GET' && method !== 'HEAD') {
      // Browsers say where a request came from. A change asked for by another site is refused even if it carries no Origin.
      const fetchSite = req.headers['sec-fetch-site'];
      if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') throw E.forbidden('Cross-site requests are not allowed.', 'bad_origin');
      const origin = req.headers.origin;
      if (origin) {
        let ok = false;
        try { ok = new URL(origin).host === req.headers.host; } catch { ok = false; }
        if (!ok) throw E.forbidden('Cross-site requests are not allowed.', 'bad_origin');
      }
      const tokenHdr = req.headers['x-csrf-token'];
      if (tokenHdr && sess && !safeEq(tokenHdr, sess.csrf)) throw E.forbidden('The security token is not valid. Reload the page.', 'bad_csrf');
    }

    // Auth level declared on the route.
    if (o.auth !== 'guest') {
      if (!user) throw E.unauth();
      if (o.auth === 'staff' || o.auth === 'mod' || o.auth === 'editor') { if (!user.staff) throw E.forbidden('Staff only.', 'not_staff'); }
      // v0.4.0: three staff roles. Moderation is for Admins and Moderators; content and review are for Admins and Web Page Editors.
      if (o.auth === 'mod' && user.staff === 'editor') throw E.forbidden('That needs the Moderator or Admin level.', 'needs_mod');
      if (o.auth === 'editor' && user.staff === 'moderator') throw E.forbidden('That needs the Web Page Editor or Admin level.', 'needs_editor');
      if (o.auth === 'admin') {
        if (!user.staff) throw E.forbidden('Staff only.', 'not_staff');
        if (user.staff !== 'admin') throw E.forbidden('That needs the Admin level.', 'needs_admin');
      }
    }

    const query = {};
    for (const [k, val] of url.searchParams) if (!(k in query)) query[k] = val;
    const ctx = { req, res, app, db: app.db, url, query, params, body: undefined, user, session: sess ? sess.session : null, sess, testSeat: seat ? seat.seat : null, now: () => app.clock.now() };
    // authn -> authz/lookup (route.pre) -> body validation -> handler, so an outsider never gets schema feedback.
    if (o.pre) await o.pre(ctx);
    ctx.body = o.sse ? {} : await parseBody(req, o);
    const out = await route.handler(ctx);
    if (o.sse || res.writableEnded || res.headersSent) return; // handler wrote the response itself
    if (out && out.__status) return sendJson(res, out.__status, out.body, out.headers);
    if (o.revalidate && req.method === 'GET' && out !== undefined) return sendJsonRevalidated(req, res, out);
    sendJson(res, 200, out === undefined ? { ok: true } : out);
  }

  function serveStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new ApiError(405, 'method_not_allowed', 'That method is not allowed here.');
    const root = path.resolve(config.publicDir);
    // A backslash or NUL is never part of one of our file names. On Windows a backslash is a folder separator, so it could
    // slip a hidden folder (.git) or a parent step past the checks that split on '/'.
    if (/[\\\0]/.test(pathname)) return notFoundStatic(res);
    let rel = pathname.replace(/^\/+/, '');
    if (rel.split('/').some((seg) => seg.startsWith('.') && seg !== '')) return notFoundStatic(res);
    let file = path.resolve(root, rel);
    if (file !== root && !file.startsWith(root + path.sep)) return notFoundStatic(res);
    let st = null;
    try { st = fs.statSync(file); } catch { st = null; }
    if (st && st.isDirectory()) { file = path.join(file, 'index.html'); try { st = fs.statSync(file); } catch { st = null; } }
    if (!st || !st.isFile()) {
      // SPA fallback only for extension-less paths (client routes). Missing assets stay 404.
      if (path.extname(pathname)) return notFoundStatic(res);
      file = path.join(root, 'index.html');
      try { st = fs.statSync(file); } catch { return notFoundStatic(res, true); }
    }
    const ext = path.extname(file).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    res.setHeader('ETag', etag);
    // The page, its scripts and styles are always revalidated (a 304 when unchanged), so after an update no browser can run a mix of old and
    // new modules for a few minutes. Pictures and fonts may be kept for 5 minutes.
    res.setHeader('Cache-Control', ['.html', '.js', '.mjs', '.css', '.json', '.webmanifest'].includes(ext) ? 'no-cache' : 'public, max-age=300');
    const inm = etagList(req.headers['if-none-match']);
    if (inm.includes('*') || inm.includes(etag)) { res.writeHead(304); return res.end(); }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  }
  function notFoundStatic(res, noIndex) {
    const msg = noIndex ? 'The app has not been built yet (public/index.html is missing).' : 'Not found.';
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(msg);
  }

  app.server = http.createServer(handler);
  app.server.on('clientError', (err, socket) => { try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); } catch { /* ignore */ } });
  app.server.requestTimeout = 60000;
  app.server.headersTimeout = 15000;
  app.server.keepAliveTimeout = 5000;
  app.server.maxHeadersCount = 100;
  app.server.maxRequestsPerSocket = 1000;
  app.server.maxConnections = 1000;

  app.listen = (port = 0, host = '127.0.0.1') => new Promise((resolve, reject) => {
    const onError = (e) => { app.server.off('listening', onListening); reject(e); };
    const onListening = () => { app.server.off('error', onError); app.port = app.server.address().port; resolve(app.port); };
    app.server.once('error', onError); app.server.once('listening', onListening);
    app.server.listen(port, host);
  });
  app.close = () => new Promise((resolve) => {
    if (app.timer) clearInterval(app.timer);
    app.hub.close();
    app.server.closeAllConnections?.();
    app.server.close(() => { app.db.close(); resolve(); });
  });
  return app;
}
