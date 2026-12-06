// v0.4.4 (owner's decisions, Wed 2026-12-02): Web Page Editors get the web page editor, and they approve homebrew into official entries.
// They edit drafts; going live is asked of an Admin.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique, PNG_1x1 } from './helpers.js';

let t; let admin; let editor; let mod; let user;
before(async () => {
  t = await startApp(); admin = t.client(); await admin.signIn('Mara');
  editor = t.client(); await editor.signIn(unique('Editor')); mod = t.client(); await mod.signIn('Sol'); user = t.client(); await user.signIn(unique('Plain'));
  const r = await admin.post('/api/staff/roster', { name: editor.user.displayName, level: 'editor' });
  assert.ok([200, 201].includes(r.status), r.text);
  await editor.signIn(editor.user.displayName);
  assert.equal(editor.user.staff, 'editor');
});
after(async () => { await t.stop(); });

const blank = (live) => ({ blocks: [{ id: 'b1', t: 'text', head: 'Draft by an editor', body: 'Hello.' }], tiles: live.tiles || [], sections: live.sections || [], layout: live.layout || {} });

test('a Web Page Editor edits drafts in the web editor; a Moderator and a player cannot', async () => {
  const live = (await admin.get('/api/pages/help')).body.doc;
  for (const c of [mod, user]) assert.equal((await c.put('/api/pages/help/draft', { doc: blank(live) })).status, 403);
  assert.equal((await mod.put('/api/pages/help/draft', { doc: blank(live) })).body.error.code, 'needs_editor');
  const d = await editor.put('/api/pages/help/draft', { doc: blank(live) }); assert.equal(d.status, 200, d.text);
  assert.equal((await editor.get('/api/pages/help/draft')).body.draft.doc.blocks[0].head, 'Draft by an editor');
  // The editor's pictures: uploads for the editor, slot drafts, footer and menu drafts, templates, a new page.
  const up = await editor.upload('block', PNG_1x1); assert.equal(up.status, 200, up.text);
  assert.equal((await editor.upload('worldmap', PNG_1x1)).status, 403, 'a world map picture stays with the Admins');
  assert.equal((await mod.upload('block', PNG_1x1)).status, 403);
  const footer = (await editor.get('/api/footer/draft')); assert.equal(footer.status, 200);
  const nav = (await editor.get('/api/nav/draft')).body; assert.equal((await editor.put('/api/nav/draft', { items: nav.items.map(({ route, label, group, hidden }) => ({ route, label, group, hidden: !!hidden })) })).status, 200);
  assert.equal((await editor.del('/api/nav/draft')).status, 200);
  const pg = await editor.post('/api/custom-pages', { title: 'Editor Page', slug: 'editor-page-' + Date.now().toString(36), aud: 'all', start: 'blank' }); assert.equal(pg.status, 200, pg.text);
  assert.equal(pg.body.page.live, false, 'a new page is a draft until an Admin publishes it');
});

test('going live stays with the Admins: an editor cannot publish, schedule, restore, publish a slot, or remove a page', async () => {
  for (const [m, path, body] of [['post', '/api/pages/help/publish', {}], ['post', '/api/pages/help/schedule', { at: new Date(Date.now() + 86400000).toISOString() }], ['post', '/api/pages/help/history/1/restore', {}], ['post', '/api/footer/publish', {}], ['post', '/api/nav/publish', {}], ['post', '/api/slots/home-hero/publish', {}], ['put', '/api/banner', { text: 'x', tone: 'info' }]]) {
    const r = await editor[m](path, body); assert.equal(r.status, 403, `${path}: ${r.status} ${r.text.slice(0, 80)}`); assert.equal(r.body.error.code, 'needs_admin');
  }
  const before = (await t.client().get('/api/pages/help')).body.version;
  assert.equal((await t.client().get('/api/pages/help')).body.doc.blocks.some((b) => b.head === 'Draft by an editor'), false, 'the draft is not live');
  assert.equal(before, (await admin.get('/api/pages/help')).body.version);
});

