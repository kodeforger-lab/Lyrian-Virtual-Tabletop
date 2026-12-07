// L1: boot, health, headers, static serving, guest-readable endpoints and their shapes, sign-in/out, persistence.
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { startServer, serverExists, ROOT } from './helpers/server.mjs';
import { Client, signIn, uniq } from './helpers/client.mjs';
import { DEV_ENV, SKIP } from './helpers/config.mjs';

const skip = !serverExists() && SKIP;
let srv, guest;
const PAGE_KEYS = ['home', 'games', 'room', 'setup', 'characters', 'sheet', 'create', 'rulebook', 'compendium', 'friends', 'account', 'staff', 'homebrew', 'help', 'search'];

describe('smoke', { skip }, () => {
  before(async () => { srv = await startServer({ env: DEV_ENV }); guest = new Client(srv.url); });
  after(async () => { if (srv) await srv.stop(); });

  test('health: 200 JSON with ok, apiVersion, db', async () => {
    const r = await guest.get('/api/health');
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(typeof r.body.apiVersion, 'string');
    assert.equal(r.body.db, 'ok');
    assert.ok(!Number.isNaN(Date.parse(r.body.time)), 'time is ISO');
    assert.match(r.headers.get('content-type') || '', /application\/json/);
  });

  test('API responses carry X-API-Version and Cache-Control: no-store', async () => {
    for (const p of ['/api/health', '/api/me', '/api/games', '/api/nope']) {
      const r = await guest.get(p);
      assert.ok(r.headers.get('x-api-version'), `${p} X-API-Version`);
      assert.match(r.headers.get('cache-control') || '', /no-store/, `${p} cache-control`);
    }
  });

  test('security headers on api, index and 404 responses', async () => {
    for (const p of ['/api/health', '/', '/definitely/missing/route', '/api/nope']) {
      const r = await guest.get(p);
      const h = (n) => r.headers.get(n) || '';
      assert.match(h('x-content-type-options'), /nosniff/i, `${p} nosniff`);
      assert.match(h('content-security-policy'), /default-src 'self'/, `${p} CSP default-src`);
      assert.match(h('content-security-policy'), /script-src 'self'(?!.*unsafe)/, `${p} CSP script-src self without unsafe-*`);
      assert.match(h('content-security-policy'), /frame-ancestors 'none'/, `${p} frame-ancestors`);
      assert.match(h('referrer-policy'), /no-referrer/, `${p} referrer-policy`);
      assert.match(h('x-frame-options'), /deny/i, `${p} x-frame-options`);
      assert.equal(h('x-powered-by'), '', `${p} must not advertise x-powered-by`);
    }
  });

  test('CSP forbids off-origin connects, images and fonts; frames only from the four approved sites', async () => {
    const csp = (await guest.get('/')).headers.get('content-security-policy') || '';
    // v0.4.2 (web editor package): four named video and community sites may be shown in a frame, and only in a frame. A tile loads
    // nothing from them until the visitor presses its button. Every other directive still allows no outside origin.
    const FRAMES = ['https://www.youtube-nocookie.com', 'https://player.vimeo.com', 'https://player.twitch.tv', 'https://discord.com'];
    const parts = Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
    assert.deepEqual((parts['frame-src'] || []).filter((x) => /^https?:/.test(x)).sort(), [...FRAMES].sort(), 'frames: exactly the four approved sites');
    for (const [k, v] of Object.entries(parts)) if (k !== 'frame-src') assert.equal(v.some((x) => /^https?:/.test(x)), false, `${k} must not allow any external origin`);
    assert.doesNotMatch(csp, /\*/, 'CSP must not use wildcards');
  });

  test('index.html: html lang, title, viewport, main landmark', async () => {
    const r = await guest.get('/');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') || '', /text\/html/);
    assert.match(r.raw, /<html[^>]+lang="/i);
    assert.match(r.raw, /<title>[^<]+<\/title>/i);
    assert.match(r.raw, /name="viewport"/i);
  });

  test('static files reference no off-origin resources (fonts, scripts, css, images, fetch)', async () => {
    const bad = [];
    const walk = (d) => readdirSync(d).forEach((f) => { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : scan(p); });
    const scan = (p) => {
      if (!/\.(html|css|js|mjs|svg)$/.test(p)) return;
      const s = readFileSync(p, 'utf8');
      const rules = [
        /<(?:link|script|img|source|iframe|video|audio|embed)\b[^>]*\b(?:src|href)=["']https?:\/\//gi,
        /url\(\s*["']?https?:\/\//gi,
        /@import\s+(?:url\()?["']?https?:\/\//gi,
        /(?:fetch|EventSource|WebSocket|XMLHttpRequest[^;]*open)\s*\(\s*[`"']https?:\/\//gi,
        /\bimport\s*\(?\s*["']https?:\/\//gi,
      ];
      for (const re of rules) { const m = s.match(re); if (m) bad.push(`${p.replace(ROOT + '/', '')}: ${m[0].slice(0, 80)}`); }
    };
    walk(join(ROOT, 'public'));
    assert.deepEqual(bad, [], 'off-origin loads found (README: no external network calls at runtime)');
  });

  test('unknown /api path is JSON 404 not_found, never HTML', async () => {
    const r = await guest.get('/api/this-does-not-exist');
    assert.equal(r.status, 404);
    assert.equal(r.body?.error?.code, 'not_found');
  });

  test('wrong method on existing path is 405 method_not_allowed', async () => {
    const r = await guest.req('DELETE', '/api/health');
    assert.equal(r.status, 405);
    assert.equal(r.body?.error?.code, 'method_not_allowed');
  });

  test('SPA fallback: extensionless route serves index.html; missing file-like path is 404', async () => {
    const a = await guest.get('/room/abc');
    assert.equal(a.status, 200);
    assert.match(a.raw, /<html/i);
    const b = await guest.get('/missing-file.js');
    assert.equal(b.status, 404, 'a missing .js must not fall back to index.html');
  });

  test('GET /api/me as guest', async () => {
    const r = await guest.get('/api/me');
    assert.equal(r.status, 200);
    assert.deepEqual({ a: r.body.authenticated, u: r.body.user }, { a: false, u: null });
  });

  test('auth providers (v0.5.20): name and password; the developer sign-in in this test start; google, discord and patreon unavailable with a reason', async () => {
    const r = await guest.get('/api/auth/providers');
    assert.equal(r.status, 200);
    const by = Object.fromEntries(r.body.providers.map((p) => [p.id, p]));
    assert.ok(by.google && by.discord && by.patreon);
    assert.equal(by.password.available, true); assert.equal(by.dev.simulated, true);
    for (const id of ['google', 'discord']) { assert.equal(by[id].available, false); assert.ok(by[id].reason); assert.equal(by[id].simulated, undefined); }
    assert.equal(by.patreon.available, false);
    assert.ok(by.patreon.reason);
    const p = await guest.get('/api/patreon/status');
    assert.equal(p.body.available, false);
  });

  test('dev sign-in: cookie lvtt_sid HttpOnly, SameSite=Lax, Path=/, only one cookie; /api/me authenticated', async () => {
    const c = new Client(srv.url);
    const r = await c.post('/api/auth/dev-signin', { displayName: uniq('smoke') });
    assert.equal(r.status, 200, r.raw);
    assert.equal(r.setCookie.length, 1, 'exactly one Set-Cookie (README: one session cookie)');
    const ck = r.setCookie[0];
    assert.match(ck, /^lvtt_sid=/);
    assert.match(ck, /HttpOnly/i);
    assert.match(ck, /SameSite=Lax/i);
    assert.match(ck, /Path=\//i);
    const sid = ck.split(';')[0].split('=')[1];
    assert.ok(sid.length >= 32, `session id has >= 32 chars of entropy (got ${sid.length})`);
    const me = await c.get('/api/me');
    assert.equal(me.body.authenticated, true);
    assert.equal(me.body.user.staff, null);
    const out = await c.post('/api/auth/signout', {});
    assert.equal(out.status, 200);
    const after = await new Client(srv.url).req('GET', '/api/me', { headers: { cookie: `lvtt_sid=${sid}` } });
    assert.equal(after.body.authenticated, false, 'signed-out session id must be dead server-side');
  });

  test('seeded staff: Mara admin, Dev and Sol moderators; sample players are not staff', async () => {
    const m = await signIn(srv.url, 'Mara');
    assert.equal(m.me.staff, 'admin');
    for (const n of ['Dev', 'Sol']) assert.equal((await signIn(srv.url, n)).me.staff, 'moderator', n);
    assert.equal((await signIn(srv.url, 'Rook')).me.staff, null);
  });

  test('guest-readable collections respond 200 with documented top-level keys', async () => {
    const want = { '/api/pages': 'pages', '/api/footer': 'footer', '/api/banner': 'banner', '/api/slots': 'slots', '/api/icons': 'icons', '/api/links': 'links', '/api/games': 'games', '/api/lfg': 'posts', '/api/rulebook': 'sections', '/api/compendium': 'entries', '/api/patreon/status': 'available' };
    for (const [p, k] of Object.entries(want)) {
      const r = await guest.get(p);
      assert.equal(r.status, 200, `${p} -> ${r.status} ${r.raw.slice(0, 120)}`);
      assert.ok(k in r.body, `${p} has key ${k}`);
    }
  });

  test('every page key returns a live doc (blocks, tiles, layout, sections) and a footer', async () => {
    const list = await guest.get('/api/pages');
    const keys = list.body.pages.map((p) => p.key);
    for (const k of PAGE_KEYS) assert.ok(keys.includes(k), `page key ${k} listed`);
    for (const k of keys) {
      const r = await guest.get(`/api/pages/${k}`);
      assert.equal(r.status, 200, `${k} ${r.raw.slice(0, 100)}`);
      assert.equal(r.body.key, k);
      assert.equal(r.body.isDraft, false, `${k}: guest must never receive a draft`);
      for (const f of ['blocks', 'tiles', 'sections']) assert.ok(Array.isArray(r.body.doc[f]), `${k}.doc.${f} array`);
      for (const d of ['desktop', 'tablet', 'phone']) assert.ok(r.body.doc.layout && r.body.doc.layout[d], `${k}.doc.layout.${d}`);
      assert.ok(r.body.footer && r.body.footer.cols?.length === 3, `${k} footer has exactly 3 columns`);
    }
  });

  test('unknown page key is 404', async () => {
    const r = await guest.get('/api/pages/not-a-page');
    assert.equal(r.status, 404);
  });

  test('rulebook: titles and links only; every url is on rpg.angelssword.com; no long text (book of truth is never copied)', async () => {
    const r = await guest.get('/api/rulebook');
    assert.ok(r.body.sections.length > 10);
    assert.match(r.body.url, /^https:\/\/rpg\.angelssword\.com\//);
    for (const s of r.body.sections) {
      assert.match(s.url, /^https:\/\/rpg\.angelssword\.com\//, `section ${s.title}`);
      for (const [k, v] of Object.entries(s)) if (typeof v === 'string') assert.ok(v.length <= 160, `section field ${k} is ${v.length} chars (rulebook wording must not be stored)`);
    }
    const q = await guest.get('/api/rulebook?q=combat');
    assert.equal(q.status, 200);
    assert.ok(q.body.sections.length <= r.body.sections.length);
  });

  test('compendium: sorts and filters work; invalid sort rejected; official entries link out and carry no rule text', async () => {
    const base = await guest.get('/api/compendium');
    assert.ok(base.body.total >= 50, `total ${base.body.total}`);
    for (const s of ['name', 'danger', 'type', 'region']) { const r = await guest.get(`/api/compendium?sort=${s}`); assert.equal(r.status, 200, s); }
    const bad = await guest.get('/api/compendium?sort=__proto__');
    assert.ok([400, 200].includes(bad.status));
    if (bad.status === 200) assert.equal(bad.body.entries.length, base.body.entries.length, 'unknown sort must not change membership');
    const off = base.body.entries.filter((e) => e.source === 'official');
    assert.ok(off.length > 50);
    for (const e of off) { assert.ok(e.officialUrl?.startsWith('https://rpg.angelssword.com/'), `${e.name} officialUrl`); assert.ok(!e.text, `${e.name} must not carry rule text`); }
    const q = await guest.get('/api/compendium?q=wolf');
    assert.ok(q.body.entries.length > 0 && q.body.entries.every((e) => /wolf/i.test(e.name + e.type + (e.region || ''))));
  });

  test('games listing for a guest: canJoin false, no private games, no inviteCode or plan', async () => {
    const r = await guest.get('/api/games');
    assert.ok(r.body.games.length > 0);
    for (const g of r.body.games) {
      assert.notEqual(g.vis, 'private', `private game ${g.name} listed to a guest`);
      assert.equal(g.canJoin, false);
      assert.ok(!('inviteCode' in g) && !('plan' in g), 'GM-only fields leaked in a listing');
      assert.equal(g.me, null);
    }
  });

  test('Me / Game / Character shapes match docs/API.md', async () => {
    const c = await signIn(srv.url, uniq('shape'));
    const me = c.me;
    for (const k of ['id', 'displayName', 'staff', 'restricted', 'trustedGm', 'providers', 'prefs', 'onboarding', 'createdAt']) assert.ok(k in me, `Me.${k}`);
    assert.equal(typeof me.csrf, 'string', 'Me.csrf');
    assert.ok(!('email' in me) || me.email === null || typeof me.email === 'string');
    const g = await c.post('/api/games', { name: 'Shape Game' });
    assert.equal(g.status, 201 === g.status ? 201 : 200);
    const gm = g.body.game;
    for (const k of ['id', 'name', 'gm', 'vis', 'description', 'players', 'max', 'open', 'banner', 'spectate', 'session', 'me', 'canJoin', 'createdAt', 'settings', 'inviteCode']) assert.ok(k in gm, `Game.${k}`);
    assert.equal(gm.vis, 'private', 'new games are private');
    assert.equal(gm.max, 5);
    assert.equal(gm.me?.role, 'gm');
    const ch = await c.post('/api/characters', { name: 'Shape Char' });
    assert.ok([200, 201].includes(ch.status), ch.raw);
    const cc = ch.body.character;
    for (const k of ['id', 'ownerId', 'name', 'main', 'sub', 'derived', 'classes', 'inv', 'resources', 'abilities', 'createdAt', 'updatedAt']) assert.ok(k in cc, `Character.${k}`);
  });

  test('persistence: data survives a server restart', async () => {
    const c = await signIn(srv.url, uniq('persist'));
    const g = await c.post('/api/games', { name: 'Persist ' + uniq() });
    const ch = await c.post('/api/characters', { name: 'Persisted' });
    const id = g.body.game.id, cid = ch.body.character.id;
    await srv.restart();
    const again = new Client(srv.url);
    const me = await c.get('/api/me');
    assert.equal(me.body.authenticated, true, 'session survives restart');
    assert.equal((await c.get(`/api/games/${id}`)).status, 200);
    assert.equal((await c.get(`/api/characters/${cid}`)).status, 200);
    assert.equal((await again.get('/api/health')).status, 200);
  });

  test('server log has no stack traces or errors after the smoke run', async () => {
    assert.doesNotMatch(srv.log(), /\n\s+at\s+\S+.*\(.*:\d+:\d+\)/, 'stack trace in server log:\n' + srv.tail(15));
    assert.ok(srv.alive());
  });
});
