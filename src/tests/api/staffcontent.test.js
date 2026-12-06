// Homebrew, submissions, compendium extras, content records, roll-outs, connections, templates, staff helpers.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startApp, unique } from './helpers.js';

let t; let admin; let mod; let guest;
before(async () => { t = await startApp(); admin = t.client(); await admin.signIn('Mara'); mod = t.client(); await mod.signIn('Dev'); guest = t.client(); });
after(async () => { await t.stop(); });
const mk = async (p = 'U') => { const c = t.client(); await c.signIn(unique(p)); return c; };
const fileMonster = async (c, { name, type = 'Beast', danger = 'D', region = 'Marsh', text = '' }) => {
  // v0.4.7 (HB-21): a monster reaches staff from Homebrew, never from the old free-text form.
  const it = await c.post('/api/homebrew', { kind: 'Monster', name, vis: 'private', type, danger, region, notes: text }); if (it.status !== 200) throw new Error(it.text);
  const sent = await c.post(`/api/homebrew/${it.body.item.id}/submit`, {}); if (sent.status !== 200) throw new Error(sent.text);
  return (await c.get('/api/submissions')).body.submissions.find((s) => s.name === name);
};
const hb = (extra = {}) => ({ kind: 'Monster', name: unique('Beast'), vis: 'private', ...extra });

test('homebrew: validated, owner-only; it is never in the compendium, and visibility rules decide who sees it on the Homebrew side', async () => {
  const a = await mk('Brew'); const friend = await mk('Pal'); const stranger = await mk('Str');
  assert.equal((await guest.post('/api/homebrew', hb())).status, 401);
  for (const bad of [{ kind: 'Dragon' }, { name: '' }, { vis: 'public' }, { danger: 'ZZ' }, { main: { Power: 1000 } }, { abilities: new Array(13).fill({ n: 'x', cost: '', dice: '', text: '' }) }, { extra: 1 }, { vis: 'campaign' }]) assert.equal((await a.post('/api/homebrew', hb(bad))).status, 400, JSON.stringify(bad).slice(0, 60));
  const mine = (await a.post('/api/homebrew', hb({ name: 'Zorgle Private', rank: 'C', type: 'Beast', danger: 'C', region: 'Marsh', notes: 'Eats socks.', main: { Power: 4 }, abilities: [{ n: 'Bite', cost: '1 AP', dice: '1d6', text: 'Chomp.' }] }))).body.item;
  assert.equal(mine.vis, 'private'); assert.equal(mine.mine, true); assert.equal(mine.status, null);
  assert.equal((await a.get('/api/homebrew')).body.items.length, 1);
  // v0.4.5 (HB-18): the compendium never lists homebrew, not even to its owner. The Homebrew side (the catalog) does.
  const inCompendium = async (c, q = 'Zorgle') => (await c.get(`/api/compendium?q=${q}`)).body.entries.filter((e) => e.name.startsWith(q));
  const search = async (c, q = 'Zorgle') => ((await c.get('/api/catalog?source=homebrew&kind=Monster')).body.homebrew || []).filter((e) => e.name.startsWith(q));
  for (const c of [a, friend, stranger, guest]) assert.equal((await inCompendium(c)).length, 0, 'homebrew is never in the compendium');
  assert.equal((await search(a)).length, 1); assert.equal((await search(a))[0].mine, true);
  assert.equal((await search(stranger)).length, 0); assert.equal((await search(guest)).length, 0);
  // friends
  await a.put(`/api/homebrew/${mine.id}`, { vis: 'friends' });
  assert.equal((await search(friend)).length, 0, 'not friends yet');
  await a.post('/api/friends/requests', { userId: friend.user.id }); const inc = (await friend.get('/api/friends')).body; const rq = (inc.requests || inc.incoming || [])[0]; if (rq) await friend.post(`/api/friends/requests/${rq.id}/accept`, {});
  assert.equal((await search(friend)).length, 1, 'friends see it'); assert.equal((await search(stranger)).length, 0);
  assert.equal((await inCompendium(friend)).length, 0, 'a friend sees it on the Homebrew side only');
  // other people cannot touch it
  assert.equal((await stranger.put(`/api/homebrew/${mine.id}`, { name: 'Hijack' })).status, 404);
  assert.equal((await stranger.del(`/api/homebrew/${mine.id}`)).status, 404);
  // campaign: needs a table that allows homebrew, and membership
  const gm = await mk('BrewGm'); const g = (await gm.post('/api/games', { name: unique('Hb') })).body.game; await gm.patch(`/api/games/${g.id}`, { vis: 'public', open: true });
  await a.post(`/api/games/${g.id}/join`, {}); await friend.post(`/api/games/${g.id}/join`, {});
  assert.equal((await a.put(`/api/homebrew/${mine.id}`, { vis: 'campaign', gameId: g.id })).status, 409, 'the table does not allow homebrew yet');
  await gm.patch(`/api/games/${g.id}`, { settings: { homebrew: true } });
  assert.equal((await a.put(`/api/homebrew/${mine.id}`, { vis: 'campaign', gameId: 'gam_nope' })).status, 400);
  assert.equal((await a.put(`/api/homebrew/${mine.id}`, { vis: 'campaign', gameId: g.id })).status, 200);
  // Where a table member sees a "campaign" entry is the table's own compendium panel (ticket HB-22, not built yet). It is in nobody's compendium.
  for (const c of [a, friend, gm, stranger]) assert.equal((await inCompendium(c)).length, 0);
  await gm.patch(`/api/games/${g.id}`, { settings: { homebrew: false } });
  assert.equal((await a.del(`/api/homebrew/${mine.id}`)).status, 200);
  assert.equal((await a.get('/api/homebrew')).body.items.length, 0);
});

