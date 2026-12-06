// v0.3.11 web editor: new tiles, pages staff create, the site menu, site polls, feeds, and the WE-01/WE-02/WE-12 fixes.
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

const tile = (id, type, cfg = {}, extra = {}) => ({ id, type, title: 'T ' + id, style: 'card', aud: 'all', cfg, ...extra });
const live = async (key) => (await admin.get('/api/pages/' + key)).body.doc;
const putTiles = (key, tiles, doc) => admin.put(`/api/pages/${key}/draft`, { doc: { ...doc, tiles } });
const footerWith = async (org) => ({ ...(await admin.get('/api/footer')).body.footer, org });
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64, 1)]);

test('WE-01: a publish without alsoFooter leaves the footer draft alone; alsoFooter:true publishes it', async () => {
  const before = (await admin.get('/api/footer')).body.footer.org;
  assert.equal((await admin.put('/api/footer/draft', { footer: await footerWith('Draft Org 1') })).status, 200);
  const d = await live('help');
  assert.equal((await putTiles('help', [...d.tiles, tile('we01', 'text', { body: 'x' })], d)).status, 200);
  assert.equal((await admin.post('/api/pages/help/publish', {})).status, 200);
  assert.equal((await admin.get('/api/footer')).body.footer.org, before);
  assert.equal((await admin.post('/api/pages/help/publish', { alsoFooter: true })).status, 200);
  assert.equal((await admin.get('/api/footer')).body.footer.org, 'Draft Org 1');
});

test('WE-02: a footer-only draft carries the live page, never doc:null', async () => {
  await admin.del('/api/pages/faq/draft');
  await admin.put('/api/footer/draft', { footer: await footerWith('Draft Org 2') });
  const r = await admin.get('/api/pages/faq/draft');
  assert.equal(r.status, 200);
  assert.ok(r.body.draft.onlyExtras);
  assert.ok(Array.isArray(r.body.draft.doc.tiles));
});

test('WE-12: discarding a page draft keeps the site-wide footer draft unless asked', async () => {
  await admin.put('/api/footer/draft', { footer: await footerWith('Draft Org 3') });
  const d = await live('help'); await putTiles('help', d.tiles.concat(tile('we12', 'text', { body: 'y' })), d);
  await admin.del('/api/pages/help/draft');
  assert.equal((await admin.get('/api/footer/draft')).body.draft.org, 'Draft Org 3');
  await admin.del('/api/pages/help/draft?footer=1');
  assert.equal((await admin.get('/api/footer/draft')).body.draft, null);
});

test('the new tile types save, and their settings are checked', async () => {
  const d = await live('help');
  const ok = [tile('h1', 'hero', { body: 'Hi', items: 'Go | #/games' }), tile('v1', 'video', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }), tile('v2', 'video', { url: 'https://youtu.be/dQw4w9WgXcQ' }),
    tile('e1', 'embed', { url: 'https://twitch.tv/angels_sword' }), tile('e2', 'embed', { url: 'https://discord.com/widget?id=123456789012345678' }), tile('c1', 'callout', { pick: 'warn', body: 'Careful' }),
    tile('cd', 'countdown', { date: '2030-01-01T10:00:00.000Z' }), tile('st', 'status', { flag: false, pick: 'maint', body: 'Down for an hour' }), tile('q1', 'quote', { body: 'Words', line: 'Someone' }),
    tile('p1', 'poll', { items: 'A\nB\nC' }), tile('tb', 'table', { items: 'A | B\n1 | 2' })];
  assert.equal((await putTiles('help', ok, d)).status, 200);
  for (const [bad, why] of [
    [tile('b1', 'video', { url: 'https://evil.example/video' }), 'video host'],
    [tile('b2', 'embed', { url: 'https://example.com/widget' }), 'embed host'],
    [tile('b3', 'callout', { pick: 'loud' }), 'callout kind'],
    [tile('b4', 'countdown', { date: 'tomorrow-ish' }), 'date'],
    [tile('b5', 'text', { date: '2030-01-01T00:00:00Z' }), 'date on a tile that takes none'],
    [tile('b6', 'poll', { items: 'only one' }), 'poll options'],
    [tile('b7', 'gallery', { items: 'ast_ffffffffffff | missing picture' }), 'unknown picture'],
    [tile('b8', 'hero', { url: 'javascript:alert(1)' }), 'script address'],
    [tile('b9', 'nosuchtile', {}), 'type'],
  ]) assert.equal((await putTiles('help', [bad], d)).status, 400, why);
  await admin.del('/api/pages/help/draft');
});

