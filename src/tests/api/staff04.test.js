// v0.4.0 staff area: three roles, chat-log reports, timed restrictions, appeals, mod tools, announcement queue, page changes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique, makeTable } from './helpers.js';

let t; let mara; let dev; let ed; let edName;
before(async () => {
  t = await startApp();
  mara = t.client(); await mara.signIn('Mara'); dev = t.client(); await dev.signIn('Dev');
  edName = unique('Editor'); ed = t.client(); await ed.signIn(edName);
  const add = await mara.post('/api/staff/roster', { name: edName, level: 'editor' });
  assert.equal(add.status, 200, JSON.stringify(add.body));
  await ed.signIn(edName);
});
after(async () => { await t.stop(); });

test('roles: Web Page Editors reach publishing tools but not moderation; Moderators the reverse', async () => {
  assert.equal((await ed.get('/api/me')).body.user.staff, 'editor');
  const r = await ed.get('/api/staff/reports'); assert.equal(r.status, 403); assert.equal(r.body.error.code, 'needs_mod');
  assert.equal((await ed.get('/api/staff/announcement')).status, 200);
  const m = await dev.get('/api/staff/announcement'); assert.equal(m.status, 403); assert.equal(m.body.error.code, 'needs_editor');
  assert.equal((await mara.get('/api/staff/reports')).status, 200);
  assert.equal((await mara.get('/api/staff/announcement')).status, 200);
  const roster = (await mara.get('/api/staff/roster')).body.roster;
  assert.equal(roster.find((x) => x.user.displayName === edName).level, 'editor');
});

test('a chat report carries only what the reporter could see: never whispers between other people', async () => {
  const T = await makeTable(t, { players: 3 });
  const [a, b, c] = T.ps;
  await a.c.post(`${T.base}/chat`, { text: 'you are all terrible' });
  await b.c.post(`${T.base}/chat`, { text: `/w ${c.name} secret between us` });
  const said = (await a.c.post(`${T.base}/chat`, { text: 'and I mean it' })).body.message;
  const rep = await c.c.post('/api/reports', { type: 'Chat', about: a.name, text: 'Insults at the table', gameId: T.gid, targetId: a.c.user.id, chatIds: [said.id] });
  assert.equal(rep.status, 200); assert.ok(rep.body.report.chatLines >= 2);
  // the reporter c can see the whisper sent to them; a fourth person's report would not carry it
  const rep2 = await T.ps[0].c.post('/api/reports', { type: 'Chat', about: b.name, text: 'check this', gameId: T.gid, attachChat: true });
  const d2 = (await dev.get(`/api/staff/reports/${rep2.body.report.id}`)).body;
  assert.ok(!JSON.stringify(d2).includes('secret between us'), 'a whisper between two other people is never attached');
  const d = (await dev.get(`/api/staff/reports/${rep.body.report.id}`)).body;
  assert.ok(JSON.stringify(d).includes('and I mean it'));
});

test('restrictions need a reason, can be timed, and the player can appeal once to someone else', async () => {
  const p = t.client(); await p.signIn(unique('Rowdy'));
  const id = p.user.id;
  assert.equal((await dev.post(`/api/staff/users/${id}/restrict`, { restricted: true, days: 7 })).status, 400, 'reason required');
  assert.equal((await dev.post(`/api/staff/users/${id}/restrict`, { restricted: true, days: 7, reason: 'Repeated insults' })).status, 200);
  const me = (await p.get('/api/me/restriction')).body;
  assert.equal(me.restricted, true); assert.equal(me.reason, 'Repeated insults'); assert.ok(me.until);
  assert.equal((await p.post('/api/me/appeal', { text: 'I am sorry, it will not happen again.' })).status, 200);
  assert.equal((await p.post('/api/me/appeal', { text: 'Please look again, it really will not.' })).status, 409, 'once per restriction');
  const ap = (await mara.get('/api/staff/appeals')).body.appeals.find((x) => x.user.id === id);
  const own = await dev.post(`/api/staff/appeals/${ap.id}`, { decision: 'lift', reply: 'Lifting it.' });
  assert.equal(own.status, 403); assert.equal(own.body.error.code, 'own_restriction');
  assert.equal((await mara.post(`/api/staff/appeals/${ap.id}`, { decision: 'lift', reply: 'Lifted. Be kind.' })).status, 200);
  assert.equal((await p.get('/api/me/restriction')).body.restricted, false);
  const watch = (await dev.get('/api/staff/watch')).body.items;
  assert.ok(watch.some((w) => w.user.id === id), 'watched for 30 days after a restriction ends');
});

