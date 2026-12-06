// L2: web editor integrity: draft vs live, publish, history/restore, stale drafts, schedule + tick, footer, banner, audience filtering, limits, races.
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, serverExists } from './helpers/server.mjs';
import { Client, signIn, uniq } from './helpers/client.mjs';
import { DEV_ENV, SKIP } from './helpers/config.mjs';

const skip = !serverExists() && SKIP;
let srv, guest, user, mod, admin, admin2;
const clone = (o) => JSON.parse(JSON.stringify(o));
const live = async (c, k = 'home', q = '') => (await c.get(`/api/pages/${k}${q}`)).body;
const hasText = (o, s) => JSON.stringify(o).includes(s);
const tile = (base, title, extra = {}) => ({ ...clone(base), id: 'qa_' + uniq('t'), title, ...extra });

describe('web editor integrity', { skip }, () => {
  let baseTile;
  before(async () => {
    srv = await startServer({ env: DEV_ENV });
    guest = new Client(srv.url);
    user = await signIn(srv.url, uniq('pubuser'));
    mod = await signIn(srv.url, 'Dev');
    admin = await signIn(srv.url, 'Mara');
    admin2 = await signIn(srv.url, 'Mara');
    const h = await live(guest);
    baseTile = h.doc.tiles[0] || { type: 'links', title: 'x', style: 'card', aud: 'all', cfg: { items: 'A | https://rpg.angelssword.com/' } };
  });
  after(async () => { if (srv) await srv.stop(); });

  test('draft content is invisible to guests, users and ?preview=1 from non-staff; visible to staff preview', async () => {
    const canary = 'DRAFT-CANARY-' + uniq();
    const doc = clone((await live(admin)).doc);
    doc.tiles.push(tile(baseTile, canary));
    const put = await admin.put('/api/pages/home/draft', { doc });
    assert.equal(put.status, 200, put.raw.slice(0, 200));
    for (const [who, c] of [['guest', guest], ['user', user]]) {
      for (const q of ['', '?preview=1', '?preview=true', '?draft=1']) {
        const r = await live(c, 'home', q);
        assert.ok(!hasText(r, canary), `${who} saw draft content with ${q || 'no query'}`);
        assert.ok(r.isDraft === false || ['forbidden', 'not_staff', 'unauthenticated'].includes(r.error?.code), `${who} ${q}: isDraft=${r.isDraft} error=${r.error?.code}`);
      }
    }
    assert.equal((await guest.get('/api/pages/home/draft')).status, 401);
    assert.equal((await user.get('/api/pages/home/draft')).status, 403);
    const pv = await live(mod, 'home', '?preview=1');
    assert.ok(hasText(pv, canary), 'staff preview should show the draft');
    const pl = await guest.get('/api/pages');
    assert.ok(!hasText(pl.body, 'hasDraft'), 'hasDraft is staff-only');
    await admin.del('/api/pages/home/draft');
  });

  test('publish: live changes, version +1 exactly, history row with author, audit row; second publish without draft is 409', async () => {
    const v0 = (await live(guest)).version;
    const canary = 'PUB-' + uniq();
    const doc = clone((await live(admin)).doc);
    doc.tiles.push(tile(baseTile, canary));
    await admin.put('/api/pages/home/draft', { doc });
    const pub = await admin.post('/api/pages/home/publish', {});
    assert.equal(pub.status, 200, pub.raw.slice(0, 200));
    assert.equal(pub.body.version, v0 + 1);
    const g = await live(guest);
    assert.ok(hasText(g, canary), 'guest sees published tile');
    assert.equal(g.version, v0 + 1);
    const hist = await admin.get('/api/pages/home/history');
    assert.equal(hist.body.versions[0].version, v0 + 1, 'newest first');
    assert.ok(hist.body.versions[0].by?.name, 'author recorded');
    const audit = await admin.get('/api/staff/audit?limit=20');
    assert.ok(audit.body.entries.some((e) => /publish/i.test(e.action)), 'audit row for publish');
    const again = await admin.post('/api/pages/home/publish', {});
    assert.equal(again.status, 409);
    assert.equal((await live(guest)).version, v0 + 1, 'failed publish must not bump version');
  });

  test('stale draft: PUT with an old baseRev is 409 stale_draft; correct baseRev succeeds', async () => {
    const doc = clone((await live(admin)).doc);
    const a = await admin.put('/api/pages/help/draft', { doc });
    const rev = a.body.draft.rev;
    const b = await admin.put('/api/pages/help/draft', { doc, baseRev: rev });
    assert.equal(b.status, 200, b.raw.slice(0, 160));
    const stale = await admin.put('/api/pages/help/draft', { doc, baseRev: rev });
    assert.equal(stale.status, 409);
    assert.equal(stale.body?.error?.code, 'stale_draft');
    await admin.del('/api/pages/help/draft');
  });

  test('race: 6 concurrent PUTs with the same baseRev: exactly one wins, rest are stale_draft', async () => {
    const doc = clone((await live(admin)).doc);
    const a = await admin.put('/api/pages/games/draft', { doc });
    const rev = a.body.draft.rev;
    const rs = await Promise.all([admin, admin2, admin, admin2, admin, admin2].map((c, i) => c.put('/api/pages/games/draft', { doc: { ...doc, tiles: [...doc.tiles, tile(baseTile, 'race-' + i)] }, baseRev: rev })));
    const wins = rs.filter((r) => r.status === 200).length;
    assert.equal(wins, 1, `statuses ${rs.map((r) => r.status)}`);
    assert.ok(rs.filter((r) => r.status !== 200).every((r) => r.body?.error?.code === 'stale_draft'));
    const d = (await admin.get('/api/pages/games/draft')).body.draft;
    assert.equal(d.doc.tiles.filter((t) => /^race-/.test(t.title)).length, 1, 'draft holds exactly the winner');
    await admin.del('/api/pages/games/draft');
  });

  test('race: 6 concurrent publishes of one draft: exactly one succeeds, version bumps once, history gets one row', async () => {
    const k = 'rulebook';
    const v0 = (await live(guest, k)).version;
    const h0 = (await admin.get(`/api/pages/${k}/history`)).body.versions.length;
    const doc = clone((await live(admin, k)).doc);
    doc.tiles.push(tile(baseTile, 'pubrace-' + uniq()));
    await admin.put(`/api/pages/${k}/draft`, { doc });
    const rs = await Promise.all([admin, admin2, admin, admin2, admin, admin2].map((c) => c.post(`/api/pages/${k}/publish`, {})));
    assert.equal(rs.filter((r) => r.status === 200).length, 1, `statuses ${rs.map((r) => r.status)}`);
    assert.equal((await live(guest, k)).version, v0 + 1);
    assert.equal((await admin.get(`/api/pages/${k}/history`)).body.versions.length, h0 + 1);
  });

  test('history restore: draft equals the old version; live is untouched until publish; publishing restores it exactly', async () => {
    const k = 'compendium';
    const original = clone((await live(admin, k)).doc);
    const mk = async (tag) => { const d = clone((await live(admin, k)).doc); d.tiles.push(tile(baseTile, tag)); await admin.put(`/api/pages/${k}/draft`, { doc: d }); return (await admin.post(`/api/pages/${k}/publish`, {})).body.version; };
    const vA = await mk('A-' + uniq());
    const docA = clone((await live(guest, k)).doc);
    const vB = await mk('B-' + uniq());
    assert.equal(vB, vA + 1);
    const liveB = clone((await live(guest, k)).doc);
    const rest = await admin.post(`/api/pages/${k}/history/${vA}/restore`, {});
    assert.equal(rest.status, 200, rest.raw.slice(0, 200));
    assert.deepEqual(rest.body.draft.doc.tiles, docA.tiles, 'restored draft tiles equal version A');
    assert.deepEqual((await live(guest, k)).doc, liveB, 'live unchanged by restore');
    const pub = await admin.post(`/api/pages/${k}/publish`, {});
    assert.equal(pub.body.version, vB + 1, 'restore+publish creates a new version, history is never rewritten');
    assert.deepEqual((await live(guest, k)).doc.tiles, docA.tiles);
    assert.equal((await admin.post(`/api/pages/${k}/history/9999/restore`, {})).status, 404);
    assert.ok(original.tiles.length <= docA.tiles.length);
  });

  test('audience filtering: staff-only and signed-in-only tiles are absent from guest and user payloads', async () => {
    const k = 'friends';
    const c1 = 'AUD-STAFF-' + uniq(), c2 = 'AUD-IN-' + uniq(), c3 = 'AUD-GUEST-' + uniq();
    const doc = clone((await live(admin, k, '?preview=1')).doc);
    doc.tiles.push(tile(baseTile, c1, { aud: 'staff' }), tile(baseTile, c2, { aud: 'in' }), tile(baseTile, c3, { aud: 'guest' }));
    assert.equal((await admin.put(`/api/pages/${k}/draft`, { doc })).status, 200);
    assert.equal((await admin.post(`/api/pages/${k}/publish`, {})).status, 200);
    const g = await live(guest, k), u = await live(user, k), m = await live(mod, k);
    assert.ok(!hasText(g, c1) && !hasText(g, c2) && hasText(g, c3), 'guest: only guest tile');
    assert.ok(!hasText(u, c1) && hasText(u, c2) && !hasText(u, c3), 'user: in tile only');
    assert.ok(hasText(m, c1), 'staff sees staff tile');
  });

  test('layout.hide: content of a tile hidden on every device is not delivered to guests', async () => {
    const k = 'help';
    const secret = 'HIDDEN-TILE-' + uniq();
    const doc = clone((await live(admin, k, '?preview=1')).doc);
    const t = tile(baseTile, secret);
    doc.tiles.push(t);
    for (const d of ['desktop', 'tablet', 'phone']) doc.layout[d].hide = [...(doc.layout[d].hide || []), t.id];
    assert.equal((await admin.put(`/api/pages/${k}/draft`, { doc })).status, 200);
    assert.equal((await admin.post(`/api/pages/${k}/publish`, {})).status, 200);
    const g = await live(guest, k);
    assert.ok(!hasText(g.doc.tiles, secret), 'a tile hidden on desktop, tablet and phone is still sent to every guest (content leak)');
  });

  describe('validation limits (docs/API.md 1.3)', () => {
    const put = async (mut) => { const doc = clone((await live(admin, 'setup', '?preview=1')).doc); mut(doc); return admin.put('/api/pages/setup/draft', { doc }); };
    test('101 tiles, 101 blocks, 41 sections are rejected', async () => {
      assert.equal((await put((d) => { d.tiles = Array.from({ length: 101 }, (_, i) => tile(baseTile, 't' + i)); })).status, 400);
      assert.equal((await put((d) => { d.blocks = Array.from({ length: 101 }, (_, i) => ({ id: 'b' + i, t: 'text', head: 'x', body: 'y' })); })).status, 400);
      assert.equal((await put((d) => { d.sections = Array.from({ length: 41 }, (_, i) => ({ id: 's' + i, name: 'n' + i, pos: 'center', dark: 0, color: 'none', pad: 'md', fixed: false, width: 'full' })); })).status, 400);
    });
    test('tile title 81 chars, cfg.body 4001 chars, bad style/aud/span/rows/start values are rejected', async () => {
      assert.equal((await put((d) => d.tiles.push(tile(baseTile, 'x'.repeat(81))))).status, 400);
      assert.equal((await put((d) => d.tiles.push(tile(baseTile, 'ok', { cfg: { body: 'x'.repeat(4001) } })))).status, 400);
      for (const bad of [{ style: 'neon' }, { aud: 'everyone' }, { span: 13 }, { span: 2 }, { span: 'wide' }, { type: '' }, { type: '../../x' }]) assert.equal((await put((d) => d.tiles.push(tile(baseTile, 'ok', bad)))).status, 400, JSON.stringify(bad));
    });
    test('duplicate tile ids are rejected; layout keys may name built-in tiles (Prism uses ids like home:hero) but stay bounded strings', async () => {
      const dup = tile(baseTile, 'dup');
      assert.equal((await put((d) => { d.tiles.push(dup, clone(dup)); })).status, 400, 'duplicate tile ids');
      const ok = await put((d) => { d.layout.desktop.order = [...(d.layout.desktop.order || []), 'home:hero']; d.layout.desktop.span = { ...(d.layout.desktop.span || {}), 'home:hero': 12 }; });
      assert.equal(ok.status, 200, 'built-in tile ids in layout accepted: ' + ok.raw.slice(0, 120));
      assert.equal((await put((d) => { d.layout.desktop.span = { ghost: 99 }; })).status, 400, 'span 99');
      assert.equal((await put((d) => { d.layout.desktop.order = Array.from({ length: 500 }, (_, i) => 'k' + i); })).status, 400, '500 order entries');
      assert.equal((await put((d) => { d.layout.desktop.order = ['x'.repeat(500)]; })).status, 400, 'long id');
      assert.equal((await put((d) => { d.layout.desktop.order = [{ a: 1 }]; })).status, 400, 'non-string id');
    });
    test('doc over 200 KB is rejected; unknown top-level doc keys are rejected', async () => {
      const big = await put((d) => { d.blocks = Array.from({ length: 90 }, (_, i) => ({ id: 'bb' + i, t: 'text', head: 'x', body: 'y'.repeat(2500) })); });
      assert.ok([400, 413].includes(big.status), `${big.status}`);
      const extra = await admin.put('/api/pages/setup/draft', { doc: { blocks: [], evil: true } });
      assert.equal(extra.status, 400);
      const unknown = await admin.put('/api/pages/not-a-page/draft', { doc: {} });
      assert.equal(unknown.status, 404);
    });
    test('script-ish strings are stored verbatim as text (renderer must escape); __proto__ keys do not pollute', async () => {
      const r = await put((d) => d.tiles.push(tile(baseTile, '<img src=x onerror=alert(1)>', { cfg: { body: '<script>alert(1)</script>', items: 'x | javascript:alert(1)' } })));
      if (r.status < 300) assert.doesNotMatch(JSON.stringify((await admin.get('/api/pages/setup/draft')).body), /"javascript:alert/, 'unsafe link scheme accepted in tile items');
      const p = await admin.req('PUT', '/api/pages/setup/draft', { raw: '{"doc":{"__proto__":{"polluted":1},"tiles":[]}}', headers: { 'content-type': 'application/json' } });
      assert.ok(p.status >= 400 && p.status < 500, `${p.status}`);
      assert.equal(({}).polluted, undefined);
      await admin.del('/api/pages/setup/draft');
    });
  });

  describe('schedule + tick', () => {
    test('schedule in the past is 400; without a draft is 409; with a draft it lists; delete cancels; tick publishes once', async () => {
      const k = 'account';
      await admin.del(`/api/pages/${k}/draft`);
      const soon = new Date(Date.now() + 3600e3).toISOString();
      assert.equal((await admin.post(`/api/pages/${k}/schedule`, { at: soon })).status, 409, 'no draft');
      const doc = clone((await live(admin, k)).doc); const canary = 'SCHED-' + uniq(); doc.tiles.push(tile(baseTile, canary));
      await admin.put(`/api/pages/${k}/draft`, { doc });
      assert.equal((await admin.post(`/api/pages/${k}/schedule`, { at: new Date(Date.now() - 1000).toISOString() })).status, 400, 'past');
      assert.equal((await admin.post(`/api/pages/${k}/schedule`, { at: 'tomorrow' })).status, 400, 'bad date');
      assert.equal((await mod.post(`/api/pages/${k}/schedule`, { at: soon })).status, 403);
      const s = await admin.post(`/api/pages/${k}/schedule`, { at: soon });
      assert.equal(s.status, 200, s.raw.slice(0, 160));
      const list = (await mod.get('/api/publish-schedule')).body.items;
      assert.ok(list.some((x) => x.id === s.body.schedule.id));
      // cancel path
      const s2 = await admin.post(`/api/pages/${k}/schedule`, { at: new Date(Date.now() + 7200e3).toISOString() });
      assert.equal((await admin.del(`/api/publish-schedule/${s2.body.schedule.id}`)).status, 200);
      const v0 = (await live(guest, k)).version;
      const adv = await admin.post('/api/dev/clock', { advanceMs: 3 * 3600e3 });
      assert.equal(adv.status, 200, adv.raw.slice(0, 160));
      const g = await live(guest, k);
      assert.ok(hasText(g, canary), 'scheduled publish ran at the tick');
      assert.equal(g.version, v0 + 1);
      await admin.post('/api/dev/clock', { advanceMs: 3 * 3600e3 });
      assert.equal((await live(guest, k)).version, v0 + 1, 'tick must not publish the same schedule twice');
      assert.ok(!(await mod.get('/api/publish-schedule')).body.items.some((x) => x.key === k), 'fired schedule leaves the list');
      await admin.post('/api/dev/clock', { reset: true });
    });
    test('dev clock is admin-only', async () => {
      assert.equal((await user.post('/api/dev/clock', { advanceMs: 1 })).status, 403);
      assert.equal((await mod.post('/api/dev/clock', { advanceMs: 1 })).status, 403);
      assert.equal((await guest.post('/api/dev/clock', { advanceMs: 1 })).status, 401);
    });
  });

  describe('footer', () => {
    test('draft stays private until published; exactly three columns; alsoFooter publishes it with the page', async () => {
      const f = clone((await guest.get('/api/footer')).body.footer);
      const mark = 'FOOT-' + uniq();
      const d = { ...f, about: mark };
      assert.equal((await admin.put('/api/footer/draft', { footer: d })).status, 200);
      assert.ok(!hasText((await guest.get('/api/footer')).body, mark));
      assert.equal((await guest.get('/api/footer/draft')).status, 401);
      assert.equal((await user.get('/api/footer/draft')).status, 403);
      assert.equal((await admin.put('/api/footer/draft', { footer: { ...f, cols: f.cols.slice(0, 2) } })).status, 400, '2 columns');
      assert.equal((await admin.put('/api/footer/draft', { footer: { ...f, cols: [...f.cols, f.cols[0]] } })).status, 400, '4 columns');
      assert.equal((await admin.put('/api/footer/draft', { footer: d })).status, 200);
      const k = 'homebrew';
      const doc = clone((await live(admin, k)).doc); doc.tiles.push(tile(baseTile, 'withfooter-' + uniq()));
      await admin.put(`/api/pages/${k}/draft`, { doc });
      assert.equal((await admin.post(`/api/pages/${k}/publish`, { alsoFooter: true })).status, 200);
      assert.ok(hasText((await live(guest, k)).footer, mark), 'footer published with page');
      assert.ok(hasText((await guest.get('/api/footer')).body, mark));
    });
    test('footer field limits: oversized and non-string fields rejected', async () => {
      const f = clone((await guest.get('/api/footer')).body.footer);
      for (const bad of [{ about: 'x'.repeat(5000) }, { org: 123 }, { cols: 'x' }, { tag: null }, { org: { $ne: 1 } }]) assert.equal((await admin.put('/api/footer/draft', { footer: { ...f, ...bad } })).status, 400, JSON.stringify(bad).slice(0, 60));
      await admin.del('/api/footer/draft');
    });
  });

  describe('banner', () => {
    test('window logic: future start hidden, active shown, expired hidden; version bumps; guests never see admin state', async () => {
      const now = Date.now();
      await admin.del('/api/banner');
      const fut = await admin.put('/api/banner', { text: 'Soon', tone: 'info', start: new Date(now + 3600e3).toISOString(), end: new Date(now + 7200e3).toISOString() });
      assert.equal(fut.status, 200, fut.raw.slice(0, 160));
      assert.equal((await guest.get('/api/banner')).body.banner, null, 'scheduled banner must not show yet');
      assert.equal((await admin.get('/api/banner/admin')).body.banner.state, 'scheduled');
      const on = await admin.put('/api/banner', { text: 'Now', tone: 'event' });
      const v1 = on.body.banner.version;
      assert.equal((await guest.get('/api/banner')).body.banner?.text, 'Now');
      const on2 = await admin.put('/api/banner', { text: 'Now 2', tone: 'event' });
      assert.ok(on2.body.banner.version > v1, 'version bumps so dismissals reset');
      assert.equal((await guest.get('/api/banner/admin')).status, 401);
      assert.equal((await guest.get('/api/banner')).body.banner?.on, undefined, 'public view has no admin fields');
      assert.equal((await admin.put('/api/banner', { text: 'x', tone: 'info', start: new Date(now + 5000).toISOString(), end: new Date(now - 5000).toISOString() })).status, 400, 'end before start');
      assert.equal((await admin.put('/api/banner', { text: '', tone: 'info' })).status, 400);
      assert.equal((await admin.put('/api/banner', { text: 'x', tone: 'loud' })).status, 400);
      assert.equal((await admin.del('/api/banner')).status, 200);
      assert.equal((await guest.get('/api/banner')).body.banner, null);
    });
  });
});