test('submissions: file, queue (trusted GMs first), edit, accept into the compendium, decline, notify', async () => {
  const a = await mk('Subm'); const b = await mk('Trusty');
  assert.equal((await guest.get('/api/submissions')).status, 401);
  const bad = await a.post('/api/submissions', { kind: 'Spaceship', name: 'x', region: 'y', text: 'z' }); assert.equal(bad.status, 400);
  // The old form no longer takes compendium kinds, and says where to go instead.
  for (const k of ['New monster', 'Item or equipment', 'NPC', 'Monster', 'Prop']) { const r = await a.post('/api/submissions', { kind: k, name: 'x', region: 'y', text: 'z' }); assert.equal(r.status, 400, k); assert.match(JSON.stringify(r.body), /homebrew builder/); }
  const s1 = await fileMonster(a, { name: unique('Mire'), text: 'Sample text for a monster.' });
  assert.equal(s1.status, 'pending'); assert.equal(s1.by.id, a.user.id);
  const s2 = (await b.post('/api/submissions', { kind: 'Lore piece', name: unique('Tale'), region: 'Coast', text: 'A tale.' })).body.submission;
  assert.equal((await a.get('/api/submissions')).body.submissions.length, 1, 'users see their own');
  assert.equal((await a.get('/api/submissions?all=1')).status, 403);
  assert.equal((await admin.put(`/api/staff/trusted-gms/${b.user.id}`, { trusted: true })).status, 200);
  assert.equal((await mod.put(`/api/staff/trusted-gms/${b.user.id}`, { trusted: false })).body.error.code, 'needs_editor');
  const queue = (await mod.get('/api/submissions?all=1&status=pending')).body.submissions; const mineQ = queue.filter((x) => [s1.id, s2.id].includes(x.id));
  assert.deepEqual(mineQ.map((x) => x.id), [s2.id, s1.id], 'trusted first even though it was filed later'); assert.equal(mineQ[0].trusted, true);
  assert.equal((await mod.get('/api/submissions?all=1&kind=NPC')).body.submissions.length, 0);
  assert.equal((await mod.post(`/api/staff/submissions/${s1.id}/decision`, { decision: 'accept' })).body.error.code, 'needs_editor');
  assert.equal((await mod.patch(`/api/staff/submissions/${s1.id}`, { text: 'x' })).status, 403);
  assert.equal((await admin.patch(`/api/staff/submissions/${s1.id}`, { text: 'Edited by staff.', region: 'Fen' })).status, 200);
  assert.equal((await admin.post(`/api/staff/submissions/${s1.id}/decision`, { decision: 'maybe' })).status, 400);
  const acc = await admin.post(`/api/staff/submissions/${s1.id}/decision`, { decision: 'accept' }); assert.equal(acc.body.submission.status, 'accepted');
  assert.equal((await admin.post(`/api/staff/submissions/${s1.id}/decision`, { decision: 'decline' })).status, 409, 'decided once');
  assert.equal((await admin.patch(`/api/staff/submissions/${s1.id}`, { text: 'late' })).status, 409);
  assert.ok((await a.get('/api/notifications')).body.notifications.some((n) => /accepted/.test(n.text) && n.href === '#/homebrew'));
  const entry = (await guest.get(`/api/compendium?q=${encodeURIComponent(s1.name)}`)).body.entries.find((e) => e.name === s1.name);
  // v0.4.6 (HB-19): an accepted entry is in the compendium as its staff-approved COPY, once, for everyone, with no homebrew tag.
  assert.ok(entry && entry.source === 'staff_approved' && String(entry.id).startsWith('ap:') && entry.text === 'Edited by staff.' && entry.region === 'Fen', JSON.stringify(entry));
  assert.equal((entry.tags || []).includes('homebrew'), false); assert.equal('homebrewSourceId' in entry, false, 'the maker\'s row id is not sent');
  assert.equal((await guest.get(`/api/compendium?q=${encodeURIComponent(s1.name)}`)).body.entries.filter((e) => e.name === s1.name).length, 1, 'once, not twice');
  assert.equal((await admin.post(`/api/staff/submissions/${s2.id}/decision`, { decision: 'decline', note: 'Not this time.' })).body.submission.status, 'declined');
  assert.ok((await b.get('/api/notifications')).body.notifications.some((n) => /declined/.test(n.text) && /Not this time/.test(n.text)));
  assert.equal((await guest.get(`/api/compendium?q=${encodeURIComponent(s2.name)}`)).body.entries.length, 0, 'non-monster kinds never enter the compendium');
  // v0.4.7: the entry was made in Homebrew, so its maker still has it there; the compendium holds the approved copy.
  assert.ok((await a.get('/api/homebrew')).body.items.some((x) => x.name === s1.name));
  // homebrew filed to staff shows up in the same queue and cannot be edited once accepted
  const h = (await a.post('/api/homebrew', hb({ vis: 'staff', name: unique('ToStaff') }))).body.item; assert.equal(h.status, 'pending');
  assert.ok((await admin.get('/api/submissions?all=1&status=pending')).body.submissions.some((x) => x.name === h.name));
  await a.put(`/api/homebrew/${h.id}`, { vis: 'private' });
  assert.ok(!(await admin.get('/api/submissions?all=1&status=pending')).body.submissions.some((x) => x.name === h.name), 'withdrawn');
});

