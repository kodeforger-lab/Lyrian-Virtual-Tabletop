import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, PNG_1x1 } from './helpers.js';

let t; let admin; let mod; let user; let guest;
before(async () => {
  t = await startApp();
  admin = t.client(); await admin.signIn('Mara');
  mod = t.client(); await mod.signIn('Dev');
  user = t.client(); await user.signIn('Plain Person');
  guest = t.client();
});
after(async () => { await t.stop(); });

const tile = (id, aud = 'all', title = 'T ' + id) => ({ id, type: 'text', title, style: 'card', aud, cfg: { body: 'hello' } });

test('/api/site gives the shell in one call; guests get me=null', async () => {
  const g = await guest.get('/api/site');
  assert.equal(g.status, 200);
  assert.equal(g.body.me, null);
  assert.ok(g.body.footer.org && Array.isArray(g.body.links) && Array.isArray(g.body.icons) && g.body.slots.length === 16);
  const a = await admin.get('/api/site');
  assert.equal(a.body.me.staff, 'admin');
});

test('page list is public; hasDraft only for staff', async () => {
  const g = await guest.get('/api/pages');
  assert.equal(g.body.pages.length, 21);   // 0.5.2: Sign in, Invitation, Level up and Page not found joined the list
  assert.ok(g.body.pages.every((p) => !('hasDraft' in p)));
  const a = await admin.get('/api/pages');
  assert.ok(a.body.pages.every((p) => typeof p.hasDraft === 'boolean'));
});

test('guest cannot reach drafts, preview, or editor endpoints', async () => {
  assert.equal((await guest.get('/api/pages/home/draft')).status, 401);
  assert.equal((await guest.get('/api/pages/home?preview=1')).status, 403);
  assert.equal((await user.get('/api/pages/home/draft')).status, 403);
  assert.equal((await user.put('/api/pages/home/draft', { doc: {} })).status, 403);
  assert.equal((await user.get('/api/pages/home?preview=1')).body.error.code, 'not_staff');
  assert.equal((await guest.get('/api/pages/nonsense')).status, 404);
});

test('tiles are filtered by audience on the server', async () => {
  const g = (await guest.get('/api/pages/home')).body.doc.tiles.map((x) => x.id);
  const u = (await user.get('/api/pages/home')).body.doc.tiles.map((x) => x.id);
  assert.ok(g.includes('th1') && !g.includes('th7') && !g.includes('n1'), 'guest sees all-audience tiles only');
  assert.ok(u.includes('th7') && u.includes('n1'), 'signed-in sees in-audience tiles');
  assert.ok(!u.includes('staffonly'));
});

test('draft lifecycle: save, live unchanged, preview, publish, history', async () => {
  const before = (await guest.get('/api/pages/help')).body;
  const doc = { tiles: [tile('t-a'), tile('t-b', 'staff'), tile('t-c', 'guest')], layout: { desktop: { order: ['t-a', 't-b', 't-c'], span: { 't-a': 6 } } } };
  const put = await admin.put('/api/pages/help/draft', { doc, baseRev: 0 });
  assert.equal(put.status, 200); assert.equal(put.body.draft.rev, 1);
  const live = (await guest.get('/api/pages/help')).body;
  assert.equal(live.version, before.version, 'live is untouched by a draft');
  assert.deepEqual(live.doc.tiles.map((x) => x.id), before.doc.tiles.map((x) => x.id));
  const prev = await mod.get('/api/pages/help?preview=1');
  assert.equal(prev.body.isDraft, true);
  assert.deepEqual(prev.body.doc.tiles.map((x) => x.id), ['t-a', 't-b', 't-c'], 'preview shows every tile regardless of audience');
  assert.equal((await mod.get('/api/pages/help/draft')).body.draft.rev, 1, 'moderators can read the draft');
  const pub = await admin.post('/api/pages/help/publish', {});
  assert.equal(pub.status, 200); assert.equal(pub.body.version, before.version + 1);
  const after = (await user.get('/api/pages/help')).body;
  assert.deepEqual(after.doc.tiles.map((x) => x.id), ['t-a'], 'user sees t-a only (staff and guest tiles hidden)');
  assert.equal(after.doc.layout.desktop.span['t-a'], 6);
  assert.equal((await guest.get('/api/pages/help')).body.doc.tiles.map((x) => x.id).join(), 't-a,t-c');
  const hist = await admin.get('/api/pages/help/history');
  assert.equal(hist.body.versions[0].version, after.version);
  assert.equal(hist.body.versions[0].by.name, 'Mara');
  assert.equal((await admin.get('/api/pages/help/draft')).body.draft, null, 'publishing clears the draft');
  assert.equal((await admin.post('/api/pages/help/publish', {})).body.error.code, 'no_draft');
});

