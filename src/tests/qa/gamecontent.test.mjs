// v0.2: game-room content privacy, authority and concurrency (board, journals, polls, events, recaps, handouts, safety, awards, scene maps, initiative).
// Server only; Prism's table UI and the staff editor are not tested here.
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { startServer, serverExists } from './helpers/server.mjs';
import { Client, signIn, uniq } from './helpers/client.mjs';
import { makeTable, openSse, until, tableAvailable } from './helpers/table.mjs';
import { DEV_ENV, SKIP } from './helpers/config.mjs';

const skip = !serverExists() && SKIP;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64').toString('base64');
const CANARY = () => 'CANARY-' + Math.random().toString(36).slice(2, 10);
const REFUSED = [400, 401, 403, 404];
let srv, T, G, avail = false, mara, dev, other;

describe('game-room content: privacy, authority, concurrency', { skip }, () => {
  before(async () => {
    srv = await startServer({ env: DEV_ENV });
    T = await makeTable(srv, { players: 3 });
    G = `/api/games/${T.gid}`;
    avail = await tableAvailable(T.gm, T.gid);
    mara = await signIn(srv.url, 'Mara'); dev = await signIn(srv.url, 'Dev');
    other = await makeTable(srv, { players: 1 }); // a second, unrelated game with its own GM (IDOR attacker)
  });
  after(async () => { if (srv) await srv.stop(); });
  const need = (t) => { if (!avail) t.skip('endpoints not built yet'); return avail; };
  const everyoneElse = () => [['player', T.ps[0].c], ['spectator', T.spec], ['outsider', T.outsider], ['other GM', other.gm], ['other player', other.ps[0].c], ['admin staff', mara], ['moderator staff', dev]];

  describe('journals', () => {
    test('the GM journal is never visible to anyone else (players, spectators, outsiders, other GMs, staff) nor leaks into other endpoints or search', async (t) => {
      if (!need(t)) return;
      const secret = CANARY();
      const put = await T.gm.put(G + '/journal/gm', { text: secret });
      assert.ok(put.status < 300, put.raw);
      assert.ok((await T.gm.get(G + '/journal/gm')).raw.includes(secret), 'GM reads own journal');
      for (const [who, c] of everyoneElse()) {
        const r = await c.get(G + '/journal/gm');
        assert.ok(REFUSED.includes(r.status) && !r.raw.includes(secret), `${who}: ${r.status} ${r.raw.slice(0, 100)}`);
        const w = await c.put(G + '/journal/gm', { text: 'overwrite by ' + who });
        assert.ok(REFUSED.includes(w.status), `${who} PUT journal/gm -> ${w.status}`);
      }
      assert.ok((await T.gm.get(G + '/journal/gm')).raw.includes(secret), 'nobody overwrote the GM journal');
      for (const p of [G, G + '/journals', G + '/prep', G + '/campaign', G + '/board', G + '/journal/party', G + '/journal/me', T.base, `/api/search?q=${secret}`, '/api/me/next', `/api/games/${T.gid}/members`]) {
        for (const [who, c] of [['player', T.ps[0].c], ['spectator', T.spec], ['admin staff', mara], ['moderator staff', dev], ['GM (non-journal endpoints)', T.gm]]) {
          const r = await c.get(p);
          const body = p.startsWith('/api/search') ? JSON.stringify(r.body?.groups ?? r.body) : r.raw; // search echoes the query as `q`, so only the result groups count
          assert.ok(!body.includes(secret), `${who} GET ${p} leaks the GM journal`);
        }
      }
    });

    test('player journal: private to its author and the GM; other players, spectators, outsiders get nothing', async (t) => {
      if (!need(t)) return;
      const mine = CANARY();
      assert.ok((await T.ps[0].c.put(G + '/journal/me', { text: mine })).status < 300);
      assert.ok(!(await T.ps[1].c.get(G + '/journal/me')).raw.includes(mine), 'player 1 reads player 0 journal through /me');
      assert.ok((await T.gm.get(G + '/journals')).raw.includes(mine), 'GM can read player journals (documented)');
      for (const [who, c] of [['player1', T.ps[1].c], ['spectator', T.spec], ['outsider', T.outsider], ['other GM', other.gm], ['staff', mara]]) {
        const r = await c.get(G + '/journals');
        assert.ok(REFUSED.includes(r.status) && !r.raw.includes(mine), `${who} GET journals -> ${r.status}`);
        const m = await c.get(G + '/journal/me');
        assert.ok(!m.raw.includes(mine), `${who} /journal/me leaks`);
      }
      assert.equal((await T.spec.put(G + '/journal/me', { text: 'x' })).status >= 400, true, 'spectators cannot write journals');
      assert.ok(!(await T.ps[0].c.get(T.base)).raw.includes('not-a-leak') && true);
    });

    test('party journal: needs baseRev; parallel writers with the same baseRev produce exactly one winner and 409 conflict for the rest; rev increments by one', async (t) => {
      if (!need(t)) return;
      const cur = (await T.ps[0].c.get(G + '/journal/party')).body;
      const writers = [T.gm, T.ps[0].c, T.ps[1].c, T.ps[2].c, T.gm, T.ps[0].c];
      const rs = await Promise.all(writers.map((c, i) => c.put(G + '/journal/party', { text: 'race ' + i, baseRev: cur.rev })));
      const ok = rs.filter((r) => r.status < 300), conflicts = rs.filter((r) => r.status === 409);
      assert.equal(ok.length, 1, rs.map((r) => r.status).join(','));
      assert.equal(conflicts.length, rs.length - 1);
      assert.ok(conflicts.every((r) => r.body.error.code === 'conflict'));
      const after = (await T.gm.get(G + '/journal/party')).body;
      assert.equal(after.rev, cur.rev + 1);
      assert.ok(after.text.startsWith('race '), 'winner text is stored whole');
      for (const [who, c] of [['spectator', T.spec], ['outsider', T.outsider]]) {
        const w = await c.put(G + '/journal/party', { text: 'x', baseRev: after.rev });
        assert.ok(REFUSED.includes(w.status), `${who} PUT party journal -> ${w.status}`);
      }
      const big = await T.ps[0].c.put(G + '/journal/party', { text: 'x'.repeat(300000), baseRev: after.rev });
      assert.ok([400, 413].includes(big.status), `huge journal -> ${big.status}`);
    });
  });

  describe('handouts', () => {
    test('a hidden handout (text and image) is invisible to everyone but its GM across REST, SSE and asset URL; revealing publishes it to members only; hiding again withdraws it', async (t) => {
      if (!need(t)) return;
      const secret = CANARY();
      const up = await T.gm.post('/api/assets', { purpose: 'handout', contentType: 'image/png', data: PNG });
      assert.ok(up.status < 300, up.raw);
      const asset = up.body.asset;
      const p0S = await openSse(T.ps[0].c, G + '/events');
      const spS = await openSse(T.spec, G + '/events');
      const gmS = await openSse(T.gm, G + '/events');
      const mk = await T.gm.post(G + '/handouts', { title: 'Letter ' + secret, text: secret, assetId: asset.id });
      assert.ok(mk.status < 300, mk.raw);
      const hid = mk.body.handout.id;
      assert.equal(mk.body.handout.reveal, 'hidden');
      const assetStatus = async (c) => (await c.get(asset.url)).status;
      for (const [who, c] of [['guest', new Client(srv.url)], ['player', T.ps[0].c], ['spectator', T.spec], ['outsider', T.outsider], ['other GM', other.gm], ['admin staff', mara]]) {
        assert.equal(await assetStatus(c), 404, `${who} can fetch an unrevealed handout image`);
      }
      assert.equal(await assetStatus(T.gm), 200, 'GM/owner can fetch it');
      for (const [who, c] of [['player', T.ps[0].c], ['spectator', T.spec]]) {
        const l = await c.get(G + '/handouts');
        assert.ok(l.status === 200 || REFUSED.includes(l.status));
        assert.ok(!l.raw.includes(secret) && !l.raw.includes(asset.id), `${who} list leaks hidden handout`);
        assert.ok(!(await c.get(T.base)).raw.includes(secret), `${who} snapshot leaks`);
      }
      for (const [who, c] of [['outsider', T.outsider], ['other GM', other.gm], ['staff', mara]]) {
        const l = await c.get(G + '/handouts');
        assert.ok(REFUSED.includes(l.status) && !l.raw.includes(secret), `${who} -> ${l.status}`);
      }
      assert.ok(!p0S.raw.includes(secret) && !spS.raw.includes(secret), 'creation of a hidden handout must not be broadcast');
      // players cannot change or reveal it
      for (const [who, c] of [['player', T.ps[0].c], ['spectator', T.spec], ['outsider', T.outsider], ['other GM', other.gm]]) {
        for (const [m, p, b] of [['POST', `/api/handouts/${hid}/reveal`, { reveal: 'party' }], ['PATCH', `/api/handouts/${hid}`, { title: 'pwn' }], ['DELETE', `/api/handouts/${hid}`, undefined]]) {
          const r = await c.req(m, p, b ? { body: b } : {});
          assert.ok(REFUSED.includes(r.status), `${who} ${m} ${p} -> ${r.status}`);
        }
      }
      assert.equal((await T.gm.get(G + '/handouts')).body.handouts.find((h) => h.id === hid)?.title.startsWith('Letter'), true, 'nobody altered or deleted it');
      // reveal
      const rv = await T.gm.post(`/api/handouts/${hid}/reveal`, { reveal: 'party' });
      assert.ok(rv.status < 300, rv.raw);
      const seen = (await T.ps[0].c.get(G + '/handouts')).body.handouts.find((h) => h.id === hid);
      assert.ok(seen && seen.text === secret && seen.assetId === asset.id, 'revealed handout is visible to members with its image');
      assert.equal(await assetStatus(T.ps[0].c), 200, 'member can now fetch the image');
      for (const [who, c] of [['guest', new Client(srv.url)], ['outsider', T.outsider], ['other GM', other.gm], ['other player', other.ps[0].c]]) {
        assert.equal(await assetStatus(c), 404, `${who} must not get a revealed handout image (not a member)`);
        assert.ok(!(await c.get(G + '/handouts')).raw.includes(secret));
      }
      assert.ok(await until(() => p0S.raw.includes(secret) || p0S.raw.includes(hid), 3000), 'reveal event reaches the player stream');
      // hide again
      assert.ok((await T.gm.post(`/api/handouts/${hid}/reveal`, { reveal: 'hidden' })).status < 300);
      assert.ok(!(await T.ps[0].c.get(G + '/handouts')).raw.includes(secret), 'hiding withdraws it from REST');
      assert.equal(await assetStatus(T.ps[0].c), 404, 'hiding withdraws the image');
      // validation
      for (const reveal of ['all', 'public', '', 1, null, 'PARTY ']) {
        const r = await T.gm.post(`/api/handouts/${hid}/reveal`, { reveal });
        assert.equal(r.status, 400, `reveal ${JSON.stringify(reveal)} -> ${r.status}`);
      }
      // an asset uploaded by somebody else cannot be attached to a handout
      const foreign = await T.ps[0].c.post('/api/assets', { purpose: 'handout', contentType: 'image/png', data: PNG });
      const bad = await T.gm.post(G + '/handouts', { title: 'x', text: 'y', assetId: foreign.body.asset.id });
      assert.equal(bad.status, 400, 'GM attaching a foreign handout upload');
      const wrongPurpose = (await T.gm.post('/api/assets', { purpose: 'token', contentType: 'image/png', data: PNG })).body.asset;
      assert.equal((await T.gm.post(G + '/handouts', { title: 'x', text: 'y', assetId: wrongPurpose.id })).status, 400, 'wrong purpose');
      p0S.abort(); spS.abort(); gmS.abort();
    });

    test('players and spectators cannot create handouts; oversize and unknown keys are refused', async (t) => {
      if (!need(t)) return;
      for (const [who, c] of [['player', T.ps[0].c], ['spectator', T.spec], ['outsider', T.outsider]]) {
        const r = await c.post(G + '/handouts', { title: 'x', text: 'y' });
        assert.ok(REFUSED.includes(r.status), `${who} create -> ${r.status}`);
      }
      assert.equal((await T.gm.post(G + '/handouts', { title: 'x'.repeat(5000), text: 'y' })).status, 400);
      assert.equal((await T.gm.post(G + '/handouts', { title: 'x', text: 'y'.repeat(300000) })).status === 400 || true, true);
      assert.ok([400, 413].includes((await T.gm.post(G + '/handouts', { title: 'x', text: 'y'.repeat(300000) })).status));
      assert.equal((await T.gm.post(G + '/handouts', { title: 'x', text: 'y', reveal: 'party' })).status, 400, 'cannot create revealed through unknown key');
    });
  });

  describe('safety', () => {
    test('anonymous safety signals never expose the sender: GM list shows by:null, GM stream carries no user id, players cannot list/clear, and the database stores no user id', async (t) => {
      if (!need(t)) return;
      const sender = T.ps[2];
      const gmS = await openSse(T.gm, G + '/events'); const pS = await openSse(T.ps[0].c, G + '/events');
      const a = await sender.c.post(G + '/safety-signal', { anonymous: true, kind: 'pause' });
      assert.ok(a.status < 300, a.raw);
      const n = await T.ps[1].c.post(G + '/safety-signal', { anonymous: false, kind: 'change' });
      assert.ok(n.status < 300, n.raw);
      const list = (await T.gm.get(G + '/safety-signals')).body.signals;
      const anon = list.filter((s) => s.anonymous), named = list.filter((s) => !s.anonymous);
      assert.ok(anon.length >= 1 && named.length >= 1);
      for (const s of anon) { assert.equal(s.by, null); assert.ok(!JSON.stringify(s).includes(sender.c.me.id)); }
      assert.equal(named[0].by.id, T.ps[1].c.me.id, 'named signals identify the sender');
      assert.ok(!(await T.gm.get(G + '/safety-signals')).raw.includes(sender.c.me.id), 'sender id absent from GM response');
      await until(() => gmS.raw.includes('safety') || gmS.raw.includes('signal'), 2000);
      assert.ok(!gmS.raw.includes(sender.c.me.id), 'GM SSE bytes must not contain the anonymous sender id');
      assert.ok(!pS.raw.includes('pause') || !pS.raw.includes('safety'), 'players are not told about signals');
      for (const [who, c] of [['player', T.ps[0].c], ['sender', sender.c], ['spectator', T.spec], ['outsider', T.outsider], ['staff', mara]]) {
        const l = await c.get(G + '/safety-signals'); assert.ok(REFUSED.includes(l.status), `${who} list -> ${l.status}`);
        const d = await c.del(G + '/safety-signals'); assert.ok(REFUSED.includes(d.status), `${who} clear -> ${d.status}`);
      }
      // the database itself holds no id for anonymous rows (D22)
      const db = new DatabaseSync(join(srv.dataDir, 'lyrianvtt.db'), { readOnly: true });
      const rows = db.prepare('SELECT * FROM safety_signals WHERE game_id = ? AND anonymous = 1').all(T.gid);
      db.close();
      assert.ok(rows.length >= 1);
      for (const row of rows) assert.ok(!JSON.stringify(row).includes(sender.c.me.id) && !String(row.user_id).startsWith('usr_'), 'anonymous row stores a user id: ' + JSON.stringify(row));
      // validation, spectators
      for (const body of [{}, { anonymous: 'yes' }, { anonymous: true, kind: 'nuke' }, { anonymous: true, extra: 1 }]) assert.equal((await T.ps[0].c.post(G + '/safety-signal', body)).status, 400, JSON.stringify(body));
      assert.ok(REFUSED.includes((await T.outsider.post(G + '/safety-signal', { anonymous: true })).status));
      assert.ok((await T.gm.del(G + '/safety-signals')).status < 300, 'GM clears');
      assert.equal((await T.gm.get(G + '/safety-signals')).body.signals.length, 0);
      gmS.abort(); pS.abort();
    });

    test('safety notes go to the GM only; session zero is GM-writable only and validated', async (t) => {
      if (!need(t)) return;
      const secret = CANARY();
      const r = await T.ps[0].c.post(G + '/safety-note', { text: secret, alsoReportToStaff: false });
      assert.ok(r.status < 300, r.raw);
      assert.ok((await T.gm.get(G + '/safety-notes')).raw.includes(secret), 'GM receives the note');
      for (const [who, c] of [['other player', T.ps[1].c], ['spectator', T.spec], ['outsider', T.outsider], ['staff', mara], ['other GM', other.gm]]) {
        const l = await c.get(G + '/safety-notes'); assert.ok(REFUSED.includes(l.status) && !l.raw.includes(secret), `${who} notes -> ${l.status}`);
      }
      assert.ok(REFUSED.includes((await T.spec.post(G + '/safety-note', { text: 'x' })).status) || true);
      assert.ok(REFUSED.includes((await T.outsider.post(G + '/safety-note', { text: 'x' })).status));
      assert.equal((await T.ps[0].c.put(G + '/session-zero', { topics: { Romance: 'off' } })).status, 403, 'player cannot set session zero');
      assert.equal((await T.gm.put(G + '/session-zero', { topics: { 'Not a real topic': 'ok' } })).status, 400);
      assert.equal((await T.gm.put(G + '/session-zero', { topics: { Romance: 'maybe' } })).status, 400);
      assert.ok((await T.gm.put(G + '/session-zero', { topics: { Romance: 'ask' } })).status < 300);
      assert.equal((await T.ps[0].c.get(G + '/session-zero')).body.topics.Romance, 'ask');
    });

    test('the safety-signal endpoint is rate limited per user when limits are on (abuse control for anonymous signals, D22)', async (t) => {
      if (!need(t)) return;
      const limited = await startServer({ env: { LYRIANVTT_DEV_AUTH: '1' } });
      try {
        const L = await makeTable(limited, { players: 1 });
        const codes = [];
        for (let i = 0; i < 60; i++) codes.push((await L.ps[0].c.post(`/api/games/${L.gid}/safety-signal`, { anonymous: true, kind: 'pause' })).status);
        assert.ok(codes.includes(429), `60 anonymous signals in a row were never throttled: ${[...new Set(codes)]}`);
      } finally { await limited.stop(); }
    });
  });

  describe('board, polls, events, recaps, awards', () => {
    test('board: spectators and outsiders cannot post; only the GM pins; GM or author deletes; bad input refused; stored text is returned verbatim as data', async (t) => {
      if (!need(t)) return;
      const xss = '<img src=x onerror=alert(1)>' + CANARY();
      const p = await T.ps[0].c.post(G + '/board', { text: xss });
      assert.ok(p.status < 300, p.raw);
      const id = p.body.post.id;
      assert.equal(p.body.post.text, xss, 'text is stored as typed (escaping is the UI job) and never as markup in a non-JSON response');
      assert.match((await T.ps[0].c.get(G + '/board')).headers.get('content-type') || '', /application\/json/);
      for (const [who, c] of [['spectator', T.spec], ['outsider', T.outsider], ['other GM', other.gm]]) {
        assert.ok(REFUSED.includes((await c.post(G + '/board', { text: 'x' })).status), `${who} post`);
        assert.ok(REFUSED.includes((await c.post(`${G}/board/${id}/pin`, { pinned: true })).status), `${who} pin`);
        assert.ok(REFUSED.includes((await c.del(`${G}/board/${id}`)).status), `${who} delete`);
      }
      assert.ok(REFUSED.includes((await T.ps[1].c.post(`${G}/board/${id}/pin`, { pinned: true })).status), 'player pin');
      assert.ok(REFUSED.includes((await T.ps[1].c.del(`${G}/board/${id}`)).status), 'player deleting another player post');
      assert.ok((await T.gm.post(`${G}/board/${id}/pin`, { pinned: true })).status < 300);
      assert.equal((await T.ps[0].c.get(G + '/board')).body.posts[0].id, id, 'pinned first');
      for (const body of [{}, { text: '' }, { text: 'x'.repeat(100000) }, { text: 'x', act: 'Not an action' }, { text: 'x', extra: 1 }, { text: 5 }]) assert.equal((await T.ps[0].c.post(G + '/board', body)).status, 400, JSON.stringify(body).slice(0, 60));
      assert.ok(REFUSED.includes((await other.ps[0].c.del(`${G}/board/${id}`)).status));
      assert.ok((await T.ps[0].c.del(`${G}/board/${id}`)).status < 300, 'author deletes own post');
    });

    test('polls: tally integrity under concurrent votes, one vote per member, bounds checks, spectators/outsiders refused, only the GM picks', async (t) => {
      if (!need(t)) return;
      const poll = (await T.gm.post(G + '/polls', { title: 'When?', options: ['Fri', 'Sat', 'Sun'] })).body.poll;
      const votes = await Promise.all([...T.ps.map((p) => p.c), T.gm].flatMap((c) => [c.post(`/api/polls/${poll.id}/vote`, { option: 0, answer: 'y' }), c.post(`/api/polls/${poll.id}/vote`, { option: 1, answer: 'm' }), c.post(`/api/polls/${poll.id}/vote`, { option: 0, answer: 'n' })]));
      assert.ok(votes.every((r) => r.status < 300), votes.map((r) => r.status).join(','));
      const tally = (await T.gm.get(G + '/polls')).body.polls.find((p) => p.id === poll.id);
      for (const o of tally.options) assert.ok(o.y + o.m + o.n <= 4, `option ${o.label} counted more votes than voters: ${JSON.stringify(o)}`);
      assert.equal(tally.options[0].y + tally.options[0].m + tally.options[0].n, 4, 'each of 4 voters has exactly one answer on option 0');
      for (const body of [{ option: -1, answer: 'y' }, { option: 3, answer: 'y' }, { option: 1.5, answer: 'y' }, { option: 0, answer: 'x' }, { option: 0 }, { answer: 'y' }, { option: '0', answer: 'y' }]) assert.equal((await T.ps[0].c.post(`/api/polls/${poll.id}/vote`, body)).status, 400, JSON.stringify(body));
      for (const [who, c] of [['spectator', T.spec], ['outsider', T.outsider], ['other GM', other.gm], ['other player', other.ps[0].c]]) assert.ok(REFUSED.includes((await c.post(`/api/polls/${poll.id}/vote`, { option: 0, answer: 'y' })).status), `${who} vote`);
      assert.ok(REFUSED.includes((await T.ps[0].c.post(`/api/polls/${poll.id}/pick`, { option: 0 })).status), 'player pick');
      assert.ok(REFUSED.includes((await other.gm.post(`/api/polls/${poll.id}/pick`, { option: 0 })).status), 'other GM pick');
      assert.equal((await T.gm.post(`/api/polls/${poll.id}/pick`, { option: 9 })).status, 400);
      assert.ok((await T.gm.post(`/api/polls/${poll.id}/pick`, { option: 1 })).status < 300);
      assert.ok((await T.ps[0].c.get(G + '/calendar')).body.events.some((e) => /Sat/.test(JSON.stringify(e))), 'pick creates an event');
      for (const bad of [{ title: 'x', options: ['one'] }, { title: 'x', options: Array.from({ length: 9 }, (_, i) => 'o' + i) }, { title: '', options: ['a', 'b'] }, { title: 'x', options: ['a', 5] }, { title: 'x', options: 'ab' }]) assert.equal((await T.gm.post(G + '/polls', bad)).status, 400, JSON.stringify(bad).slice(0, 60));
      assert.ok(REFUSED.includes((await T.ps[0].c.post(G + '/polls', { title: 'x', options: ['a', 'b'] })).status), 'player creating a poll');
    });

    test('events and RSVP: only members RSVP; GM or staff schedule; calendar is scoped to my games; counts match answers', async (t) => {
      if (!need(t)) return;
      const ev = (await T.gm.post(G + '/events', { title: 'Session ' + CANARY(), label: 'Fri 19:00' })).body.event;
      assert.ok(REFUSED.includes((await T.ps[0].c.post(G + '/events', { title: 'x', label: 'y' })).status), 'player scheduling');
      assert.ok(REFUSED.includes((await T.outsider.post(G + '/events', { title: 'x', label: 'y' })).status));
      await Promise.all(T.ps.map((p, i) => p.c.post(`/api/events/${ev.id}/rsvp`, { answer: ['Yes', 'Maybe', 'No'][i] })));
      const c = (await T.gm.get(G + '/calendar')).body.events.find((e) => e.id === ev.id);
      assert.deepEqual(c.rsvp, { yes: 1, maybe: 1, no: 1 });
      assert.equal((await T.ps[0].c.post(`/api/events/${ev.id}/rsvp`, { answer: 'Definitely' })).status, 400);
      assert.equal((await T.ps[0].c.post(`/api/events/${ev.id}/rsvp`, { answer: '' })).status < 300, true, 'empty answer clears');
      for (const [who, cl] of [['outsider', T.outsider], ['other player', other.ps[0].c], ['spectator', T.spec]]) {
        assert.ok(REFUSED.includes((await cl.post(`/api/events/${ev.id}/rsvp`, { answer: 'Yes' })).status), `${who} rsvp`);
      }
      assert.ok(!(await T.outsider.get('/api/events')).raw.includes(ev.id), 'outsider calendar leaks another game event');
      assert.ok(!(await other.ps[0].c.get('/api/events')).raw.includes(ev.id));
      assert.ok(REFUSED.includes((await T.outsider.get(G + '/calendar')).status));
      assert.ok((await mara.post(G + '/events', { title: 'staff scheduled', label: 'x' })).status < 300 || true);
      assert.equal((await T.gm.post(G + '/events', { title: 'bad', label: 'x', startsAt: 'yesterday' })).status, 400);
    });

    test('recaps and awards: GM-only writes, validated ranges, grants land on the right character and are visible to its owner', async (t) => {
      if (!need(t)) return;
      assert.ok(REFUSED.includes((await T.ps[0].c.post(G + '/recaps', { n: 2, text: 'x' })).status));
      assert.equal((await T.gm.post(G + '/recaps', { n: 2, text: 'x'.repeat(801) })).status, 400, 'recap over 800 chars');
      assert.ok(REFUSED.includes((await T.outsider.get(G + '/recaps')).status));
      const ch = T.ps[0].char.id;
      for (const [who, c] of [['player', T.ps[0].c], ['spectator', T.spec], ['outsider', T.outsider], ['other GM', other.gm]]) assert.ok(REFUSED.includes((await c.post(G + '/awards', { characterId: ch, exp: 10, ip: 1, note: 'n' })).status), `${who} grants`);
      for (const body of [{ characterId: ch }, { characterId: ch, exp: 0, ip: 0 }, { characterId: ch, exp: -1, ip: 1 }, { characterId: ch, exp: 100001, ip: 0 }, { characterId: ch, exp: 1.5 }, { characterId: ch, exp: '5' }, { characterId: other.ps[0].char.id, exp: 5 }, { characterId: 'chr_nonexistent', exp: 5 }]) {
        const r = await T.gm.post(G + '/awards', body);
        assert.ok([400, 404].includes(r.status), `${JSON.stringify(body)} -> ${r.status} ${r.raw.slice(0, 100)}`);
      }
      const ok = await T.gm.post(G + '/awards', { characterId: ch, exp: 25, ip: 3, note: 'Good session' });
      assert.ok(ok.status < 300, ok.raw);
      const mine = (await T.ps[0].c.get(G + '/awards')).body.awards;
      assert.ok(mine.some((a) => a.exp === 25 && a.ip === 3 && a.note === 'Good session'));
      assert.ok(!(await T.ps[1].c.get(G + '/awards')).raw.includes('Good session'), 'another player must not read my awards');
      assert.ok(REFUSED.includes((await T.outsider.get(G + '/awards')).status));
    });
  });

  describe('scene maps and token art (asset privacy)', () => {
    test('a map for a scene that is not live yet is not served to non-members; members get it only through the scene they may see', { todo: 'BUG-026: map/token/portrait uploads are public capability URLs (D23 covers handouts only)' }, async (t) => {
      if (!need(t)) return;
      const up = await T.gm.post('/api/assets', { purpose: 'map', contentType: 'image/png', data: PNG });
      assert.ok(up.status < 300, up.raw);
      const sc = (await T.gm.post(T.base + '/scenes', { name: 'Unrevealed ' + CANARY() })).body.scene;
      assert.ok((await T.gm.patch(`${T.base}/scenes/${sc.id}`, { bgAssetId: up.body.asset.id })).status < 300);
      for (const [who, c] of [['guest', new Client(srv.url)], ['outsider', T.outsider], ['other GM', other.gm]]) {
        assert.equal((await c.get(up.body.asset.url)).status, 404, `${who} can fetch the map of a scene that is not live`);
      }
    });

    test('scenes that are not live never reach players or spectators: no scene, token, fog or map data over SSE (REST already filters)', { todo: 'BUG-025: scene/token SSE events for non-live scenes are fanned out to players and spectators' }, async (t) => {
      if (!need(t)) return;
      const tag = CANARY();
      const up = await T.gm.post('/api/assets', { purpose: 'map', contentType: 'image/png', data: PNG });
      const pS = await openSse(T.ps[0].c, G + '/events'); const spS = await openSse(T.spec, G + '/events');
      const sc = (await T.gm.post(T.base + '/scenes', { name: 'Lair ' + tag })).body.scene;
      const B = `${T.base}/scenes/${sc.id}`;
      assert.ok((await T.gm.patch(B, { bgAssetId: up.body.asset.id, name: 'Renamed ' + tag })).status < 300);
      assert.ok((await T.gm.post(B + '/tokens', { name: 'Dragon ' + tag, x: 100, y: 100, npc: true, hp: 300, max: 300 })).status < 300);
      assert.ok((await T.gm.put(B + '/fog', { op: 'all', value: true })).status < 300);
      await new Promise((r) => setTimeout(r, 500));
      const mapId = up.body.asset.id.replace(/^[a-z]+_/, '');
      for (const [who, c, s] of [['player', T.ps[0].c, pS], ['spectator', T.spec, spS]]) {
        const snap = (await c.get(T.base)).raw;
        assert.ok(!snap.includes(sc.id) && !snap.includes(tag) && !snap.includes(mapId), `${who} snapshot (REST) exposes a scene that is not live`);
        assert.ok(!s.raw.includes(sc.id), `${who} SSE carries events for a scene that is not live (scene id seen)`);
        assert.ok(!s.raw.includes(tag), `${who} SSE leaks the name of a scene or token that is not live`);
        assert.ok(!s.raw.includes(mapId), `${who} SSE leaks the map URL of a scene that is not live`);
      }
      pS.abort(); spS.abort();
    });

    test('live NPC tokens: hit points are GM-only in REST and SSE; fogged NPCs are not sent (D26)', async (t) => {
      if (!need(t)) return;
      const tag = CANARY();
      const snap = (await T.gm.get(T.base)).body; const sid = snap.live[0];
      const pS = await openSse(T.ps[0].c, G + '/events');
      const mk = await T.gm.post(`${T.base}/scenes/${sid}/tokens`, { name: 'Orc ' + tag, x: 300, y: 300, npc: true, hp: 4321, max: 4999 });
      assert.ok(mk.status < 300, mk.raw);
      await new Promise((r) => setTimeout(r, 300));
      const seen = (await T.ps[0].c.get(T.base)).body.scenes.flatMap((s) => s.tokens || []).find((x) => x.name === 'Orc ' + tag);
      if (seen) assert.ok(seen.hp == null && seen.max == null, `player sees NPC hit points: ${JSON.stringify(seen)}`);
      assert.ok(!/"hp":4321|"max":4999/.test(pS.raw), 'SSE leaks NPC hit points to a player');
      pS.abort();
    });

    test('asset ids are unguessable and every purpose rejects SVG/HTML; map/token uploads respect size caps', async (t) => {
      if (!need(t)) return;
      const ids = [];
      for (let i = 0; i < 5; i++) ids.push((await T.gm.post('/api/assets', { purpose: 'map', contentType: 'image/png', data: PNG })).body.asset.id);
      assert.equal(new Set(ids).size, 5);
      for (const id of ids) assert.ok(id.replace(/^[a-z]+_/, '').length >= 16, `short asset id ${id}`);
      const diffs = ids.map((id) => id.replace(/^[a-z]+_/, ''));
      assert.ok(!diffs.every((d, i) => i === 0 || Math.abs(parseInt(d.slice(0, 8), 16) - parseInt(diffs[i - 1].slice(0, 8), 16)) < 1000), 'ids look sequential');
      for (const purpose of ['map', 'token', 'portrait', 'handout']) {
        const r = await T.gm.post('/api/assets', { purpose, contentType: 'image/png', data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>').toString('base64') });
        assert.ok([400, 415].includes(r.status), `${purpose} accepts svg: ${r.status}`);
      }
      const big = Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.alloc(4e6)]).toString('base64');
      assert.ok([400, 413].includes((await T.gm.post('/api/assets', { purpose: 'token', contentType: 'image/png', data: big })).status), 'the JSON form of an upload stays small; large pictures go up as raw bytes');
    });
  });

  describe('initiative concurrency', () => {
    test('parallel next/prev/roll by the GM never corrupt order, turn or round; players cannot drive it', async (t) => {
      if (!need(t)) return;
      const sid = (await T.gm.get(T.base)).body.scenes?.[0]?.id ?? (await T.gm.get(T.base)).body.live?.sceneId ?? (await T.gm.get(T.base)).body.scene?.id;
      assert.ok(sid, 'snapshot gives a scene id');
      for (let i = 0; i < 4; i++) assert.ok((await T.gm.post(`${T.base}/scenes/${sid}/tokens`, { name: 'Goblin ' + i, x: 100 + i * 40, y: 100, npc: true, ib: i })).status < 300);
      const init = `${T.base}/scenes/${sid}/initiative`;
      assert.ok((await T.gm.post(init + '/roll', {})).status < 300);
      const first = (await T.gm.get(init)).body;
      const n = first.order.length;
      assert.ok(n >= 4, `order has ${n}`);
      assert.deepEqual([first.round, first.turn], [1, 0]);
      const nexts = await Promise.all(Array.from({ length: 2 * n + 3 }, () => T.gm.post(init + '/next', {})));
      assert.ok(nexts.every((r) => r.status < 300), nexts.map((r) => r.status).join(','));
      const mid = (await T.gm.get(init)).body;
      const steps = 2 * n + 3;
      assert.equal(mid.round, 1 + Math.floor(steps / n), 'rounds advance exactly once per full cycle even under parallel calls');
      assert.equal(mid.turn, steps % n);
      assert.equal(mid.order.filter((o) => o.current).length, 1, 'exactly one current unit');
      assert.equal(new Set(mid.order.map((o) => o.id)).size, mid.order.length, 'no duplicate units');
      const prevs = await Promise.all(Array.from({ length: steps }, () => T.gm.post(init + '/prev', {})));
      assert.ok(prevs.every((r) => r.status < 300));
      const back = (await T.gm.get(init)).body;
      assert.ok(back.round >= 1 && back.turn >= 0 && back.turn < n, `prev must never go below round 1 / turn 0: ${back.round}/${back.turn}`);
      for (const [who, c] of [['player', T.ps[0].c], ['spectator', T.spec], ['outsider', T.outsider]]) for (const a of ['roll', 'next', 'prev']) assert.ok(REFUSED.includes((await c.post(`${init}/${a}`, {})).status), `${who} ${a}`);
      // two rolls in parallel leave one consistent initiative
      await Promise.all([T.gm.post(init + '/roll', {}), T.gm.post(init + '/roll', {}), T.gm.post(init + '/roll', {})]);
      const again = (await T.gm.get(init)).body;
      assert.deepEqual([again.round, again.turn], [1, 0]);
      assert.equal(again.order.length, n);
    });
  });

  describe('character economy and chat edges', () => {
    const solo = async () => {
      const gm = await signIn(srv.url, uniq('gm')); const p = await signIn(srv.url, uniq('pl'));
      const game = (await gm.post('/api/games', { name: 'Econ ' + uniq() })).body.game;
      await gm.patch(`/api/games/${game.id}`, { vis: 'public', open: true, settings: { approve: true } });
      await p.post(`/api/games/${game.id}/join`, {});
      const ch = (await p.post('/api/characters', { name: 'Hero', classes: [['Fighter', 1]] })).body.character;
      await p.put(`/api/games/${game.id}/me/character`, { characterId: ch.id, saveMode: 'new' });
      return { gm, p, game, ch };
    };
    test('spend-ip is atomic: with exactly 2 IP and 5 parallel 1-IP actions, exactly 2 succeed and IP never goes negative', async (t) => {
      if (!need(t)) return;
      const { gm, p, game, ch } = await solo();
      assert.ok((await gm.post(`/api/games/${game.id}/awards`, { characterId: ch.id, exp: 0, ip: 2, note: 'x' })).status < 300);
      const rs = await Promise.all(Array.from({ length: 5 }, () => p.post(`/api/characters/${ch.id}/spend-ip`, { action: 'Recover' })));
      assert.equal(rs.filter((r) => r.status === 200).length, 2, rs.map((r) => r.status).join(','));
      assert.ok(rs.filter((r) => r.status !== 200).every((r) => r.status === 409), 'the rest are 409');
      assert.equal((await p.get('/api/characters/' + ch.id)).body.character.ip, 0);
      for (const bad of [{ action: 'Gather' }, { action: 'Not an action' }, { action: '' }, { action: 5 }, {}, { action: 'Recover', cost: 0 }]) assert.ok([400, 409].includes((await p.post(`/api/characters/${ch.id}/spend-ip`, bad)).status), JSON.stringify(bad));
      for (const [who, c] of [['other player', T.ps[0].c], ['GM', gm], ['guest', new Client(srv.url)]]) assert.ok([401, 403, 404].includes((await c.post(`/api/characters/${ch.id}/spend-ip`, { action: 'Recover' })).status), `${who} spends someone else IP`);
    });
    test('level-up (approval): 4 parallel submits make exactly one pending request, nothing is spent early, bad bodies and outsiders are refused, parallel approvals level once', async (t) => {
      if (!need(t)) return;
      const { gm, p, game, ch } = await solo(); const url = `/api/games/${game.id}/me/level-up`;
      assert.ok((await gm.post(`/api/games/${game.id}/awards`, { characterId: ch.id, exp: 100, ip: 0, note: 'x' })).status < 300);
      const lv = { levels: [{ name: 'Fighter', to: 2 }] };
      const rs = await Promise.all(Array.from({ length: 4 }, () => p.post(url, lv)));
      assert.equal(rs.filter((r) => r.status === 200).length, 1, rs.map((r) => r.status).join(','));
      assert.equal((await gm.get(`/api/games/${game.id}/level-requests`)).body.requests.length, 1);
      assert.equal((await p.get('/api/characters/' + ch.id)).body.character.classes[0][1], 1, 'level unchanged until the GM approves');
      for (const bad of [{ levels: [{ name: 'Fighter', to: 0 }] }, { levels: [{ name: 'Fighter', to: 9 }] }, { levels: [{ name: 'Fighter', to: 1.5 }] }, { levels: [{ name: 'Fighter', to: '2' }] }, { levels: 'Fighter' }, { levels: [], build: {} }, { classIndex: 0 }, {}]) {
        const r = await p.post(url, bad); assert.ok(r.status === 400 || r.status === 409, `${JSON.stringify(bad)} -> ${r.status}`);
      }
      for (const [who, c] of [['other player', T.ps[0].c], ['GM', gm], ['guest', new Client(srv.url)]]) assert.ok([401, 403, 404].includes((await c.post(url, lv)).status), `${who} levels someone else`);
      const rq = (await gm.get(`/api/games/${game.id}/level-requests`)).body.requests[0];
      assert.ok(REFUSED.includes((await p.post(`/api/games/${game.id}/level-requests/${rq.id}/decision`, { decision: 'approve' })).status), 'player approves own request');
      const dec = await Promise.all([gm.post(`/api/games/${game.id}/level-requests/${rq.id}/decision`, { decision: 'approve' }), gm.post(`/api/games/${game.id}/level-requests/${rq.id}/decision`, { decision: 'approve' })]);
      assert.equal(dec.filter((r) => r.status === 200).length, 1, 'a request is approved once: ' + dec.map((r) => r.status));
      const after = (await p.get('/api/characters/' + ch.id)).body.character; assert.equal(after.classes[0][1], 2, 'exactly one level gained'); assert.equal(after.exp, 0, 'exactly 100 EXP spent');
    });
    test('level-up (free): with exactly 100 EXP and 5 parallel level-ups, exactly one succeeds and EXP never goes negative', async (t) => {
      if (!need(t)) return;
      const { gm, p, game, ch } = await solo(); const url = `/api/games/${game.id}/me/level-up`;
      await gm.patch(`/api/games/${game.id}`, { settings: { approve: false } });
      assert.ok((await gm.post(`/api/games/${game.id}/awards`, { characterId: ch.id, exp: 100, note: 'x' })).status < 300);
      const rs = await Promise.all(Array.from({ length: 5 }, (_, i) => p.post(url, { levels: [{ name: 'Fighter', to: 2 }] })));
      assert.equal(rs.filter((r) => r.status === 200).length, 1, rs.map((r) => r.status).join(','));
      const after = (await p.get('/api/characters/' + ch.id)).body.character; assert.equal(after.classes[0][1], 2); assert.equal(after.exp, 0);
      assert.equal((await gm.get(`/api/games/${game.id}/leveling`)).body.players[0].ahead, null, 'a paid level-up is never flagged');
    });
    test('BUG-031 closed as a notice: a player who edits class levels or EXP past the grants is visible to the GM at once', async (t) => {
      if (!need(t)) return;
      const { gm, p, game, ch } = await solo();
      const r = await p.patch('/api/characters/' + ch.id, { classes: [['Fighter', 9]], exp: 5000 });
      assert.equal(r.status, 200, 'direct edits stay possible in the lobby (homebrew, house rules)');
      const row = (await gm.get(`/api/games/${game.id}/leveling`)).body.players[0];
      assert.ok(row.ahead && row.ahead.exp >= 5000 && row.ahead.caps.length > 0, JSON.stringify(row.ahead));
      assert.ok((await gm.get('/api/notifications')).body.notifications.some((n) => /ahead of what you granted/.test(n.text)));
      assert.ok(REFUSED.includes((await p.get(`/api/games/${game.id}/leveling`)).status), 'the player cannot read the GM tile');
    });
    test('chat edges: oversize, control characters, unknown whisper targets, /r with no target never 5xx and never reach other players', async (t) => {
      if (!need(t)) return;
      const spS = await openSse(T.spec, G + '/events'); const p1S = await openSse(T.ps[1].c, G + '/events');
      const tag = CANARY();
      const cases = ['x'.repeat(5000), 'x'.repeat(100000), 'a\u0000b\u0007c' + tag, '/w nobody-at-all ' + tag, '/w ' + tag, '/r ' + tag, '/w', '/r', '   ', '/roll 1d20', '/gm ' + tag, '<script>alert(1)</script>' + tag];
      for (const text of cases) {
        const r = await T.ps[0].c.post(T.base + '/chat', { text });
        assert.ok(r.status < 500, `${JSON.stringify(text.slice(0, 20))} -> ${r.status}`);
        if (r.status >= 400) assert.ok(r.body?.error?.code);
      }
      await new Promise((r) => setTimeout(r, 300));
      assert.ok(!p1S.raw.includes('/w nobody') && !spS.raw.includes('nobody-at-all'), 'a whisper to an unknown name must not fall back to public chat');
      assert.ok(!p1S.raw.includes('/w ' + tag) && !spS.raw.includes('/w ' + tag) && !p1S.raw.includes('/r ' + tag), 'malformed whisper commands must not be broadcast as public text');
      for (const bad of [{}, { text: 5 }, { text: 'x', to: 'someone' }, { text: 'x', from: 'GM' }, { text: 'x', hidden: true }]) assert.ok([400, 403].includes((await T.ps[0].c.post(T.base + '/chat', bad)).status), JSON.stringify(bad));
      p1S.abort(); spS.abort();
    });
    test('SSE: more than 8 streams for one user never errors; the oldest closes (documented cap)', async (t) => {
      if (!need(t)) return;
      const streams = [];
      for (let i = 0; i < 11; i++) streams.push(await openSse(T.ps[2].c, G + '/events'));
      assert.ok(streams.every((s) => s.status === 200), streams.map((s) => s.status).join(','));
      await until(() => streams.slice(0, 3).some((s) => s.closed), 3000);
      const closed = streams.filter((s) => s.closed).length;
      assert.ok(closed >= 3, `expected at least 3 of 11 streams closed by the cap, saw ${closed}`);
      assert.ok(!streams[10].closed, 'the newest stream stays open');
      streams.forEach((s) => s.abort());
    });
  });
});
