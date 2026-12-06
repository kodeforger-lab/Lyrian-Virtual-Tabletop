// v0.3.3: homebrew of all six kinds, the "homebrew" tag, friend sharing that ends the moment a friendship does, the staff route from
// submission to an official entry, and the friend and social controls.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique } from './helpers.js';
import { normalizeHomebrewTags, officialTags, hbKind } from '../../public/js/rules/homebrew.js';

let t; let admin;
before(async () => { t = await startApp(); admin = t.client(); await admin.signIn('Mara'); });   // Mara is the seeded admin
after(async () => { await t.stop(); });
const person = async (p) => { const c = t.client(); await c.signIn(unique(p)); return c; };
const befriend = async (a, b) => { const q = (await a.post('/api/friends/requests', { userId: b.user.id })).body.request; assert.equal((await b.post(`/api/friends/requests/${q.id}/accept`)).status, 200); };
const SAMPLE = {
  Race: { size: 'Medium', speed: '30ft', ancestry: 'Born of the tide.', traits: [{ n: 'Gills', text: 'Breathe underwater.' }] },
  Class: { archetype: 'Frontline support', resources: 'Mana and RP', features: [{ n: 'Bulwark', tier: '1', text: 'Shield an ally.' }] },
  Breakthrough: { prerequisite: 'Any class at tier 2', effect: 'Gain 1 maximum Mana.' },
  Monster: { type: 'Beast', danger: 'F', main: { Power: 3 }, abilities: [{ n: 'Bite', cost: '1 AP', dice: '2d4', text: 'A bite.' }] },
  NPC: { role: 'Innkeeper', faction: 'Free Ports', location: 'Saltmere', locationNotes: 'Runs the Gull.', locationStatus: 'At home' },
  Equipment: { category: 'weapon', slot: 'two_hand', burden: 2.5, rules: 'Reach 10ft.' },
};

test('tags always include "homebrew" once, first, as clean slugs; official tags never do', () => {
  assert.deepEqual(normalizeHomebrewTags(undefined), ['homebrew']);
  assert.deepEqual(normalizeHomebrewTags(['  Sea Folk ', 'HOMEBREW', 'sea-folk', '', 'Boss!!']), ['homebrew', 'sea-folk', 'boss']);
  assert.deepEqual(normalizeHomebrewTags('a, b ,a'), ['homebrew', 'a', 'b']);
  assert.deepEqual(officialTags(['Homebrew', 'Coast']), ['coast']);
  assert.equal(hbKind('equipment'), 'Equipment'); assert.equal(hbKind('Dragon'), null);
});

test('each of the six kinds saves with its own fields, private by default in effect, tagged homebrew, and only its owner can change it', async () => {
  const a = await person('Ann'); const b = await person('Bo');
  for (const [kind, extra] of Object.entries(SAMPLE)) {
    const r = await a.post('/api/homebrew', { kind: kind.toLowerCase(), name: `Test ${kind}`, vis: 'private', summary: 'Short.', description: 'Long.', tags: ['Coast', 'homebrew'], ...extra });
    assert.equal(r.status, 200, `${kind}: ${r.text}`);
    const it = r.body.item;
    assert.equal(it.kind, kind); assert.deepEqual(it.tags, ['homebrew', 'coast']); assert.equal(it.vis, 'private'); assert.equal(it.review, 'draft'); assert.equal(it.mine, true);
    for (const [k, val] of Object.entries(extra)) assert.deepEqual(it[k], val, `${kind}.${k}`);
    // Someone else cannot read, change, submit or delete it, and is not told it exists.
    for (const call of [() => b.patch(`/api/homebrew/${it.id}`, { name: 'Mine now' }), () => b.put(`/api/homebrew/${it.id}`, { name: 'Mine now' }), () => b.post(`/api/homebrew/${it.id}/submit`), () => b.del(`/api/homebrew/${it.id}`)]) assert.equal((await call()).status, 404);
    // Tags sent on an edit are normalised again, and "homebrew" cannot be removed.
    assert.deepEqual((await a.patch(`/api/homebrew/${it.id}`, { tags: ['Reef'] })).body.item.tags, ['homebrew', 'reef']);
  }
  assert.equal((await a.get('/api/homebrew')).body.items.length, 6);
  assert.deepEqual((await a.get('/api/homebrew?kind=equipment')).body.items.map((x) => x.kind), ['Equipment']);
  assert.equal((await a.get('/api/homebrew?kind=dragon')).status, 400);
  assert.equal((await b.get('/api/homebrew?scope=all')).body.items.length, 0);
  // A field from another kind, an unknown field, a bad category and a negative burden are all refused.
  assert.equal((await a.post('/api/homebrew', { kind: 'Race', name: 'Bad', vis: 'private', slot: 'head' })).status, 400);
  assert.equal((await a.post('/api/homebrew', { kind: 'Monster', name: 'Bad', vis: 'private', category: 'weapon' })).status, 400);
  assert.equal((await a.post('/api/homebrew', { kind: 'Equipment', name: 'Bad', vis: 'private', category: 'laser' })).status, 400);
  assert.equal((await a.post('/api/homebrew', { kind: 'Equipment', name: 'Bad', vis: 'private', burden: -1 })).status, 400);
  assert.equal((await a.post('/api/homebrew', { kind: 'Equipment', name: 'Bad', vis: 'private', ownerId: b.user.id })).status, 400);
  assert.equal((await a.post('/api/homebrew', { kind: 'Equipment', name: '   ', vis: 'private' })).status, 400);
  const eq = (await a.get('/api/homebrew?kind=Equipment')).body.items[0];
  assert.equal((await a.patch(`/api/homebrew/${eq.id}`, { kind: 'Race' })).status, 400, 'an entry keeps its kind');
  assert.equal((await t.client().get('/api/homebrew')).status, 401);
});

