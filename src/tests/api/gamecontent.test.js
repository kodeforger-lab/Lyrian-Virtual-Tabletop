import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique, PNG_1x1 } from './helpers.js';

let t; let gm; let p1; let p2; let spec; let outsider; let staff; let G; let guest;
before(async () => {
  t = await startApp({ rateLimit: false });
  guest = t.client();
  const mk = async (p) => { const c = t.client(); await c.signIn(unique(p)); return c; };
  gm = await mk('Gm'); p1 = await mk('P1'); p2 = await mk('P2'); spec = await mk('Sp'); outsider = await mk('Out');
  staff = t.client(); await staff.signIn('Mara');
  G = (await gm.post('/api/games', { name: 'Content Table' })).body.game.id;
  await gm.patch(`/api/games/${G}`, { vis: 'public', spectate: 'open', max: 6 });
  for (const p of [p1, p2]) await p.post(`/api/games/${G}/join`, {});
  await spec.post(`/api/games/${G}/spectate`, {});
});
after(async () => { await t.stop(); });

test('reference lists are public and carry names and costs only', async () => {
  const a = (await guest.get('/api/reference/interlude-actions')).body.actions;
  assert.ok(a.length >= 8 && a.every((x) => typeof x.name === 'string' && (x.cost === null || typeof x.cost === 'number') && Object.keys(x).length === 2));
  assert.ok((await guest.get('/api/reference/safety-topics')).body.topics.length >= 5);
  assert.equal((await guest.get('/api/reference/create-options')).body.sample, true);
});

test('message board: members post, spectators read only, pin, delete rules, act list enforced', async () => {
  const post = await p1.post(`/api/games/${G}/board`, { text: 'Hello table', act: 'Recover' });
  assert.equal(post.status, 200); assert.equal(post.body.post.gm, false);
  assert.equal((await p1.post(`/api/games/${G}/board`, { text: 'x', act: 'Make something up' })).status, 400);
  assert.equal((await spec.post(`/api/games/${G}/board`, { text: 'psst' })).status, 403);
  assert.equal((await outsider.post(`/api/games/${G}/board`, { text: 'hi' })).status, 403);
  assert.equal((await guest.get(`/api/games/${G}/board`)).status, 401);
  assert.equal((await p1.post(`/api/games/${G}/board`, { text: '' })).status, 400);
  assert.equal((await p1.post(`/api/games/${G}/board`, { text: 'x'.repeat(2001) })).status, 400);
  const gmPost = await gm.post(`/api/games/${G}/board`, { text: 'Rules of the table' });
  assert.equal(gmPost.body.post.gm, true);
  assert.equal((await p1.post(`/api/games/${G}/board/${gmPost.body.post.id}/pin`, { pinned: true })).status, 403);
  assert.equal((await gm.post(`/api/games/${G}/board/${gmPost.body.post.id}/pin`, { pinned: true })).body.post.pinned, true);
  const list = (await spec.get(`/api/games/${G}/board`)).body.posts;
  assert.equal(list[0].id, gmPost.body.post.id, 'pinned first');
  assert.equal((await p2.del(`/api/games/${G}/board/${post.body.post.id}`)).status, 403, 'not the author');
  assert.equal((await p1.del(`/api/games/${G}/board/${post.body.post.id}`)).status, 200);
  assert.equal((await gm.del(`/api/games/${G}/board/${gmPost.body.post.id}`)).status, 200);
  assert.equal((await gm.del(`/api/games/${G}/board/nope`)).status, 404);
});

test('GM journal is private to the GM, including from staff; player journals are readable by the GM', async () => {
  const secret = unique('twist-');
  assert.equal((await gm.put(`/api/games/${G}/journal/gm`, { text: secret })).body.rev, 1);
  for (const [who, c] of [['player', p1], ['spectator', spec], ['staff', staff], ['outsider', outsider]]) {
    const r = await c.get(`/api/games/${G}/journal/gm`);
    assert.ok([403, 404].includes(r.status), who + ' -> ' + r.status);
    assert.ok(!r.text.includes(secret));
    assert.ok([403, 404].includes((await c.put(`/api/games/${G}/journal/gm`, { text: 'overwrite' })).status), who + ' cannot write');
  }
  assert.equal((await gm.get(`/api/games/${G}/journal/gm`)).body.text, secret);
  await p1.put(`/api/games/${G}/journal/me`, { text: 'my notes' });
  assert.equal((await gm.get(`/api/games/${G}/journal/me`)).status, 403, 'the GM keeps the GM journal, not a player one');
  const all = (await gm.get(`/api/games/${G}/journals`)).body.journals;
  assert.equal(all.length, 1); assert.equal(all[0].text, 'my notes');
  assert.equal((await p2.get(`/api/games/${G}/journals`)).status, 403);
  assert.ok(!(await p2.get(`/api/games/${G}/journal/me`)).text.includes('my notes'), 'another player has their own empty journal');
  assert.equal((await p1.put(`/api/games/${G}/journal/me`, { text: 'x'.repeat(20001) })).status, 400);
});