test('moderators are read-only on the editor; only a Web Page Editor or an Admin writes drafts (v0.4.4), and only an Admin goes live', async () => {
  const doc = { tiles: [tile('m1')] };
  const r = await mod.put('/api/pages/rulebook/draft', { doc });
  assert.equal(r.status, 403); assert.equal(r.body.error.code, 'needs_editor');
  assert.equal((await mod.post('/api/pages/rulebook/publish', {})).status, 403);
  assert.equal((await mod.put('/api/banner', { text: 'x', tone: 'info' })).status, 403);
  assert.equal((await mod.post('/api/links', { label: 'x', type: 'web', url: 'https://x.test' })).status, 403);
  assert.equal((await mod.upload('slot', PNG_1x1, 'image/png')).status, 403);
});

test('stale drafts conflict instead of overwriting (baseRev)', async () => {
  const a = await admin.put('/api/pages/compendium/draft', { doc: { tiles: [tile('c1')] }, baseRev: 0 });
  assert.equal(a.body.draft.rev, 1);
  const stale = await admin.put('/api/pages/compendium/draft', { doc: { tiles: [tile('c2')] }, baseRev: 0 });
  assert.equal(stale.status, 409); assert.equal(stale.body.error.code, 'stale_draft');
  const ok = await admin.put('/api/pages/compendium/draft', { doc: { tiles: [tile('c2')] }, baseRev: 1 });
  assert.equal(ok.body.draft.rev, 2);
  assert.equal((await admin.del('/api/pages/compendium/draft')).status, 200);
  assert.equal((await admin.get('/api/pages/compendium/draft')).body.draft, null);
});

test('draft validation: unknown keys, bad tile type, duplicate ids, unknown image, size cap', async () => {
  const bad = async (doc, code = 400) => { const r = await admin.put('/api/pages/account/draft', { doc }); assert.equal(r.status, code, JSON.stringify(r.body)); return r; };
  await bad({ tiles: [{ ...tile('x1'), type: 'nope' }] });
  await bad({ tiles: [{ ...tile('x1'), extra: 1 }] });
  await bad({ tiles: [tile('dup'), tile('dup')] });
  await bad({ blocks: [{ id: 'b1', t: 'image', assetId: 'ast_missing' }] });
  await bad({ tiles: [tile('bad id!')] });
  await bad({ layout: { desktop: { span: { a: 99 } } } });
  await bad({ script: '<script>' });
  const big = { tiles: Array.from({ length: 60 }, (_, i) => ({ ...tile('big' + i), cfg: { body: 'x'.repeat(3900) } })) };
  const r = await admin.put('/api/pages/account/draft', { doc: big });
  assert.equal(r.status, 413);
});