test('friend sharing: all friends or chosen friends, never strangers, and it ends at once on unfriend or block', async () => {
  const owner = await person('Own'); const f1 = await person('Fa'); const f2 = await person('Fb'); const stranger = await person('Str');
  await befriend(owner, f1); await befriend(owner, f2);
  const all = (await owner.post('/api/homebrew', { kind: 'Equipment', name: 'Open Blade', vis: 'friends', ...SAMPLE.Equipment })).body.item;
  const some = (await owner.post('/api/homebrew', { kind: 'Race', name: 'Chosen Folk', vis: 'friends', sharedMode: 'selected_friends', sharedWith: [f1.user.id], ...SAMPLE.Race })).body.item;
  const priv = (await owner.post('/api/homebrew', { kind: 'Class', name: 'Secret Class', vis: 'private' })).body.item;
  const names = async (c, q = 'scope=friends') => (await c.get(`/api/homebrew?${q}`)).body.items.map((x) => x.name).sort();
  assert.deepEqual(await names(f1), ['Chosen Folk', 'Open Blade']);
  assert.deepEqual(await names(f2), ['Open Blade']);
  assert.deepEqual(await names(stranger, 'scope=all'), []);
  // A friend sees the badge and the owner, but not who else it is shared with, and cannot change it.
  const seen = (await f1.get('/api/homebrew?scope=friends&kind=race')).body.items[0];
  assert.deepEqual(seen.tags, ['homebrew']); assert.equal(seen.mine, false); assert.equal(seen.owner.id, owner.user.id); assert.equal(seen.sharedWith, undefined);
  assert.equal((await f1.patch(`/api/homebrew/${some.id}`, { name: 'Hijack' })).status, 404);
  assert.equal((await f1.get('/api/friends')).body.friends.find((x) => x.id === owner.user.id).sharedHomebrew, 2);
  // Sharing can name only current friends, and "selected" needs at least one.
  assert.equal((await owner.patch(`/api/homebrew/${priv.id}`, { vis: 'friends', sharedMode: 'selected_friends', sharedWith: [stranger.user.id] })).status, 400);
  assert.equal((await owner.patch(`/api/homebrew/${priv.id}`, { vis: 'friends', sharedMode: 'selected_friends', sharedWith: [] })).status, 400);
  assert.equal((await owner.patch(`/api/homebrew/${priv.id}`, { vis: 'friends', sharedMode: 'selected_friends', sharedWith: [owner.user.id] })).status, 400);
  // Unfriend: access ends on the next request, and the old "selected" grant is gone even after they are friends again.
  assert.equal((await f1.del(`/api/friends/${owner.user.id}`)).status, 200);
  assert.deepEqual(await names(f1), []);
  await befriend(owner, f1);
  assert.deepEqual(await names(f1), ['Open Blade'], 're-friending does not bring back a chosen-friends grant');
  // Block: the friendship and the access both end, for either direction of block.
  assert.equal((await owner.post(`/api/blocks/${f2.user.id}`)).status, 200);
  assert.deepEqual(await names(f2), []);
  assert.equal((await f2.get('/api/friends')).body.friends.length, 0);
  assert.equal((await f2.post('/api/friends/requests', { userId: owner.user.id })).status, 403);
});