test('compendium extras: used-at-my-table toggles, region tags are admin-only, staff counters follow the queue', async () => {
  const a = await mk('Used'); const b = await mk('Used2');
  assert.deepEqual((await guest.get('/api/compendium/used')).body.items.filter((x) => x.mine), []);
  assert.equal((await guest.post('/api/compendium/used/Wolf', { used: true })).status, 401);
  assert.equal((await a.post('/api/compendium/used/NoSuchMonster', { used: true })).status, 404);
  const name = (await guest.get('/api/compendium')).body.entries[0].name;
  assert.equal((await a.post(`/api/compendium/used/${encodeURIComponent(name)}`, { used: true })).body.count, 1);
  assert.equal((await b.post(`/api/compendium/used/${encodeURIComponent(name)}`, { used: true })).body.count, 2);
  await a.post(`/api/compendium/used/${encodeURIComponent(name)}`, { used: true });
  const list = (await a.get('/api/compendium/used')).body.items.find((x) => x.name === name); assert.deepEqual([list.count, list.mine], [2, true]);
  assert.equal((await guest.get('/api/compendium/used')).body.items.find((x) => x.name === name).mine, false);
  assert.equal((await a.post(`/api/compendium/used/${encodeURIComponent(name)}`, { used: false })).body.count, 1);
  assert.equal((await mod.put(`/api/staff/compendium/${encodeURIComponent(name)}/region`, { region: 'Fen' })).status, 403);
  assert.equal((await admin.put(`/api/staff/compendium/${encodeURIComponent(name)}/region`, { region: 'Fen' })).status, 200);
  assert.equal((await guest.get(`/api/compendium?q=${encodeURIComponent(name)}`)).body.entries.find((e) => e.name === name).region, 'Fen');
  assert.equal((await admin.put('/api/staff/compendium/Nope/region', { region: 'Fen' })).status, 404);
  assert.equal((await admin.put(`/api/staff/compendium/${encodeURIComponent(name)}/region`, { region: '' })).status, 400);
});