test('restore puts an old version back as a draft, not live; schedule runs on the dev clock', async () => {
  await admin.put('/api/pages/friends/draft', { doc: { tiles: [tile('f1')] } });
  const p1 = await admin.post('/api/pages/friends/publish', {});
  await admin.put('/api/pages/friends/draft', { doc: { tiles: [tile('f2')] } });
  await admin.post('/api/pages/friends/publish', {});
  const rest = await admin.post(`/api/pages/friends/history/${p1.body.version}/restore`, {});
  assert.equal(rest.status, 200);
  assert.deepEqual(rest.body.draft.doc.tiles.map((x) => x.id), ['f1']);
  assert.deepEqual((await guest.get('/api/pages/friends')).body.doc.tiles.map((x) => x.id), ['f2'], 'live still f2');
  assert.equal((await admin.post('/api/pages/friends/history/9999/restore', {})).status, 404);

  const past = await admin.post('/api/pages/friends/schedule', { at: new Date(Date.now() - 1000).toISOString() });
  assert.equal(past.status, 400);
  const at = new Date(Date.now() + 3600e3).toISOString();
  const s = await admin.post('/api/pages/friends/schedule', { at });
  assert.equal(s.status, 200);
  assert.equal((await admin.get('/api/publish-schedule')).body.items.length, 1);
  assert.deepEqual((await guest.get('/api/pages/friends')).body.doc.tiles.map((x) => x.id), ['f2'], 'not yet');
  const clk = await admin.post('/api/dev/clock', { advanceMs: 2 * 3600e3 });
  assert.equal(clk.status, 200);
  assert.deepEqual((await guest.get('/api/pages/friends')).body.doc.tiles.map((x) => x.id), ['f1'], 'scheduled publish went live');
  assert.equal((await admin.get('/api/publish-schedule')).body.items.length, 0);
  const hist = await admin.get('/api/pages/friends/history');
  assert.equal(hist.body.versions[0].by.name, 'Scheduled publish');
  assert.equal((await user.post('/api/dev/clock', { advanceMs: 1 })).status, 403);
  await admin.post('/api/dev/clock', { reset: true });
});

test('scheduling without a draft is refused; schedule can be cancelled', async () => {
  assert.equal((await admin.post('/api/pages/staff/schedule', { at: new Date(Date.now() + 9e6).toISOString() })).body.error.code, 'no_draft');
  await admin.put('/api/pages/staff/draft', { doc: { tiles: [tile('s1')] } });
  const s = await admin.post('/api/pages/staff/schedule', { at: new Date(Date.now() + 9e6).toISOString() });
  assert.equal((await admin.del(`/api/publish-schedule/${s.body.schedule.id}`)).status, 200);
  assert.equal((await admin.del(`/api/publish-schedule/${s.body.schedule.id}`)).status, 404);
  await admin.del('/api/pages/staff/draft');
});

test('footer: draft, preview alongside page, publish with page', async () => {
  const live = (await guest.get('/api/footer')).body.footer;
  const f = { ...live, org: 'Angel\'s Sword Test', cols: live.cols };
  assert.equal((await admin.put('/api/footer/draft', { footer: { ...f, cols: f.cols.slice(0, 2) } })).status, 400, 'must have exactly 3 columns');
  assert.equal((await admin.put('/api/footer/draft', { footer: f })).status, 200);
  assert.equal((await guest.get('/api/footer')).body.footer.org, live.org);
  assert.equal((await admin.get('/api/pages/search?preview=1')).body.footer.org, f.org);
  assert.equal((await admin.post('/api/footer/publish', {})).status, 200);
  assert.equal((await guest.get('/api/footer')).body.footer.org, f.org);
  assert.equal((await admin.post('/api/footer/publish', {})).body.error.code, 'no_draft');
});