test('submit, then staff approve: an official copy without the homebrew tag appears; the creator keeps theirs; reject carries a note', async () => {
  const maker = await person('Mk'); const other = await person('Ot'); const mod = t.client(); await mod.signIn('Dev');
  const eq = (await maker.post('/api/homebrew', { kind: 'Equipment', name: 'Tide Pike', vis: 'private', tags: ['coast'], summary: 'A long pike.', ...SAMPLE.Equipment })).body.item;
  const brk = (await maker.post('/api/homebrew', { kind: 'Breakthrough', name: 'Deep Lungs', vis: 'private', ...SAMPLE.Breakthrough })).body.item;
  assert.equal((await other.post(`/api/homebrew/${eq.id}/submit`)).status, 404);
  const sent = await maker.post(`/api/homebrew/${eq.id}/submit`);
  assert.equal(sent.status, 200); assert.equal(sent.body.item.review, 'submitted'); assert.equal(sent.body.item.vis, 'private', 'submitting does not change who it is shared with');
  assert.equal((await maker.post(`/api/homebrew/${eq.id}/submit`)).status, 409);
  await maker.post(`/api/homebrew/${brk.id}/submit`);
  // Editing while it waits keeps it in the queue.
  assert.equal((await maker.patch(`/api/homebrew/${eq.id}`, { summary: 'A very long pike.' })).body.item.review, 'submitted');
  // The staff queue shows the kind, the submitter, the tag and the full entry.
  const queue = (await mod.get('/api/submissions?all=1')).body.submissions;
  const row = queue.find((x) => x.homebrewId === eq.id);
  assert.equal(row.kind, 'Equipment'); assert.equal(row.by.id, maker.user.id); assert.deepEqual(row.tags, ['homebrew', 'coast']); assert.equal(row.item.rules, 'Reach 10ft.'); assert.equal(row.item.burden, 2.5);
  // Only an admin decides. A maker cannot approve their own work, and a flag in the body is not read.
  assert.equal((await maker.post(`/api/staff/homebrew/${eq.id}/approve`, {})).status, 403);
  assert.equal((await mod.post(`/api/staff/homebrew/${eq.id}/approve`, {})).body.error.code, 'needs_editor');
  assert.equal((await admin.post(`/api/staff/homebrew/${eq.id}/approve`, { isOfficial: true })).status, 400);
  assert.equal((await t.client().get('/api/compendium/approved')).body.entries.length, 0);
  const ok = await admin.post(`/api/staff/homebrew/${eq.id}/approve`, { note: 'Nice work.' });
  assert.equal(ok.status, 200, ok.text); assert.equal(ok.body.submission.status, 'accepted');
  // Anyone, signed in or not, now sees the official entry in the compendium list, without the homebrew tag.
  const off = (await t.client().get('/api/compendium/approved?kind=equipment')).body.entries;
  assert.equal(off.length, 1); assert.equal(off[0].name, 'Tide Pike'); assert.deepEqual(off[0].tags, ['coast']); assert.equal(off[0].source, 'staff_approved'); assert.equal(off[0].homebrewSourceId, eq.id); assert.equal(off[0].summary, 'A very long pike.'); assert.equal(off[0].approvedBy, undefined);
  // The creator's own entry is still theirs, still tagged homebrew, and points at the official one.
  const mine = (await maker.get('/api/homebrew?kind=equipment')).body.items[0];
  assert.equal(mine.review, 'approved'); assert.deepEqual(mine.tags, ['homebrew', 'coast']); assert.equal(mine.officialRefId, off[0].id); assert.equal(mine.reviewNote, 'Nice work.');
  assert.equal((await maker.patch(`/api/homebrew/${eq.id}`, { name: 'Changed' })).status, 409, 'an approved entry is changed through staff');
  assert.equal((await admin.post(`/api/staff/homebrew/${eq.id}/approve`, {})).status, 409);
  // Reject with a note: the creator sees it, revises, and sends it again.
  const no = await admin.post(`/api/staff/homebrew/${brk.id}/reject`, { note: 'Too strong at tier 2.' });
  assert.equal(no.body.submission.status, 'declined');
  const back = (await maker.get('/api/homebrew?kind=breakthrough')).body.items[0];
  assert.equal(back.review, 'rejected'); assert.equal(back.reviewNote, 'Too strong at tier 2.');
  assert.ok((await maker.get('/api/notifications')).body.notifications.some((n) => /Too strong at tier 2/.test(n.text)));
  assert.equal((await maker.patch(`/api/homebrew/${brk.id}`, { effect: 'Gain 1 maximum Mana at tier 3.' })).status, 200);
  assert.equal((await maker.post(`/api/homebrew/${brk.id}/submit`)).body.item.review, 'submitted');
  assert.equal((await t.client().get('/api/compendium/approved')).body.entries.length, 1);
  assert.equal((await admin.post('/api/staff/homebrew/hb_nope/approve', {})).status, 404);
});

