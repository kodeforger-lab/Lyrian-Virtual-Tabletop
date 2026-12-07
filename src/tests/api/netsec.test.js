// Network and web hardening (v0.2.12): who may talk to the server, how fast, and what the downloader will accept from the feed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp, makeTable, openSse, until, unique } from './helpers.js';
import { hostAllowed, SECURITY_HEADERS } from '../../server/app.js';
import { makeFeed, bump } from './feed-stub.js';
import { pullVersion } from '../../server/official-sync.js';

// A request with the exact Host and headers we choose (fetch would not let us lie about them).
const send = (t, method, p, { host, headers = {}, cookie, body } = {}) => new Promise((resolve, reject) => {
  const data = body === undefined ? undefined : JSON.stringify(body);
  const h = { ...(host ? { host } : {}), ...(cookie ? { cookie } : {}), ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}), ...headers };
  const r = http.request({ host: '127.0.0.1', port: t.app.port, method, path: p, headers: h }, (res) => {
    let text = ''; res.on('data', (c) => { text += c; });
    res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch { /* not json */ } resolve({ status: res.statusCode, headers: res.headers, text, body: json }); });
  });
  r.on('error', reject); if (data) r.write(data); r.end();
});

test('a page on another site cannot reach the app through a name that points at 127.0.0.1 (DNS rebinding)', async () => {
  const t = await startApp();
  try {
    const evil = `evil.example:${t.app.port}`;
    const users = () => t.app.db.get('SELECT COUNT(*) AS n FROM users').n;
    const before = users();
    for (const p of ['/api/health', '/', '/app.js']) assert.equal((await send(t, 'GET', p, { host: evil })).status, 421, p);
    // the attack itself: sign in as the seeded staff Admin, with an Origin that matches the lying Host so the old same-origin check would pass
    const r = await send(t, 'POST', '/api/auth/dev-signin', { host: evil, headers: { origin: `http://${evil}` }, body: { displayName: 'Mara' } });
    assert.equal(r.status, 421); assert.equal(r.body.error.code, 'bad_host'); assert.equal(r.headers['set-cookie'], undefined);
    assert.equal(users(), before, 'no account was touched');
    // look-alikes and odd shapes are refused too
    for (const h of ['localhost.evil.example', '127.0.0.1.evil.example', 'localhost@evil.example', 'evil.example/localhost', 'localhost:80:80', 'local host', '[::1', 'xn--localhost.example', `evil.example:${t.app.port}`]) {
      assert.equal((await send(t, 'GET', '/api/health', { host: h })).status, 421, h);
    }
    // our own names are fine
    for (const h of [`localhost:${t.app.port}`, `127.0.0.1:${t.app.port}`, `[::1]:${t.app.port}`, `LOCALHOST:${t.app.port}`, 'localhost']) {
      assert.equal((await send(t, 'GET', '/api/health', { host: h })).status, 200, h);
    }
  } finally { await t.stop(); }
});

test('hosting can add its own name with allowedHosts, and only that name', async () => {
  const t = await startApp({ allowedHosts: ['VTT.Example.com'] });
  try {
    assert.equal((await send(t, 'GET', '/api/health', { host: 'vtt.example.com' })).status, 200);
    assert.equal((await send(t, 'GET', '/api/health', { host: 'vtt.example.com:443' })).status, 200);
    assert.equal((await send(t, 'GET', '/api/health', { host: 'other.example.com' })).status, 421);
  } finally { await t.stop(); }
  assert.equal(hostAllowed(undefined), true, 'plain tools that send no Host are not a rebinding page');
  assert.equal(hostAllowed('localhost:8787'), true); assert.equal(hostAllowed('evil.example'), false); assert.equal(hostAllowed(''), false);
});

test('a change asked for by another site is refused even when it carries no Origin', async () => {
  const t = await startApp();
  try {
    const c = t.client(); await c.signIn(unique('Cs'));
    const url = '/api/auth/signout-others';
    for (const site of ['cross-site', 'same-site']) {
      const r = await send(t, 'POST', url, { cookie: c.cookie, headers: { 'sec-fetch-site': site, 'x-csrf-token': c.csrf } });
      assert.equal(r.status, 403, site); assert.equal(r.body.error.code, 'bad_origin');
    }
    assert.equal((await send(t, 'POST', url, { cookie: c.cookie, headers: { 'sec-fetch-site': 'same-origin', 'x-csrf-token': c.csrf } })).status, 200);
    assert.equal((await send(t, 'POST', url, { cookie: c.cookie, headers: { 'x-csrf-token': c.csrf } })).status, 200, 'tools that send nothing are unchanged');
    assert.equal((await send(t, 'GET', '/api/me', { cookie: c.cookie, headers: { 'sec-fetch-site': 'cross-site' } })).status, 200, 'reading stays possible; the browser still cannot read the answer without CORS');
  } finally { await t.stop(); }
});