test('an editor asks an Admin to publish; the Admins are told; an Admin publishes or sends it back', async () => {
  for (const c of [mod, user]) assert.equal((await c.post('/api/pages/help/publish-request', {})).status, 403);
  assert.equal((await editor.post('/api/pages/faq/publish-request', {})).status, 409, 'nothing to publish on a page with no draft');
  assert.equal((await editor.post('/api/pages/help/publish-request', { note: 'x'.repeat(301) })).status, 400);
  const ask = await editor.post('/api/pages/help/publish-request', { note: 'Ready for Friday.' }); assert.equal(ask.status, 200, ask.text);
  assert.deepEqual([ask.body.request.key, ask.body.request.note, ask.body.request.by.id], ['help', 'Ready for Friday.', editor.user.id]);
  assert.equal((await admin.get('/api/publish-requests')).body.requests.length, 1);
  assert.equal((await mod.get('/api/publish-requests')).status, 403);
  const told = (await admin.get('/api/notifications')).body; assert.ok(JSON.stringify(told).includes('asked for the page'), 'the Admins are told');
  // Another editor cannot take it back; the Admin sends it back; the draft is kept and the editor is told.
  const other = t.client(); await other.signIn(unique('Editor2')); await admin.post('/api/staff/roster', { name: other.user.displayName, level: 'editor' }); await other.signIn(other.user.displayName);
  assert.equal((await other.del('/api/pages/help/publish-request')).status, 403);
  assert.equal((await admin.del('/api/pages/help/publish-request')).status, 200);
  assert.equal((await admin.get('/api/publish-requests')).body.requests.length, 0);
  assert.ok((await editor.get('/api/pages/help/draft')).body.draft, 'the draft is kept');
  assert.ok(JSON.stringify((await editor.get('/api/notifications')).body).includes('sent back your request'));
  assert.equal((await editor.del('/api/pages/help/publish-request')).status, 404);
  // Ask again; this time the Admin publishes, which closes the request.
  await editor.post('/api/pages/help/publish-request', {});
  assert.equal((await admin.post('/api/pages/help/publish', {})).status, 200);
  assert.equal((await admin.get('/api/publish-requests')).body.requests.length, 0);
  assert.equal((await t.client().get('/api/pages/help')).body.doc.blocks[0].head, 'Draft by an editor');
  // The editor can withdraw their own; discarding the draft also closes it.
  const live = (await admin.get('/api/pages/help')).body.doc;
  await editor.put('/api/pages/help/draft', { doc: { ...blank(live), blocks: [] } }); await editor.post('/api/pages/help/publish-request', {});
  assert.equal((await editor.del('/api/pages/help/publish-request')).status, 200);
  await editor.post('/api/pages/help/publish-request', {});
  assert.equal((await editor.del('/api/pages/help/draft')).status, 200);
  assert.equal((await admin.get('/api/publish-requests')).body.requests.length, 0);
});

test('a Web Page Editor approves a homebrew entry into the official store; a Moderator cannot', async () => {
  const maker = t.client(); await maker.signIn(unique('Maker'));
  const it = (await maker.post('/api/homebrew', { kind: 'Breakthrough', name: 'Tide Sense ' + unique(''), vis: 'private', tags: ['sea'], prerequisite: 'Tier 2', effect: 'Feel the tide turn.' })).body.item;
  assert.equal((await maker.post(`/api/homebrew/${it.id}/submit`, {})).status, 200);
  const no = await mod.post(`/api/staff/homebrew/${it.id}/approve`, {}); assert.equal(no.status, 403); assert.equal(no.body.error.code, 'needs_editor');
  assert.equal((await maker.post(`/api/staff/homebrew/${it.id}/approve`, {})).status, 403);
  const ok = await editor.post(`/api/staff/homebrew/${it.id}/approve`, { note: 'Approved by an editor.' }); assert.equal(ok.status, 200, ok.text);
  const approved = (await t.client().get('/api/compendium/approved')).body;
  assert.ok(JSON.stringify(approved).includes(it.name), 'it is in the official store for everyone');
  // And they can decline one, with the note the review screen requires.
  const it2 = (await maker.post('/api/homebrew', { kind: 'Breakthrough', name: 'Storm Lungs ' + unique(''), vis: 'private', tags: [], prerequisite: 'Tier 2', effect: 'Shout over thunder.' })).body.item;
  await maker.post(`/api/homebrew/${it2.id}/submit`, {});
  assert.equal((await editor.post(`/api/staff/homebrew/${it2.id}/reject`, { note: 'Too close to an official entry.' })).status, 200);
});

