// v0.5.20: a normal start has no sample accounts and no developer or pretend sign-in. People sign in with a name and a password, or with
// Google or Discord once keys are set. The owner's own account becomes the first Admin with the one-time setup code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { startApp, until } from './helpers.js';
import { createApp } from '../../server/app.js';
import { hashPassword, verifyPassword, passwordProblem } from '../../server/passwords.js';

const normal = (opts = {}) => startApp({ devAuth: false, samples: false, ...opts });
const PW = 'correct horse battery';
const signup = async (t, name, password = PW) => { const c = t.client(); const r = await c.post('/api/auth/signup', { displayName: name, password }); if (r.status === 200) { c.csrf = r.body.user.csrf; c.user = r.body.user; } return { c, r }; };

test('a normal start is empty of people: no sample accounts, games or staff history, and no developer or pretend sign-in', async () => {
  const t = await normal();
  try {
    const db = t.app.db; const n = (table) => db.get(`SELECT COUNT(*) AS n FROM ${table}`).n;
    for (const table of ['users', 'identities', 'games', 'game_members', 'characters', 'tickets', 'reports', 'lfg', 'audit', 'friends', 'blocks', 'sessions']) assert.equal(n(table), 0, table);
    assert.equal(db.get("SELECT COUNT(*) AS n FROM content_records WHERE id LIKE 'ctn_sample_%'").n, 0);
    // what the site itself needs is there
    assert.ok(n('pages') > 0 && n('links') > 0 && n('icons') > 0 && n('slots') > 0 && n('rulebook_sections') > 0 && n('compendium_official') > 0);
    const g = t.client();
    assert.equal((await g.post('/api/auth/dev-signin', { displayName: 'Mara' })).status, 404);
    assert.equal((await g.post('/api/auth/dev-signin', { displayName: 'Anyone' })).status, 404);
    for (const p of ['google', 'discord']) assert.equal((await g.post(`/api/auth/sim/${p}`, { displayName: 'Anyone' })).status, 404, 'the pretend sign-in is gone');
    assert.equal((await g.post('/api/dev/clock', { advanceMs: 1000 })).status, 401);
    const h = (await g.get('/api/health')).body; assert.equal(h.devAuth, false); assert.equal(h.simulation, false);
    assert.deepEqual((await g.get('/api/auth/providers')).body.providers, [{ id: 'password', available: true }, { id: 'google', available: false, reason: 'Not set up yet.' }, { id: 'discord', available: false, reason: 'Not set up yet.' }, { id: 'patreon', available: false, reason: 'Patreon linking is not available yet.' }]);
    assert.equal((await g.get('/api/games')).body.games.length, 0);
  } finally { await t.stop(); }
});

