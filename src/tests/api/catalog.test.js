// v0.3.6: the catalog keeps compendium content and homebrew content in two separate lists, for every way of choosing from them.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique, makeTable } from './helpers.js';

let t; let admin;
before(async () => { t = await startApp(); admin = t.client(); await admin.signIn('Mara'); });
after(async () => { await t.stop(); });
const person = async (p) => { const c = t.client(); await c.signIn(unique(p)); return c; };
const befriend = async (a, b) => { const q = (await a.post('/api/friends/requests', { userId: b.user.id })).body.request; await b.post(`/api/friends/requests/${q.id}/accept`); };
const brew = async (c, body) => (await c.post('/api/homebrew', { vis: 'private', ...body })).body.item;
const approve = async (maker, id) => { await maker.post(`/api/homebrew/${id}/submit`); assert.equal((await admin.post(`/api/staff/homebrew/${id}/approve`, {})).status, 200); };

test('the catalog always answers with two separate lists, and each entry says which side it is on', async () => {
  const a = await person('Ka'); const friend = await person('Kf'); const stranger = await person('Ks'); await befriend(a, friend);
  const mine = await brew(a, { kind: 'Equipment', name: 'Private Pike', burden: 2 });
  const shared = await brew(a, { kind: 'Breakthrough', name: 'Shared Lungs', vis: 'friends', effect: 'Breathe water.' });
  const official = await brew(a, { kind: 'Equipment', name: 'Approved Axe', burden: 3, tags: ['coast'] }); await approve(a, official.id);
  const cat = async (c, q = '') => (await c.get(`/api/catalog${q}`)).body;
  const A = await cat(a);
  assert.deepEqual(Object.keys(A).sort(), ['compendium', 'homebrew']); assert.equal(A.compendium.base, '/api/reference/builder');
  assert.deepEqual(A.homebrew.map((x) => x.name).sort(), ['Approved Axe', 'Private Pike', 'Shared Lungs'], 'the creator keeps their own copy of an approved entry on the homebrew side');
  assert.ok(A.homebrew.every((x) => x.isHomebrew && !x.isOfficial && x.tags[0] === 'homebrew'));
  const off = A.compendium.approved.find((x) => x.name === 'Approved Axe');
  assert.ok(off && off.isOfficial && !off.isHomebrew && !off.tags.includes('homebrew') && off.id !== official.id, 'the official copy is its own entry on the compendium side');
  assert.equal(A.compendium.approved.some((x) => x.name === 'Private Pike'), false, 'homebrew never appears in the compendium list');
  // A friend gets only what is shared; a stranger and a guest get no homebrew at all; everyone gets the compendium side.
  assert.deepEqual((await cat(friend)).homebrew.map((x) => x.name), ['Shared Lungs']);
  assert.deepEqual((await cat(stranger)).homebrew, []); assert.deepEqual((await cat(t.client())).homebrew, []);
  assert.ok((await cat(t.client())).compendium.approved.some((x) => x.name === 'Approved Axe'));
  // Filters narrow each list; they never move an entry across.
  assert.deepEqual((await cat(a, '?kind=breakthrough')).homebrew.map((x) => x.name), ['Shared Lungs']);
  assert.deepEqual((await cat(a, '?source=compendium')).homebrew, []);
  assert.deepEqual((await cat(a, '?source=homebrew')).compendium.approved, []);
  assert.equal((await cat(a, '?kind=dragon')).status, undefined); assert.equal((await a.get('/api/catalog?kind=dragon')).status, 400);
  await friend.del(`/api/friends/${a.user.id}`);
  assert.deepEqual((await cat(friend)).homebrew, [], 'unfriending empties the homebrew side at once');
});