test('v0.5.13: a Web Page Editor gives a tile text styles, a border and a picture behind its words; only listed values are taken', async () => {
  const live = (await admin.get('/api/pages/help')).body.doc;
  const up = await editor.upload('block', PNG_1x1, 'image/png'); assert.equal(up.status, 200, up.text);
  const tile = (more) => ({ id: 'tlook', type: 'text', title: 'Styled', style: 'card', aud: 'all', span: 6, cfg: { body: 'Words.' }, ...more });
  const put = (c, more) => c.put('/api/pages/help/draft', { doc: { ...blank(live), tiles: [...(live.tiles || []), tile(more)] } });
  const good = { tx: { title: { align: 'center', font: 'display' }, body: { size: 'xl', color: '#12ab9f', cols: 3, align: 'justify' }, items: { color: 'gold' } }, border: 'wings', bg: { asset: up.body.asset.id, dim: 50 } };
  const r = await put(editor, good); assert.equal(r.status, 200, r.text);
  const back = (await editor.get('/api/pages/help/draft')).body.draft.doc.tiles.find((x) => x.id === 'tlook');
  assert.deepEqual({ tx: back.tx, border: back.border, bg: back.bg }, good);
  for (const bad of [{ border: 'skulls' }, { tx: { body: { size: 'giant' } } }, { tx: { body: { color: 'url(x)' } } }, { tx: { body: { color: '#12AB9F;x' } } }, { tx: { body: { cols: 9 } } }, { tx: { footer: { size: 'l' } } },
    { tx: { body: { align: 'left; position:fixed' } } }, { bg: { asset: '../secrets', dim: 10 } }, { bg: { asset: up.body.asset.id, dim: 500 } }, { bg: { asset: up.body.asset.id, url: 'https://example.com/x.png' } }])
    assert.equal((await put(editor, bad)).status, 400, JSON.stringify(bad));
  for (const c of [mod, user]) assert.equal((await put(c, good)).status, 403);
  // v0.5.14: borderless and the newer borders; a separator on a section; a scroll icon on the page's own entry
  for (const b of ['none', 'laurel', 'iron']) assert.equal((await put(editor, { border: b })).status, 200, b);
  const sec = (more) => ({ id: 's1', name: 'Band', pos: 'center', dark: 0, color: 'none', pad: 'md', fixed: false, width: 'full', ...more });
  const putS = (more) => editor.put('/api/pages/help/draft', { doc: { ...blank(live), sections: [sec(more)] } });
  assert.equal((await putS({ sep: 'wings', gap: 'lg', tall: true, pad: 'xxl' })).status, 200); assert.equal((await putS({ page: true, scroll: 'diamond' })).status, 200);
  for (const bad of [{ sep: 'skulls' }, { sep: '' }, { scroll: 'url(x)' }, { scroll: 'sword; x' }, { gap: 'huge' }, { gap: '12px' }, { tall: 'yes' }, { pad: 'xxxl' }]) assert.equal((await putS(bad)).status, 400, JSON.stringify(bad));
  await admin.del('/api/pages/help/draft');
});