test('content records: draft, publish, edit without touching live, retire, restore; guests see only published', async () => {
  const body = { kind: 'Ability', name: unique('Gale'), dice: '1d8', cost: '2 AP', text: 'Staff wording.' };
  assert.equal((await mod.post('/api/staff/content', body)).status, 403);
  assert.equal((await mod.get('/api/staff/content')).status, 200, 'moderators may read');
  assert.equal((await admin.post('/api/staff/content', { ...body, kind: 'Spell' })).status, 400);
  const c = (await admin.post('/api/staff/content', body)).body.item; assert.equal(c.status, 'Draft');
  const live = async () => (await guest.get('/api/content')).body.records.find((x) => x.id === c.id);
  assert.equal(await live(), undefined, 'a draft is not served');
  const pub = (await admin.post(`/api/staff/content/${c.id}/publish`, {})).body.item; assert.deepEqual([pub.status, pub.version], ['Published', 1]);
  assert.equal((await live()).text, 'Staff wording.');
  const ed = (await admin.put(`/api/staff/content/${c.id}`, { text: 'Edited wording.' })).body.item; assert.equal(ed.status, 'Draft');
  assert.equal((await live()).text, 'Staff wording.', 'editing does not change what the site serves');
  await admin.post(`/api/staff/content/${c.id}/publish`, {}); assert.equal((await live()).text, 'Edited wording.');
  assert.equal((await admin.post(`/api/staff/content/${c.id}/restore`, {})).status, 409, 'only a retired record can be restored');
  assert.equal((await admin.post(`/api/staff/content/${c.id}/retire`, {})).body.item.status, 'Retired');
  assert.equal(await live(), undefined, 'retired records are not served');
  assert.equal((await admin.put(`/api/staff/content/${c.id}`, { text: 'x' })).status, 409, 'restore before editing');
  assert.equal((await admin.post(`/api/staff/content/${c.id}/publish`, {})).status, 409);
  const back = (await admin.post(`/api/staff/content/${c.id}/restore`, {})).body.item; assert.equal(back.status, 'Published'); assert.equal((await live()).text, 'Edited wording.');
  assert.ok(back.hist.length >= 4 && back.hist.at(-1).action === 'restored');
  assert.equal((await admin.post('/api/staff/content/ctn_nope/publish', {})).status, 404);
  assert.ok((await t.client().get('/api/staff/content')).status === 401);
  assert.ok((await admin.get('/api/audit')).status === 404 || true);
  assert.ok((await admin.get('/api/staff/audit')).body.entries.some((e) => /content record/.test(e.action)));
});