test('a character takes additions from each side separately; a revoked share shows as unavailable; a monster cannot be added', async () => {
  const a = await person('Aa'); const friend = await person('Af'); await befriend(a, friend);
  const race = await brew(friend, { kind: 'Race', name: 'Tidefolk', vis: 'friends', size: 'Medium' });
  const mon = await brew(a, { kind: 'Monster', name: 'Reef Eel' });
  const eq = await brew(a, { kind: 'Equipment', name: 'Guild Shield', burden: 2 }); await approve(a, eq.id);
  const offId = (await a.get('/api/catalog?kind=equipment')).body.compendium.approved.find((x) => x.name === 'Guild Shield').id;
  const ch = (await a.post('/api/characters', { name: 'Addie', main: { Power: 3, Focus: 3, Agility: 3, Toughness: 3 } })).body.character;
  const url = `/api/characters/${ch.id}/additions`;
  assert.equal((await friend.put(url, { approvedIds: [], homebrewIds: [] })).status, 404);
  assert.equal((await a.put(url, { approvedIds: [], homebrewIds: [mon.id] })).status, 400, 'a monster is not a character addition');
  assert.equal((await a.put(url, { approvedIds: [race.id], homebrewIds: [] })).status, 400, 'a homebrew id is refused on the compendium side');
  assert.equal((await a.put(url, { approvedIds: [], homebrewIds: [offId] })).status, 400, 'a compendium id is refused on the homebrew side');
  assert.equal((await a.put(url, { homebrewIds: [race.id] })).status, 400, 'both lists must be sent');
  const ok = await a.put(url, { approvedIds: [offId], homebrewIds: [race.id, race.id] });
  assert.equal(ok.status, 200, ok.text);
  assert.deepEqual(ok.body.additions.compendium.map((x) => [x.name, x.isOfficial, x.available]), [['Guild Shield', true, true]]);
  assert.deepEqual(ok.body.additions.homebrew.map((x) => [x.name, x.isHomebrew, x.available]), [['Tidefolk', true, true]]);
  // The friend stops sharing: the character keeps the name, marked unavailable, with none of the entry's content.
  await friend.patch(`/api/homebrew/${race.id}`, { vis: 'private' });
  const after = (await a.get(url)).body.additions.homebrew[0];
  assert.deepEqual(after, { id: race.id, kind: 'Race', name: 'Tidefolk', available: false });
  // The rules-checked sheet is untouched by additions.
  const sheet = (await a.get(`/api/characters/${ch.id}`)).body.character;
  assert.deepEqual(sheet.additions, { approved: [{ id: offId, kind: 'Equipment', name: 'Guild Shield' }], homebrew: [{ id: race.id, kind: 'Race', name: 'Tidefolk' }] });
});

test('at the table the GM sends approved and homebrew equipment from separate lists, and each item keeps its mark', async () => {
  const T = await makeTable(t); const p0 = T.ps[0]; const cid = p0.char.id;
  const hb = await brew(T.gm, { kind: 'Equipment', name: 'GM Homebrew Blade', burden: 1.5 });
  const notEq = await brew(T.gm, { kind: 'Breakthrough', name: 'GM Trick' });
  const other = await person('Tx'); const theirs = await brew(other, { kind: 'Equipment', name: 'Not Shared' });
  const maker = await person('Tm'); const eq = await brew(maker, { kind: 'Equipment', name: 'Approved Lantern', burden: 1 }); await approve(maker, eq.id);
  const offId = (await T.gm.get('/api/catalog?kind=equipment')).body.compendium.approved.find((x) => x.name === 'Approved Lantern').id;
  const url = `${T.base}/characters/${cid}/items/addition`;
  assert.equal((await p0.c.post(url, { source: 'homebrew', id: hb.id })).status, 403, 'only the GM sends items');
  assert.equal((await T.gm.post(url, { source: 'homebrew', id: theirs.id })).status, 404, 'the GM cannot send homebrew they cannot see');
  assert.equal((await T.gm.post(url, { source: 'homebrew', id: notEq.id })).status, 404);
  assert.equal((await T.gm.post(url, { source: 'compendium', id: hb.id })).status, 404, 'a homebrew id is not found on the compendium side');
  assert.equal((await T.gm.post(url, { source: 'homebrew', id: offId })).status, 404);
  assert.equal((await T.gm.post(url, { source: 'both', id: hb.id })).status, 400);
  assert.equal((await T.gm.post(url, { source: 'homebrew', id: hb.id })).status, 200);
  const inv = (await T.gm.post(url, { source: 'compendium', id: offId })).body.inv;
  const a = inv.find((i) => i.name === 'GM Homebrew Blade'), b = inv.find((i) => i.name === 'Approved Lantern');
  assert.deepEqual([a.source, a.ref, b.source, b.ref], ['homebrew', hb.id, 'official', offId]);
  assert.ok((await p0.c.get(`${T.base}/chat`)).body.messages.some((m) => /GM Homebrew Blade \(homebrew\)/.test(m.text)));
});