test('every kind of answer carries the browser protections, and HSTS appears once cookies are secure', async () => {
  const t = await startApp();
  try {
    for (const p of ['/api/health', '/', '/app.js', '/missing.png', '/api/nothing-here']) {
      const r = await send(t, 'GET', p);
      for (const k of Object.keys(SECURITY_HEADERS)) assert.ok(r.headers[k.toLowerCase()], `${k} on ${p}`);
      assert.equal(r.headers['cross-origin-resource-policy'], 'same-origin');
      assert.equal(r.headers['strict-transport-security'], undefined, 'plain http on localhost does not send HSTS');
    }
  } finally { await t.stop(); }
  process.env.LYRIANVTT_SECURE_COOKIE = '1';
  const s = await startApp();
  try { assert.match((await send(s, 'GET', '/api/health')).headers['strict-transport-security'], /max-age=31536000/); } finally { delete process.env.LYRIANVTT_SECURE_COOKIE; await s.stop(); }
});

test('sign-ins are limited per address so nobody can flood the database with accounts', async () => {
  const t = await startApp({ rateLimit: true });
  try {
    const users = () => t.app.db.get('SELECT COUNT(*) AS n FROM users').n;
    const before = users();
    let ok = 0; let limited = null;
    for (let i = 0; i < 60 && !limited; i++) {
      const r = await t.client().post('/api/auth/dev-signin', { displayName: `Flood${i}x` });
      if (r.status === 200) ok++; else limited = r;
    }
    assert.equal(ok, 40); assert.equal(limited.status, 429); assert.ok(Number(limited.headers.get('retry-after')) >= 1);
    assert.equal(users() - before, 40, 'the refused sign-in made no account');
    assert.equal((await t.client().post('/api/auth/signup', { displayName: 'Another', password: 'a long enough phrase' })).status, 429, 'creating an account shares the limit');
    assert.equal((await t.client().post('/api/auth/signin', { displayName: 'Another', password: 'a long enough phrase' })).status, 429, 'and so does signing in with a password');
  } finally { await t.stop(); }
});

test('a user keeps their 20 newest sign-ins, and a sign-in ends after 90 days however busy it is', async () => {
  const t = await startApp();
  try {
    const name = unique('Many');
    const cs = [];
    for (let i = 0; i < 23; i++) { const c = t.client(); await c.signIn(name); cs.push(c); }
    const uid = cs[0].user.id;
    assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', uid).n, 20);
    assert.equal((await cs[0].get('/api/me')).body.authenticated, false, 'the oldest sign-in was ended');
    assert.equal((await cs[2].get('/api/me')).body.authenticated, false);
    assert.equal((await cs[3].get('/api/me')).body.authenticated, true);
    assert.equal((await cs[22].get('/api/me')).body.authenticated, true);
    // age the newest one past 90 days while its sliding expiry is still in the future
    t.app.db.run('UPDATE sessions SET created_at = created_at - ? WHERE user_id = ?', 91 * 24 * 3600 * 1000, uid);
    assert.equal((await cs[22].get('/api/me')).body.authenticated, false);
    assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', uid).n, 19, 'the refused one was removed');
    t.app.tick();
    assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', uid).n, 0, 'the background tick removes the rest that are past 90 days');
  } finally { await t.stop(); }
});

test('expired sign-ins are cleared by the background tick, not only when someone shows one', async () => {
  const t = await startApp();
  try {
    const c = t.client(); await c.signIn(unique('Old'));
    t.app.db.run('UPDATE sessions SET expires_at = 1 WHERE user_id = ?', c.user.id);
    t.app.tick();
    assert.equal(t.app.db.get('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', c.user.id).n, 0);
  } finally { await t.stop(); }
});

test('the whole server has a cap on live table connections, with a Retry-After', async () => {
  const t = await startApp({ maxStreams: 1 });
  try {
    const tb = await makeTable(t, { players: 1 });
    const first = await openSse(tb.gm, `${tb.base}/events`);
    assert.equal(first.status, 200);
    const second = await openSse(tb.ps[0].c, `${tb.base}/events`);
    assert.equal(second.status, 503); assert.equal(second.headers.get('retry-after'), '10'); assert.match(second.raw, /busy/);
    first.abort();
    const again = await until(async () => { const s = await openSse(tb.ps[0].c, `${tb.base}/events`); if (s.status === 200) return s; return null; }, 3000);
    assert.ok(again, 'once a connection closes there is room again'); again.abort();
  } finally { await t.stop(); }
});