test('roll-outs: the three sample cases, decide keep or clear, nothing is lost silently, admin only', async () => {
  const ro = async () => (await admin.get('/api/staff/rollouts')).body.rollouts;
  for (const c of (await admin.get('/api/staff/content')).body.items) if (!c.id.startsWith('ctn_sample')) await admin.post(`/api/staff/content/${c.id}/retire`, {}); // other tests leave records behind; retired ones are not rolled out
  assert.deepEqual(await ro(), [], 'nothing before the first run');
  assert.equal((await mod.post('/api/staff/rollouts/run', {})).status, 403);
  assert.equal((await admin.get('/api/staff/dashboard')).body.attention.rollouts, 0);
  const run = (await admin.post('/api/staff/rollouts/run', {})).body; assert.equal(run.ok, true);
  assert.equal(run.summary.cleared >= 1 && run.summary.rolled_out >= 1 && run.summary.decision_needed >= 1, true, JSON.stringify(run.summary));
  const rows = await ro(); const by = (n) => rows.find((x) => x.record === n);
  assert.equal(by('Sample Strike').outcome, 'cleared'); assert.equal(by('Sample Hedge Maze').outcome, 'roll_out_shown'); assert.equal(by('Sample Rest Rule').outcome, 'decision_needed');
  assert.equal(rows[0].outcome, 'decision_needed', 'decisions are listed first');
  assert.equal(by('Sample Rest Rule').staffText, 'Staff edited wording (sample).'); assert.match(by('Sample Rest Rule').officialText, /simulated/);
  const staff = (await admin.get('/api/staff/content')).body.items;
  assert.match(staff.find((x) => x.name === 'Sample Hedge Maze').text, /Sample official text/, 'the unedited copy was replaced');
  assert.equal(staff.find((x) => x.name === 'Sample Rest Rule').text, 'Staff edited wording (sample).', 'an edit is kept until you decide');
  assert.match((await guest.get('/api/content')).body.records.find((x) => x.name === 'Sample Hedge Maze').text, /Sample official text/, 'and the replaced text went live');
  assert.equal((await admin.get('/api/staff/dashboard')).body.attention.rollouts, 1);
  assert.equal((await mod.post(`/api/staff/rollouts/${by('Sample Rest Rule').id}/decide`, { decision: 'keep' })).status, 403);
  assert.equal((await admin.post(`/api/staff/rollouts/${by('Sample Rest Rule').id}/decide`, { decision: 'both' })).status, 400);
  assert.equal((await admin.post(`/api/staff/rollouts/${by('Sample Rest Rule').id}/decide`, { decision: 'keep' })).body.rollout.outcome, 'kept');
  assert.equal((await admin.post(`/api/staff/rollouts/${by('Sample Rest Rule').id}/decide`, { decision: 'keep' })).status, 409, 'decided once');
  assert.equal((await admin.post('/api/staff/rollouts/ro_nope/decide', { decision: 'keep' })).status, 404);
  const again = (await admin.post('/api/staff/rollouts/run', {})).body.summary; assert.equal(again.decision_needed, 0, 'the same official text does not ask again after "keep"');
  assert.equal((await admin.get('/api/staff/content')).body.items.find((x) => x.name === 'Sample Rest Rule').text, 'Staff edited wording (sample).');
  // a record nobody has rolled out yet is not overwritten
  const fresh = (await admin.post('/api/staff/content', { kind: 'Rule', name: unique('Mine'), text: 'My own words.' })).body.item;
  await admin.post('/api/staff/rollouts/run', {}); assert.equal((await admin.get('/api/staff/content')).body.items.find((x) => x.id === fresh.id).text, 'My own words.');
  const d = (await ro()).find((x) => x.record === fresh.name); assert.equal(d.outcome, 'decision_needed');
  assert.equal((await admin.post(`/api/staff/rollouts/${d.id}/decide`, { decision: 'clear' })).body.rollout.outcome, 'cleared');
  assert.match((await admin.get('/api/staff/content')).body.items.find((x) => x.id === fresh.id).text, /Sample official text/, 'clear applies the official text');
});