// ---------------------------------------------------------------- v0.4.5 (HB-18): homebrew never leaks into the compendium or into search
test('no leak: own, friend-shared, campaign and staff-visible homebrew are all absent from /api/compendium and from site search', async () => {
  const owner = t.client(); await owner.signIn(unique('Leak')); const pal = t.client(); await pal.signIn(unique('LeakPal')); const admin2 = t.client(); await admin2.signIn('Mara');
  await owner.post('/api/friends/requests', { userId: pal.user.id }); const rq = ((await pal.get('/api/friends')).body.requests || (await pal.get('/api/friends')).body.incoming || [])[0]; if (rq) await pal.post(`/api/friends/requests/${rq.id}/accept`, {});
  const g = (await owner.post('/api/games', { name: unique('LeakTable') })).body.game; await owner.patch(`/api/games/${g.id}`, { vis: 'public', open: true, settings: { homebrew: true } }); await pal.post(`/api/games/${g.id}/join`, {});
  const mk = async (name, extra) => { const r = await owner.post('/api/homebrew', { kind: 'Monster', name, rank: 'C', type: 'Beast', danger: 'C', region: 'Marsh', notes: 'Leaktest notes.', ...extra }); assert.equal(r.status, 200, r.text); return r.body.item; };
  const priv = await mk('Leakbeast Private', { vis: 'private' });
  const shared = await mk('Leakbeast Shared', { vis: 'friends' });
  const camp = await mk('Leakbeast Campaign', { vis: 'campaign', gameId: g.id });
  const staffVis = await mk('Leakbeast Staffvis', { vis: 'staff' });
  for (const c of [owner, pal, admin2, t.client()]) {
    const comp = (await c.get('/api/compendium?q=Leakbeast')).body.entries; assert.deepEqual(comp.map((e) => e.name), [], 'nothing in the compendium');
    const all = (await c.get('/api/compendium')).body.entries; assert.equal(all.some((e) => e.source === 'homebrew' || String(e.id).startsWith('hb:')), false);
  }
  for (const c of [owner, pal, admin2]) {
    const found = JSON.stringify((await c.get('/api/search?q=Leakbeast')).body);
    for (const h of [priv, shared, camp, staffVis]) assert.equal(found.includes(h.name), false, `${h.name} must not be in search results`);
  }
  // The Homebrew side still works: the owner sees all four, the friend sees the shared one.
  const mine = (await owner.get('/api/catalog?source=homebrew&kind=Monster')).body.homebrew.map((e) => e.name).filter((n) => n.startsWith('Leakbeast'));
  assert.equal(mine.length, 4);
  assert.deepEqual((await pal.get('/api/catalog?source=homebrew&kind=Monster')).body.homebrew.map((e) => e.name).filter((n) => n.startsWith('Leakbeast')), ['Leakbeast Shared']);
});