test('no environment setting turns the developer sign-in or the samples on; only the code that builds the app can, and never in production', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvtt-env-')); const saved = { ...process.env };
  const make = async (opts) => { const a = await createApp({ dbFile: ':memory:', publicDir: dir, quiet: true, tickMs: 0, ...opts }); const out = [a.config.devAuth, a.config.samples, a.db.get('SELECT COUNT(*) AS n FROM users').n > 0]; await a.close(); return out; };
  try {
    delete process.env.NODE_ENV; process.env.LYRIANVTT_DEV_AUTH = '1'; process.env.LYRIANVTT_TEST_MODE = '1'; process.env.LYRIANVTT_SAMPLES = '1';
    assert.deepEqual(await make({}), [false, false, false]);
    assert.deepEqual(await make({ samples: true }), [false, false, false], 'samples never come without the developer sign-in');
    assert.deepEqual(await make({ devAuth: 'yes', samples: 1 }), [false, false, false], 'only the value true');
    assert.deepEqual(await make({ devAuth: true, samples: true }), [true, true, true]);
    process.env.NODE_ENV = 'production';
    assert.deepEqual(await make({ devAuth: true, samples: true }), [false, false, false]);
  } finally { for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('passwords are stored only as a salted scrypt hash, and a miss costs the same work as a wrong password', async () => {
  const a = await hashPassword(PW), b = await hashPassword(PW);
  assert.match(a, /^scrypt\$15\$8\$3\$[\w-]{22}\$[\w-]{86}$/); assert.notEqual(a, b, 'a new salt each time'); assert.ok(!a.includes(PW));
  assert.equal(await verifyPassword(PW, a), true); assert.equal(await verifyPassword(PW + 'x', a), false); assert.equal(await verifyPassword(PW, null), false); assert.equal(await verifyPassword(PW, 'scrypt$99$8$3$aa$bb'), false);
  assert.equal(passwordProblem('short'), 'Use at least 10 characters.'); assert.equal(passwordProblem('aaaaaaaaaaaa'), 'Use more than a few different characters.');
  assert.equal(passwordProblem('x'.repeat(129)), 'Use at most 128 characters.'); assert.equal(passwordProblem('my name is Kode ok', 'Kode'), 'Do not use your name in the password.'); assert.equal(passwordProblem(PW, 'Kode'), null);
});

test('sign up, sign in, sign out; a taken name, a weak password and a wrong password are refused without saying which names exist', async () => {
  const t = await normal();
  try {
    const { c, r } = await signup(t, 'Kode Forger'); assert.equal(r.status, 200, r.text);
    assert.equal(r.body.user.displayName, 'Kode Forger'); assert.equal(r.body.user.staff, null); assert.equal(r.body.user.nameSignIn, true); assert.deepEqual(r.body.user.providers, [{ provider: 'name', simulated: false }]);
    assert.match(r.setCookie.join(';'), /lvtt_sid=[\w-]{20,}; HttpOnly; SameSite=Lax/);
    const row = t.app.db.get('SELECT * FROM credentials'); assert.match(row.hash, /^scrypt\$/); assert.doesNotMatch(JSON.stringify(t.app.db.all('SELECT * FROM users')) + row.hash, /correct horse/);
    assert.equal((await c.get('/api/me')).body.authenticated, true);
    // refused sign-ups
    for (const [body, status, code] of [[{ displayName: 'Kode Forger', password: PW }, 409, 'name_taken'], [{ displayName: 'kode  forger', password: PW }, 409, 'name_taken'], [{ displayName: 'Other', password: 'short' }, 400, 'validation_failed'],
      [{ displayName: 'Other', password: 'I am Other today' }, 400, 'validation_failed'], [{ displayName: 'x', password: PW }, 400, 'validation_failed'], [{ displayName: 'Other', password: PW, staff: 'admin' }, 400, 'validation_failed'], [{ displayName: 'Other' }, 400, 'validation_failed']]) {
      const x = await t.client().post('/api/auth/signup', body); assert.equal(x.status, status, JSON.stringify(body) + x.text); if (status === 409) assert.equal(x.body.error.code, code);
    }
    assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM users').n, 1);
    // sign in: any spelling of the name; wrong password and unknown name answer alike
    await c.post('/api/auth/signout'); assert.equal((await c.get('/api/me')).body.authenticated, false);
    const wrong = await t.client().post('/api/auth/signin', { displayName: 'Kode Forger', password: 'not the password' }), nobody = await t.client().post('/api/auth/signin', { displayName: 'Nobody Here', password: PW });
    assert.equal(wrong.status, 401); assert.deepEqual(wrong.body, nobody.body); assert.equal(wrong.body.error.code, 'bad_credentials'); assert.equal(wrong.setCookie.length, 0);
    const back = t.client(); const ok = await back.post('/api/auth/signin', { displayName: 'KODE forger', password: PW }); assert.equal(ok.status, 200, ok.text); assert.equal(ok.body.user.id, r.body.user.id);
    // a sample name has no account here
    assert.equal((await t.client().post('/api/auth/signin', { displayName: 'Mara', password: PW })).status, 401);
  } finally { await t.stop(); }
});

test('ten wrong passwords lock that name for a while, for the right password too; another name is unaffected', async () => {
  const t = await normal();
  try {
    await signup(t, 'Locked Lia'); await signup(t, 'Free Finn');
    for (let i = 0; i < 10; i++) assert.equal((await t.client().post('/api/auth/signin', { displayName: 'Locked Lia', password: `wrong guess ${i}` })).status, 401);
    const r = await t.client().post('/api/auth/signin', { displayName: 'locked lia', password: PW }); assert.equal(r.status, 429); assert.equal(r.headers.get('retry-after'), '900');
    assert.equal((await t.client().post('/api/auth/signin', { displayName: 'Free Finn', password: PW })).status, 200);
  } finally { await t.stop(); }
});

test('changing the password needs the current one, refuses a weak one, and signs every other device out', async () => {
  const t = await normal();
  try {
    const { c } = await signup(t, 'Changer'); const other = t.client(); const o = await other.post('/api/auth/signin', { displayName: 'Changer', password: PW }); other.csrf = o.body.user.csrf;
    assert.equal((await t.client().post('/api/account/password', { current: PW, next: 'a brand new phrase' })).status, 401);
    assert.equal((await c.post('/api/account/password', { next: 'a brand new phrase' })).status, 403); assert.equal((await c.post('/api/account/password', { current: 'nope nope nope', next: 'a brand new phrase' })).status, 403);
    assert.equal((await c.post('/api/account/password', { current: PW, next: 'short' })).status, 400);
    assert.deepEqual((await c.post('/api/account/password', { current: PW, next: 'a brand new phrase' })).body, { ok: true, ended: 1 });
    assert.equal((await other.get('/api/me')).body.authenticated, false); assert.equal((await c.get('/api/me')).body.authenticated, true);
    assert.equal((await t.client().post('/api/auth/signin', { displayName: 'Changer', password: PW })).status, 401); assert.equal((await t.client().post('/api/auth/signin', { displayName: 'Changer', password: 'a brand new phrase' })).status, 200);
    // deleting the account removes the password with it
    assert.equal((await c.raw('DELETE', '/api/account', { body: { confirm: true } })).status, 200);
    assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM credentials').n, 0); assert.equal((await t.client().post('/api/auth/signin', { displayName: 'Changer', password: 'a brand new phrase' })).status, 401);
  } finally { await t.stop(); }
});

test('the first Admin: the setup code makes one signed-in account the Admin, once; a wrong code does nothing; the browser is never sent the code', async () => {
  const t = await normal();
  try {
    const code = t.app.adminSetupCode; assert.match(code, /^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
    assert.equal((await t.client().post('/api/auth/claim-admin', { code })).status, 401, 'signed-in accounts only');
    const { c: owner, r } = await signup(t, 'Site Owner'); const { c: other } = await signup(t, 'Someone Else');
    assert.equal(r.body.user.adminSetup, true); assert.doesNotMatch(JSON.stringify((await owner.get('/api/me')).body) + JSON.stringify((await owner.get('/api/health')).body), new RegExp(code));
    assert.equal((await owner.patch('/api/staff/world-map/sightings', { votesToClear: 5 })).status, 403);
    const bad = await other.post('/api/auth/claim-admin', { code: 'AAAAA-BBBBB-CCCCC-DDDDD' }); assert.equal(bad.status, 403); assert.equal(bad.body.error.code, 'bad_code');
    assert.equal((await other.post('/api/auth/claim-admin', { code, level: 'admin' })).status, 400);
    const ok = await owner.post('/api/auth/claim-admin', { code: ` ${code.toLowerCase()} ` }); assert.equal(ok.status, 200, ok.text);
    assert.equal(ok.body.user.staff, 'admin'); assert.ok(ok.body.user.caps.includes('staff.admin')); assert.equal(ok.body.user.adminSetup, false);
    assert.equal((await owner.get('/api/me')).body.user.staff, 'admin'); assert.equal((await owner.patch('/api/staff/world-map/sightings', { votesToClear: 5 })).status, 200);
    // used once
    const again = await other.post('/api/auth/claim-admin', { code }); assert.equal(again.status, 409); assert.equal(again.body.error.code, 'admin_exists');
    assert.equal(t.app.adminSetupCode, null); assert.equal((await other.get('/api/me')).body.user.staff, null);
    assert.equal(t.app.db.get("SELECT COUNT(*) AS n FROM audit WHERE action = 'Became the first Admin with the setup code' AND who_name = 'Site Owner'").n, 1);
  } finally { await t.stop(); }
});

test('twenty wrong setup codes void the code until the next start', async () => {
  const t = await normal({ rateLimit: false });
  try {
    const code = t.app.adminSetupCode; const { c } = await signup(t, 'Guesser');
    // the per-address limit is always on for this route: five tries in ten minutes
    for (let i = 0; i < 5; i++) assert.equal((await c.post('/api/auth/claim-admin', { code: 'WRONG-WRONG-WRONG-WRONG' })).status, 403);
    assert.equal((await c.post('/api/auth/claim-admin', { code })).status, 429);
    t.app.adminSetupTries = 19; t.app.rateLimit = () => {};
    assert.equal((await c.post('/api/auth/claim-admin', { code: 'WRONG-WRONG-WRONG-WRONG' })).status, 403);
    assert.equal((await c.post('/api/auth/claim-admin', { code })).status, 403, 'the real code no longer works');
  } finally { await t.stop(); }
});

// ---- Google and Discord against a stand-in provider on this computer
function standIn() {
  const seen = []; let user = { sub: 'g-1001', name: 'Greta <b>Gold</b> ✨' }; let tokenOk = true;
  const srv = http.createServer((req, res) => {
    let body = ''; req.on('data', (d) => { body += d; }); req.on('end', () => {
      seen.push({ url: req.url, method: req.method, body, auth: req.headers.authorization });
      res.setHeader('content-type', 'application/json');
      if (req.url === '/token') { if (!tokenOk) { res.statusCode = 400; return res.end('{"error":"invalid_grant"}'); } return res.end(JSON.stringify({ access_token: 'tok-abc', token_type: 'Bearer' })); }
      if (req.url === '/user') return res.end(JSON.stringify(user));
      res.statusCode = 404; res.end('{}');
    });
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => { const base = `http://127.0.0.1:${srv.address().port}`;
    resolve({ seen, base, close: () => new Promise((r) => srv.close(r)), setUser: (u) => { user = u; }, setTokenOk: (v) => { tokenOk = v; }, opts: (id = 'client-1') => ({ id, secret: 'shh-secret', authUrl: `${base}/authorize`, tokenUrl: `${base}/token`, userUrl: `${base}/user` }) }); }));
}
const hop = (base, p, cookie) => fetch(base + p, { redirect: 'manual', headers: cookie ? { cookie } : {} });
const cookieOf = (res, name) => (res.headers.getSetCookie().find((c) => c.startsWith(name + '=')) || '').split(';')[0];

test('Google sign-in: off without keys; with keys the browser is sent out and back, and only a matching, unused reply signs anyone in', async () => {
  const p = await standIn(); const t = await normal({ oauth: { google: p.opts() } });
  try {
    { const off = await hop(t.base, '/api/auth/oauth/discord/start'); assert.equal(off.status, 404, 'no keys, no sign-in'); assert.equal((await off.json()).error.code, 'not_available'); }
    assert.equal((await hop(t.base, '/api/auth/oauth/patreon/start')).status, 404); assert.equal((await hop(t.base, '/api/auth/oauth/__proto__/start')).status, 404);
    assert.deepEqual((await t.client().get('/api/auth/providers')).body.providers[1], { id: 'google', available: true });
    const start = await hop(t.base, '/api/auth/oauth/google/start'); assert.equal(start.status, 302);
    const to = new URL(start.headers.get('location')); const q = Object.fromEntries(to.searchParams);
    assert.equal(to.origin + to.pathname, `${p.base}/authorize`);
    assert.deepEqual({ response_type: q.response_type, client_id: q.client_id, scope: q.scope, redirect_uri: q.redirect_uri, m: q.code_challenge_method }, { response_type: 'code', client_id: 'client-1', scope: 'openid profile', redirect_uri: `${t.base}/api/auth/oauth/google/callback`, m: 'S256' });
    assert.ok(q.state.length >= 30 && q.code_challenge.length === 43); assert.ok(!start.headers.get('location').includes('shh-secret'));
    const oc = cookieOf(start, 'lvtt_oauth'); assert.match(start.headers.getSetCookie()[0], /HttpOnly; SameSite=Lax; Path=\/api\/auth\/oauth; Max-Age=600/);
    // replies that must not sign anyone in
    for (const [path_, cookie] of [[`/api/auth/oauth/google/callback?code=abc&state=${q.state}`, null], [`/api/auth/oauth/google/callback?code=abc&state=wrong`, oc], [`/api/auth/oauth/google/callback?state=${q.state}&error=access_denied`, oc], [`/api/auth/oauth/google/callback?code=abc`, oc]]) {
      const r = await hop(t.base, path_, cookie); assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/#/signin?problem=provider'); assert.equal(cookieOf(r, 'lvtt_sid'), '', path_);
    }
    assert.equal(p.seen.length, 0, 'the provider is not called for a reply that does not match');
    // the real reply
    const done = await hop(t.base, `/api/auth/oauth/google/callback?code=the-code&state=${q.state}`, oc);
    assert.equal(done.status, 302); assert.equal(done.headers.get('location'), '/'); const sid = cookieOf(done, 'lvtt_sid'); assert.match(sid, /^lvtt_sid=[\w-]{20,}$/); assert.equal(cookieOf(done, 'lvtt_oauth'), 'lvtt_oauth=');
    const sent = new URLSearchParams(p.seen[0].body);
    assert.deepEqual([p.seen[0].url, sent.get('grant_type'), sent.get('code'), sent.get('client_id'), sent.get('client_secret'), sent.get('redirect_uri')], ['/token', 'authorization_code', 'the-code', 'client-1', 'shh-secret', `${t.base}/api/auth/oauth/google/callback`]);
    assert.equal(sent.get('code_verifier').length, 64); assert.deepEqual([p.seen[1].url, p.seen[1].auth], ['/user', 'Bearer tok-abc']);
    const me = (await (await fetch(t.base + '/api/me', { headers: { cookie: sid } })).json()).user;
    assert.equal(me.displayName, 'Greta bGoldb', 'the provider\'s name is cut down to what a name may hold'); assert.deepEqual(me.providers, [{ provider: 'google', simulated: false }]); assert.equal(me.staff, null); assert.equal(me.nameSignIn, false);
    // the same Google account again is the same site account; a different one with the same name gets its own
    const again = async () => { const s = await hop(t.base, '/api/auth/oauth/google/start'); const st = new URL(s.headers.get('location')).searchParams.get('state'); const d = await hop(t.base, `/api/auth/oauth/google/callback?code=c2&state=${st}`, cookieOf(s, 'lvtt_oauth')); return (await (await fetch(t.base + '/api/me', { headers: { cookie: cookieOf(d, 'lvtt_sid') } })).json()).user; };
    assert.equal((await again()).id, me.id);
    p.setUser({ sub: 'g-2002', name: 'Greta bGoldb' }); const twin = await again(); assert.notEqual(twin.id, me.id); assert.equal(twin.displayName, 'Greta bGoldb 2');
    p.setUser({ sub: 'g-3003', name: '!!' }); assert.equal((await again()).displayName, 'Adventurer');
    // a provider that refuses the code, or sends no id, signs nobody in
    p.setTokenOk(false); const s1 = await hop(t.base, '/api/auth/oauth/google/start'); const r1 = await hop(t.base, `/api/auth/oauth/google/callback?code=x&state=${new URL(s1.headers.get('location')).searchParams.get('state')}`, cookieOf(s1, 'lvtt_oauth'));
    assert.equal(r1.headers.get('location'), '/#/signin?problem=provider'); assert.equal(cookieOf(r1, 'lvtt_sid'), '');
    p.setTokenOk(true); p.setUser({ name: 'No Id' }); const s2 = await hop(t.base, '/api/auth/oauth/google/start'); const r2 = await hop(t.base, `/api/auth/oauth/google/callback?code=x&state=${new URL(s2.headers.get('location')).searchParams.get('state')}`, cookieOf(s2, 'lvtt_oauth'));
    assert.equal(r2.headers.get('location'), '/#/signin?problem=provider'); assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM users').n, 3);
    // a Google account can add a password without a current one, then change it only with it
    const c = t.client(); c.cookie = sid; c.csrf = me.csrf;
    assert.equal((await c.post('/api/account/password', { next: PW })).status, 200); assert.equal((await c.post('/api/account/password', { next: 'another long phrase' })).status, 403);
  } finally { await t.stop(); await p.close(); }
});

test('Discord sign-in reads the id and the display name', async () => {
  const p = await standIn(); p.setUser({ id: '80351110224678912', username: 'nelly', global_name: 'Nelly' }); const t = await normal({ oauth: { discord: p.opts('disc-1') } });
  try {
    const s = await hop(t.base, '/api/auth/oauth/discord/start'); const to = new URL(s.headers.get('location')); assert.equal(to.searchParams.get('scope'), 'identify');
    const d = await hop(t.base, `/api/auth/oauth/discord/callback?code=c&state=${to.searchParams.get('state')}`, cookieOf(s, 'lvtt_oauth'));
    const me = (await (await fetch(t.base + '/api/me', { headers: { cookie: cookieOf(d, 'lvtt_sid') } })).json()).user;
    assert.equal(me.displayName, 'Nelly'); assert.deepEqual(me.providers, [{ provider: 'discord', simulated: false }]);
    assert.equal(t.app.db.get('SELECT subject, simulated FROM identities').subject, '80351110224678912');
    // a reply meant for Discord is not accepted on the Google address
    assert.equal((await hop(t.base, `/api/auth/oauth/google/callback?code=c&state=x`, cookieOf(s, 'lvtt_oauth'))).status, 404);
  } finally { await t.stop(); await p.close(); }
});

test('a database from an older version: at a normal start every sample, pretend and test-seat account is removed, real accounts and site pages stay', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvtt-old-')); const file = path.join(dir, 'old.db'); const pub = path.join(dir, 'p'); fs.mkdirSync(pub); fs.writeFileSync(path.join(pub, 'index.html'), 'x');
  const open = (opts) => createApp({ dbFile: file, publicDir: pub, quiet: true, tickMs: 0, rateLimit: false, autoBackup: false, ...opts });
  try {
    // an old-style database: samples, a pretend Google account with a character, and a page the sample Admin edited
    let app = await open({ devAuth: true, samples: true }); await app.listen(0); const base = `http://127.0.0.1:${app.port}`;
    const { Client } = await import('./helpers.js'); const mara = new Client(base); await mara.signIn('Mara'); const tester = new Client(base); await tester.signIn('Tester Tom');
    assert.equal((await tester.post('/api/characters', { name: 'Throwaway', main: { Power: 3, Focus: 3, Agility: 3, Toughness: 3 } })).status, 200);
    app.db.run("INSERT INTO users (id, display_name, name_key, created_at) VALUES ('usr_simg', 'Sim Gina', 'sim gina', 1)"); app.db.run("INSERT INTO identities (id, user_id, provider, subject, simulated, created_at) VALUES ('idn_simg', 'usr_simg', 'google', 'abc', 1, 1)");
    const up = await mara.upload('slot', (await import('./helpers.js')).PNG_1x1); assert.equal(up.status, 200, up.text);
    const pages = app.db.get('SELECT COUNT(*) AS n FROM pages').n, assets = app.db.get('SELECT COUNT(*) AS n FROM assets').n; assert.ok(app.db.get('SELECT COUNT(*) AS n FROM users').n >= 14);
    await app.close();
    // the new version, normal start, with one real account already there
    app = await open({}); const db = app.db; const n = (sql) => db.get(sql).n;
    assert.equal(n('SELECT COUNT(*) AS n FROM users WHERE deleted_at IS NULL'), 0, 'no account can be signed in to');
    assert.equal(n('SELECT COUNT(*) AS n FROM identities'), 0); assert.equal(n('SELECT COUNT(*) AS n FROM sessions'), 0);
    for (const table of ['games', 'game_members', 'characters', 'tickets', 'reports', 'lfg', 'audit', 'friends', 'blocks']) assert.equal(n(`SELECT COUNT(*) AS n FROM ${table}`), 0, table);
    assert.equal(n("SELECT COUNT(*) AS n FROM users WHERE display_name IN ('Mara','Dev','Sol','Rook','Tester Tom','Sim Gina')"), 0, 'no sample name is left anywhere');
    assert.equal(n("SELECT COUNT(*) AS n FROM content_records WHERE id LIKE 'ctn_sample_%'"), 0);
    assert.equal(n('SELECT COUNT(*) AS n FROM pages'), pages); assert.equal(n('SELECT COUNT(*) AS n FROM assets'), assets, 'a picture staff put on the site stays');
    assert.match(app.adminSetupCode, /^[A-Z2-9]{5}-/, 'with the sample Admin gone, the setup code is offered');
    assert.ok(fs.readdirSync(path.join(dir, 'backups')).some((f) => /before-removing-test-accounts/.test(f)), 'a copy of the database as it was is kept');
    await app.listen(0); const c = new Client(`http://127.0.0.1:${app.port}`);
    assert.equal((await c.post('/api/auth/signup', { displayName: 'Mara', password: PW })).status, 200, 'a freed name can be taken by a real person');
    await app.close();
    // the next normal start removes nothing more: the real account stays
    app = await open({}); assert.equal(app.db.get("SELECT COUNT(*) AS n FROM users WHERE deleted_at IS NULL AND display_name = 'Mara'").n, 1); await app.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('npm start is the normal start and prints the setup code; the test start is a separate file that says what it is', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvtt-start-')); const NODE = ['--disable-warning=ExperimentalWarning'];
  const run = async (entry, file) => { const child = spawn(process.execPath, [...NODE, entry], { env: { ...process.env, PORT: '0', LYRIANVTT_DB: path.join(dir, file), LYRIANVTT_DEV_AUTH: '1', LYRIANVTT_AUTO_BACKUP: 'off' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
    const m = await until(() => /listening on (http:\/\/[\d.]+:\d+)/.exec(out), 15000); assert.ok(m, out);
    await until(() => /setup code|TEST START/.test(out), 3000);
    const health = await (await fetch(m[1] + '/api/health')).json(); const dev = await fetch(m[1] + '/api/auth/dev-signin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"displayName":"Mara"}' });
    child.kill('SIGTERM'); await new Promise((r) => child.on('exit', r)); return { out, health, dev: dev.status }; };
  try {
    const n = await run('server/index.js', 'n.db');
    assert.equal(n.health.devAuth, false); assert.equal(n.dev, 404, 'LYRIANVTT_DEV_AUTH=1 does nothing'); assert.match(n.out, /No Admin account exists yet[\s\S]*\n {4}[A-Z2-9]{5}(-[A-Z2-9]{5}){3}\n/); assert.doesNotMatch(n.out, /Dev sign-in|TEST START/);
    const t = await run('tests/support/server.mjs', 't.db');
    assert.equal(t.health.devAuth, true); assert.equal(t.dev, 200); assert.match(t.out, /TEST START: the developer sign-in and the sample accounts are ON/); assert.doesNotMatch(t.out, /setup code/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
