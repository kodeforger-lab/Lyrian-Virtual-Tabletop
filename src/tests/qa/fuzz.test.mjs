// L3: seeded fuzzing of every endpoint in docs/API.md. Deterministic (LVTT_FUZZ_SEED, default 1337) so any failure replays.
// Invariants: never 5xx, never a non-JSON error body, never a stack/path/SQL leak, answers within 3 s, server healthy afterwards.
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, serverExists } from './helpers/server.mjs';
import { Client, signIn, uniq } from './helpers/client.mjs';
import { parseApi, floor, fill } from './helpers/apidoc.mjs';
import { DEV_ENV, SKIP } from './helpers/config.mjs';

const skip = !serverExists() && SKIP;
const SEED = Number(process.env.LVTT_FUZZ_SEED || 1337);
const ROUNDS = Number(process.env.LVTT_FUZZ_ROUNDS || 6);
const VERSION = process.env.LVTT_QA_VERSION || '0.1';
let srv, guest, user, mod, admin, ids;

function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const R = rng(SEED);
const pick = (a) => a[Math.floor(R() * a.length)];
const STR = ['', ' ', 'a', 'x'.repeat(5000), '😀'.repeat(50), '\u0000', '‮', "' OR 1=1 --", '<script>alert(1)</script>', '../../etc/passwd', '%00', '${7*7}', '{{7*7}}', '__proto__', 'constructor', 'null', 'true', '-1', '1e999', 'NaN', '\n\r', '\ud800', 'ＭＡＲＡ', 'javascript:alert(1)', 'https://evil.example/x', '日本語', 'a\tb'];
const NUM = [0, -1, 1, 1.5, -0, 2 ** 31, 2 ** 53, -(2 ** 53), 1e308, 1e-308, 99999999999999999999, NaN, Infinity];
function val(depth = 0) {
  const k = R();
  if (depth > 3 || k < 0.3) return pick(STR);
  if (k < 0.45) return pick(NUM);
  if (k < 0.55) return pick([true, false, null]);
  if (k < 0.7) return Array.from({ length: Math.floor(R() * 5) }, () => val(depth + 1));
  const o = {};
  for (let i = 0, n = Math.floor(R() * 5); i < n; i++) o[pick(['name', 'text', 'id', 'kind', 'type', 'displayName', 'vis', 'max', 'doc', 'tiles', 'blocks', 'at', 'level', 'decision', 'action', 'formula', 'x', 'y', 'cells', 'items', 'option', 'answer', 'code', 'reveal', '__proto__', 'constructor', 'ids', 'data', 'contentType', 'purpose'])] = val(depth + 1);
  return o;
}
const bodyFor = () => { const k = R(); if (k < 0.1) return {}; if (k < 0.15) return []; if (k < 0.2) return null; if (k < 0.25) return pick(STR); if (k < 0.3) return pick(NUM); return val(); };
const enc = (x) => { try { return encodeURIComponent(String(x)); } catch { return '%ED%A0%80'; } }; // lone surrogate -> invalid UTF-8 bytes on the wire
const querySuffix = () => (R() < 0.5 ? '' : '?' + ['q', 'limit', 'offset', 'sort', 'type', 'kind', 'vis', 'status', 'after', 'preview', 'unread', 'mine', 'open'].filter(() => R() < 0.3).map((k) => `${k}=${enc(pick([...STR, ...NUM]))}`).join('&'));
const idFor = () => pick(['gam_0000000000', ids.game, ids.game, ids.char, ids.user, '../..', '%2e%2e', '%00', 'x'.repeat(3000), '😀', '0', '-1', '1e9', "' OR 1=1", '__proto__', 'constructor', '']);
const BAD = /\bat\s+\S+\s+\(.*:\d+:\d+\)|node:internal|\/home\/claude|SQLITE_|sqlite_master|SyntaxError|TypeError|ReferenceError/;

describe('fuzz (seed ' + SEED + ')', { skip }, () => {
  before(async () => {
    srv = await startServer({ env: DEV_ENV });
    guest = new Client(srv.url); user = await signIn(srv.url, uniq('fz')); mod = await signIn(srv.url, 'Dev'); admin = await signIn(srv.url, 'Mara');
    const g = await user.post('/api/games', { name: 'Fuzz table' });
    const c = await user.post('/api/characters', { name: 'Fuzzy' });
    ids = { game: g.body.game?.id || 'gam_0', char: c.body.character?.id || 'chr_0', user: user.me.id };
  });
  after(async () => { if (srv) await srv.stop(); });

  const recs = parseApi().filter((r) => (VERSION === '0.1' ? r.tag === '0.1' : true) && !/dev-signin|auth\/sim|\/events$|signout/.test(r.path));
  for (const r of recs) {
    test(`${r.method} ${r.path}`, async () => {
      const f = floor(r) ?? 0;
      const clients = [guest, user, mod, admin];
      for (let i = 0; i < ROUNDS; i++) {
        const c = clients[Math.min(3, Math.floor(R() * 4))];
        const path = r.path.replace(/:(\w+)/g, () => enc(idFor())) + (r.method === 'GET' ? querySuffix() : '');
        const opts = r.method === 'GET' || r.method === 'DELETE' ? {} : (R() < 0.12 ? { raw: pick(['{', '[1,', 'nul', '"', '{"a":"\\u00', 'x'.repeat(100)]), headers: { 'content-type': 'application/json' } } : { body: bodyFor() });
        const t0 = Date.now();
        let res;
        try { res = await c.req(r.method, path, { ...opts, timeoutMs: 8000 }); } catch (e) { assert.fail(`${r.method} ${path.slice(0, 80)} threw ${e.message} (server hang/crash?). Log:\n${srv.tail(8)}`); }
        const where = `${r.method} ${path.slice(0, 90)} body=${JSON.stringify(opts.body ?? opts.raw ?? null)?.slice(0, 120)}`;
        assert.ok(res.status < 500 || (res.status === 501 && res.body?.error?.code === 'not_available'), `${res.status} on ${where} -> ${res.raw.slice(0, 160)}`);
        assert.ok(Date.now() - t0 < 3000, `slow (${Date.now() - t0} ms) on ${where}`);
        assert.doesNotMatch(res.raw, BAD, `leak on ${where}: ${res.raw.slice(0, 200)}`);
        if (res.status >= 400) assert.ok(res.body && typeof res.body === 'object' && res.body.error?.code, `error body not {error:{code}} on ${where}: ${res.raw.slice(0, 120)}`);
        else if (res.status !== 204) assert.match(res.headers.get('content-type') || '', /json|image\/|text\/html/, where);
      }
    });
  }

  test('server is still healthy and its log has no crash or stack trace', async () => {
    const h = await guest.get('/api/health');
    assert.equal(h.status, 200);
    assert.equal(h.body.db, 'ok');
    assert.doesNotMatch(srv.log(), /\n\s+at\s+\S+.*\(.*:\d+:\d+\)|Unhandled|uncaught|FATAL/i, srv.tail(20));
    assert.ok(srv.alive());
  });
});