test('word filter: hold keeps an LFG post out of public view until staff allow it', async () => {
  const p = t.client(); await p.signIn(unique('Seller'));
  const post = await p.post('/api/lfg', { kind: 'Looking for players', text: 'free gold for everyone here' });
  assert.equal(post.status, 200);
  const pub = await t.client().get('/api/lfg');
  assert.ok(!JSON.stringify(pub.body).includes('free gold for everyone'), 'held posts are hidden from everyone else');
  const held = (await dev.get('/api/staff/filter')).body.held.find((h) => h.text.includes('free gold'));
  assert.ok(held);
  assert.equal((await dev.post(`/api/staff/held/${held.id}`, { decision: 'allow' })).status, 200);
  assert.ok(JSON.stringify((await t.client().get('/api/lfg')).body).includes('free gold for everyone'));
  const test1 = (await dev.post('/api/staff/filter/test', { text: 'join discord.gg/abc' })).body;
  assert.equal(test1.act, 'flag');
});

test('site announcement: an Editor queues it, an Admin makes it live', async () => {
  assert.equal((await ed.put('/api/banner', { text: 'Hi', tone: 'info' })).status, 403);
  assert.equal((await ed.post('/api/staff/announcement/queue', { text: 'Maintenance on Sunday', tone: 'maint' })).status, 200);
  assert.equal((await mara.get('/api/staff/announcement')).body.queued.text, 'Maintenance on Sunday');
  assert.equal((await ed.post('/api/staff/announcement/decide', { decision: 'live' })).status, 403);
  assert.equal((await mara.post('/api/staff/announcement/decide', { decision: 'live' })).status, 200);
  assert.equal((await t.client().get('/api/banner')).body.banner.text, 'Maintenance on Sunday');
  assert.equal((await mara.get('/api/staff/announcement')).body.queued, null);
});

test('page history lists what each published version changed', async () => {
  const pages = (await mara.get('/api/pages')).body.pages; const key = pages[0].key;
  const cur = (await mara.get(`/api/pages/${key}/draft`)).body;
  const live = (await mara.get(`/api/pages/${key}?preview=1`)).body.doc;
  const doc = cur.draft && cur.draft.doc ? cur.draft.doc : live;
  doc.tiles = [...doc.tiles];
  const first = doc.tiles.find((x) => typeof x.title === 'string' || typeof x.text === 'string');
  if (first) { if (typeof first.title === 'string') first.title += ' (edited)'; else first.text += ' (edited)'; }
  const put = await mara.put(`/api/pages/${key}/draft`, { doc });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  assert.equal((await mara.post(`/api/pages/${key}/publish`, {})).status, 200);
  const v = (await mara.get(`/api/pages/${key}/history`)).body.versions[0];
  const ch = await ed.get(`/api/pages/${key}/history/${v.version}/changes`);
  assert.equal(ch.status, 200);
  assert.ok(Array.isArray(ch.body.changes));
  if (first) assert.ok(ch.body.changes.some((c) => c.change === 'edited'), JSON.stringify(ch.body));
  assert.equal((await dev.get(`/api/pages/${key}/history/${v.version}/changes`)).status, 403);
});

test('spam guard settings are staff-editable and validated', async () => {
  const s = (await dev.get('/api/staff/spam')).body;
  assert.ok(s.kinds.some((k) => k.key === 'lfg'));
  const limits = Object.fromEntries(s.kinds.map((k) => [k.key, { on: k.on, n: k.n }]));
  limits.lfg.n = 4;
  assert.equal((await dev.put('/api/staff/spam', { newHalf: true, limits })).status, 200);
  assert.equal((await dev.get('/api/staff/spam')).body.kinds.find((k) => k.key === 'lfg').n, 4);
  assert.equal((await ed.get('/api/staff/spam')).status, 403);
});

test('a timed restriction ends on its own when its days are up', async () => {
  const p = t.client(); await p.signIn(unique('Brief'));
  assert.equal((await dev.post(`/api/staff/users/${p.user.id}/restrict`, { restricted: true, days: 1, reason: 'Cool off for a day' })).status, 200);
  assert.equal((await p.get('/api/me/restriction')).body.restricted, true);
  t.app.clock.advance(25 * 3600 * 1000);
  assert.equal((await p.get('/api/me/restriction')).body.restricted, false);
});

test('entry review: the duplicate check finds an official monster with the same name', async () => {
  const off = (await t.client().get('/api/compendium')).body;
  const list = off.entries || off.monsters || off.items || [];
  const name = list.length ? list[0].name : 'Bog Lurker';
  const gm = t.client(); await gm.signIn(unique('Gm'));
  const made = await gm.post('/api/homebrew', { kind: 'Monster', name, vis: 'private', type: 'Beast', danger: 'D', region: 'Marsh', notes: 'Looks familiar.' }); assert.equal(made.status, 200, made.text);
  await gm.post(`/api/homebrew/${made.body.item.id}/submit`, {});   // v0.4.7: a monster reaches staff from Homebrew
  const sub = (await gm.get('/api/submissions')).body.submissions.find((x) => x.name === name);
  const r = await ed.get(`/api/staff/submissions/${sub.id}/similar`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  if (list.length) assert.ok(r.body.matches.some((m) => m.name === name && m.source === 'Official'));
  assert.equal((await dev.get(`/api/staff/submissions/${sub.id}/similar`)).status, 403, 'Moderators do not review entries');
});