test('sound files: admins upload MP3/Ogg/WAV for the Audio player; pictures and sounds do not mix', async () => {
  assert.equal((await user.upload('audio', MP3, 'audio/mpeg')).status, 403);
  assert.equal((await admin.upload('audio', PNG_1x1, 'image/png')).status, 415);
  const a = await admin.upload('audio', MP3, 'audio/mpeg');
  assert.equal(a.status, 200); assert.equal(a.body.asset.contentType, 'audio/mpeg');
  const p = await admin.upload('block', PNG_1x1);
  const d = await live('help');
  assert.equal((await putTiles('help', [tile('au', 'audio', { asset: a.body.asset.id, line: 'Theme' })], d)).status, 200);
  assert.equal((await putTiles('help', [tile('au', 'audio', { asset: p.body.asset.id })], d)).status, 400);
  assert.equal((await putTiles('help', [tile('hp', 'hero', { asset: a.body.asset.id })], d)).status, 400);
  assert.equal((await putTiles('help', [tile('ga', 'gallery', { items: `${p.body.asset.id} | A picture` })], d)).status, 200);
  await admin.del('/api/pages/help/draft');
});

test('pages staff create: draft until published, menu/Home/footer drafts, audience, remove with redirect, restore', async () => {
  assert.equal((await mod.post('/api/custom-pages', { title: 'Nope', slug: 'nope', aud: 'all', start: 'blank' })).status, 403);
  assert.equal((await admin.post('/api/custom-pages', { title: 'Games', slug: 'games', aud: 'all', start: 'blank' })).status, 400);
  assert.equal((await admin.post('/api/custom-pages', { title: 'Bad', slug: 'Bad Slug!', aud: 'all', start: 'blank' })).status, 400);
  const c = await admin.post('/api/custom-pages', { title: 'How to play', slug: 'how-to-play', aud: 'all', start: 'starter', starter: 'guide', menu: { after: 'worldmap' }, homeLink: true, footerCol: 1 });
  assert.equal(c.status, 200, c.text);
  assert.deepEqual(c.body.touched.sort(), ['footer', 'home', 'menu']);
  assert.equal((await admin.post('/api/custom-pages', { title: 'Again', slug: 'how-to-play', aud: 'all', start: 'blank' })).status, 409);
  // not public yet
  assert.equal((await guest.get('/api/pages/p-how-to-play')).status, 404);
  assert.ok(!(await guest.get('/api/site')).body.customPages.some((p) => p.slug === 'how-to-play'));
  const dr = await admin.get('/api/pages/p-how-to-play/draft');
  assert.deepEqual(dr.body.draft.doc.tiles.map((x) => x.type), ['hero', 'steps', 'faq']);
  const navd = await admin.get('/api/nav/draft');
  const at = navd.body.items.findIndex((x) => x.route === 'p/how-to-play');
  assert.equal(navd.body.items[at - 1].route, 'worldmap'); assert.equal(navd.body.items[at].group, 'Library');
  assert.ok((await admin.get('/api/pages/home/draft')).body.draft.doc.tiles.some((x) => x.id === 'lnk-how-to-play'));
  assert.match((await admin.get('/api/footer/draft')).body.draft.cols[1].items, /How to play \| #\/p\/how-to-play/);
  // publish the page and the menu together
  assert.equal((await admin.post('/api/pages/p-how-to-play/publish', { alsoNav: true })).status, 200);
  assert.equal((await guest.get('/api/pages/p-how-to-play')).status, 200);
  const site = (await guest.get('/api/site')).body;
  assert.ok(site.nav.some((x) => x.route === 'p/how-to-play' && x.live));
  assert.ok(site.customPages.some((p) => p.slug === 'how-to-play' && p.live));
  // signed-in only
  assert.equal((await admin.patch('/api/custom-pages/how-to-play', { aud: 'in', title: 'How to play Lyrian' })).status, 200);
  assert.equal((await guest.get('/api/pages/p-how-to-play')).status, 401);
  assert.equal((await user.get('/api/pages/p-how-to-play')).body.title, 'How to play Lyrian');
  assert.ok(!(await guest.get('/api/nav')).body.items.some((x) => x.route === 'p/how-to-play'));
  // remove: off the menu, address redirects, restore brings it back
  assert.equal((await admin.raw('DELETE', '/api/custom-pages/how-to-play', { body: { redirect: 'p/how-to-play', keepHistory: true } })).status, 400);
  assert.equal((await admin.raw('DELETE', '/api/custom-pages/how-to-play', { body: { redirect: 'faq', keepHistory: true } })).status, 200);
  assert.equal((await user.get('/api/pages/p-how-to-play')).status, 404);
  const s2 = (await guest.get('/api/site')).body;
  assert.ok(!s2.nav.some((x) => x.route === 'p/how-to-play'));
  assert.ok(s2.customPages.some((p) => p.slug === 'how-to-play' && p.removed && p.redirect === 'faq'));
  assert.equal((await admin.post('/api/custom-pages', { title: 'Reuse', slug: 'how-to-play', aud: 'all', start: 'blank' })).status, 409);
  assert.equal((await admin.post('/api/custom-pages/how-to-play/restore')).status, 200);
  assert.equal((await user.get('/api/pages/p-how-to-play')).status, 200);
  // copy, then remove without history: the address can be used again
  const cp = await admin.post('/api/custom-pages', { title: 'Copy of help', slug: 'help-copy', aud: 'all', start: 'copy', copyFrom: 'help' });
  assert.equal(cp.status, 200);
  const helpIds = (await live('help')).tiles.map((x) => x.id);
  const copyIds = (await admin.get('/api/pages/p-help-copy/draft')).body.draft.doc.tiles.map((x) => x.id);
  assert.ok(copyIds.every((id) => !helpIds.includes(id)), 'copied tiles get new ids');
  assert.equal((await admin.raw('DELETE', '/api/custom-pages/help-copy', { body: { redirect: 'home', keepHistory: false } })).status, 200);
  assert.equal((await admin.post('/api/custom-pages/help-copy/restore')).status, 409);
  assert.equal((await admin.post('/api/custom-pages', { title: 'Fresh', slug: 'help-copy', aud: 'all', start: 'blank' })).status, 200);
  await admin.del('/api/pages/home/draft?footer=1&nav=1');
});

test('site menu: draft rules and publish', async () => {
  const base = (await admin.get('/api/nav/draft')).body.items.map(({ route, label, group, hidden }) => ({ route, label, group, hidden }));
  const hideHome = base.map((x) => (x.route === 'home' ? { ...x, hidden: true } : x));
  assert.equal((await admin.put('/api/nav/draft', { items: hideHome })).status, 400);
  assert.equal((await admin.put('/api/nav/draft', { items: [...base, base[1]] })).status, 400);
  assert.equal((await admin.put('/api/nav/draft', { items: [...base, { route: 'p/nope', label: 'Nope', group: '' }] })).status, 400);
  assert.equal((await mod.put('/api/nav/draft', { items: base })).status, 403);
  const renamed = base.map((x) => (x.route === 'faq' ? { ...x, label: 'Questions', group: 'Library' } : x.route === 'friends' ? { ...x, hidden: true } : x));
  renamed.reverse();
  assert.equal((await admin.put('/api/nav/draft', { items: renamed })).status, 200);
  assert.ok(!(await guest.get('/api/site')).body.nav.some((x) => x.label === 'Questions'), 'drafts are not live');
  const prev = await admin.get('/api/pages/home?preview=1');
  assert.ok(prev.body.nav.some((x) => x.label === 'Questions'), 'the editor preview gets the draft menu');
  assert.equal((await admin.post('/api/nav/publish')).status, 200);
  const nav = (await guest.get('/api/site')).body.nav;
  assert.equal(nav.find((x) => x.route === 'faq').label, 'Questions');
  assert.ok(!nav.some((x) => x.route === 'friends'), 'hidden entries are not sent');
  assert.equal(nav[0].route, 'account', 'the stored order is kept');
  await admin.put('/api/nav/draft', { items: base }); await admin.post('/api/nav/publish');
});

test('site polls: one vote per account, results after voting or closing', async () => {
  const d = await live('help');
  await putTiles('help', [...d.tiles, tile('sp', 'poll', { items: 'North\nSouth' }), tile('sp2', 'poll', { items: 'Yes\nNo', date: '2000-01-01T00:00:00.000Z' })], d);
  await admin.post('/api/pages/help/publish', {});
  const g = await guest.get('/api/site-polls/help');
  assert.deepEqual(g.body.polls.sp.options, ['North', 'South']); assert.equal(g.body.polls.sp.counts, undefined);
  assert.equal((await guest.post('/api/site-polls/help/sp/vote', { option: 0 })).status, 401);
  assert.equal((await user.post('/api/site-polls/help/sp/vote', { option: 5 })).status, 400);
  const v = await user.post('/api/site-polls/help/sp/vote', { option: 1 });
  assert.equal(v.status, 200); assert.deepEqual(v.body.poll.counts, [0, 1]); assert.equal(v.body.poll.mine, 1);
  await user.post('/api/site-polls/help/sp/vote', { option: 0 });
  assert.deepEqual((await user.get('/api/site-polls/help')).body.polls.sp.counts, [1, 0], 'changing a vote replaces it');
  assert.equal((await user.post('/api/site-polls/help/sp2/vote', { option: 0 })).status, 409);
  assert.ok((await guest.get('/api/site-polls/help')).body.polls.sp2.closed);
  assert.equal((await user.post('/api/site-polls/help/nosuch/vote', { option: 0 })).status, 404);
});

test('feeds for the new tiles: rulebook section word for word, classes, dice demo', async () => {
  const toc = (await guest.get('/api/rulebook')).body.sections;
  if (toc.length) {
    const s = await guest.get('/api/rulebook/section/' + toc[1].anchor);
    assert.equal(s.status, 200); assert.equal(s.body.section.title, toc[1].title);
    assert.ok(Array.isArray(s.body.section.blocks));
  }
  assert.equal((await guest.get('/api/rulebook/section/no-such-section-here')).status, 404);
  const cl = await guest.get('/api/official/classes');
  assert.equal(cl.status, 200); assert.ok(Array.isArray(cl.body.classes));
  for (const move of ['light', 'heavy', 'precise']) {
    const r = await guest.post('/api/dice/try', { move });
    assert.equal(r.status, 200, r.text);
    assert.ok(r.body.accuracy.total >= 3 && r.body.accuracy.total <= 24, r.body.accuracy.text);
    assert.ok(r.body.damage.total >= 3, r.body.damage.text);
  }
  assert.equal((await guest.post('/api/dice/try', { move: 'fireball' })).status, 400);
});

test('the CSP lets only the approved video and embed hosts load in a frame', async () => {
  const r = await guest.get('/');
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /frame-src 'self' https:\/\/www\.youtube-nocookie\.com https:\/\/player\.vimeo\.com https:\/\/player\.twitch\.tv https:\/\/discord\.com/);
});