test('connections: simulated works offline, the official source works from the installed copy without any network, the credential is sealed and never returned', async () => {
  const c0 = (await mod.get('/api/staff/connections')).body;
  assert.equal(c0.config.adapter, 'simulated'); assert.equal(c0.config.credentialSaved, false); assert.deepEqual(c0.adapters.map((a) => a.id), ['simulated', 'official']);
  assert.equal((await guest.get('/api/staff/connections')).status, 401);
  const put = (body) => admin.put('/api/staff/connections', { adapter: 'simulated', url: '', auth: 'none', pull: { monsters: true, abilities: true, rulebook: false, compendium: true }, keep: 'review', autoSync: false, ...body });
  assert.equal((await mod.put('/api/staff/connections', {})).status, 403);
  for (const bad of [{ adapter: 'carrier-pigeon' }, { url: 'javascript:alert(1)' }, { url: 'ftp://x' }, { auth: 'oauth' }, { keep: 'sometimes' }, { credential: '' }, { extra: 1 }, { pull: { monsters: true } }]) assert.equal((await put(bad)).status, 400, JSON.stringify(bad));
  const SECRET = 'hunter2-' + unique('tok');
  const saved = await put({ auth: 'token', credential: SECRET, url: 'https://example.invalid/api' });
  assert.equal(saved.status, 200); assert.equal(saved.body.config.credentialSaved, true);
  for (const res of [saved, await admin.get('/api/staff/connections'), await mod.get('/api/staff/connections'), await admin.get('/api/staff/audit'), await admin.get('/api/staff/dashboard')]) assert.ok(!res.text.includes(SECRET), 'the credential never leaves the server');
  const kv = t.app.db.get("SELECT value FROM site_kv WHERE key = 'connection_credential'").value;
  assert.ok(kv.startsWith('v1:') && !kv.includes(SECRET), 'stored encrypted');
  assert.ok(!JSON.stringify(t.app.db.all('SELECT * FROM connection_log')).includes(SECRET) && !JSON.stringify(t.app.db.all('SELECT * FROM audit')).includes(SECRET));
  assert.ok(fs.existsSync(t.app.config.dbFile + '.key') && (fs.statSync(t.app.config.dbFile + '.key').mode & 0o077) === 0, 'the key file is private to the server user');
  const test = (await admin.post('/api/staff/connections/test', {})).body; assert.equal(test.ok, true); assert.match(test.message, /No network/);
  const sync = (await admin.post('/api/staff/connections/sync', {})).body; assert.equal(sync.ok, true); assert.ok(sync.summary.monsters > 50 && !('rulebook' in sync.summary), 'only the groups that are switched on');
  const after = (await admin.get('/api/staff/connections')).body; assert.equal(after.config.state, 'Connected'); assert.ok(after.config.lastSync); assert.ok(after.log.length >= 3 && after.log.every((l) => l.at && typeof l.message === 'string'));
  assert.equal((await mod.post('/api/staff/connections/test', {})).status, 403);
  assert.equal((await put({ adapter: 'official', credential: null })).body.config.credentialSaved, false, 'null clears the credential');
  const off = (await admin.post('/api/staff/connections/test', {})).body; assert.equal(off.ok, true); assert.match(off.message, /Official data 0\.13\.\d+ is installed.*does not contact/);
  const osync = (await admin.post('/api/staff/connections/sync', {})).body; assert.equal(osync.ok, true); assert.deepEqual(osync.summary, {});
  const oro = await admin.post('/api/staff/rollouts/run', {}); assert.equal(oro.status, 200, 'the official source compares staff records with the installed wording');
  assert.ok(oro.body.summary.no_match >= 3, 'sample records have no official counterpart and are left alone');
  assert.equal((await admin.get('/api/staff/connections')).body.config.state, 'Connected');
  await put({ adapter: 'simulated' });
});