// ---- the downloader and a feed that is not behaving ----
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'netsec-'));
const quick = { waitScale: 0, sleep: async () => {} };
const ver = '0.13.4';

test('the downloader never follows a redirect: it asks for manual handling, and a redirect is a refusal that is not retried', async () => {
  const out = tmp(); const seen = [];
  const feed = makeFeed({ version: ver, edit: bump });
  const fetchImpl = async (url, init) => { seen.push({ url, redirect: init && init.redirect }); if (!url.endsWith('/version/latest')) return new Response(null, { status: 302, headers: { location: 'https://evil.example/steal' } }); return feed.fetch(url, init); };
  await assert.rejects(pullVersion({ version: ver, outRoot: out, fetchImpl, ...quick }), (e) => { assert.match(e.failures[0].error, /HTTP 302/); return true; });
  assert.ok(seen.every((s) => s.redirect === 'manual'), 'every request says redirect: manual');
  assert.ok(!seen.some((s) => s.url.includes('evil.example')), 'nothing was asked of the other address');
  assert.ok(seen.length <= 20, `no retries of a redirect (${seen.length} requests)`);
  assert.deepEqual(fs.readdirSync(out), [], 'nothing left behind');
  fs.rmSync(out, { recursive: true, force: true });
});

test('one oversized reply, announced or streamed, is cut off and not retried; a feed that keeps sending hits the total cap', async () => {
  const feed = makeFeed({ version: ver, edit: bump });
  // announced by Content-Length
  let out = tmp(); let calls = 0;
  let impl = async (url, init) => { if (url.endsWith('/version/list')) { calls++; return new Response('x'.repeat(5000), { status: 200, headers: { 'content-length': '5000' } }); } return feed.fetch(url, init); };
  await assert.rejects(pullVersion({ version: ver, outRoot: out, fetchImpl: impl, maxBytes: 1000, ...quick }), (e) => { assert.match(e.failures[0].error, /too large/); return true; });
  assert.equal(calls, 1, 'asked once, not retried'); assert.deepEqual(fs.readdirSync(out), []); fs.rmSync(out, { recursive: true, force: true });
  // streamed with no Content-Length: stops reading once it is over the cap
  out = tmp(); let sent = 0; calls = 0;
  impl = async (url, init) => {
    if (!url.endsWith('/version/list')) return feed.fetch(url, init);
    calls++;
    const stream = new ReadableStream({ pull(c) { sent += 200; c.enqueue(new Uint8Array(200).fill(120)); if (sent > 1_000_000) c.close(); } });
    return new Response(stream, { status: 200 });
  };
  await assert.rejects(pullVersion({ version: ver, outRoot: out, fetchImpl: impl, maxBytes: 1000, ...quick }), (e) => { assert.match(e.failures[0].error, /too large/); return true; });
  assert.equal(calls, 1); assert.ok(sent < 20_000, `stopped reading after ${sent} bytes`); fs.rmSync(out, { recursive: true, force: true });
  // total cap across the whole roll-in
  out = tmp();
  await assert.rejects(pullVersion({ version: ver, outRoot: out, fetchImpl: feed.fetch, maxTotalBytes: 50_000, ...quick }), (e) => { assert.match(e.message, /refusing requests|stopped|Nothing was changed/i); return true; });
  assert.deepEqual(fs.readdirSync(out), [], 'no partial copy'); fs.rmSync(out, { recursive: true, force: true });
});

test('a list that asks for far more records than a real version has stops the roll-in before the one-by-one requests start', async () => {
  const out = tmp(); const feed = makeFeed({ version: ver, edit: bump });
  await assert.rejects(pullVersion({ version: ver, outRoot: out, fetchImpl: feed.fetch, maxDetailRequests: 10, ...quick }), (e) => { assert.match(e.message, /far more than/); assert.match(e.message, /Nothing was changed/); return true; });
  assert.ok(!feed.asked.some((u) => /\/(class|item|monster|race|ancestry)\//.test(u)), 'no record was requested');
  assert.deepEqual(fs.readdirSync(out), []); fs.rmSync(out, { recursive: true, force: true });
});