test('banner: window states, public view, link validation, takedown', async () => {
  assert.equal((await user.get('/api/banner/admin')).status, 403);
  const soon = new Date(Date.now() + 3600e3).toISOString(); const later = new Date(Date.now() + 7200e3).toISOString();
  const sch = await admin.put('/api/banner', { text: 'Maintenance tonight', tone: 'maint', start: soon, end: later });
  assert.equal(sch.body.banner.state, 'scheduled');
  assert.equal((await guest.get('/api/banner')).body.banner, null, 'not visible before start');
  await admin.post('/api/dev/clock', { advanceMs: 5400e3 });
  const now = (await guest.get('/api/banner')).body.banner;
  assert.equal(now.text, 'Maintenance tonight'); assert.equal(now.tone, 'maint');
  await admin.post('/api/dev/clock', { advanceMs: 7200e3 });
  assert.equal((await guest.get('/api/banner')).body.banner, null, 'hidden after end');
  assert.equal((await admin.get('/api/banner/admin')).body.banner.state, 'expired');
  await admin.post('/api/dev/clock', { reset: true });
  assert.equal((await admin.put('/api/banner', { text: 'x', tone: 'info', link: 'javascript:alert(1)' })).status, 400);
  assert.equal((await admin.put('/api/banner', { text: 'x', tone: 'info', start: later, end: soon })).status, 400);
  const on = await admin.put('/api/banner', { text: 'Welcome', tone: 'info', link: '#rulebook' });
  assert.equal(on.body.banner.state, 'showing');
  assert.equal((await guest.get('/api/site')).body.banner.text, 'Welcome');
  await admin.del('/api/banner');
  assert.equal((await guest.get('/api/banner')).body.banner, null);
});

test('assets: PNG upload by raw bytes and JSON base64, magic-byte checks, SVG refused', async () => {
  const up = await admin.upload('block', PNG_1x1, 'image/png');
  assert.equal(up.status, 200); assert.equal(up.body.asset.contentType, 'image/png'); assert.equal(up.body.asset.w, 1);
  const got = await guest.raw('GET', up.body.asset.url);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('content-type'), 'image/png');
  assert.match(got.headers.get('cache-control'), /immutable/);
  assert.match(got.headers.get('content-security-policy'), /sandbox/);
  const j = await user.post('/api/assets', { purpose: 'token', contentType: 'image/png', data: PNG_1x1.toString('base64') });
  assert.equal(j.status, 200);
  assert.equal((await user.post('/api/assets', { purpose: 'block', contentType: 'image/png', data: PNG_1x1.toString('base64') })).status, 403, 'block images are admin-only');
  const svg = await admin.upload('block', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'image/svg+xml');
  assert.equal(svg.status, 415);
  const lie = await admin.post('/api/assets', { purpose: 'block', contentType: 'image/jpeg', data: PNG_1x1.toString('base64') });
  assert.equal(lie.status, 415, 'declared type must match the bytes');
  const html = await admin.upload('block', Buffer.from('<html>not an image</html>'), 'image/png');
  assert.equal(html.status, 415);
  assert.equal((await admin.upload('nope', PNG_1x1, 'image/png')).status, 400);
  assert.equal((await admin.post('/api/assets', { purpose: 'block', contentType: 'image/png', data: '!!!notbase64!!!' })).status, 400);
  assert.equal((await guest.upload('token', PNG_1x1, 'image/png')).status, 401);
  assert.equal((await guest.get('/api/assets/ast_missing')).status, 404);
  const fourK = Buffer.concat([PNG_1x1, Buffer.alloc(7 * 1024 * 1024)]); const tooBig = Buffer.concat([PNG_1x1, Buffer.alloc(8 * 1024 * 1024 + 10)]);
  assert.equal((await user.upload('token', fourK, 'image/png')).status, 200, 'v0.5.11: room for a 4K picture');
  assert.equal((await user.upload('token', tooBig, 'image/png')).status, 413, 'token cap is 8 MB');
});

test('images in pages must exist; slot draft then publish keeps history count', async () => {
  const up = await admin.upload('slot', PNG_1x1, 'image/png');
  const img = { assetId: up.body.asset.id, x: 50, y: 50, z: 100, nw: 1, nh: 1, alt: 'Test' };
  assert.equal((await admin.put('/api/slots/home-hero/draft', { ...img, assetId: 'ast_missing' })).status, 400);
  const d = await admin.put('/api/slots/home-hero/draft', img);
  assert.equal(d.body.slot.draft.assetId, up.body.asset.id);
  assert.equal((await guest.get('/api/site')).body.slots.find((s) => s.id === 'home-hero').live, null);
  assert.equal((await admin.post('/api/slots/home-hero/publish', {})).status, 200);
  assert.equal((await guest.get('/api/site')).body.slots.find((s) => s.id === 'home-hero').live.url, up.body.asset.url);
  assert.equal((await admin.post('/api/slots/home-hero/publish', {})).body.error.code, 'no_draft');
  assert.equal((await admin.put('/api/slots/nope/draft', img)).status, 404);
  const pg = await admin.put('/api/pages/games/draft', { doc: { blocks: [{ id: 'b1', t: 'image', assetId: up.body.asset.id, alt: 'x', ratio: '16/9' }] } });
  assert.equal(pg.status, 200);
  await admin.del('/api/pages/games/draft');
});

