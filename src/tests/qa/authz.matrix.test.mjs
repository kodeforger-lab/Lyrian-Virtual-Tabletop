// L2: doc-driven authorisation matrix. Every endpoint in docs/API.md is called as guest / user / moderator (and admin where relevant)
// against well-formed but non-existent ids. Contract: authentication (401) is decided before anything else; role floors (staff/mod/admin)
// give 403 with the specific code; resource-scoped endpoints answer 401/403/404 to outsiders and never 2xx or 5xx.
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, serverExists, ROOT } from './helpers/server.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client, signIn, uniq } from './helpers/client.mjs';
import { parseApi, floor, fill } from './helpers/apidoc.mjs';
import { DEV_ENV, SKIP } from './helpers/config.mjs';

const skip = !serverExists() && SKIP;
const VERSION = process.env.LVTT_QA_VERSION || '0.1';
const wanted = (t) => VERSION === '0.2' || VERSION === '0.3' ? true : t === '0.1';
let srv, user, mod, admin, guest;
const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SKIP_PATHS = [/^\/api\/auth\/dev-signin$/, /^\/api\/auth\/sim\//, /^\/api\/dev\//, /\/events$/]; // sign-in is guest-allowed; SSE hangs

describe('authz matrix (docs/API.md)', { skip }, () => {
  before(async () => {
    srv = await startServer({ env: DEV_ENV });
    guest = new Client(srv.url);
    user = await signIn(srv.url, uniq('matrix-user'));
    mod = await signIn(srv.url, 'Dev');
    admin = await signIn(srv.url, 'Mara');
    for (const r of parseApi().filter((x) => wanted(x.tag) && x.tag !== '0.1' && !SKIP_PATHS.some((re) => re.test(x.path)))) {
      const res = await call(guest, r);
      if ((res.status === 404 && /no such endpoint/i.test(res.raw)) || res.status === 405) pending.add(label(r));
    }
    try { mkdirSync(join(ROOT, 'tests', 'e2e', 'out'), { recursive: true }); writeFileSync(join(ROOT, 'tests', 'e2e', 'out', 'pending-routes.txt'), [...pending].sort().join('\n') + '\n'); } catch {}
  });
  after(async () => { if (srv) await srv.stop(); });

  // [0.2] routes the server has not built yet (route-level 404 "No such endpoint." or 405 for every caller) are reported as skipped, not failed.
  // They are listed in tests/e2e/out/pending-routes.txt so the regression report can say exactly what could NOT be tested.
  const pending = new Set();
  const isPending = (t, r) => { if (r.tag !== '0.1' && pending.has(label(r))) { t.skip('not built yet (route absent)'); return true; } return false; };
  const recs = parseApi().filter((r) => wanted(r.tag) && !SKIP_PATHS.some((re) => re.test(r.path)));
  const call = (c, r) => c.req(r.method, fill(r.path), WRITE.has(r.method) ? { body: {} } : {});
  const label = (r) => `${r.method} ${r.path}  [${r.access.join('/')}]`;

  test('documented endpoint count is sane', () => assert.ok(recs.length > (VERSION === '0.1' ? 100 : 180), `parsed ${recs.length}`));

  describe('guest is turned away (401) from every endpoint that needs a session', () => {
    for (const r of recs) {
      const f = floor(r);
      if (f === null || f < 1) continue;
      if (r.access.some((a) => a === 'guest')) continue;
      test(label(r), async (t) => {
        if (isPending(t, r)) return;
        const res = await call(guest, r);
        assert.equal(res.status, 401, `${res.status} ${res.raw.slice(0, 160)}`);
        assert.equal(res.body?.error?.code, 'unauthenticated');
      });
    }
  });

  describe('plain user is refused on staff, mod and admin routes (403 not_staff)', () => {
    for (const r of recs) {
      const f = floor(r);
      if (f === null || f < 4) continue;
      if (r.access.some((a) => ['guest', 'user', 'member', 'gm', 'spectator', 'author', 'owner'].includes(a))) continue; // mixed cells (e.g. "author or staff") tested in security tests
      test(label(r), async (t) => {
        if (isPending(t, r)) return;
        const res = await call(user, r);
        assert.equal(res.status, 403, `${res.status} ${res.raw.slice(0, 160)}`);
        assert.ok(['not_staff', 'forbidden', 'needs_admin'].includes(res.body?.error?.code), res.raw.slice(0, 120));
      });
    }
  });

  describe('moderator is refused on admin-only routes (403 needs_admin)', () => {
    for (const r of recs) {
      if (!(r.access.length === 1 && r.access[0] === 'admin')) continue;
      test(label(r), async (t) => {
        if (isPending(t, r)) return;
        const res = await call(mod, r);
        assert.equal(res.status, 403, `${res.status} ${res.raw.slice(0, 160)}`);
        assert.equal(res.body?.error?.code, 'needs_admin');
      });
    }
  });

  describe('outsider on member/gm-scoped game routes gets 403 or 404, never 2xx/5xx', () => {
    for (const r of recs) {
      if (!r.path.includes('/games/:id') || !r.access.every((a) => ['member', 'gm', 'spectator', 'owner', 'player'].includes(a))) continue;
      test(label(r), async (t) => {
        if (isPending(t, r)) return;
        const res = await call(user, r);
        // 400 is tolerated here: with an empty body some handlers validate before they look the game up (BUG-012, nit).
        // Real outsider access with VALID bodies is asserted in security.test.mjs (IDOR blocks).
        assert.ok([400, 403, 404].includes(res.status) && !(res.status === 400 && res.body?.error?.code !== 'validation_failed'), `${res.status} ${res.raw.slice(0, 160)}`);
      });
    }
  });

  describe('no endpoint returns 5xx or an HTML/stack body for an empty request, as any role', () => {
    for (const r of recs) {
      test(label(r), async (t) => {
        if (isPending(t, r)) return;
        for (const [who, c] of [['guest', guest], ['user', user], ['mod', mod], ['admin', admin]]) {
          const res = await call(c, r);
          assert.ok(res.status < 500, `${who}: ${res.status} ${res.raw.slice(0, 200)}`);
          assert.doesNotMatch(res.raw, /\bat\s+\S+\s+\(.*:\d+:\d+\)|node:internal|\/home\/claude/, `${who}: stack/path leaked`);
          if (res.status >= 400) assert.ok(res.body?.error?.code, `${who}: ${res.status} error body must be {error:{code}}: ${res.raw.slice(0, 120)}`);
        }
      });
    }
  });

  describe('documented routes exist (a [0.1] route answering a generic route-level 404)', () => {
    for (const r of recs.filter((x) => x.tag === '0.1' && !x.path.includes(':'))) {
      test(label(r), async (t) => {
        if (isPending(t, r)) return;
        const c = (floor(r) ?? 0) >= 5 ? admin : (floor(r) ?? 0) >= 4 ? mod : (floor(r) ?? 0) >= 1 ? user : guest;
        const res = await call(c, r);
        const routeMissing = res.status === 404 && /no such route|route not found|unknown (route|endpoint)/i.test(res.raw);
        assert.ok(!routeMissing, `${label(r)} -> ${res.status} ${res.raw.slice(0, 120)}`);
        assert.notEqual(res.status, 405, 'documented method answered 405');
      });
    }
  });
});