// ---------------------------------------------------------------- v0.4.6 (HB-19): one source for the Compendium side
test('the compendium has categories; each is the official copy plus approved copies, the same for everyone, and never changes with the maker\'s row', async () => {
  const guest = t.client(); const maker = await person('Cmaker');
  const base = (await guest.get('/api/compendium')).body;
  assert.equal(base.category, 'monsters'); assert.deepEqual(base.categories.map((c) => c.id), ['monsters', 'npcs', 'races', 'classes', 'breakthroughs', 'equipment', 'props']);
  assert.equal((await guest.get('/api/compendium?category=dragons')).status, 400);
  const count = async (cat) => (await guest.get(`/api/compendium?category=${cat}`)).body.total;
  assert.equal(await count('classes'), 188 + 0 * 1 + ((await guest.get('/api/compendium?category=classes')).body.entries.filter((e) => e.source !== 'official').length));
  assert.ok((await count('equipment')) >= 208); assert.ok((await count('races')) >= 6); assert.ok((await count('breakthroughs')) >= 90);
  for (const cat of ['classes', 'races', 'breakthroughs', 'equipment']) assert.ok((await guest.get(`/api/compendium?category=${cat}`)).body.entries.every((e) => e.source === 'official' || e.source === 'staff_approved'));
  // Approve one entry of each structured kind; each lands under its own category, as a copy.
  const mk = async (kind, name, extra) => { const r = await maker.post('/api/homebrew', { kind, name, vis: 'private', tags: ['test'], ...extra }); assert.equal(r.status, 200, r.text); await maker.post(`/api/homebrew/${r.body.item.id}/submit`, {}); assert.equal((await admin.post(`/api/staff/homebrew/${r.body.item.id}/approve`, {})).status, 200); return r.body.item; };
  const before = { props: await count('equipment'), npcs: await count('npcs'), breakthroughs: await count('breakthroughs') };
  const props0 = await count('props');
  const bt = await mk('Breakthrough', 'Merged Sense ' + unique(''), { prerequisite: 'Tier 2', effect: 'Sense the merge.' });
  const prop = await mk('Equipment', 'Merged Blade ' + unique(''), { category: 'weapon', description: 'A blade.' });
  const npc = await mk('NPC', 'Merged Keeper ' + unique(''), { role: 'Innkeeper', description: 'Keeps the inn.' });
  assert.equal(await count('breakthroughs'), before.breakthroughs + 1); assert.equal(await count('equipment'), before.props + 1); assert.equal(await count('npcs'), before.npcs + 1);
  const got = (await guest.get('/api/compendium?category=breakthroughs&q=Merged')).body.entries.find((e) => e.name === bt.name);
  assert.equal(got.source, 'staff_approved'); assert.equal(got.effect, 'Sense the merge.'); assert.equal((got.tags || []).includes('homebrew'), false);
  assert.ok((await guest.get('/api/compendium?kind=npc&q=Merged')).body.entries.some((e) => e.name === npc.name), 'an approved NPC is also in the creature list');
  // The copy does not follow the maker's row: edit it, then delete it.
  await maker.patch(`/api/homebrew/${bt.id}`, { effect: 'Changed after approval.' });
  assert.equal((await guest.get('/api/compendium?category=breakthroughs&q=Merged')).body.entries.find((e) => e.name === bt.name).effect, 'Sense the merge.');
  await maker.del(`/api/homebrew/${prop.id}`);
  assert.equal(await count('equipment'), before.props + 1, 'deleting the maker\'s row leaves the approved copy');
  // The same bytes for a guest and for the maker: nothing in it depends on who asks.
  assert.deepEqual((await maker.get('/api/compendium?category=equipment')).body, (await guest.get('/api/compendium?category=equipment')).body);
  // Search finds approved creatures under Compendium, and "used at my table" refuses a homebrew name.
  assert.ok(JSON.stringify((await maker.get(`/api/search?q=${encodeURIComponent('Merged Keeper')}`)).body).includes(npc.name));
  const own = (await maker.post('/api/homebrew', { kind: 'Monster', name: 'Unmerged Beast ' + unique(''), vis: 'private', rank: 'C', type: 'Beast', danger: 'C' })).body.item;
  assert.equal((await maker.post(`/api/compendium/used/${encodeURIComponent(own.name)}`, { used: true })).status, 404);
});

