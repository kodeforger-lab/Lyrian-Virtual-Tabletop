// v0.2: table privacy and authority. Raw SSE bytes and REST bodies are inspected as every other role (BUG-008, BUG-009).
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, serverExists } from './helpers/server.mjs';
import { Client, signIn, uniq } from './helpers/client.mjs';
import { makeTable, openSse, sleep, until, tableAvailable } from './helpers/table.mjs';
import { DEV_ENV, SKIP } from './helpers/config.mjs';

const skip = !serverExists() && SKIP;
let srv, T, avail = false;
const CANARY = () => 'CANARY-' + Math.random().toString(36).slice(2, 10);

describe('table privacy and authority', { skip }, () => {
  before(async () => {
    srv = await startServer({ env: DEV_ENV });
    T = await makeTable(srv, { players: 3 });
    avail = await tableAvailable(T.gm, T.gid);
  });
  after(async () => { if (srv) await srv.stop(); });
  const need = (t) => { if (!avail) t.skip('table endpoints not built yet'); return avail; };

  test('snapshot: players get only their own character; GM gets all; spectators and outsiders per contract', async (t) => {
    if (!need(t)) return;
    const gmSnap = (await T.gm.get(T.base)).body;
    assert.ok(gmSnap.characters.length >= 3, 'GM sees every active character');
    const p0 = (await T.ps[0].c.get(T.base)).body;
    assert.deepEqual(p0.characters.map((c) => c.id), [T.ps[0].char.id], 'player sees only their own sheet');
    assert.equal((await T.outsider.get(T.base)).status, 404, 'non-member outsider');
    assert.equal((await new Client(srv.url).get(T.base)).status, 401);
    const sp = await T.spec.get(T.base);
    assert.equal(sp.status, 200, 'approved spectator can read');
    assert.ok(!sp.body.characters || sp.body.characters.length === 0 || sp.body.characters.every((c) => !c.inv), 'spectator must not get full sheets with inventories');
  });

  test('hidden GM roll: absent from player/spectator SSE bytes, chat history and snapshot until revealed; then delivered', async (t) => {
    if (!need(t)) return;
    const streams = await Promise.all([T.gm, T.ps[0].c, T.ps[1].c, T.spec].map((c) => openSse(c, T.base + '/events')));
    await until(() => streams.every((s) => s.events.some((e) => e.event === 'hello')), 3000);
    const label = CANARY();
    const roll = await T.gm.post(T.base + '/roll', { formula: '1d20+3', label, hidden: true });
    assert.equal(roll.status < 300, true, roll.raw);
    const mid = roll.body.message.id;
    await sleep(500);
    const [gmS, p0S, p1S, spS] = streams;
    assert.ok(gmS.raw.includes(label), 'GM receives their hidden roll');
    for (const [who, s] of [['player0', p0S], ['player1', p1S], ['spectator', spS]]) assert.ok(!s.raw.includes(label), `${who} stream contains the hidden roll label`);
    for (const [who, c] of [['player0', T.ps[0].c], ['spectator', T.spec]]) {
      const hist = await c.get(T.base + '/chat');
      assert.ok(!hist.raw.includes(label), `${who} chat history leaks the hidden roll`);
      assert.ok(!(await c.get(T.base)).raw.includes(label), `${who} snapshot leaks the hidden roll`);
    }
    assert.equal((await T.ps[0].c.post(T.base + `/reveal/${mid}`, {})).status, 403, 'players cannot reveal');
    assert.equal((await T.gm.post(T.base + `/reveal/${mid}`, {})).status < 300, true);
    assert.ok(await until(() => p0S.raw.includes(label) && spS.raw.includes(label), 3000), 'revealed roll reaches players and spectators');
    streams.forEach((s) => s.abort());
  });

  test('whispers reach only the two participants; the GM does not see player-to-player whispers; spectators and outsiders see nothing', async (t) => {
    if (!need(t)) return;
    const [a, b, c] = T.ps;
    const streams = await Promise.all([T.gm, a.c, b.c, c.c, T.spec].map((x) => openSse(x, T.base + '/events')));
    await sleep(300);
    const secret = CANARY();
    const r = await a.c.post(T.base + '/chat', { text: `/w ${b.name} ${secret}` });
    assert.equal(r.status < 300, true, r.raw);
    await sleep(500);
    const [gmS, aS, bS, cS, spS] = streams;
    assert.ok(aS.raw.includes(secret) && bS.raw.includes(secret), 'participants receive it');
    assert.ok(!cS.raw.includes(secret), 'third player must not receive it');
    assert.ok(!spS.raw.includes(secret), 'spectator must not receive it');
    assert.ok(!gmS.raw.includes(secret), 'GM must not receive a whisper between two players (API.md 12.1)');
    for (const [who, cl] of [['gm', T.gm], ['third player', c.c], ['spectator', T.spec]]) assert.ok(!(await cl.get(T.base + '/chat')).raw.includes(secret), `${who} chat history leaks the whisper`);
    streams.forEach((s) => s.abort());
  });

  test('pings reach only GM and target player', async (t) => {
    if (!need(t)) return;
    const streams = await Promise.all([T.ps[0].c, T.ps[1].c, T.spec].map((x) => openSse(x, T.base + '/events')));
    await sleep(300);
    const r = await T.gm.post(T.base + '/ping', { characterId: T.ps[0].char.id, skill: 'Athletics' });
    assert.equal(r.status < 300, true, r.raw);
    await sleep(400);
    const hit = (s) => /ping/.test(s.raw.split('\n').filter((l) => l.startsWith('event:')).join(','));
    assert.ok(hit(streams[0]) && !hit(streams[1]) && !hit(streams[2]), 'ping delivered to target only');
    streams.forEach((s) => s.abort());
  });

  test('hidden tokens are never sent to players or spectators (snapshot, SSE, initiative)', async (t) => {
    if (!need(t)) return;
    const snap = (await T.gm.get(T.base)).body;
    const sid = snap.live[0];
    const name = CANARY();
    const s0 = await openSse(T.ps[0].c, T.base + '/events'); await sleep(200);
    const tk = await T.gm.post(T.base + `/scenes/${sid}/tokens`, { name, x: 100, y: 100, npc: true, hidden: true, init: 5 });
    assert.equal(tk.status < 300, true, tk.raw);
    await sleep(400);
    assert.ok(!s0.raw.includes(name), 'hidden token in player SSE');
    for (const c of [T.ps[0].c, T.spec]) {
      assert.ok(!(await c.get(T.base)).raw.includes(name), 'hidden token in snapshot');
      assert.ok(!(await c.get(T.base + `/scenes/${sid}/initiative`)).raw.includes(name), 'hidden token in initiative');
    }
    assert.equal((await T.ps[0].c.patch(T.base + `/tokens/${tk.body.token.id}`, { hidden: false })).status >= 400, true, 'player cannot unhide');
    await T.gm.patch(T.base + `/tokens/${tk.body.token.id}`, { hidden: false });
    assert.ok(await until(() => s0.raw.includes(name), 2000), 'revealed token reaches players');
    s0.abort();
  });

  test('spectators are read-only: chat, roll, token move, fog, loot all refused', async (t) => {
    if (!need(t)) return;
    const sid = (await T.gm.get(T.base)).body.live[0];
    for (const [m, p, b] of [['POST', '/chat', { text: 'hi' }], ['POST', '/roll', { formula: '1d20' }], ['PUT', `/scenes/${sid}/fog`, { op: 'all', value: false }], ['POST', '/loot', { items: [{ name: 'x', burden: 1 }] }], ['POST', `/scenes/${sid}/marks`, { kind: 'free', pts: [{ x: 1, y: 1 }] }]]) {
      const r = await T.spec.req(m, T.base + p, { body: b });
      assert.ok([403, 404].includes(r.status), `${m} ${p} as spectator -> ${r.status}`);
    }
  });

  test('players cannot use GM powers: hidden roll, scenes, fog, loot, reveal, initiative, other tokens, other sheets', async (t) => {
    if (!need(t)) return;
    const p = T.ps[0].c;
    const snap = (await T.gm.get(T.base)).body;
    const sid = snap.live[0];
    const hr = await p.post(T.base + '/roll', { formula: '1d20', hidden: true });
    assert.ok(hr.status >= 400 || hr.body.message?.hidden !== true, 'player must not be able to roll hidden');
    for (const [m, path, b] of [['POST', '/scenes', { name: 'x' }], ['PUT', `/scenes/${sid}/fog`, { op: 'all', value: false }], ['POST', '/loot', { items: [{ name: 'x', burden: 1 }] }], ['POST', `/scenes/${sid}/initiative/roll`, {}], ['POST', `/scenes/${sid}/initiative/next`, {}], ['POST', '/live', { action: 'golive', sceneId: sid }], ['DELETE', `/scenes/${sid}`, undefined], ['DELETE', `/scenes/${sid}/marks`, undefined]]) {
      const r = await p.req(m, T.base + path, b ? { body: b } : {});
      assert.ok([401, 403].includes(r.status), `${m} ${path} as player -> ${r.status}`);
    }
    const other = T.ps[1];
    assert.ok([403, 404].includes((await p.patch(T.base + `/characters/${other.char.id}/resources`, { hp: { cur: 1 } })).status), "player edits another player's resources");
    assert.ok([403, 404].includes((await p.get(`/api/characters/${other.char.id}`)).status), "player reads another player's sheet via REST");
  });

  test('forged totals and extra keys are refused; role fields in bodies are ignored', async (t) => {
    if (!need(t)) return;
    const p = T.ps[0].c;
    for (const body of [{ formula: '1d20', total: 9999 }, { formula: '1d20', result: 20 }, { formula: '1d20', role: 'gm' }, { formula: '1d20', from: 'GM' }, { formula: '1d20', hidden: false, userId: T.gm.me.id }]) {
      const r = await p.post(T.base + '/roll', body);
      assert.ok(r.status === 400 || (r.status < 300 && r.body.message.total >= 1 && r.body.message.total <= 20 && r.body.message.from !== 'GM'), `${JSON.stringify(body)} -> ${r.status} ${r.raw.slice(0, 120)}`);
    }
    const chat = await p.post(T.base + '/chat', { text: 'x', from: 'GM', type: 'roll', total: 99 });
    assert.ok(chat.status === 400 || chat.body.message.type === 'talk');
  });

  test('loot: first request wins (parallel takes), exactly one 200 and others already_taken', async (t) => {
    if (!need(t)) return;
    const post = await T.gm.post(T.base + '/loot', { items: [{ name: 'QA Sword', burden: 1 }] });
    assert.equal(post.status < 300, true, post.raw);
    const mid = post.body.message.id;
    const rs = await Promise.all(T.ps.map((x) => x.c.post(T.base + `/loot/${mid}/take/0`, {})));
    assert.equal(rs.filter((r) => r.status < 300).length, 1, rs.map((r) => r.status + r.raw.slice(0, 50)).join(' | '));
    assert.ok(rs.filter((r) => r.status >= 300).every((r) => r.body.error.code === 'already_taken'));
    const owners = (await Promise.all(T.ps.map((x) => x.c.get(`/api/characters/${x.char.id}`)))).filter((r) => (r.body.character?.inv || []).some((i) => i.name === 'QA Sword')).length;
    assert.equal(owners, 1, 'item is in exactly one inventory');
  });

  test('SSE: unauthenticated 401, outsider 404, heartbeat comment arrives, reconnect with Last-Event-ID gets resync', async (t) => {
    if (!need(t)) return;
    assert.equal((await openSse(new Client(srv.url), T.base + '/events')).status, 401);
    assert.equal((await openSse(T.outsider, T.base + '/events')).status, 404);
    const s = await openSse(T.ps[0].c, T.base + '/events');
    assert.equal(s.status, 200);
    assert.match(s.headers.get('content-type'), /text\/event-stream/);
    assert.match(s.headers.get('cache-control') || '', /no-cache|no-store/);
    await until(() => s.events.length > 0, 2000);
    const last = s.events.at(-1).id;
    s.abort();
    const again = await openSse(T.ps[0].c, T.base + '/events', { lastEventId: last || '1' });
    assert.ok(await until(() => again.events.some((e) => e.event === 'resync'), 3000), 'server must answer a reconnect with resync');
    again.abort();
  });

  test('session pause blocks token moves with 409 session_not_live; stop clears ready flags', async (t) => {
    if (!need(t)) return;
    const snap = (await T.gm.get(T.base)).body;
    const sid = snap.live[0];
    const mine = await T.ps[0].c.post(T.base + `/scenes/${sid}/tokens`, { name: 'Me', x: 50, y: 50, characterId: T.ps[0].char.id });
    if (mine.status >= 300) return;
    await T.gm.post(`/api/games/${T.gid}/session`, { action: 'pause' });
    const mv = await T.ps[0].c.patch(T.base + `/tokens/${mine.body.token.id}`, { x: 60, y: 60 });
    assert.equal(mv.status, 409);
    assert.equal(mv.body.error.code, 'session_not_live');
    await T.gm.post(`/api/games/${T.gid}/session`, { action: 'resume' });
    await T.gm.post(`/api/games/${T.gid}/session`, { action: 'stop' });
    const members = (await T.gm.get(`/api/games/${T.gid}/members`)).body.members;
    assert.ok(members.every((m) => !m.ready), 'stop clears every ready flag');
  });
});