test('party journal needs the current revision; stale writes get 409', async () => {
  const a = await p1.put(`/api/games/${G}/journal/party`, { text: 'first', baseRev: 0 });
  assert.equal(a.body.rev, 1);
  const stale = await p2.put(`/api/games/${G}/journal/party`, { text: 'stale', baseRev: 0 });
  assert.equal(stale.status, 409); assert.equal(stale.body.error.code, 'conflict');
  assert.equal((await p2.put(`/api/games/${G}/journal/party`, { text: 'second', baseRev: 1 })).body.rev, 2);
  assert.equal((await p1.put(`/api/games/${G}/journal/party`, { text: 'no base' })).status, 400);
  assert.equal((await spec.get(`/api/games/${G}/journal/party`)).status, 403);
});

test('polls: GM creates, players vote per option, pick makes an event and notifies', async () => {
  assert.equal((await p1.post(`/api/games/${G}/polls`, { title: 'When?', options: ['Fri', 'Sat'] })).status, 403);
  assert.equal((await gm.post(`/api/games/${G}/polls`, { title: 'When?', options: ['Fri'] })).status, 400);
  assert.equal((await gm.post(`/api/games/${G}/polls`, { title: 'When?', options: ['Fri', 'fri'] })).status, 400);
  const poll = (await gm.post(`/api/games/${G}/polls`, { title: 'When?', options: ['Fri 8pm', 'Sat 2pm'] })).body.poll;
  assert.ok((await p1.get('/api/notifications')).body.notifications.some((n) => /New poll/.test(n.text) && n.ref.type === 'poll'));
  assert.equal((await p1.post(`/api/polls/${poll.id}/vote`, { option: 0, answer: 'y' })).body.poll.options[0].y, 1);
  assert.equal((await p2.post(`/api/polls/${poll.id}/vote`, { option: 0, answer: 'm' })).body.poll.options[0].m, 1);
  await p1.post(`/api/polls/${poll.id}/vote`, { option: 0, answer: 'n' });
  const seen = (await p1.get(`/api/games/${G}/polls`)).body.polls[0];
  assert.deepEqual([seen.options[0].y, seen.options[0].n, seen.options[0].mine], [0, 1, 'n'], 'a vote is replaced, not added');
  assert.equal((await p1.post(`/api/polls/${poll.id}/vote`, { option: 5, answer: 'y' })).status, 400);
  assert.equal((await outsider.post(`/api/polls/${poll.id}/vote`, { option: 0, answer: 'y' })).status, 403);
  assert.equal((await spec.post(`/api/polls/${poll.id}/vote`, { option: 0, answer: 'y' })).status, 403);
  assert.equal((await p1.post(`/api/polls/${poll.id}/pick`, { option: 0 })).status, 403);
  const pick = await gm.post(`/api/polls/${poll.id}/pick`, { option: 1 });
  assert.equal(pick.status, 200); assert.equal(pick.body.event.label, 'Sat 2pm');
  assert.equal((await gm.post(`/api/polls/${poll.id}/pick`, { option: 1 })).body.error.code, 'poll_closed');
  assert.equal((await p1.post(`/api/polls/${poll.id}/vote`, { option: 1, answer: 'y' })).body.error.code, 'poll_closed');
});