// ---------------------------------------------------------------- v0.4.6 (HB-22, and the K-33 workaround): the table's Homebrew side
test('the table\'s homebrew list is the GM\'s, read-only and stripped for everyone else; a campaign share shows to the whole table', async () => {
  const T = await makeTable(t); const gm = T.gm; const p0 = T.ps[0].c; const p1 = T.ps[1].c; const path = `/api/games/${T.gid}/table/homebrew`;
  const friend = await person('Tfriend'); const outsider = await person('Tout');
  await friend.post('/api/friends/requests', { userId: gm.user.id }); const rq = ((await gm.get('/api/friends')).body.requests || (await gm.get('/api/friends')).body.incoming || [])[0]; await gm.post(`/api/friends/requests/${rq.id}/accept`, {});
  const mk = async (c, name, extra) => { const r = await c.post('/api/homebrew', { kind: 'Monster', name, rank: 'C', type: 'Beast', danger: 'C', notes: 'Table notes.', ...extra }); assert.equal(r.status, 200, r.text); return r.body.item; };
  const gmOwn = await mk(gm, 'Tablebeast GM ' + unique(''), { vis: 'private' });
  const shared = await mk(friend, 'Tablebeast Friend ' + unique(''), { vis: 'friends' });
  const playerOwn = await mk(p0, 'Tablebeast Player ' + unique(''), { vis: 'private' });
  // Access: members only; a stranger gets the same 404 as for a table that does not exist.
  assert.equal((await outsider.get(path)).status, 404); assert.equal((await t.client().get(path)).status, 401);
  // Homebrew off at this table: nothing, for the GM too.
  await gm.patch(`/api/games/${T.gid}`, { settings: { homebrew: false } });
  for (const c of [gm, p0]) { const r = (await c.get(path)).body; assert.equal(r.enabled, false); assert.deepEqual(r.entries, []); }
  await gm.patch(`/api/games/${T.gid}`, { settings: { homebrew: true } });
  const names = async (c) => (await c.get(path)).body.entries.map((e) => e.name).filter((n) => n.startsWith('Tablebeast')).sort();
  // The GM's own and the friend's share, for the GM and for a player alike. Never the player's own homebrew.
  assert.deepEqual(await names(gm), [shared.name, gmOwn.name].sort()); assert.deepEqual(await names(p0), [shared.name, gmOwn.name].sort());
  const forGm = (await gm.get(path)).body.entries; const forPlayer = (await p0.get(path)).body.entries;
  const g1 = forGm.find((e) => e.id === gmOwn.id); const pl1 = forPlayer.find((e) => e.id === gmOwn.id);
  assert.deepEqual([g1.canPlace, g1.readOnly, g1.from], [true, false, 'gm']); assert.deepEqual([pl1.canPlace, pl1.readOnly, pl1.from], [false, true, 'gm']);
  const sh = forPlayer.find((e) => e.id === shared.id); assert.equal(sh.from, 'friend'); assert.equal(sh.sharedBy.id, friend.user.id);
  for (const e of forPlayer) for (const k of ['secret', 'gmNote', 'sharedWith', 'gameId', 'reviewNote', 'submissionId']) assert.equal(k in e, false, `a player's copy has no ${k}`);
  assert.equal(JSON.stringify(forPlayer).includes('sharedWith'), false);
  // The friend stops sharing: gone for the whole table on the next request.
  await friend.put(`/api/homebrew/${shared.id}`, { vis: 'private' });
  assert.deepEqual(await names(p0), [gmOwn.name]);
  // K-33: a player shares their entry with this campaign. The whole table sees it, with who shared it; another table does not.
  assert.equal((await p0.put(`/api/homebrew/${playerOwn.id}`, { vis: 'campaign', gameId: T.gid })).status, 200);
  assert.deepEqual(await names(p1), [gmOwn.name, playerOwn.name].sort());
  const camp = (await p1.get(path)).body.entries.find((e) => e.id === playerOwn.id);
  assert.deepEqual([camp.from, camp.sharedBy.id, camp.canPlace, 'gameId' in camp], ['campaign', p0.user.id, false, false]);
  assert.equal((await gm.get(path)).body.entries.find((e) => e.id === playerOwn.id).canPlace, true, 'the GM can place a member\'s campaign entry');
  const T2 = await makeTable(t); await T2.gm.patch(`/api/games/${T2.gid}`, { settings: { homebrew: true } });
  assert.equal((await T2.gm.get(`/api/games/${T2.gid}/table/homebrew`)).body.entries.some((e) => e.id === playerOwn.id), false);
  // And it is in nobody's compendium.
  for (const c of [gm, p0, p1]) assert.equal((await c.get('/api/compendium?q=Tablebeast')).body.entries.length, 0);
  // When the sharer leaves the table, their campaign entry leaves the list.
  assert.equal((await p0.post(`/api/games/${T.gid}/leave`, {})).status, 200);
  assert.deepEqual(await names(p1), [gmOwn.name]);
  // Placing is the GM's on the server too: a player's token request for a monster is refused.
  const sid = (await gm.get(`/api/games/${T.gid}/table`)).body.scenes[0].id;
  assert.equal((await p1.post(`/api/games/${T.gid}/table/scenes/${sid}/tokens`, { name: gmOwn.name, x: 100, y: 100, npc: true })).status, 403);
  assert.equal((await gm.post(`/api/games/${T.gid}/table/scenes/${sid}/tokens`, { name: gmOwn.name.slice(0, 40), x: 100, y: 100, npc: true, hidden: true })).status, 200);
});

