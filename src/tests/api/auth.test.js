import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.js';

let t;
before(async () => { t = await startApp(); });
after(async () => { await t.stop(); });

test('health is public and reports versions', async () => {
  const r = await t.client().get('/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.db, 'ok');
  assert.match(r.body.apiVersion, /^\d+\.\d+\.\d+$/);
  assert.equal(r.headers.get('x-api-version'), r.body.apiVersion);
});

test('security headers on API and static responses', async () => {
  for (const p of ['/api/health', '/', '/app.js']) {
    const r = await t.client().get(p);
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
  }
});

test('guest /api/me, then dev sign-in sets one HttpOnly SameSite=Lax cookie', async () => {
  const c = t.client();
  assert.deepEqual((await c.get('/api/me')).body, { authenticated: false, user: null });
  const r = await c.post('/api/auth/dev-signin', { displayName: 'Tester One' });
  assert.equal(r.status, 200);
  assert.equal(r.setCookie.length, 1);
  assert.match(r.setCookie[0], /^lvtt_sid=/);
  assert.match(r.setCookie[0], /HttpOnly/);
  assert.match(r.setCookie[0], /SameSite=Lax/);
  assert.match(r.setCookie[0], /Path=\//);
  assert.equal(r.body.user.displayName, 'Tester One');
  assert.equal(r.body.user.staff, null);
  assert.ok(r.body.user.csrf);
  const me = await c.get('/api/me');
  assert.equal(me.body.authenticated, true);
  assert.equal(me.body.user.displayName, 'Tester One');
});

test('same display name signs into the same account', async () => {
  const a = t.client(); const b = t.client();
  const u1 = await a.signIn('Repeat User'); const u2 = await b.signIn('repeat user');
  assert.equal(u1.id, u2.id);
});

test('sign-in validates the display name', async () => {
  const c = t.client();
  for (const bad of ['', 'a', 'x'.repeat(41), '<script>', 'bad\u0000name']) {
    const r = await c.post('/api/auth/dev-signin', { displayName: bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.equal(r.body.error.code, 'validation_failed');
  }
  const extra = await c.post('/api/auth/dev-signin', { displayName: 'Valid Name', admin: true });
  assert.equal(extra.status, 400, 'unknown keys are rejected so a client cannot ask for a role');
  assert.equal((await c.post('/api/auth/dev-signin', {})).status, 400);
});

test('seeded staff sign in with their roster level; normal users have none', async () => {
  const mara = t.client(); const u = await mara.signIn('Mara');
  assert.equal(u.staff, 'admin');
  assert.ok(u.caps.includes('staff.admin'));
  const dev = t.client(); const d = await dev.signIn('Dev');
  assert.equal(d.staff, 'moderator');
  assert.ok(d.caps.includes('staff.mod') && !d.caps.includes('staff.admin'));
});

test('signout clears the session; stale cookie is a guest', async () => {
  const c = t.client(); await c.signIn('Signout Person');
  const old = c.cookie;
  const r = await c.post('/api/auth/signout', {});
  assert.equal(r.status, 200);
  assert.match(r.setCookie[0], /Max-Age=0/);
  const again = t.client(); again.cookie = old;
  assert.equal((await again.get('/api/me')).body.authenticated, false, 'server-side session was deleted, not just the cookie');
});

test('sign out everywhere else keeps only the current session', async () => {
  const a = t.client(); await a.signIn('Multi Device');
  const b = t.client(); await b.signIn('Multi Device');
  const r = await a.post('/api/auth/signout-others', {});
  assert.equal(r.body.ended, 1);
  assert.equal((await b.get('/api/me')).body.authenticated, false);
  assert.equal((await a.get('/api/me')).body.authenticated, true);
});

test('simulated Google/Discord are flagged as simulation and link by email', async () => {
  const a = t.client();
  const r = await a.post('/api/auth/sim/google', { displayName: 'Gina Google', email: 'gina@example.test' });
  assert.equal(r.status, 200);
  assert.equal(r.body.simulated, true);
  assert.deepEqual(r.body.user.providers, [{ provider: 'google', simulated: true }]);
  const b = t.client();
  const again = await b.post('/api/auth/sim/google', { displayName: 'Gina Renamed', email: 'GINA@example.test' });
  assert.equal(again.body.user.id, r.body.user.id, 'same email, same simulated subject');
  assert.equal((await t.client().post('/api/auth/sim/twitter', { displayName: 'Nope Nope' })).status, 404);
  const prov = await t.client().get('/api/auth/providers');
  assert.equal(prov.body.providers.find((p) => p.id === 'patreon').available, false);
});

test('session cookie is not enough without matching CSRF token when one is sent; origin must match', async () => {
  const c = t.client(); await c.signIn('Csrf Person');
  const bad = await c.post('/api/lfg', { kind: 'Looking for a game', text: 'x' }, { headers: { 'x-csrf-token': 'wrong' } });
  assert.equal(bad.status, 403); assert.equal(bad.body.error.code, 'bad_csrf');
  const ok = await c.post('/api/lfg', { kind: 'Looking for a game', text: 'hello csrf' });
  assert.equal(ok.status, 200);
  const cross = await c.post('/api/lfg', { kind: 'Looking for a game', text: 'evil' }, { headers: { origin: 'http://evil.example' } });
  assert.equal(cross.status, 403); assert.equal(cross.body.error.code, 'bad_origin');
  const same = await c.post('/api/lfg', { kind: 'Looking for a game', text: 'same origin' }, { headers: { origin: t.base } });
  assert.equal(same.status, 200);
});

test('request hygiene: 401, 404, 405, 415, 400, 413', async () => {
  const g = t.client();
  assert.equal((await g.get('/api/characters')).status, 401);
  assert.equal((await g.get('/api/characters')).body.error.code, 'unauthenticated');
  assert.equal((await g.get('/api/nope')).status, 404);
  assert.equal((await g.raw('DELETE', '/api/health')).status, 405);
  const c = t.client(); await c.signIn('Hygiene Person');
  assert.equal((await c.raw('POST', '/api/lfg', { rawBody: 'a=b', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 415);
  assert.equal((await c.raw('POST', '/api/lfg', { rawBody: '{bad json', headers: { 'content-type': 'application/json' } })).status, 400);
  const big = await c.raw('POST', '/api/lfg', { rawBody: JSON.stringify({ kind: 'Looking for a game', text: 'x'.repeat(300 * 1024) }), headers: { 'content-type': 'application/json' } });
  assert.equal(big.status, 413); assert.equal(big.body.error.code, 'payload_too_large');
  for (const r of [await g.get('/api/characters'), await g.get('/api/nope')]) assert.ok(r.body.error.code && r.body.error.message);
});

test('Patreon is a stub: not available', async () => {
  const c = t.client(); await c.signIn('Patreon Person');
  const r = await c.post('/api/patreon/link', {});
  assert.equal(r.status, 501); assert.equal(r.body.error.code, 'not_available');
  assert.equal((await t.client().get('/api/patreon/status')).body.available, false);
});

test('account: update name (unique), storage summary', async () => {
  const a = t.client(); await a.signIn('Acct One'); const b = t.client(); await b.signIn('Acct Two');
  const clash = await b.patch('/api/account', { displayName: 'acct one' });
  assert.equal(clash.status, 409); assert.equal(clash.body.error.code, 'name_taken');
  const ok = await b.patch('/api/account', { displayName: 'Acct Three' });
  assert.equal(ok.body.user.displayName, 'Acct Three');
  const acct = await b.get('/api/account');
  assert.equal(acct.body.patreon.available, false);
  assert.ok('characters' in acct.body.storage);
});

test('notification list and read flags are per user', async () => {
  const a = t.client(); await a.signIn('Notif One'); const b = t.client(); await b.signIn('Notif Two');
  const list = await a.get('/api/notifications');
  assert.equal(list.status, 200); assert.equal(list.body.unread, 0);
  assert.equal((await b.post('/api/notifications/ntf_nope/read', {})).status, 404);
});

test('static: index, SPA fallback for client routes, no traversal, missing assets 404', async () => {
  const c = t.client();
  assert.match((await c.get('/')).text, /<h1>app<\/h1>/);
  assert.match((await c.get('/games/abc')).text, /<h1>app<\/h1>/);
  assert.equal((await c.get('/missing.js')).status, 404);
  assert.equal((await c.get('/..%2fsecret.txt')).status, 404);
  assert.equal((await c.get('/%2e%2e/secret.txt')).status, 404);
  const sock = await fetch(t.base + '/../secret.txt');
  assert.notEqual(await sock.text(), 'top secret');
  assert.equal((await c.get('/.git/config')).status, 404);
  const etag = (await c.get('/app.js')).headers.get('etag');
  assert.equal((await c.get('/app.js', { headers: { 'if-none-match': etag } })).status, 304);
});

test('405 carries an Allow header', async () => {
  const r = await t.client().raw('DELETE', '/api/health');
  assert.equal(r.status, 405);
  assert.equal(r.headers.get('allow'), 'GET');
});