test('events and RSVP: calendar across my games, counts, clearing, access', async () => {
  const at = new Date(Date.now() + 86400e3).toISOString();
  assert.equal((await p1.post(`/api/games/${G}/events`, { title: 'Session 5', startsAt: at })).status, 403);
  const ev = (await gm.post(`/api/games/${G}/events`, { title: 'Session 5', label: 'Next session', startsAt: at })).body.event;
  assert.equal(ev.startsAt, at); assert.deepEqual(ev.rsvp, { yes: 0, maybe: 0, no: 0 });
  assert.equal((await p1.post(`/api/events/${ev.id}/rsvp`, { answer: 'Yes' })).body.event.rsvp.yes, 1);
  assert.equal((await p2.post(`/api/events/${ev.id}/rsvp`, { answer: 'Maybe' })).body.event.mine, 'Maybe');
  assert.equal((await p1.post(`/api/events/${ev.id}/rsvp`, { answer: 'No' })).body.event.rsvp.yes, 0);
  assert.equal((await p1.post(`/api/events/${ev.id}/rsvp`, { answer: '' })).body.event.mine, '');
  assert.equal((await p1.post(`/api/events/${ev.id}/rsvp`, { answer: 'Perhaps' })).status, 400);
  assert.equal((await outsider.post(`/api/events/${ev.id}/rsvp`, { answer: 'Yes' })).status, 403);
  assert.equal((await outsider.post('/api/events/evt_nope/rsvp', { answer: 'Yes' })).status, 404);
  const mine = (await p1.get('/api/events')).body.events;
  assert.ok(mine.some((e) => e.id === ev.id && e.game.name === 'Content Table'));
  assert.equal((await outsider.get('/api/events')).body.events.length, 0, 'events are only listed for tables you are at');
  assert.equal((await staff.post(`/api/games/${G}/events`, { title: 'Staff-set', startsAt: null })).status, 200, 'staff may add an event to any game');
  assert.equal((await guest.get('/api/events')).status, 401);
});

test('recaps: GM posts, members read, 800 chars', async () => {
  assert.equal((await p1.post(`/api/games/${G}/recaps`, { n: 1, text: 'x' })).status, 403);
  assert.equal((await gm.post(`/api/games/${G}/recaps`, { n: 1, text: 'x'.repeat(801) })).status, 400);
  assert.equal((await gm.post(`/api/games/${G}/recaps`, { n: 1, text: 'They found the vault.' })).status, 200);
  assert.equal((await spec.get(`/api/games/${G}/recaps`)).body.recaps[0].text, 'They found the vault.');
  assert.equal((await outsider.get(`/api/games/${G}/recaps`)).status, 403);
});

test('handouts: hidden by default, players never see them or their image until revealed', async () => {
  const img = await gm.upload('handout', PNG_1x1);
  assert.equal(img.status, 200);
  const h = (await gm.post(`/api/games/${G}/handouts`, { title: 'Secret map', text: 'canary-hidden-text', assetId: img.body.asset.id })).body.handout;
  assert.equal(h.reveal, 'hidden');
  for (const c of [p1, spec]) {
    const body = (await c.get(`/api/games/${G}/handouts`)).text;
    assert.ok(!body.includes('canary-hidden-text') && !body.includes(img.body.asset.id), 'hidden handout is absent from the player view');
    assert.equal((await c.get(img.body.asset.url)).status, 404, 'and so is its image');
  }
  assert.equal((await guest.get(img.body.asset.url)).status, 404);
  assert.equal((await gm.get(img.body.asset.url)).status, 200);
  assert.equal((await p1.post(`/api/handouts/${h.id}/reveal`, { reveal: 'party' })).status, 403);
  assert.equal((await gm.post(`/api/handouts/${h.id}/reveal`, { reveal: 'party' })).status, 200);
  const seen = (await p1.get(`/api/games/${G}/handouts`)).body.handouts[0];
  assert.equal(seen.url, img.body.asset.url); assert.equal((await p1.get(seen.url)).status, 200);
  assert.equal((await outsider.get(seen.url)).status, 404, 'revealed to the party, not to the world');
  assert.equal((await gm.post(`/api/handouts/${h.id}/reveal`, { reveal: 'hidden' })).status, 200);
  assert.equal((await p1.get(`/api/games/${G}/handouts`)).body.handouts.length, 0, 'hiding takes it back');
  assert.equal((await p1.get(seen.url)).status, 404);
  assert.equal((await gm.post(`/api/games/${G}/handouts`, { title: 'x', text: '', assetId: 'ast_nope' })).status, 400);
  const stolen = await p1.upload('handout', PNG_1x1);
  assert.equal((await gm.post(`/api/games/${G}/handouts`, { title: 'x', text: '', assetId: stolen.body.asset.id })).status, 400, 'cannot attach someone else’s upload');
  assert.equal((await gm.patch(`/api/handouts/${h.id}`, { title: 'Renamed' })).body.handout.title, 'Renamed');
  assert.equal((await p1.patch(`/api/handouts/${h.id}`, { title: 'Nope' })).status, 403);
  assert.equal((await gm.del(`/api/handouts/${h.id}`)).status, 200);
});