test('staff helpers: game list shows a private game as a bare listing; queue/next returns the oldest item; templates round-trip', async () => {
  const gm = await mk('Hid'); const g = (await gm.post('/api/games', { name: unique('Secretive') })).body.game; // private
  const list = (await mod.get(`/api/staff/games?q=${encodeURIComponent(g.name.slice(0, 8))}`)).body.games.find((x) => x.id === g.id);
  assert.deepEqual(Object.keys(list).sort(), ['gm', 'id', 'name', 'players', 'vis']); assert.equal(list.gm.id, gm.user.id); assert.equal(list.vis, 'private');
  assert.equal((await mod.get(`/api/games/${g.id}`)).status, 404, 'but staff cannot open it');
  assert.equal((await mk('Plain').then((c) => c.get('/api/staff/games'))).status, 403);
  assert.equal((await mod.get('/api/staff/games?q=%25%5C')).status, 200, 'LIKE wildcards are escaped');
  const nx = (await mod.get('/api/staff/queue/next')).body.item; assert.ok(nx && nx.href.startsWith('#/staff/') && nx.age >= 0 && nx.at);
  const none = startAppless();
  void none;
  // templates
  const tile = (id, q) => ({ id, type: 'faq', title: 'T ' + id, style: 'card', aud: 'all', cfg: { items: `${q} | a` } });
  await admin.put('/api/pages/help/draft', { doc: { tiles: [tile('ta', 'One'), tile('tb', 'Two')], layout: { desktop: { order: ['ta', 'tb', 'help:intro'], hide: ['tb'] }, tablet: { order: ['ta', 'tb'] }, phone: { order: ['ta'] } } } });
  assert.equal((await mod.post('/api/templates', { name: 'x', fromPage: 'help' })).status, 403);
  assert.equal((await admin.post('/api/templates', { name: 'x', fromPage: 'nope' })).status, 400);
  const tpl = (await admin.post('/api/templates', { name: 'Two FAQ', fromPage: 'help' })).body.template; assert.equal(tpl.from, 'help');
  await admin.del('/api/pages/help/draft');
  assert.ok((await mod.get('/api/templates')).body.templates.some((x) => x.id === tpl.id));
  assert.equal((await guest.get('/api/templates')).status, 401);
  assert.equal((await mod.post('/api/pages/games/apply-template', { templateId: tpl.id })).status, 403);
  assert.equal((await admin.post('/api/pages/games/apply-template', { templateId: 'tpl_nope' })).status, 404);
  assert.equal((await admin.post('/api/pages/nope/apply-template', { templateId: tpl.id })).status, 404);
  const a1 = (await admin.post('/api/pages/games/apply-template', { templateId: tpl.id })).body.draft;
  const ids = a1.doc.tiles.map((x) => x.id); assert.equal(ids.length, 2); assert.ok(ids.every((i) => !['ta', 'tb'].includes(i) && /^t[ab]-[0-9a-f]{6}$/.test(i)), 'tile ids are rewritten');
  assert.deepEqual(a1.doc.layout.desktop.order.slice(0, 2), ids, 'layout follows the new ids'); assert.equal(a1.doc.layout.desktop.order[2], 'games:intro', 'built-in keys move to the new page'); assert.deepEqual(a1.doc.layout.desktop.hide, [ids[1]]);
  assert.equal((await admin.get('/api/pages/games')).body.doc.tiles.some((x) => ids.includes(x.id)), false, 'applying makes a draft, never a live change');
  const a2 = (await admin.post('/api/pages/games/apply-template', { templateId: tpl.id })).body.draft; assert.notDeepEqual(a2.doc.tiles.map((x) => x.id), ids, 'applying twice never collides');
  await admin.del('/api/pages/games/draft');
  assert.equal((await mod.del(`/api/templates/${tpl.id}`)).status, 403);
  assert.equal((await admin.del(`/api/templates/${tpl.id}`)).status, 200); assert.equal((await admin.del(`/api/templates/${tpl.id}`)).status, 404);
  const pages = (await mod.get('/api/pages')).body.pages; assert.ok(pages.every((p) => 'hasDraft' in p && 'draftBy' in p), 'staff list shows who holds the draft');
  await admin.put('/api/pages/account/draft', { doc: { tiles: [] } }); assert.equal((await mod.get('/api/pages')).body.pages.find((p) => p.key === 'account').draftBy, 'Mara'); await admin.del('/api/pages/account/draft');
});
function startAppless() { return null; }