test('friend requests: send, cancel, decline, accept, remove; and the friend policy decides who may ask', async () => {
  const a = await person('Aa'); const b = await person('Bb'); const c = await person('Cc');
  const q1 = (await a.post('/api/friends/requests', { userId: b.user.id })).body.request;
  assert.equal((await a.get('/api/friends')).body.outgoing.length, 1); assert.equal((await b.get('/api/friends')).body.incoming.length, 1);
  assert.equal((await b.post(`/api/friends/requests/${q1.id}/cancel`)).status, 404, 'only the sender can cancel');
  assert.equal((await a.post(`/api/friends/requests/${q1.id}/accept`)).status, 404, 'only the recipient can accept');
  assert.equal((await a.post(`/api/friends/requests/${q1.id}/cancel`)).status, 200);
  assert.equal((await b.get('/api/friends')).body.incoming.length, 0);
  const q2 = (await a.post('/api/friends/requests', { userId: b.user.id })).body.request;
  assert.equal((await b.post(`/api/friends/requests/${q2.id}/decline`)).status, 200);
  assert.equal((await a.get('/api/friends')).body.friends.length, 0);
  assert.equal((await a.post('/api/friends/requests', { userId: a.user.id })).status, 400);
  await befriend(a, b);
  assert.equal((await a.post('/api/friends/requests', { userId: b.user.id })).status, 409);
  // Policy "nobody": requests are closed, search says so, and the person can still send their own.
  assert.equal((await c.patch('/api/account/social', { friendPolicy: 'nobody' })).body.prefs.friendPolicy, 'nobody');
  assert.equal((await a.post('/api/friends/requests', { userId: c.user.id })).body.error.code, 'requests_closed');
  assert.equal((await a.get(`/api/users/search?q=${c.user.displayName.slice(0, 5)}`)).body.users.find((u) => u.id === c.user.id).requests, 'closed');
  // "Friends of friends": a needs a friend in common with c. b is a's friend; once b and c are friends, a may ask.
  await c.patch('/api/account/social', { friendPolicy: 'friends_of_friends' });
  assert.equal((await a.post('/api/friends/requests', { userId: c.user.id })).status, 403);
  await befriend(c, b);
  assert.equal((await a.post('/api/friends/requests', { userId: c.user.id })).status, 200);
  // Preferences: strict, per person, and defaulted.
  assert.deepEqual((await a.get('/api/friends')).body.prefs, { friendPolicy: 'anyone', defaultHomebrewShare: 'friends', showOnlineStatus: true });
  assert.deepEqual((await a.patch('/api/account/social', { defaultHomebrewShare: 'none', showOnlineStatus: false })).body.prefs, { friendPolicy: 'anyone', defaultHomebrewShare: 'none', showOnlineStatus: false });
  for (const bad of [{ friendPolicy: 'everyone' }, { showOnlineStatus: 'yes' }, { userId: b.user.id, friendPolicy: 'nobody' }]) assert.equal((await a.patch('/api/account/social', bad)).status, 400);
  assert.equal((await b.get('/api/friends')).body.prefs.friendPolicy, 'anyone', 'one person cannot set another person\'s preferences');
  // Remove, block, unblock.
  assert.equal((await b.del(`/api/friends/${a.user.id}`)).status, 200);
  assert.equal((await a.get('/api/friends')).body.friends.length, 0);
  await a.post(`/api/blocks/${b.user.id}`);
  assert.deepEqual((await a.get('/api/friends')).body.blocked.map((x) => x.user.id), [b.user.id]);
  assert.equal((await b.get(`/api/users/search?q=${a.user.displayName.slice(0, 5)}`)).body.users.some((u) => u.id === a.user.id), false, 'a blocked person cannot find the blocker');
  assert.equal((await a.del(`/api/blocks/${b.user.id}`)).status, 200);
  assert.equal((await a.get('/api/friends')).body.blocked.length, 0);
});