test('campaign page follows game visibility; session zero topics are a fixed list', async () => {
  assert.equal((await gm.put(`/api/games/${G}/campaign`, { tone: 'Gritty', rules: 'Be kind.', schedule: 'Fridays', pinned: 'Bring snacks' })).status, 200);
  assert.equal((await guest.get(`/api/games/${G}/campaign`)).body.tone, 'Gritty', 'public game: guests may read');
  assert.equal((await p1.put(`/api/games/${G}/campaign`, { tone: 'x', rules: '', schedule: '', pinned: '' })).status, 403);
  const priv = (await gm.post('/api/games', { name: 'Hidden Camp' })).body.game.id;
  assert.equal((await guest.get(`/api/games/${priv}/campaign`)).status, 404);
  assert.equal((await outsider.get(`/api/games/${priv}/campaign`)).status, 404);
  const topics = (await guest.get('/api/reference/safety-topics')).body.topics;
  assert.equal((await gm.put(`/api/games/${G}/session-zero`, { topics: { [topics[0]]: 'off', [topics[1]]: 'ask' } })).body.topics[topics[0]], 'off');
  assert.equal((await p1.get(`/api/games/${G}/session-zero`)).body.topics[topics[1]], 'ask');
  assert.equal((await gm.put(`/api/games/${G}/session-zero`, { topics: { 'Made up topic': 'off' } })).status, 400);
  assert.equal((await gm.put(`/api/games/${G}/session-zero`, { topics: { [topics[0]]: 'maybe' } })).status, 400);
  assert.equal((await p1.put(`/api/games/${G}/session-zero`, { topics: {} })).status, 403);
});

test('safety: anonymous signals never name the sender, even in the database; notes can also go to staff', async () => {
  assert.equal((await p1.post(`/api/games/${G}/safety-signal`, { anonymous: true })).status, 200);
  assert.equal((await p2.post(`/api/games/${G}/safety-signal`, { anonymous: false, kind: 'skip' })).status, 200);
  assert.equal((await p2.post(`/api/games/${G}/safety-signal`, { anonymous: false, kind: 'explode' })).status, 400, 'kind is pause, change or skip');
  assert.equal((await spec.post(`/api/games/${G}/safety-signal`, { anonymous: true })).status, 403);
  const sig = (await gm.get(`/api/games/${G}/safety-signals`)).body.signals;
  assert.equal(sig.length, 2);
  assert.equal(sig.find((s) => s.anonymous).by, null);
  assert.deepEqual(sig.map((x) => x.kind).sort(), ['pause', 'skip'], 'kind defaults to pause');
  assert.equal(sig.find((s) => !s.anonymous).by.displayName, (await p2.get('/api/me')).body.user.displayName);
  const rows = t.app.db.all('SELECT user_id, anonymous FROM safety_signals WHERE game_id = ? AND anonymous = 1', G);
  assert.deepEqual(rows.map((r) => r.user_id), [''], 'no user id is stored for an anonymous signal');
  assert.equal((await p1.get(`/api/games/${G}/safety-signals`)).status, 403);
  assert.ok((await gm.get('/api/notifications')).body.notifications.some((n) => /Someone used the safety signal/.test(n.text)));
  assert.equal((await gm.del(`/api/games/${G}/safety-signals`)).status, 200);
  assert.equal((await gm.get(`/api/games/${G}/safety-signals`)).body.signals.length, 0);
  const note = await p1.post(`/api/games/${G}/safety-note`, { text: 'Please skip the spider scene.', alsoReportToStaff: true });
  assert.equal(note.body.reported, true);
  assert.equal((await gm.get(`/api/games/${G}/safety-notes`)).body.notes[0].text, 'Please skip the spider scene.');
  assert.equal((await p2.get(`/api/games/${G}/safety-notes`)).status, 403);
  assert.ok((await staff.get('/api/staff/reports')).body.reports.some((x) => x.type === 'Player or GM' && x.game && x.game.id === G));
  assert.equal((await gm.post(`/api/games/${G}/safety-note`, { text: 'x' })).status, 403, 'the GM does not write notes to themselves');
});

test('prep checklist: flags plus computed counts', async () => {
  const before = (await gm.get(`/api/games/${G}/prep`)).body;
  assert.equal(before.scenes, false); assert.equal(before.playersReady.players, 2);
  assert.equal((await gm.put(`/api/games/${G}/prep`, { loot: true })).body.loot, true);
  assert.equal((await gm.put(`/api/games/${G}/prep`, { scenes: 'yes' })).status, 400);
  assert.equal((await p1.get(`/api/games/${G}/prep`)).status, 403);
  assert.equal((await gm.get(`/api/games/${G}/prep`)).body.sessionZero, true);
});