test('icons and links: validation and reference cleanup', async () => {
  const ic = await admin.post('/api/icons', { name: 'Sword', kind: 'built', spec: { shape: 'shield', color: 'gold', sym: 'book' } });
  assert.equal(ic.status, 200);
  assert.equal((await admin.post('/api/icons', { name: 'Bad', kind: 'built' })).status, 400);
  assert.equal((await admin.post('/api/icons', { name: 'Bad', kind: 'upload', assetId: 'ast_nope' })).status, 400);
  const l = await admin.post('/api/links', { label: 'Test link', type: 'web', url: 'https://example.test/x', icon: ic.body.icon.id, newTab: true });
  assert.equal(l.status, 200); assert.equal(l.body.link.newTab, true);
  assert.equal((await admin.post('/api/links', { label: 'Bad', type: 'web', url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await admin.post('/api/links', { label: 'Bad', type: 'page', url: 'nowhere' })).status, 400);
  assert.equal((await admin.post('/api/links', { label: 'Bad', type: 'web', url: 'https://x.test', icon: 'i-nope' })).status, 400);
  assert.equal((await admin.put(`/api/links/${l.body.link.id}`, { label: 'Renamed', type: 'page', url: 'rulebook' })).body.link.label, 'Renamed');
  await admin.del(`/api/icons/${ic.body.icon.id}`);
  assert.equal((await guest.get('/api/links')).body.links.find((x) => x.id === l.body.link.id).icon, '');
  assert.equal((await admin.del(`/api/links/${l.body.link.id}`)).status, 200);
  assert.equal((await admin.del(`/api/links/${l.body.link.id}`)).status, 404);
});

test('publishing and edits leave audit entries visible to admin', async () => {
  const a = await admin.get('/api/staff/audit');
  assert.equal(a.status, 200);
  const acts = a.body.entries.map((e) => e.action);
  assert.ok(acts.includes('Published a page'));
  assert.ok(acts.includes('Published the site banner'));
});

test('layout keys may name built-in tiles that are not stored records; bad characters are rejected', async () => {
  const ok = await admin.put('/api/pages/home/draft', { doc: { layout: { desktop: { order: ['home:hero', 'home:open-tables', 'x-th1', 'th2'], span: { 'home:hero': 12 }, hide: ['games:search'], start: { 'x-th1': 4 } } } } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual(ok.body.draft.doc.layout.desktop.order, ['home:hero', 'home:open-tables', 'x-th1', 'th2']);
  const bad = await admin.put('/api/pages/home/draft', { doc: { layout: { desktop: { span: { 'bad key!': 3 } } } } });
  assert.equal(bad.status, 400);
  assert.equal((await admin.put('/api/pages/home/draft', { doc: { layout: { desktop: { order: ['a'.repeat(61)] } } } })).status, 400);
  await admin.del('/api/pages/home/draft');
});

// v0.5.1 (web editor board "Forge Grimoire"): free placement is a sideways offset in columns, kept per screen size
test('a layout keeps a free-placement offset within eleven columns, and refuses anything else', async () => {
  const admin = t.client(); await admin.signIn('Mara');
  const put = (layout) => admin.put('/api/pages/help/draft', { doc: { tiles: [], blocks: [], sections: [], layout }, baseRev: 0 });
  await admin.del('/api/pages/help/draft');
  const ok = await put({ desktop: { order: [], span: {}, rows: {}, hide: [], start: { 'help:faq': 3 }, off: { 'help:faq': 0.35 } } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.equal(ok.body.draft.doc.layout.desktop.off['help:faq'], 0.35);
  assert.deepEqual(ok.body.draft.doc.layout.tablet.off, {}, 'every screen size has the map, empty when unset');
  await admin.del('/api/pages/help/draft');
  assert.equal((await put({ desktop: { off: { 'help:faq': 12 } } })).status, 400);
  assert.equal((await put({ desktop: { off: { 'help:faq': 'left' } } })).status, 400);
  assert.equal((await put({ desktop: { off: { 'bad id!': 1 } } })).status, 400);
  await admin.del('/api/pages/help/draft');
});

// v0.5.2: everything on a page is a tile, and every tile can be removed. Built-in parts are listed in `removed` so they can be put back.
test('a page keeps its removed parts; the sign-in form alone can be neither removed nor hidden; four more pages have layouts', async () => {
  const admin = t.client(); await admin.signIn('Mara');
  const keys = (await admin.get('/api/pages')).body.pages.map((p) => p.key);
  for (const k of ['signin', 'invite', 'levelup', 'notfound', 'search']) assert.ok(keys.includes(k), k);
  await admin.del('/api/pages/home/draft');
  const r = await admin.put('/api/pages/home/draft', { doc: { removed: ['home:hero', 'home:footer', 'home:hero'] } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.deepEqual(r.body.draft.doc.removed, ['home:hero', 'home:footer'], 'kept once each');
  assert.deepEqual((await t.client().get('/api/pages/home')).body.doc.removed, [], 'the live page is unchanged until it is published');
  assert.deepEqual((await admin.get('/api/pages/home?preview=1')).body.doc.removed, ['home:hero', 'home:footer']);
  const back = await admin.put('/api/pages/home/draft', { doc: { removed: [] }, baseRev: r.body.draft.rev }); assert.deepEqual(back.body.draft.doc.removed, []);
  assert.equal((await admin.put('/api/pages/home/draft', { doc: { removed: ['bad id!'] } })).status, 400);
  await admin.del('/api/pages/home/draft');
  assert.equal((await admin.put('/api/pages/signin/draft', { doc: { removed: ['signin:form'] } })).status, 400);
  assert.equal((await admin.put('/api/pages/signin/draft', { doc: { layout: { phone: { hide: ['signin:form'] } } } })).status, 400);
  const moved = await admin.put('/api/pages/signin/draft', { doc: { layout: { desktop: { span: { 'signin:form': 8 }, start: { 'signin:form': 3 } } }, removed: ['signin:footer'] } }); assert.equal(moved.status, 200);
  await admin.del('/api/pages/signin/draft');
});

test('v0.5.11: every picture upload has room for a 4K picture, from one shared table of sizes', async () => {
  const U = await import('../../public/js/rules/uploads.js'); const MB = 1024 * 1024;
  assert.equal(U.OUT_W, 3840); for (const [k, n] of Object.entries(U.UPLOAD_MAX)) if (k !== 'icon') assert.ok(n >= 8 * MB, `${k} has room for 4K`);
  const pad = (n) => Buffer.concat([PNG_1x1, Buffer.alloc(n - PNG_1x1.length)]);
  const a = admin, u = user;
  for (const [who, purpose] of [[a, 'block'], [a, 'section'], [a, 'slot'], [a, 'worldmap'], [u, 'map'], [u, 'banner'], [u, 'handout'], [u, 'portrait']]) {
    const ok = await who.upload(purpose, pad(U.UPLOAD_MAX[purpose] - 1024), 'image/png'); assert.equal(ok.status, 200, `${purpose}: ${ok.status}`);
    assert.equal((await who.upload(purpose, pad(U.UPLOAD_MAX[purpose] + 1024), 'image/png')).status, 413, `${purpose} over its size`);
  }
  assert.equal((await a.upload('icon', pad(600 * 1024), 'image/png')).status, 413, 'an icon stays small');
});
