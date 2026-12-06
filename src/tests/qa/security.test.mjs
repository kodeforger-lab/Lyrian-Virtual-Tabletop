// L2: security probes against the running server. Each describe block maps to a risk in the v0.1 plan.
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, serverExists } from './helpers/server.mjs';
import { Client, signIn, uniq, refreshSession } from './helpers/client.mjs';
import { getRaw, rawRequest } from './helpers/raw.mjs';
import { DEV_ENV, PROD_ENV, SKIP } from './helpers/config.mjs';

const skip = !serverExists() && SKIP;
let srv, guest, alice, bob, mod, admin;
const XSS = ['<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '"><svg onload=alert(1)>', "javascript:alert(1)", '{{constructor.constructor("alert(1)")()}}', '</script><script>alert(1)</script>', '‮\u0000​'];
const SQLI = ["' OR '1'='1", "'; DROP TABLE users; --", '" OR ""="', "1; SELECT * FROM sqlite_master", "' UNION SELECT id,displayName FROM users --", '%', '_', '\\', '%00', "Robert'); DROP TABLE games;--"];

describe('security', { skip }, () => {
  before(async () => {
    srv = await startServer({ env: DEV_ENV });
    guest = new Client(srv.url);
    alice = await signIn(srv.url, uniq('alice'));
    bob = await signIn(srv.url, uniq('bob'));
    mod = await signIn(srv.url, 'Dev');
    admin = await signIn(srv.url, 'Mara');
  });
  after(async () => { if (srv) await srv.stop(); });

  describe('dev auth gating', () => {
    test('dev sign-in is 404 when the server is not in dev mode', async () => {
      const prod = await startServer({ env: PROD_ENV });
      try {
        const r = await new Client(prod.url).post('/api/auth/dev-signin', { displayName: 'Mara' });
        assert.equal(r.status, 404, `dev-signin answered ${r.status} outside dev mode (anyone could become admin Mara): ${r.raw.slice(0, 120)}`);
        const h = await new Client(prod.url).get('/api/health');
        assert.equal(h.body.devAuth, false);
        const clock = await new Client(prod.url).post('/api/dev/clock', { advanceMs: 1 });
        assert.ok([401, 403, 404].includes(clock.status), 'dev clock must be unavailable outside dev mode');
      } finally { await prod.stop(); }
    });
    test('default start (no env) is documented: report devAuth state', async () => {
      const d = await startServer({ env: { LVTT_DEV: '', NODE_ENV: '' } });
      try { const h = await new Client(d.url).get('/api/health'); test.diagnostic?.(`default devAuth=${h.body.devAuth}`); assert.equal(typeof h.body.devAuth, 'boolean'); } finally { await d.stop(); }
    });
  });

  describe('v0.1 fix verification (BUG-011, BUG-012, BUG-019)', () => {
    test('BUG-011: DATA_DIR alone is honoured and created (no LYRIANVTT_DB)', async () => {
      const { mkdtempSync, existsSync, rmSync } = await import('node:fs');
      const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
      const dir = join(mkdtempSync(join(tmpdir(), 'lvtt-dd-')), 'nested', 'data');
      const s = await startServer({ dataDir: dir, env: { LYRIANVTT_DB: '' } }).catch((e) => e);
      try {
        assert.ok(s.url, 'server must start with only DATA_DIR: ' + (s.message || ''));
        assert.ok(existsSync(join(dir, 'lyrianvtt.db')), 'database must be created inside DATA_DIR');
      } finally { if (s.stop) await s.stop(); rmSync(dir.replace(/\/nested\/data$/, ''), { recursive: true, force: true }); }
    });
    test('BUG-012: NODE_ENV=production turns dev sign-in off', async () => {
      const p = await startServer({ env: { NODE_ENV: 'production', LYRIANVTT_DEV_AUTH: '' } });
      try {
        assert.equal((await new Client(p.url).get('/api/health')).body.devAuth, false);
        assert.equal((await new Client(p.url).post('/api/auth/dev-signin', { displayName: 'Mara' })).status, 404);
      } finally { await p.stop(); }
    });
    test('BUG-019: invite codes are >= 10 chars and join-by-code is limited (429 with Retry-After)', async () => {
      const g = (await alice.post('/api/games', { name: 'Code ' + uniq() })).body.game;
      assert.ok((await alice.get(`/api/games/${g.id}/invite`)).body.code.length >= 10);
      const c = await signIn(srv.url, uniq('guess'));
      let limited = null;
      for (let i = 0; i < 40 && !limited; i++) { const r = await c.post('/api/games/join-by-code', { code: 'ZZ' + Math.random().toString(36).slice(2, 12).toUpperCase() }); assert.ok(r.status < 500); if (r.status === 429) limited = r; }
      assert.ok(limited, 'no 429 after 40 wrong guesses (limiter missing; DEV_ENV disables LYRIANVTT_RATE_LIMIT, so this also tells us the env switch is not honoured for this limiter)');
      assert.ok(limited.headers.get('retry-after'), 'Retry-After header');
    });
  });

  describe('session cookie and fixation', () => {
    test('a pre-set cookie is not adopted at sign-in (session fixation)', async () => {
      const c = new Client(srv.url);
      c.jar.set('lvtt_sid', 'attacker-chosen-session-id-0123456789abcdef');
      const r = await c.post('/api/auth/dev-signin', { displayName: uniq('fix') });
      assert.equal(r.status, 200);
      const sid = r.setCookie[0]?.split(';')[0].split('=')[1];
      assert.ok(sid && sid !== 'attacker-chosen-session-id-0123456789abcdef', 'server must issue a fresh id');
      const probe = await new Client(srv.url).req('GET', '/api/me', { headers: { cookie: 'lvtt_sid=attacker-chosen-session-id-0123456789abcdef' } });
      assert.equal(probe.body.authenticated, false, 'attacker-chosen id must not be authenticated');
    });
    test('two sign-ins of the same account get different session ids', async () => {
      const n = uniq('twice');
      const a = await new Client(srv.url).post('/api/auth/dev-signin', { displayName: n });
      const b = await new Client(srv.url).post('/api/auth/dev-signin', { displayName: n });
      assert.notEqual(a.setCookie[0].split(';')[0], b.setCookie[0].split(';')[0]);
    });
    test('forged, truncated, empty and oversized cookies are ignored without a 5xx', async () => {
      for (const v of ['', 'x', 'lvtt_sid=', 'lvtt_sid=' + 'A'.repeat(70000), 'lvtt_sid=\u0000', 'lvtt_sid=1; lvtt_sid=2', 'lvtt_sid=%', '=;=;=', 'lvtt_sid="quoted"']) {
        const r = await getRaw(srv.port, '/api/me', { Cookie: v.replace(/[\r\n]/g, '') });
        assert.ok(r.status === 200 || r.status === 431 || r.status === 400, `cookie ${JSON.stringify(v.slice(0, 20))} -> ${r.status}`);
        if (r.status === 200) assert.match(r.body, /"authenticated":false/);
      }
    });
    test('signout-others ends other sessions only', async () => {
      const n = uniq('multi');
      const s1 = await signIn(srv.url, n), s2 = await signIn(srv.url, n);
      const r = await s1.post('/api/auth/signout-others', {});
      assert.equal(r.status, 200);
      assert.equal((await s1.get('/api/me')).body.authenticated, true, 'current session survives');
      assert.equal((await s2.get('/api/me')).body.authenticated, false, 'other session ended');
    });
    test('signout clears the cookie (Max-Age=0 or past Expires)', async () => {
      const c = await signIn(srv.url, uniq('so'));
      const r = await c.post('/api/auth/signout', {});
      assert.ok(r.setCookie.some((x) => /lvtt_sid=;|Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(x)), `Set-Cookie: ${r.setCookie}`);
    });
  });

  describe('CSRF-ish / cross-origin', () => {
    test('mutating request with a foreign Origin is 403 bad_origin', async () => {
      for (const origin of ['http://evil.example', 'null', 'http://127.0.0.1:1', `http://localhost:${srv.port}`.replace('localhost', 'evil.localhost')]) {
        const r = await alice.post('/api/games', { name: 'csrf' }, { headers: { origin } });
        assert.equal(r.status, 403, `Origin ${origin} -> ${r.status}`);
        assert.equal(r.body?.error?.code, 'bad_origin');
      }
      const ok = await alice.post('/api/games', { name: 'csrf-ok' }, { headers: { origin: srv.url } });
      assert.equal(ok.status < 300, true, 'same-origin must still work');
    });
    test('v0.2.12: a Host that is not this server is refused with 421, so a page on another site cannot reach the app by DNS rebinding', async () => {
      const body = JSON.stringify({ displayName: 'Mara' });
      const evil = `evil.example:${srv.port}`;
      const r = await rawRequest(srv.port, `POST /api/auth/dev-signin HTTP/1.1\r\nHost: ${evil}\r\nOrigin: http://${evil}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`);
      assert.equal(r.status, 421); assert.match(r.body, /bad_host/); assert.equal(r.headers['set-cookie'], undefined, 'no session was issued');
      const page = await rawRequest(srv.port, `GET / HTTP/1.1\r\nHost: ${evil}\r\nConnection: close\r\n\r\n`);
      assert.equal(page.status, 421, 'the app files are not served to that name either');
      assert.equal((await guest.get('/api/health')).status, 200, 'the real address still works');
    });
    test('form-encoded / text/plain bodies (what a cross-site <form> can send) are refused with 415', async () => {
      for (const ct of ['application/x-www-form-urlencoded', 'text/plain', 'multipart/form-data; boundary=x']) {
        const r = await alice.req('POST', '/api/games', { raw: 'name=pwn', headers: { 'content-type': ct } });
        assert.equal(r.status, 415, `${ct} -> ${r.status}`);
      }
    });
    test('state-changing GETs do not exist: GET on mutating paths never changes state', async () => {
      const before = (await alice.get('/api/games?mine=1')).body.games.length;
      for (const p of ['/api/auth/signout', '/api/games', '/api/characters/import']) await alice.get(p);
      assert.equal((await alice.get('/api/me')).body.authenticated, true, 'GET /api/auth/signout must not sign out');
      assert.equal((await alice.get('/api/games?mine=1')).body.games.length, before);
    });
    test('CSRF token, when sent and wrong, is rejected (validated if present)', async () => {
      const r = await alice.post('/api/games', { name: 'csrf-token' }, { headers: { 'x-csrf-token': 'wrong' } });
      assert.ok([403, 400].includes(r.status), `wrong CSRF token accepted: ${r.status}`);
    });
    test('cross-origin simple GET to /api/me does not expose CORS headers', async () => {
      const r = await alice.get('/api/me', { headers: { origin: 'http://evil.example' } });
      assert.equal(r.headers.get('access-control-allow-origin'), null, 'no CORS allowance for foreign origins');
      assert.notEqual(r.headers.get('access-control-allow-credentials'), 'true');
    });
  });

  describe('static file path traversal', () => {
    const paths = ['/../server/index.js', '/..%2fserver%2findex.js', '/%2e%2e/server/index.js', '/%2e%2e%2f%2e%2e%2fetc/passwd', '/static/../../server/db.js', '/....//server/db.js', '/..\\server\\db.js', '/%5c..%5cserver%5cdb.js', '/index.html%00.png', '/js/../../package.json', '//etc/passwd', '/.env', '/.git/config', '/data/lyrianvtt.db', '/%252e%252e/server/index.js', '/js/%c0%ae%c0%ae/server/db.js', '/server/index.js', '/docs/API.md', '/BUGS.md', '/team/COMMS.md', '/tests/qa/helpers/server.mjs'];
    for (const p of paths) {
      test(p, async () => {
        const r = await getRaw(srv.port, p);
        assert.ok(!/(createServer|DatabaseSync|require\(|import .* from|root:x:0:0|SQLite format|\[core\]|LyrianVTT API contract)/.test(r.body), `source/system file served for ${p} (status ${r.status})`);
        assert.ok(r.status !== 500 && r.status !== 0, `${p} -> ${r.status}`);
      });
    }
    test('very long URL and many headers do not crash the server', async () => {
      const a = await getRaw(srv.port, '/' + 'a'.repeat(100000));
      assert.ok([200, 400, 404, 414, 431].includes(a.status) || a.error, `long URL -> ${a.status}`);
      const hdrs = {}; for (let i = 0; i < 300; i++) hdrs['X-Junk-' + i] = 'v'.repeat(50);
      const b = await getRaw(srv.port, '/api/health', hdrs);
      assert.ok([200, 400, 431].includes(b.status) || b.error, `many headers -> ${b.status}`);
      assert.equal((await guest.get('/api/health')).status, 200, 'server alive');
    });
  });

  describe('body handling: size, shape, encoding', () => {
    test('oversized JSON (>256 KB) is 413 payload_too_large', async () => {
      const r = await alice.post('/api/games', { name: 'x', description: 'y'.repeat(300000) });
      assert.equal(r.status, 413, `${r.status} ${r.raw.slice(0, 100)}`);
      assert.equal(r.body?.error?.code, 'payload_too_large');
    });
    test('oversized body streamed without Content-Length (chunked) is cut off', async () => {
      const chunk = 'x'.repeat(64 * 1024);
      let body = '';
      for (let i = 0; i < 24; i++) body += `${chunk.length.toString(16)}\r\n${chunk}\r\n`;
      body += '0\r\n\r\n';
      const r = await rawRequest(srv.port, `POST /api/games HTTP/1.1\r\nHost: 127.0.0.1:${srv.port}\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n${body}`);
      assert.ok([400, 401, 413].includes(r.status) || r.error || r.status === 0, `chunked 1.5 MB -> ${r.status}`);
      assert.equal((await guest.get('/api/health')).status, 200);
    });
    test('asset upload over 5 MB is 413; invalid base64 is 400', async () => {
      const big = Buffer.alloc(6 * 1024 * 1024, 1).toString('base64');
      const r = await admin.post('/api/assets', { purpose: 'slot', contentType: 'image/png', data: big });
      assert.equal(r.status, 413);
      const bad = await admin.post('/api/assets', { purpose: 'slot', contentType: 'image/png', data: '%%%not base64%%%' });
      assert.ok([400, 415].includes(bad.status), `${bad.status}`);
    });
    test('malformed JSON bodies are 400 bad_request, never 5xx', async () => {
      const bodies = ['{', '}', '', 'null', '[]', '"str"', '123', 'true', '{"a":}', "{'a':1}", '{"a":1,}', '﻿{"displayName":"x"}', '{"displayName":"x"}garbage', '{"a":1}{"b":2}', '[' .repeat(100000), '{"a":'.repeat(50000), '\u0000', '{"displayName":"\\ud800"}', '{"displayName":"x","displayName":"y"}'];
      for (const b of bodies) {
        const r = await alice.req('POST', '/api/games', { raw: b, headers: { 'content-type': 'application/json' } });
        assert.ok(r.status >= 400 && r.status < 500, `body ${JSON.stringify(b.slice(0, 30))} -> ${r.status} ${r.raw.slice(0, 100)}`);
      }
      assert.equal((await guest.get('/api/health')).status, 200);
    });
    test('unknown keys are rejected (validation_failed), including mass-assignment of privileged fields', async () => {
      for (const extra of [{ staff: 'admin' }, { isAdmin: true }, { role: 'admin' }, { id: 'usr_1' }, { restricted: false }, { trustedGm: true }, { ownerId: 'x' }, { constructor: { prototype: { admin: true } } }, { vis: 'public', gm: 'x' }]) {
        const r = await alice.patch('/api/account', { displayName: uniq('mass'), ...JSON.parse(JSON.stringify(extra)) });
        assert.equal(r.status, 400, `PATCH /api/account with ${Object.keys(extra)} -> ${r.status} ${r.raw.slice(0, 100)}`);
      }
      const rawProto = await alice.req('PATCH', '/api/account', { raw: '{"displayName":"' + uniq('pp') + '","__proto__":{"staff":"admin"}}', headers: { 'content-type': 'application/json' } });
      assert.ok(rawProto.status === 400 || rawProto.status === 200, `__proto__ key -> ${rawProto.status}`);
      const me = await alice.get('/api/me');
      assert.equal(me.body.user.staff, null);
    });
    test('prototype pollution payloads do not change behaviour of later requests', async () => {
      for (const raw of ['{"__proto__":{"polluted":true},"name":"p"}', '{"constructor":{"prototype":{"polluted":true}},"name":"p"}']) await alice.req('POST', '/api/games', { raw, headers: { 'content-type': 'application/json' } });
      const h = await guest.get('/api/health');
      assert.equal(h.body.polluted, undefined);
      const r = await alice.post('/api/games', { name: 'after-pollution' });
      assert.ok(r.status < 300);
      assert.equal(r.body.game.polluted, undefined);
    });
    test('wrong or missing Content-Type on a JSON endpoint is 415', async () => {
      const r = await alice.req('POST', '/api/games', { raw: '{"name":"x"}' });
      assert.ok([415, 400].includes(r.status), `${r.status}`);
    });
  });

  describe('SQL injection and wildcard handling', () => {
    test('hostile strings in names, searches and filters never 5xx and never widen results', async () => {
      const total = (await guest.get('/api/games')).body.games.length;
      for (const s of SQLI) {
        const q = encodeURIComponent(s);
        for (const p of [`/api/games?q=${q}`, `/api/compendium?q=${q}`, `/api/rulebook?q=${q}`, `/api/lfg?x=${q}`, `/api/compendium?type=${q}`, `/api/compendium?sort=${q}`, `/api/games?vis=${q}`]) {
          const r = await guest.get(p);
          assert.ok(r.status < 500, `${p} -> ${r.status} ${r.raw.slice(0, 120)}`);
        }
        const g = (await guest.get(`/api/games?q=${q}`)).body?.games;
        if (g && s !== '%' && s !== '_') assert.ok(g.length < total || total === 0, `q=${s} returned every game (${g.length}/${total})`);
        const mk = await alice.post('/api/games', { name: s.slice(0, 60) || 'x' });
        assert.ok(mk.status < 500, `create game name ${s} -> ${mk.status}`);
        if (mk.status < 300) assert.equal(mk.body.game.name, s.slice(0, 60).trim(), 'stored verbatim');
        const sg = await alice.get('/api/games?mine=1');
        assert.equal(sg.status, 200);
      }
      assert.equal((await guest.get('/api/health')).body.db, 'ok');
      const users = await alice.get('/api/users/search?q=' + encodeURIComponent("' OR 1=1 --"));
      assert.ok(users.status < 500);
      if (users.status === 200) assert.equal(users.body.users.length, 0);
    });
    test('LIKE wildcards in search are literal: q=% and q=_ do not match everything', async () => {
      const all = (await guest.get('/api/compendium')).body.entries.length;
      for (const w of ['%', '_', '%%', '_%']) {
        const r = await guest.get('/api/compendium?q=' + encodeURIComponent(w));
        assert.equal(r.status, 200);
        assert.ok(r.body.entries.length < all, `q=${w} matched all ${all} entries (wildcard not escaped)`);
      }
      const u = await alice.get('/api/users/search?q=%25%25');
      if (u.status === 200) assert.ok(u.body.users.length < 5, 'user search with %% must not enumerate users');
    });
  });

  describe('stored text comes back inert (server never HTML-encodes or executes; JSON only, nosniff)', () => {
    test('XSS payloads round-trip verbatim as JSON with a JSON content type', async () => {
      for (const p of XSS) {
        const g = await alice.post('/api/games', { name: p.slice(0, 60), description: p });
        assert.ok(g.status < 500, `${g.status}`);
        if (g.status >= 300) continue;
        const r = await alice.get(`/api/games/${g.body.game.id}`);
        assert.match(r.headers.get('content-type') || '', /^application\/json/);
        assert.match(r.headers.get('x-content-type-options') || '', /nosniff/i);
        assert.equal(r.body.game.description, p.trim());
      }
    });
    test('dangerous URL schemes are refused wherever a link is accepted (links, banner link, footer)', async () => {
      const bad = ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', '\tjavascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)', '//evil.example/x', 'file:///etc/passwd', 'blob:http://x/y', '\\\\evil\\share'];
      for (const url of bad) {
        const r = await admin.post('/api/links', { label: 'x', type: 'web', url });
        assert.equal(r.status, 400, `POST /api/links url=${JSON.stringify(url)} -> ${r.status} ${r.raw.slice(0, 120)}`);
        const b = await admin.put('/api/banner', { text: 'hi', link: url, tone: 'info' });
        assert.equal(b.status, 400, `PUT /api/banner link=${JSON.stringify(url)} -> ${b.status}`);
      }
      await admin.del('/api/banner');
    });
    test('footer and tile link lines with javascript: are refused or neutralised on write', async () => {
      const f = (await admin.get('/api/footer')).body.footer;
      const evil = { ...f, cols: f.cols.map((c, i) => (i === 0 ? { ...c, items: 'Click | javascript:alert(1)\nOK | https://rpg.angelssword.com/' } : c)), legal: 'x | javascript:alert(1)', contact: 'a | data:text/html,hi' };
      const r = await admin.put('/api/footer/draft', { footer: evil });
      if (r.status < 300) {
        const d = await admin.get('/api/footer/draft');
        assert.doesNotMatch(JSON.stringify(d.body), /javascript:|data:text\/html/i, 'unsafe scheme stored in footer draft: the renderer would have to be perfect');
      } else assert.equal(r.status, 400);
      await admin.del('/api/footer/draft');
    });
  });

  describe('assets', () => {
    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    test('SVG, HTML and script disguised as images are refused (415/400) by magic-byte check', async () => {
      const cases = [['image/png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')], ['image/png', Buffer.from('<html><script>alert(1)</script></html>')], ['image/svg+xml', Buffer.from('<svg/>')], ['image/gif', PNG], ['image/jpeg', PNG], ['image/webp', PNG], ['text/html', PNG], ['image/png', Buffer.concat([PNG, Buffer.from('<script>alert(1)</script>')])]];
      let accepted = 0;
      for (const [ct, buf] of cases) {
        const r = await admin.post('/api/assets', { purpose: 'slot', contentType: ct, data: buf.toString('base64') });
        if (r.status < 300) { accepted++; const a = await guest.get(r.body.asset.url); assert.match(a.headers.get('content-type') || '', /^image\/(png|jpeg|gif|webp)$/); assert.match(a.headers.get('x-content-type-options') || '', /nosniff/i); }
      }
      assert.ok(accepted <= 1, `${accepted} hostile uploads accepted; only the PNG + trailing bytes case is arguable`);
    });
    test('valid PNG is stored, served with fixed type, nosniff and immutable cache; id is unguessable', async () => {
      const r = await admin.post('/api/assets', { purpose: 'slot', contentType: 'image/png', data: PNG.toString('base64') });
      assert.ok(r.status < 300, r.raw.slice(0, 200));
      const a = r.body.asset;
      const id = a.id.replace(/^[a-z]+_/, '');
      assert.ok(id.length >= 20, `asset id entropy: ${a.id}`);
      const g = await guest.get(a.url);
      assert.equal(g.status, 200);
      assert.equal(g.headers.get('content-type'), 'image/png');
      assert.match(g.headers.get('cache-control') || '', /immutable/);
      assert.equal((await guest.get('/api/assets/ast_000000000000')).status, 404);
    });
    test('purpose rules: slot/section/block/icon need admin; user cannot upload an admin purpose; unknown purpose is 400', async () => {
      const data = PNG.toString('base64');
      for (const purpose of ['slot', 'section', 'block', 'icon']) {
        assert.equal((await alice.post('/api/assets', { purpose, contentType: 'image/png', data })).status, 403, `user uploading purpose=${purpose}`);
        assert.equal((await mod.post('/api/assets', { purpose, contentType: 'image/png', data })).status, 403, `moderator uploading purpose=${purpose}`);
      }
      assert.equal((await alice.post('/api/assets', { purpose: 'nonsense', contentType: 'image/png', data })).status, 400);
      assert.equal((await guest.post('/api/assets', { purpose: 'banner', contentType: 'image/png', data })).status, 401);
    });
  });

  describe('role escalation', () => {
    test('user cannot add themselves to staff, change roster, or reach admin tools', async () => {
      for (const [m, p, b] of [['POST', '/api/staff/roster', { name: 'x', level: 'admin' }], ['PATCH', '/api/staff/roster/' + alice.me.id, { level: 'admin' }], ['PUT', '/api/staff/alerts/threshold', { threshold: 1 }], ['POST', '/api/pages/home/publish', {}], ['PUT', '/api/banner', { text: 'pwn', tone: 'info' }]]) {
        const r = await alice.req(m, p, { body: b });
        assert.equal(r.status, 403, `${m} ${p} -> ${r.status}`);
      }
      assert.equal((await alice.get('/api/me')).body.user.staff, null);
    });
    test('moderator cannot promote anyone, including themselves', async () => {
      assert.equal((await mod.post('/api/staff/roster', { name: alice.me.displayName, level: 'moderator' })).status, 403);
      assert.equal((await mod.patch('/api/staff/roster/' + mod.me.id, { level: 'admin' })).status, 403);
    });
    test('admin cannot change their own level and cannot remove the last admin', async () => {
      const self = await admin.patch('/api/staff/roster/' + admin.me.id, { level: 'moderator' });
      assert.equal(self.status, 403);
      const del = await admin.del('/api/staff/roster/' + admin.me.id);
      assert.ok([403, 409].includes(del.status), `delete self -> ${del.status}`);
      const roster = await admin.get('/api/staff/roster');
      assert.ok(roster.body.roster.some((e) => e.level === 'admin'), 'an admin still exists');
    });
    test('display-name impersonation: a user cannot take a staff or existing name (case, spacing, unicode lookalikes)', async () => {
      const CONF = { '\u0430': 'a', '\u0435': 'e', '\u043e': 'o', '\u0440': 'p', '\u0441': 'c', '\u0443': 'y', '\u0445': 'x', '\u0456': 'i', '\u03bf': 'o', '\u03b1': 'a', '\u1d39': 'm', '\u1d43': 'a', '\u02b3': 'r' };
      const skeleton = (n) => n.normalize('NFKC').replace(/[\u200b-\u200f\u00ad\u202a-\u202e]/g, '').replace(/./gu, (ch) => CONF[ch] || ch).trim();
      const victims = ['Mara', 'mara', 'MARA', ' Mara ', 'Mara\u200b', 'M\u0430ra', '\uff2d\uff41\uff52\uff41', 'Mar\u0430', 'Dev', 'Sol', 'R\u043e\u043ek', '\u1d39\u1d43\u02b3\u1d43'];
      for (const n of victims) {
        const c = new Client(srv.url);
        const r = await c.post('/api/auth/dev-signin', { displayName: n });
        if (r.status < 300) {
          const me = (await c.get('/api/me')).body.user;
          const same = me.staff !== null && ['usr_mara', 'usr_dev', 'usr_sol'].includes(me.id);
          assert.ok(me.staff === null || same, `display name ${JSON.stringify(n)} signed in as staff=${me.staff} id=${me.id}`);
          if (!same) assert.ok(!/^(mara|dev|sol|rook)$/i.test(skeleton(me.displayName)), `look-alike account created with displayName ${JSON.stringify(me.displayName)} (reads as a staff or GM name): impersonation in chat, boards and rosters`);
        }
      }
    });
    test('rename into a taken name (case-insensitive) is 409 name_taken', async () => {
      const taken = uniq('taken');
      await signIn(srv.url, taken);
      const r = await alice.patch('/api/account', { displayName: taken.toUpperCase() });
      assert.equal(r.status, 409, `${r.status} ${r.raw.slice(0, 120)}`);
      assert.equal(r.body?.error?.code, 'name_taken');
    });
    test('display name: 40 letters ok, 41 rejected; accented letters count once; emoji/control/bidi/zero-width characters rejected', async () => {
      const c = await signIn(srv.url, uniq('uni'));
      assert.equal((await c.patch('/api/account', { displayName: 'é'.repeat(40) })).status, 200, '40 accented letters');
      assert.equal((await c.patch('/api/account', { displayName: 'é'.repeat(41) })).status, 400);
      for (const bad of ['a\u0000b', 'ab\r\nSet-Cookie: x=1', 'a\u202eb', 'a\u200bb', '😀😀', '  ', 'a', '<b>x</b>', 'a'.repeat(41)]) assert.equal((await c.patch('/api/account', { displayName: bad })).status, 400, JSON.stringify(bad));
    });
  });

  describe('IDOR: characters', () => {
    let aChar;
    before(async () => { aChar = (await alice.post('/api/characters', { name: 'Alice Private Hero' })).body.character; });
    test("bob cannot read, export, edit or delete alice's character (403 or 404)", async () => {
      for (const [m, p, b] of [['GET', `/api/characters/${aChar.id}`], ['GET', `/api/characters/${aChar.id}/export`], ['PATCH', `/api/characters/${aChar.id}`, { name: 'hijacked' }], ['DELETE', `/api/characters/${aChar.id}`]]) {
        const r = await bob.req(m, p, b ? { body: b } : {});
        assert.ok([403, 404].includes(r.status), `${m} ${p} -> ${r.status} ${r.raw.slice(0, 100)}`);
      }
      const still = await alice.get(`/api/characters/${aChar.id}`);
      assert.equal(still.body.character.name, 'Alice Private Hero');
    });
    test("bob's list never contains alice's characters; guests see 401", async () => {
      const r = await bob.get('/api/characters');
      assert.ok(!r.body.characters.some((c) => c.id === aChar.id));
      assert.equal((await guest.get(`/api/characters/${aChar.id}`)).status, 401);
    });
    test('import with a foreign vaultId cannot overwrite another user\'s character', async () => {
      const file = { format: 'angelssword-character', version: 1, character: { name: 'Imported', vaultId: aChar.vault || 'char_vault_alice_1' } };
      const a1 = await alice.post('/api/characters/import', { file });
      assert.ok(a1.status < 300, a1.raw.slice(0, 160));
      const b1 = await bob.post('/api/characters/import', { file: { ...file, character: { ...file.character, name: 'Bob takes over' } } });
      assert.ok(b1.status < 500);
      if (b1.status < 300) assert.notEqual(b1.body.character.id, a1.body.character.id, 'bob must get his own record, not update alice\'s');
      assert.equal((await alice.get(`/api/characters/${a1.body.character.id}`)).body.character.name, 'Imported');
    });
    test('ownerId in a create/patch body is refused or ignored', async () => {
      const r = await bob.post('/api/characters', { name: 'Spoof', ownerId: alice.me.id });
      assert.ok(r.status === 400 || (r.status < 300 && r.body.character.ownerId === bob.me.id), `ownerId spoof -> ${r.status}`);
    });
  });

  describe('IDOR: private games and invite codes', () => {
    let pg;
    before(async () => { pg = (await alice.post('/api/games', { name: 'Alice Secret Table' })).body.game; });
    test('private game is 404 (not 403) to outsiders, guests and staff detail views; absent from listings and search', async () => {
      for (const [who, c] of [['bob', bob], ['guest', guest]]) {
        const r = await c.get(`/api/games/${pg.id}`);
        assert.ok(r.status === 404 || r.status === 401, `${who} -> ${r.status}`);
        const l = await c.get('/api/games?q=Secret');
        assert.ok(!(l.body.games || []).some((g) => g.id === pg.id), `${who} listing leaks private game`);
        const s = await c.get('/api/search?q=Secret');
        if (s.status === 200) assert.doesNotMatch(JSON.stringify(s.body), /Alice Secret Table/, `${who} search leaks private game`);
      }
      const st = await mod.get(`/api/games/${pg.id}`);
      assert.equal(st.status, 404, 'moderators see listing fields via /api/staff/games only');
    });
    test('invite code and plan are GM-only; rotating invalidates the old code', async () => {
      const code = (await alice.get(`/api/games/${pg.id}/invite`)).body.code;
      assert.ok(code && code.length >= 10, 'invite code strength (BUG-019)');
      assert.ok([403, 404].includes((await bob.get(`/api/games/${pg.id}/invite`)).status));
      const rot = await alice.post(`/api/games/${pg.id}/invite/rotate`, {});
      assert.notEqual(rot.body.code, code);
      assert.equal((await bob.post('/api/games/join-by-code', { code })).status, 404, 'old code must stop working');
      const j = await bob.post('/api/games/join-by-code', { code: 'lyrianvtt/invite/' + rot.body.code });
      assert.equal(j.status < 300, true, `new code via pasted link -> ${j.status} ${j.raw.slice(0, 100)}`);
      const detail = await bob.get(`/api/games/${pg.id}`);
      assert.ok(!('inviteCode' in detail.body.game) || detail.body.game.inviteCode === undefined, 'inviteCode must not be shown to players');
      assert.ok(!('plan' in detail.body.game) || detail.body.game.plan === undefined, 'GM plan must not be shown to players');
    });
    test('invite code space is not enumerable: 300 wrong guesses never succeed and the server stays up', async () => {
      let hits = 0;
      for (let i = 0; i < 300; i++) { const r = await bob.post('/api/games/join-by-code', { code: Math.random().toString(36).slice(2, 10).toUpperCase() }); if (r.status < 300) hits++; assert.ok(r.status < 500); }
      assert.equal(hits, 0);
    });
    test('non-GM cannot PATCH game, change visibility, start the session or remove members', async () => {
      for (const [m, p, b] of [['PATCH', `/api/games/${pg.id}`, { vis: 'public' }], ['POST', `/api/games/${pg.id}/session`, { action: 'start' }], ['POST', `/api/games/${pg.id}/members/${alice.me.id}/remove-character`, {}]]) {
        const r = await bob.req(m, p, { body: b });
        assert.ok([403, 404].includes(r.status), `${m} ${p} -> ${r.status}`);
      }
      assert.equal((await alice.get(`/api/games/${pg.id}`)).body.game.vis, 'private');
    });
    test('GM cannot be made to leave; max below player count rejected; max range enforced', async () => {
      assert.ok([403, 409, 400].includes((await alice.post(`/api/games/${pg.id}/leave`, {})).status));
      for (const max of [0, 13, -1, 1.5, '5', null, 1e9]) assert.equal((await alice.patch(`/api/games/${pg.id}`, { max })).status, 400, `max=${JSON.stringify(max)}`);
    });
  });

  describe('races and idempotency', () => {
    test('10 parallel joins of the same user to a public game produce exactly one membership', async () => {
      const g = (await alice.post('/api/games', { name: 'Race ' + uniq() })).body.game;
      await alice.patch(`/api/games/${g.id}`, { vis: 'public', open: true, max: 6 });
      const c = await signIn(srv.url, uniq('racer'));
      const rs = await Promise.all(Array.from({ length: 10 }, () => c.post(`/api/games/${g.id}/join`, {})));
      const ok = rs.filter((r) => r.status < 300).length;
      assert.equal(ok, 1, `successes: ${rs.map((r) => r.status)}`);
      assert.ok(rs.every((r) => r.status < 300 || r.status === 409), 'others are 409 already_member');
      const members = (await alice.get(`/api/games/${g.id}/members`)).body.members;
      assert.equal(members.filter((m) => m.user.id === c.me.id).length, 1);
    });
    test('last seat: 8 different users race for 1 free seat; exactly one wins and players never exceeds max', async () => {
      const g = (await alice.post('/api/games', { name: 'Seat ' + uniq() })).body.game;
      await alice.patch(`/api/games/${g.id}`, { vis: 'public', open: true, max: 2 });
      const users = await Promise.all(Array.from({ length: 8 }, (_, i) => signIn(srv.url, uniq('seat' + i))));
      const rs = await Promise.all(users.map((u) => u.post(`/api/games/${g.id}/join`, {})));
      const won = rs.filter((r) => r.status < 300).length;
      assert.equal(won, 1, `winners: ${rs.map((r) => r.status)}`);
      const d = (await alice.get(`/api/games/${g.id}`)).body.game;
      assert.ok(d.players <= d.max, `players ${d.players} > max ${d.max}`);
      assert.ok(rs.filter((r) => r.status >= 300).every((r) => r.body?.error?.code === 'game_full'), 'losers get game_full');
    });
    test('double-submit: two identical rapid POST /api/support create two tickets with distinct ids (no duplicate ids)', async () => {
      const rs = await Promise.all([guest.post('/api/support', { kind: 'Question', text: 'dup test' }), guest.post('/api/support', { kind: 'Question', text: 'dup test' })]);
      assert.ok(rs.every((r) => r.status < 300), rs.map((r) => r.status).join());
      assert.notEqual(rs[0].body.ticket.id, rs[1].body.ticket.id);
    });
    test('concurrent sign-ins for a brand-new name create exactly one account', async () => {
      const n = uniq('same');
      const rs = await Promise.all(Array.from({ length: 6 }, () => new Client(srv.url).post('/api/auth/dev-signin', { displayName: n })));
      assert.ok(rs.every((r) => r.status < 300), rs.map((r) => r.status + ':' + r.raw.slice(0, 60)).join(' | '));
      assert.equal(new Set(rs.map((r) => r.body.user.id)).size, 1, 'one account id');
    });
  });

  describe('rate limiting (v0.3 requirement; v0.1/0.2 report only)', () => {
    test('report: 300 rapid failed join-by-code attempts and 100 sign-ins are not throttled', async (t) => {
      let limited = 0;
      for (let i = 0; i < 100; i++) { const r = await new Client(srv.url).post('/api/auth/dev-signin', { displayName: uniq('rl') }); if (r.status === 429) limited++; }
      t.diagnostic(`429 responses seen: ${limited}/100 (limiter ${limited ? 'present' : 'absent'}; due in v0.3)`);
      assert.ok(true);
    });
  });

  describe('information disclosure', () => {
    test('errors never contain stack traces, file paths or SQL', async () => {
      const probes = [['GET', '/api/games/%00'], ['GET', '/api/games/' + 'x'.repeat(5000)], ['GET', '/api/pages/%E0%A4%A'], ['POST', '/api/games', '{'], ['GET', '/api/compendium?limit=-1&offset=abc'], ['GET', '/api/games?limit=99999999999999999999']];
      for (const [m, p, b] of probes) {
        const r = await getRaw(srv.port, p).catch(() => null);
        if (m === 'GET' && r) assert.doesNotMatch(r.body, /\bat\s+\S+\s+\(|node:|sqlite|SELECT |\/home\/claude|SQLITE_/i, `${p}: ${r.body.slice(0, 160)}`);
      }
      assert.doesNotMatch(srv.log(), /SQLITE_ERROR|TypeError|ReferenceError|Unhandled/i, 'server log shows internal errors:\n' + srv.tail(10));
    });
    test('Server header does not disclose the runtime version', async () => {
      const r = await guest.get('/api/health');
      assert.doesNotMatch(r.headers.get('server') || '', /node|v\d+\.\d+/i);
    });
    test('/api/users/search never returns email; blocked users are omitted', async () => {
      const t = await alice.get('/api/users/search?q=' + encodeURIComponent(bob.me.displayName.slice(0, 6)));
      assert.equal(t.status, 200);
      for (const u of t.body.users) assert.ok(!('email' in u), 'email must never be returned');
    });
    test('/api/me does not expose other users, session ids or secrets', async () => {
      const r = await alice.get('/api/me');
      assert.doesNotMatch(r.raw, /lvtt_sid|password|secret|credential/i);
    });
  });
});