test('awards: GM awards EXP/IP to a seated character, the sheet and notification follow, players see only their own', async () => {
  const c1 = (await p1.post('/api/characters', { name: 'Awardee' })).body.character;
  await p1.put(`/api/games/${G}/me/character`, { characterId: c1.id, saveMode: 'new' });
  assert.equal((await p1.post(`/api/games/${G}/awards`, { characterId: c1.id, exp: 50, note: 'self' })).status, 403);
  assert.equal((await gm.post(`/api/games/${G}/awards`, { characterId: c1.id, note: 'nothing' })).status, 400);
  assert.equal((await gm.post(`/api/games/${G}/awards`, { characterId: 'chr_nope', exp: 5, note: 'x' })).status, 404);
  const r = await gm.post(`/api/games/${G}/awards`, { characterId: c1.id, exp: 200, ip: 1, note: 'The vault' });
  assert.equal(r.body.exp, 200);
  const sheet = (await p1.get(`/api/characters/${c1.id}`)).body.character;
  assert.equal(sheet.exp, 200); assert.equal(sheet.ip, 1); assert.equal(sheet.awards.at(-1).note, 'The vault');
  assert.deepEqual((await p1.get(`/api/games/${G}/awards`)).body.awards.map((a) => [a.exp, a.ip, a.note]), [[200, 1, 'The vault']]);
  assert.equal((await p2.get(`/api/games/${G}/awards`)).body.awards.length, 0);
  assert.equal((await gm.get(`/api/games/${G}/awards`)).body.awards[0].character.name, 'Awardee');
  assert.ok((await p1.get('/api/notifications')).body.notifications.some((n) => /200 EXP and 1 IP/.test(n.text) && n.href === '#/characters'));
});

test('notifications carry a destination and a ref', async () => {
  const n = (await p1.get('/api/notifications')).body.notifications;
  const game = n.find((x) => x.gameId === G && x.ref.type === 'poll');
  assert.equal(game.href, `#/room/${G}`); assert.ok(game.ref.type && game.ref.id);
});

test('awards to the whole table and a new arc: every seated character gets the grant; arc clears saved IP only; both GM-only and between sessions', async () => {
  const c2 = (await p2.post('/api/characters', { name: 'Second Seat' })).body.character;
  await p2.put(`/api/games/${G}/me/character`, { characterId: c2.id, saveMode: 'new' });
  const before = (await p1.get(`/api/games/${G}/awards`)).body.awards.length;
  assert.equal((await p1.post(`/api/games/${G}/awards`, { exp: 10 })).status, 403);
  assert.equal((await gm.post(`/api/games/${G}/awards`, { exp: 0, ip: 0, note: '' })).status, 400);
  const all = await gm.post(`/api/games/${G}/awards`, { exp: 100, ip: 2, note: '' });
  assert.equal(all.status, 200); assert.equal(all.body.awarded >= 2, true);
  assert.equal((await p1.get(`/api/games/${G}/awards`)).body.awards.length, before + 1);
  assert.deepEqual((await p2.get(`/api/games/${G}/awards`)).body.awards.map((a) => [a.exp, a.ip]), [[100, 2]]);
  const sheet = async (p, c) => (await p.get(`/api/characters/${c}`)).body.character;
  const mine = (await p1.get('/api/characters')).body.characters.find((c) => c.name === 'Awardee');
  const g0 = await sheet(p1, mine.id); assert.ok(g0.ip >= 3 && g0.ipG >= 3 && g0.exp >= 300);
  assert.equal((await p1.post(`/api/games/${G}/arc`, {})).status, 403);
  const arc = await gm.post(`/api/games/${G}/arc`, {}); assert.equal(arc.status, 200); assert.ok(arc.body.cleared >= 2);
  const g1 = await sheet(p1, mine.id); assert.equal(g1.ip, 0, 'saved IP cleared'); assert.equal(g1.ipG, g0.ipG, 'granted totals kept'); assert.equal(g1.exp, g0.exp, 'saved EXP kept');
  assert.ok((await p2.get('/api/notifications')).body.notifications.some((n) => /new arc/.test(n.text)));
  assert.equal((await gm.post(`/api/games/${G}/arc`, { extra: 1 })).status, 400);
});