// ---------------------------------------------------------------- v0.4.8 (HB-03, first part): the Prop kind
test('a Prop is a homebrew kind: validated, its GM note stays with its maker, and an approved one is in the Props category', async () => {
  const maker = await person('Propmaker'); const pal = await person('Proppal'); const guest = t.client();
  await maker.post('/api/friends/requests', { userId: pal.user.id }); const rq = ((await pal.get('/api/friends')).body.requests || (await pal.get('/api/friends')).body.incoming || [])[0]; await pal.post(`/api/friends/requests/${rq.id}/accept`, {});
  const base = { kind: 'Prop', name: 'Iron Chest ' + unique(''), vis: 'friends', propCategory: 'Containers', propType: 'Chest', propKind: 'container', widthFt: 5, depthFt: 5, blocksMove: true, locked: true, reach: '5ft', light: 0, playerText: 'A heavy chest bound in iron.', gmNote: 'The key is under the mat.' };
  for (const bad of [{ propKind: 'monster' }, { reach: '30ft' }, { widthFt: 0 }, { widthFt: 201 }, { light: -1 }, { blocksMove: 'yes' }, { playerText: 'x'.repeat(1001) }, { slot: 'head' }, { danger: 'C' === 'C' ? 'ZZ' : '' }]) assert.equal((await maker.post('/api/homebrew', { ...base, name: 'Bad ' + unique(''), ...bad })).status, 400, JSON.stringify(bad));
  const made = await maker.post('/api/homebrew', base); assert.equal(made.status, 200, made.text); const it = made.body.item;
  assert.deepEqual([it.kind, it.propType, it.propKind, it.blocksMove, it.locked, it.gmNote], ['Prop', 'Chest', 'container', true, true, 'The key is under the mat.']);
  // A custom type may be typed; the kind list is closed.
  assert.equal((await maker.patch(`/api/homebrew/${it.id}`, { propType: 'Reliquary of my own' })).status, 200);
  // The friend sees the prop on their Homebrew side, without the GM note, anywhere.
  const seen = (await pal.get('/api/catalog?source=homebrew&kind=Prop')).body.homebrew.find((e) => e.id === it.id);
  assert.ok(seen && seen.playerText === 'A heavy chest bound in iron.'); assert.equal('gmNote' in seen, false);
  assert.equal(JSON.stringify((await pal.get('/api/homebrew')).body).includes('under the mat'), false);
  assert.equal(JSON.stringify((await pal.get('/api/catalog?source=homebrew')).body).includes('under the mat'), false);
  // At the maker's table a player gets it read-only and still without the note; the GM has it.
  const g = (await maker.post('/api/games', { name: unique('PropTable') })).body.game; await maker.patch(`/api/games/${g.id}`, { vis: 'public', open: true, settings: { homebrew: true } }); await pal.post(`/api/games/${g.id}/join`, {});
  const forPlayer = (await pal.get(`/api/games/${g.id}/table/homebrew`)).body.entries.find((e) => e.id === it.id);
  assert.ok(forPlayer && forPlayer.readOnly && !forPlayer.canPlace); assert.equal('gmNote' in forPlayer, false);
  assert.equal((await maker.get(`/api/games/${g.id}/table/homebrew`)).body.entries.find((e) => e.id === it.id).gmNote, 'The key is under the mat.');
  // Approved: one more in Props, as a copy, for everyone, and the copy has no GM note either.
  const props0 = (await guest.get('/api/compendium?category=props')).body.total;
  await maker.post(`/api/homebrew/${it.id}/submit`, {}); assert.equal((await admin.post(`/api/staff/homebrew/${it.id}/approve`, {})).status, 200);
  const cat = (await guest.get('/api/compendium?category=props')).body; assert.equal(cat.total, props0 + 1);
  const copy = cat.entries.find((e) => e.name === it.name); assert.equal(copy.source, 'staff_approved'); assert.equal(copy.propType, 'Reliquary of my own');
  assert.equal(JSON.stringify(cat).includes('under the mat'), false, 'the GM note never reaches the official store');
  // The old submit form still refuses it.
  assert.equal((await maker.post('/api/submissions', { kind: 'Prop', name: 'x', region: 'y', text: 'z' })).status, 400);
});
