import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, makeTable, openSse, until, sleep, unique } from './helpers.js';

let t; let guest;
before(async () => { t = await startApp(); guest = t.client(); });
after(async () => { await t.stop(); });

test('snapshot: role-specific; spectators get no sheets; outsiders and guests are refused', async () => {
  const T = await makeTable(t);
  const gm = (await T.gm.get(T.base)).body; const p = (await T.ps[0].c.get(T.base)).body; const sp = (await T.spec.get(T.base)).body;
  assert.equal(gm.me.role, 'gm'); assert.equal(gm.characters.length, 2); assert.equal(gm.session, 'on'); assert.equal(gm.live.length, 1);
  assert.deepEqual(p.characters.map((c) => c.id), [T.ps[0].char.id]);
  assert.equal(p.me.characterId, T.ps[0].char.id);
  assert.deepEqual(sp.characters, []);
  assert.equal(p.party.length, 2, 'everyone sees the party strip (name, line, HP) but only their own sheet');
  assert.ok(p.party.every((x) => !('inv' in x) && !('abilities' in x)));
  assert.equal(p.scenes.length, 1, 'players only get live scenes');
  assert.equal((await T.outsider.get(T.base)).status, 404);
  assert.equal((await guest.get(T.base)).status, 401);
  const priv = (await T.gm.post('/api/games', { name: 'Private Table' })).body.game.id;
  assert.equal((await T.outsider.get(`/api/games/${priv}/table`)).status, 404);
});

test('rolls: strict body, server dice, canonical formula, rejects instead of clamping', async () => {
  const T = await makeTable(t); const p = T.ps[0].c;
  const ok = await p.post(`${T.base}/roll`, { formula: 'd20 + 3', label: 'Athletics' });
  assert.equal(ok.status, 200);
  const m = ok.body.message;
  assert.equal(m.roll.formula, '1d20+3'); assert.equal(m.roll.label, 'Athletics'); assert.equal(m.kind, 'roll');
  assert.equal(m.roll.total, m.roll.terms[0].rolls[0] + 3);
  assert.match(m.text, /rolled 1d20\+3: 1d20\[\d+\] \+3 = \d+/);
  for (const f of ['0d6', '999d999', '1d20--3', '2d', '1d1']) {
    const r = await p.post(`${T.base}/roll`, { formula: f });
    assert.equal(r.status, 400, f); assert.equal(r.body.error.code, 'validation_failed'); assert.equal(r.body.error.details[0].field, 'formula');
  }
  for (const extra of [{ total: 9999 }, { result: 20 }, { role: 'gm' }, { from: 'GM' }, { userId: 'usr_x' }, { type: 'talk' }]) assert.equal((await p.post(`${T.base}/roll`, { formula: '1d20', ...extra })).status, 400, JSON.stringify(extra));
  assert.equal((await p.post(`${T.base}/roll`, { formula: '1d20', hidden: true })).status, 403);
  assert.equal((await T.spec.post(`${T.base}/roll`, { formula: '1d20' })).status, 403);
  assert.equal((await T.outsider.post(`${T.base}/roll`, { formula: '1d20' })).status, 404);
  assert.equal((await T.gm.post(`${T.base}/roll`, { formula: '1d20', hidden: true })).body.message.hidden, true);
});

test('chat: talk, /r, whispers (named, quoted, GM alias), errors, history cursor', async () => {
  const T = await makeTable(t); const [a, b] = T.ps;
  assert.equal((await a.c.post(`${T.base}/chat`, { text: 'hello table' })).body.message.kind, 'talk');
  const r = await a.c.post(`${T.base}/chat`, { text: '/r 2d6+1' });
  assert.equal(r.body.message.kind, 'roll'); assert.equal(r.body.message.roll.formula, '2d6+1');
  assert.equal((await a.c.post(`${T.base}/chat`, { text: '/r 0d6' })).status, 400);
  const w = await a.c.post(`${T.base}/chat`, { text: `/w ${b.name} psst` });
  assert.equal(w.body.message.kind, 'whisper'); assert.equal(w.body.message.text, 'psst'); assert.equal(w.body.message.to.displayName, b.name);
  assert.equal((await a.c.post(`${T.base}/chat`, { text: `/w "${b.name}" quoted` })).status, 200);
  assert.equal((await a.c.post(`${T.base}/chat`, { text: '/w GM hi boss' })).body.message.to.id, (await T.gm.get('/api/me')).body.user.id);
  assert.equal((await a.c.post(`${T.base}/chat`, { text: '/w Nobody Here hi' })).status, 400);
  assert.equal((await a.c.post(`${T.base}/chat`, { text: `/w ${a.name} me` })).status, 400, 'not to yourself');
  assert.equal((await a.c.post(`${T.base}/chat`, { text: '/w' })).status, 400);
  assert.equal((await a.c.post(`${T.base}/chat`, { text: 'x'.repeat(501) })).status, 400);
  assert.equal((await a.c.post(`${T.base}/chat`, { text: 'x', from: 'GM' })).status, 400);
  assert.equal((await T.spec.post(`${T.base}/chat`, { text: 'hi' })).status, 403);
  const hist = (await b.c.get(`${T.base}/chat`)).body;
  assert.ok(hist.messages.some((m) => m.text === 'psst') && !hist.messages.some((m) => m.text === 'hi boss'), 'b sees a whisper to b, not a whisper to the GM');
  assert.ok((await T.gm.get(`${T.base}/chat`)).body.messages.some((m) => m.text === 'hi boss'));
  assert.ok(!(await T.gm.get(`${T.base}/chat`)).body.messages.some((m) => m.text === 'psst'), 'the GM does not read player-to-player whispers');
  const all = (await a.c.get(`${T.base}/chat`)).body;
  const seqs = all.messages.map((m) => m.seq); assert.deepEqual(seqs, [...seqs].sort((x, y) => x - y), 'ascending');
  const later = (await a.c.get(`${T.base}/chat?after=${seqs[2]}`)).body.messages;
  assert.ok(later.every((m) => m.seq > seqs[2]));
  assert.equal((await a.c.get(`${T.base}/chat?limit=2`)).body.messages.length, 2);
});

test('scenes: create, patch, duplicate (NPC tokens only), delete rules, GM only', async () => {
  const T = await makeTable(t); const p = T.ps[0];
  assert.equal((await p.c.post(`${T.base}/scenes`, { name: 'x' })).status, 403);
  const sc = (await T.gm.post(`${T.base}/scenes`, { name: 'Crypt', theme: 'night', ft: 10, cell: 50 })).body.scene;
  assert.equal(sc.theme, 'night'); assert.equal(sc.fog.length, 640);
  assert.equal((await T.gm.post(`${T.base}/scenes`, { name: 'Bad', theme: 'Has Space' })).status, 400);
  assert.equal((await T.gm.patch(`${T.base}/scenes/${sc.id}`, { name: 'Crypt II', spawn: { x: 100, y: 100 } })).body.scene.spawn.x, 100);
  assert.equal((await T.gm.patch(`${T.base}/scenes/${sc.id}`, { bgAssetId: 'ast_nope' })).status, 400);
  assert.equal((await p.c.get(T.base)).body.scenes.some((s) => s.id === sc.id), false, 'a prepared scene is invisible to players');
  await T.gm.post(`${T.base}/scenes/${T.sid}/tokens`, { name: 'Goblin', x: 100, y: 100, npc: true, hp: 7, max: 7 });
  await p.c.post(`${T.base}/scenes/${T.sid}/tokens`, { x: 200, y: 200, characterId: p.char.id });
  const dup = (await T.gm.post(`${T.base}/scenes/${T.sid}/duplicate`, {})).body.scene;
  assert.deepEqual(dup.tokens.map((x) => x.name), ['Goblin'], 'only NPC tokens are copied');
  assert.equal((await T.gm.del(`${T.base}/scenes/${T.sid}`)).status, 409, 'a live scene cannot be deleted');
  assert.equal((await T.gm.del(`${T.base}/scenes/${dup.id}`)).status, 200);
  assert.equal((await T.gm.del(`${T.base}/scenes/${dup.id}`)).status, 404);
  assert.equal((await T.gm.get(`${T.base}/scenes/scn_nope/initiative`)).status, 404);
});

test('live, split, recombine: epochs, limits, players follow the kept scene, per-scene chat', async () => {
  const T = await makeTable(t); const [a, b] = T.ps;
  const s2 = (await T.gm.post(`${T.base}/scenes`, { name: 'Second' })).body.scene.id;
  const s3 = (await T.gm.post(`${T.base}/scenes`, { name: 'Third' })).body.scene.id;
  assert.equal((await T.gm.post(`${T.base}/live`, { action: 'golive', sceneId: T.sid })).status, 409, 'already live');
  assert.equal((await a.c.post(`${T.base}/live`, { action: 'split', sceneId: s2 })).status, 403);
  await a.c.post(`${T.base}/scenes/${T.sid}/tokens`, { x: 100, y: 100, characterId: a.char.id });
  const sp = await T.gm.post(`${T.base}/live`, { action: 'split', sceneId: s2 });
  assert.deepEqual([sp.body.live.length, sp.body.split, sp.body.epoch], [2, true, 2]);
  assert.equal((await T.gm.post(`${T.base}/live`, { action: 'split', sceneId: s3 })).status, 409);
  assert.equal((await T.gm.post(`${T.base}/live`, { action: 'golive', sceneId: s3 })).status, 409, 'two live: say which to replace');
  assert.equal((await b.c.post(`${T.base}/scenes/${s2}/tokens`, { x: 100, y: 100, characterId: b.char.id })).status, 200, 'players may place in any live scene');
  await a.c.post(`${T.base}/chat`, { text: 'only scene one hears this' });
  await b.c.post(`${T.base}/chat`, { text: 'only scene two hears this' });
  const heard = async (c) => (await c.get(`${T.base}/chat`)).body.messages.map((m) => m.text);
  assert.ok((await heard(a.c)).includes('only scene one hears this') && !(await heard(a.c)).includes('only scene two hears this'));
  assert.ok((await heard(b.c)).includes('only scene two hears this') && !(await heard(b.c)).includes('only scene one hears this'));
  const gmHeard = await heard(T.gm); assert.ok(gmHeard.includes('only scene one hears this') && gmHeard.includes('only scene two hears this'));
  const specHeard = await heard(T.spec); assert.ok(!specHeard.includes('only scene one hears this'), 'spectators do not read scoped chat');
  const swap = await T.gm.post(`${T.base}/live`, { action: 'golive', sceneId: s3, replace: s2 });
  assert.deepEqual(swap.body.live.sort(), [T.sid, s3].sort());
  assert.equal((await T.gm.post(`${T.base}/live`, { action: 'recombine', keep: s2 })).status, 400, 'keep must be live');
  const rc = await T.gm.post(`${T.base}/live`, { action: 'recombine', keep: T.sid });
  assert.deepEqual([rc.body.live, rc.body.split, rc.body.epoch], [[T.sid], false, 3]);
  assert.equal((await T.gm.post(`${T.base}/live`, { action: 'recombine', keep: T.sid })).status, 409);
  const mine = (await b.c.get(T.base)).body;
  assert.equal(mine.me.tokenId !== null, true);
  assert.equal(mine.scenes[0].tokens.some((x) => x.characterId === b.char.id), true, 'the dropped scene’s player token followed into the kept scene');
});

test('tokens: players place and move only their own, bounds, pause blocks, NPC hp stays with the GM', async () => {
  const T = await makeTable(t); const [a, b] = T.ps;
  const P = (c, body) => c.post(`${T.base}/scenes/${T.sid}/tokens`, body);
  assert.equal((await P(a.c, { x: 100, y: 100, npc: true, characterId: a.char.id })).status, 403);
  assert.equal((await P(a.c, { x: 100, y: 100, characterId: b.char.id })).status, 403);
  assert.equal((await P(a.c, { x: 100, y: 100 })).status, 403, 'a player token needs a characterId');
  assert.equal((await P(T.spec, { x: 1, y: 1, characterId: a.char.id })).status, 403);
  const mine = await P(a.c, { x: 100, y: 100, name: 'Spoofed Name', characterId: a.char.id });
  assert.equal(mine.status, 200); assert.equal(mine.body.token.name, a.char.name, 'the server names a character token');
  assert.equal((await P(a.c, { x: 100, y: 100, characterId: a.char.id })).status, 409, 'once');
  const id = mine.body.token.id;
  assert.equal((await a.c.patch(`${T.base}/tokens/${id}`, { x: 300, y: 250 })).body.token.x, 300);
  assert.equal((await a.c.patch(`${T.base}/tokens/${id}`, { x: 99999 })).status, 400);
  assert.equal((await a.c.patch(`${T.base}/tokens/${id}`, { x: 2000 })).status, 400, 'off the 32 x 20 grid');
  assert.equal((await a.c.patch(`${T.base}/tokens/${id}`, { name: 'Renamed' })).status, 403);
  assert.equal((await a.c.patch(`${T.base}/tokens/${id}`, { hidden: true })).status, 403);
  assert.equal((await b.c.patch(`${T.base}/tokens/${id}`, { x: 5 })).status, 403);
  assert.equal((await a.c.del(`${T.base}/tokens/${id}`)).status, 403);
  assert.equal((await T.gm.del(`${T.base}/tokens/${id}`)).status, 409, 'character tokens go with their character');
  const npc = (await P(T.gm, { name: 'Ogre', x: 640, y: 400, npc: true, hp: 40, max: 40, ib: 2 })).body.token;
  assert.equal(npc.hp, 40);
  const seen = (await a.c.get(T.base)).body.scenes[0].tokens.find((x) => x.id === npc.id);
  assert.equal(seen.name, 'Ogre'); assert.ok(!('hp' in seen) && !('max' in seen), 'NPC hit points are GM information');
  await T.gm.post(`/api/games/${T.gid}/session`, { action: 'pause' });
  const blocked = await a.c.patch(`${T.base}/tokens/${id}`, { x: 310 });
  assert.equal(blocked.status, 409); assert.equal(blocked.body.error.code, 'session_not_live');
  assert.equal((await T.gm.patch(`${T.base}/tokens/${id}`, { x: 320 })).status, 200, 'the GM can still move things');
  await T.gm.post(`/api/games/${T.gid}/session`, { action: 'resume' });
  assert.equal((await a.c.patch(`${T.base}/tokens/${id}`, { x: 330 })).status, 200);
  assert.equal((await T.gm.del(`${T.base}/tokens/${npc.id}`)).status, 200);
  assert.equal((await T.gm.post(`${T.base}/scenes/${T.sid}/tokens`, { x: 1, y: 1 })).status, 400, 'GM tokens need a name');
});

test('fog hides NPC tokens standing in it from players; saves restore; marks; zones; send', async () => {
  const T = await makeTable(t); const a = T.ps[0];
  const npc = (await T.gm.post(`${T.base}/scenes/${T.sid}/tokens`, { name: 'Lurker', x: 50, y: 50, npc: true })).body.token;
  const names = async (c) => (await c.get(T.base)).body.scenes[0].tokens.map((x) => x.name);
  assert.ok((await names(a.c)).includes('Lurker'));
  assert.equal((await T.gm.put(`${T.base}/scenes/${T.sid}/fog`, { op: 'all', value: true })).status, 200);
  assert.ok(!(await names(a.c)).includes('Lurker'), 'an NPC in fog is not sent to players');
  assert.ok((await names(T.gm)).includes('Lurker'));
  assert.equal((await T.gm.put(`${T.base}/scenes/${T.sid}/fog`, { op: 'set', cells: [[1, 1]], value: false })).status, 200);
  assert.ok((await names(a.c)).includes('Lurker'), 'clearing the cell shows it again');
  assert.equal((await T.gm.put(`${T.base}/scenes/${T.sid}/fog`, { op: 'set', cells: [[99, 0]], value: false })).status, 400);
  assert.equal((await T.gm.put(`${T.base}/scenes/${T.sid}/fog`, { cells: [true] })).status, 400);
  assert.equal((await T.gm.put(`${T.base}/scenes/${T.sid}/fog`, { cells: new Array(640).fill(false) })).status, 200);
  assert.equal((await a.c.put(`${T.base}/scenes/${T.sid}/fog`, { op: 'all', value: false })).status, 403);
  // saves
  const sv = (await T.gm.post(`${T.base}/scenes/${T.sid}/saves`, { name: 'Before the fight' })).body.save;
  await T.gm.patch(`${T.base}/tokens/${npc.id}`, { x: 600, y: 600 });
  await T.gm.put(`${T.base}/scenes/${T.sid}/fog`, { op: 'all', value: true });
  const pc = (await a.c.post(`${T.base}/scenes/${T.sid}/tokens`, { x: 400, y: 400, characterId: a.char.id })).body.token;
  assert.equal((await T.gm.post(`${T.base}/scenes/${T.sid}/saves/${sv.id}/restore`, {})).status, 200);
  const sc = (await T.gm.get(T.base)).body.scenes.find((s) => s.id === T.sid);
  assert.equal(sc.fog, '0'.repeat(640), 'fog is back'); assert.equal(sc.tokens.find((x) => x.name === 'Lurker').x, 50);
  assert.equal(sc.tokens.find((x) => x.id === pc.id).x, 400, 'player tokens stay where they are');
  assert.ok(sc.saves.length >= 2, 'restore auto-saved first');
  assert.equal((await T.gm.post(`${T.base}/scenes/${T.sid}/saves/sv_nope/restore`, {})).status, 404);
  assert.equal((await T.gm.del(`${T.base}/scenes/${T.sid}/saves/${sv.id}`)).status, 200);
  // marks
  const mk = (await a.c.post(`${T.base}/scenes/${T.sid}/marks`, { kind: 'line', a: [10, 10], b: [100, 100], w: 3 })).body.mark;
  assert.equal(mk.by, a.name);
  assert.equal((await T.ps[1].c.del(`${T.base}/scenes/${T.sid}/marks/${mk.id}`)).status, 403);
  assert.equal((await a.c.del(`${T.base}/scenes/${T.sid}/marks/${mk.id}`)).status, 200);
  assert.equal((await T.spec.post(`${T.base}/scenes/${T.sid}/marks`, { kind: 'line', a: [1, 1], b: [2, 2] })).status, 403);
  assert.equal((await a.c.post(`${T.base}/scenes/${T.sid}/marks`, { kind: 'LINE!', a: [1, 1] })).status, 400);
  assert.equal((await T.gm.del(`${T.base}/scenes/${T.sid}/marks`)).status, 200);
  // send
  const lurkerNow = (await T.gm.get(T.base)).body.scenes.find((x) => x.id === T.sid).tokens.find((x) => x.name === 'Lurker'); // restore re-creates NPC tokens, so ids are new
  const s2 = (await T.gm.post(`${T.base}/scenes`, { name: 'Elsewhere', spawn: { x: 200, y: 200 } })).body.scene.id;
  const sent = (await T.gm.post(`${T.base}/tokens/${lurkerNow.id}/send`, { sceneId: s2 })).body.token;
  assert.equal(sent.sceneId, s2); assert.ok(sent.x >= 200);
  assert.equal((await T.gm.post(`${T.base}/tokens/${pc.id}/send`, { sceneId: s2 })).status, 409, 'players only to a live scene');
});

test('initiative: server rolls, groups share one roll, hidden units omitted for players, turn and round', async () => {
  const T = await makeTable(t); const a = T.ps[0];
  const mk = async (name, extra = {}) => (await T.gm.post(`${T.base}/scenes/${T.sid}/tokens`, { name, x: 100, y: 100, npc: true, ...extra })).body.token;
  const g1 = await mk('Guard A', { ib: 3 }); const g2 = await mk('Guard B', { ib: 1 }); const boss = await mk('Boss', { ib: 5 }); const sneak = await mk('Sneak', { hidden: true });
  await a.c.post(`${T.base}/scenes/${T.sid}/tokens`, { x: 300, y: 300, characterId: a.char.id });
  assert.equal((await T.gm.post(`${T.base}/scenes/${T.sid}/initiative/next`, {})).status, 409, 'roll first');
  assert.equal((await a.c.post(`${T.base}/scenes/${T.sid}/initiative/roll`, {})).status, 403);
  const grp = await T.gm.post(`${T.base}/scenes/${T.sid}/groups`, { name: 'Guards', tokenIds: [g1.id, g2.id] });
  assert.equal(grp.status, 200);
  assert.equal((await T.gm.post(`${T.base}/scenes/${T.sid}/groups`, { name: 'x', tokenIds: [g1.id] })).status, 400, 'a group needs two');
  const rolled = (await T.gm.post(`${T.base}/scenes/${T.sid}/initiative/roll`, {})).body;
  assert.equal(rolled.round, 1); assert.equal(rolled.turn, 0);
  const names = rolled.order.map((u) => u.name);
  assert.ok(names.includes('Guards') && !names.includes('Guard A'), 'a group is one unit');
  assert.ok(names.includes('Sneak'), 'the GM sees hidden units');
  const inits = rolled.order.map((u) => u.init); assert.deepEqual(inits, [...inits].sort((x, y) => y - x), 'highest first');
  const toks = (await T.gm.get(T.base)).body.scenes[0].tokens;
  assert.equal(toks.find((x) => x.id === g1.id).init, toks.find((x) => x.id === g2.id).init, 'group members share one initiative');
  const seen = (await a.c.get(`${T.base}/scenes/${T.sid}/initiative`)).body;
  assert.ok(!seen.order.some((u) => u.name === 'Sneak') && seen.order.some((u) => u.name === 'Boss'));
  assert.equal(seen.order.filter((u) => u.current).length <= 1, true);
  const n = rolled.order.length;
  let last;
  for (let i = 0; i < n - 1; i++) last = (await T.gm.post(`${T.base}/scenes/${T.sid}/initiative/next`, {})).body;
  assert.deepEqual([last.turn, last.round], [n - 1, 1]);
  last = (await T.gm.post(`${T.base}/scenes/${T.sid}/initiative/next`, {})).body;
  assert.deepEqual([last.turn, last.round], [0, 2], 'wrapping past the last unit starts round 2');
  last = (await T.gm.post(`${T.base}/scenes/${T.sid}/initiative/prev`, {})).body;
  assert.deepEqual([last.turn, last.round], [n - 1, 1], 'prev wraps back');
  assert.equal((await T.gm.del(`${T.base}/scenes/${T.sid}/groups/${grp.body.group.id}`)).status, 200);
  assert.equal((await T.gm.del(`${T.base}/scenes/${T.sid}/groups/${grp.body.group.id}`)).status, 404);
  void boss; void sneak;
});

test('abilities: costs paid on the server, dice rolled on the server, insufficient is 409, choice needs one pick', async () => {
  const surge = { id: 'surge', name: 'Surge', group: 'Class', dice: '1d6', mod: '', costs: [['mana', 2], ['ap', 1]], choice: true };
  const T = await makeTable(t, { charExtra: { abilities: [{ id: 'light', name: 'Light Attack', group: 'Basic', dice: '1d20+3', dmg: '2d4+3', mod: '', costs: [['ap', 1]] }, surge] } });
  const [a, b] = T.ps; const use = (c, body) => c.post(`${T.base}/abilities/use`, { characterId: a.char.id, ...body });
  const first = await use(a.c, { abilityId: 'light' });
  assert.equal(first.status, 200); assert.equal(first.body.resources.ap.cur, 3);
  assert.equal(first.body.messages.length, 2, 'attack and damage'); assert.match(first.body.messages[1].roll.label, /damage/);
  for (let i = 0; i < 3; i++) await use(a.c, { abilityId: 'light' });
  const empty = await use(a.c, { abilityId: 'light' });
  assert.equal(empty.status, 409); assert.equal(empty.body.error.code, 'insufficient');
  assert.equal((await use(a.c, { abilityId: 'light', allowShort: true })).status, 403, 'players cannot override costs');
  const gmUse = await use(T.gm, { abilityId: 'light', allowShort: true });
  assert.equal(gmUse.status, 200); assert.equal(gmUse.body.resources.ap.cur, 0, 'never below zero');
  assert.equal((await use(b.c, { abilityId: 'light' })).status, 403, 'not your character');
  assert.equal((await use(a.c, { abilityId: 'nope' })).status, 404);
  assert.equal((await use(a.c, { abilityId: 'surge' })).status, 400, 'choose how to pay');
  assert.equal((await use(a.c, { abilityId: 'surge', picks: { mana: true, ap: true } })).status, 400);
  const mana = await use(a.c, { abilityId: 'surge', picks: { mana: true } });
  assert.equal(mana.body.resources.mana.cur, 4);
  assert.equal((await use(a.c, { abilityId: 'light', hidden: true })).status, 403, 'players cannot use abilities hidden');
  assert.equal((await use(T.spec, { abilityId: 'light' })).status, 403);
  const before = (await b.c.get(`${T.base}/chat`)).body.messages.length;
  const gmHidden = await use(T.gm, { abilityId: 'surge', picks: { mana: true }, hidden: true });
  assert.equal(gmHidden.body.message.hidden, true);
  assert.equal((await b.c.get(`${T.base}/chat`)).body.messages.length, before, 'a hidden ability use is not in other players history');
  assert.equal((await use(a.c, { abilityId: 'light', total: 20 })).status, 400);
});

test('resources, stats and new turn: owner or GM, clamped, announced; others refused', async () => {
  const T = await makeTable(t); const [a, b] = T.ps; const rs = `${T.base}/characters/${a.char.id}`;
  const r1 = await a.c.patch(`${rs}/resources`, { hp: { cur: 5 } });
  assert.equal(r1.body.resources.hp.cur, 5);
  assert.equal((await a.c.patch(`${rs}/resources`, { hp: { cur: 9999 } })).body.resources.hp.cur, 35, 'cur is clamped to max (default HP 35)');
  assert.equal((await a.c.patch(`${rs}/resources`, { hp: { max: 10 } })).body.resources.hp.cur, 10, 'lowering max lowers cur');
  assert.equal((await a.c.patch(`${rs}/resources`, { gold: { cur: 1 } })).status, 400);
  assert.equal((await b.c.patch(`${rs}/resources`, { hp: { cur: 1 } })).status, 403);
  assert.equal((await T.spec.patch(`${rs}/resources`, { hp: { cur: 1 } })).status, 403);
  assert.equal((await T.outsider.patch(`${rs}/resources`, { hp: { cur: 1 } })).status, 404);
  assert.equal((await a.c.post(`${rs}/resources/adjust`, { key: 'hp', delta: -4, why: 'goblin' })).body.resources.hp.cur, 6);
  assert.equal((await a.c.post(`${rs}/resources/adjust`, { key: 'hp', delta: -100 })).body.resources.hp.cur, 0, 'floor at zero');
  assert.equal((await T.gm.post(`${rs}/resources/adjust`, { key: 'ap', delta: -3 })).body.resources.ap.cur, 1);
  assert.equal((await a.c.post(`${rs}/new-turn`, {})).status, 404);
  assert.equal((await a.c.post(`${T.base}/new-turn`, { characterId: a.char.id })).body.resources.ap.cur, 4);
  assert.equal((await b.c.post(`${T.base}/new-turn`, { characterId: a.char.id })).status, 403);
  assert.equal((await a.c.patch(`${rs}/stats`, { group: 'main', key: 'Power', value: 6 })).body.main.Power, 6);
  assert.equal((await a.c.patch(`${rs}/stats`, { group: 'main', key: 'Luck', value: 6 })).status, 400);
  assert.equal((await a.c.patch(`${rs}/stats`, { group: 'main', key: 'Power', value: 100 })).status, 400);
  assert.equal((await b.c.patch(`${rs}/stats`, { group: 'main', key: 'Power', value: 1 })).status, 403);
  assert.equal((await a.c.get(`/api/characters/${a.char.id}`)).body.character.main.Power, 6, 'the sheet itself was updated');
  const log = (await b.c.get(`${T.base}/chat`)).body.messages.filter((m) => m.kind === 'system').map((m) => m.text);
  assert.ok(log.some((x) => /HP 10\/10/.test(x)) && log.some((x) => /Power is now 6/.test(x)), 'edits are announced to the table');
});

test('loot: first taker wins, items land in one inventory, untake returns it, give trades between players', async () => {
  const T = await makeTable(t); const [a, b] = T.ps;
  assert.equal((await a.c.post(`${T.base}/loot`, { items: [{ name: 'x', burden: 1 }] })).status, 403);
  assert.equal((await T.gm.post(`${T.base}/loot`, { items: [] })).status, 400);
  const posted = (await T.gm.post(`${T.base}/loot`, { items: [{ name: 'Silver Sword', burden: 2 }, { name: 'Torch', burden: 0 }] })).body.message;
  assert.equal(posted.kind, 'loot'); assert.equal(posted.loot.items[0].takenBy, null);
  assert.equal((await T.spec.post(`${T.base}/loot/${posted.id}/take/0`, {})).status, 403);
  assert.equal((await T.gm.post(`${T.base}/loot/${posted.id}/take/0`, {})).status, 403, 'the GM does not take loot');
  const [x, y] = await Promise.all([a.c.post(`${T.base}/loot/${posted.id}/take/0`, {}), b.c.post(`${T.base}/loot/${posted.id}/take/0`, {})]);
  assert.deepEqual([x.status, y.status].sort(), [200, 409]);
  const loser = x.status === 409 ? x : y; assert.equal(loser.body.error.code, 'already_taken');
  const winner = x.status === 200 ? a : b; const other = winner === a ? b : a;
  assert.equal((await other.c.post(`${T.base}/loot/${posted.id}/take/1`, {})).status, 200, 'a different item is free');
  assert.equal((await other.c.post(`${T.base}/loot/${posted.id}/take/9`, {})).status, 404);
  const inv = async (p) => (await p.c.get(`/api/characters/${p.char.id}`)).body.character.inv.map((i) => i.name);
  assert.deepEqual(await inv(winner), ['Silver Sword']); assert.deepEqual(await inv(other), ['Torch']);
  assert.equal((await T.gm.post(`${T.base}/loot/${posted.id}/untake/0`, {})).status, 200);
  assert.deepEqual(await inv(winner), []);
  assert.equal((await T.gm.post(`${T.base}/loot/${posted.id}/untake/0`, {})).status, 409);
  assert.equal((await other.c.post(`${T.base}/loot/${posted.id}/take/0`, {})).status, 200, 'it can be taken again');
  const give = await other.c.post(`${T.base}/characters/${other.char.id}/give`, { itemIndex: 0, toCharacterId: winner.char.id });
  assert.equal(give.status, 200);
  assert.equal((await inv(winner)).length + (await inv(other)).length, 2);
  assert.ok((await inv(winner)).length >= 1, 'the receiver has it');
  assert.equal((await other.c.post(`${T.base}/characters/${other.char.id}/give`, { itemIndex: 9, toCharacterId: winner.char.id })).status, 404);
  assert.equal((await other.c.post(`${T.base}/characters/${other.char.id}/give`, { itemIndex: 0, toCharacterId: other.char.id })).status, 400);
  assert.equal((await winner.c.post(`${T.base}/characters/${other.char.id}/give`, { itemIndex: 0, toCharacterId: winner.char.id })).status, 403, 'not your character');
  const gen = (await T.gm.post(`${T.base}/loot/generate`, {})).body.message;
  assert.equal(gen.loot.sample, true); assert.equal(gen.loot.items.length, 3);
});

test('table layout: GM sets a default for everyone, whitelisted keys and plain values only', async () => {
  const T = await makeTable(t);
  assert.equal((await T.ps[0].c.get(`/api/games/${T.gid}/table-layout`)).body.layout, null);
  assert.equal((await T.ps[0].c.put(`/api/games/${T.gid}/table-layout`, { layout: { rail: 'left' } })).status, 403);
  assert.equal((await T.gm.put(`/api/games/${T.gid}/table-layout`, { layout: { rail: 'left', chatW: 320, strip: true, preset: 'command' } })).status, 200);
  assert.equal((await T.ps[0].c.get(`/api/games/${T.gid}/table-layout`)).body.layout.chatW, 320);
  assert.equal((await T.spec.get(T.base)).body.layout.rail, 'left', 'the snapshot carries it');
  for (const bad of [{ evil: 1 }, { rail: { nested: true } }, { rail: 'x'.repeat(31) }, { rail: null }]) assert.equal((await T.gm.put(`/api/games/${T.gid}/table-layout`, { layout: bad })).status, 400, JSON.stringify(bad));
  assert.equal((await T.gm.put(`/api/games/${T.gid}/table-layout`, { layout: [1] })).status, 400);
  assert.equal((await T.outsider.get(`/api/games/${T.gid}/table-layout`)).status, 404);
});

test('SSE: hello, headers, access, alias, reconnect resync, stream cap', async () => {
  const T = await makeTable(t); const p = T.ps[0].c;
  assert.equal((await openSse(guest, `${T.base}/events`)).status, 401);
  assert.equal((await openSse(T.outsider, `${T.base}/events`)).status, 404);
  const s = await openSse(p, `${T.base}/events`);
  assert.equal(s.status, 200); assert.match(s.headers.get('content-type'), /^text\/event-stream/); assert.match(s.headers.get('cache-control'), /no-cache/);
  const hello = await until(() => s.of('hello')[0]); assert.ok(hello);
  assert.deepEqual([hello.json.role, hello.json.session, hello.json.epoch], ['player', 'on', 1]);
  assert.equal(hello.id, '1');
  const alias = await openSse(T.spec, `/api/games/${T.gid}/events`);
  assert.equal(alias.status, 200); assert.equal((await until(() => alias.of('hello')[0])).json.role, 'spectator', 'spectators may watch from the game room');
  const again = await openSse(p, `${T.base}/events`, { 'last-event-id': '7' });
  assert.ok(await until(() => again.of('resync')[0]), 'a reconnect is told to resync');
  assert.equal(s.of('resync').length, 0, 'a first connection is not');
  // stream cap: the oldest is closed when a user opens more than 8
  const many = []; for (let i = 0; i < 9; i++) many.push(await openSse(T.ps[1].c, `${T.base}/events`));
  assert.ok(await until(() => many[0].closed, 2000), 'the oldest stream was closed');
  assert.equal(many.slice(1).every((x) => !x.closed), true);
  [s, alias, again, ...many].forEach((x) => x.abort());
});

test('SSE fan-out is filtered per recipient: hidden tokens, zones, sessions, members, character edits', async () => {
  const T = await makeTable(t); const [a, b] = T.ps;
  const sg = await openSse(T.gm, `${T.base}/events`); const sa = await openSse(a.c, `${T.base}/events`); const sb = await openSse(b.c, `${T.base}/events`); const ss = await openSse(T.spec, `${T.base}/events`);
  await until(() => [sg, sa, sb, ss].every((x) => x.of('hello').length));
  const canary = unique('Ghoul');
  const tk = (await T.gm.post(`${T.base}/scenes/${T.sid}/tokens`, { name: canary, x: 100, y: 100, npc: true, hidden: true })).body.token;
  await sleep(250);
  assert.ok(sg.raw.includes(canary), 'the GM sees it');
  for (const s of [sa, sb, ss]) { assert.ok(!s.raw.includes(canary) && !s.raw.includes(tk.id), 'a hidden token’s name and id never reach a player'); assert.equal(s.of('token').length, 0); }
  await T.gm.patch(`${T.base}/tokens/${tk.id}`, { hidden: false });
  assert.ok(await until(() => sa.of('token').some((e) => e.json.token && e.json.token.name === canary)), 'revealing sends it');
  assert.ok(ss.of('token').some((e) => e.json.token && e.json.token.name === canary));
  await T.gm.patch(`${T.base}/tokens/${tk.id}`, { hidden: true });
  assert.ok(await until(() => sa.of('token').some((e) => e.json.removed === tk.id)), 'hiding again removes it from players who had seen it');
  // zone prompt is GM only
  const s2 = (await T.gm.post(`${T.base}/scenes`, { name: 'Door' })).body.scene.id;
  await T.gm.post(`${T.base}/scenes/${T.sid}/zones`, { x: 500, y: 500, w: 100, h: 100, to: s2, label: 'Stairs' });
  const mine = (await a.c.post(`${T.base}/scenes/${T.sid}/tokens`, { x: 100, y: 100, characterId: a.char.id })).body.token;
  await a.c.patch(`${T.base}/tokens/${mine.id}`, { x: 520, y: 520 });
  assert.ok(await until(() => sg.of('zone_prompt')[0]), 'the GM is asked');
  assert.equal(sg.of('zone_prompt')[0].json.zone.label, 'Stairs');
  await sleep(150); for (const s of [sa, sb, ss]) assert.equal(s.of('zone_prompt').length, 0);
  assert.ok(!sa.raw.includes('Stairs'), 'zones are the GM’s: not even in the scene payload for players');
  assert.ok((await a.c.get(T.base)).body.scenes[0].zones === undefined);
  // session, member, character
  await T.gm.post(`/api/games/${T.gid}/session`, { action: 'pause' });
  assert.ok(await until(() => [sa, sb, ss, sg].every((x) => x.of('session').some((e) => e.json.session === 'paused'))), 'everyone hears about a pause');
  await T.gm.post(`/api/games/${T.gid}/session`, { action: 'resume' });
  const nb = t.client(); await nb.signIn(unique('Late')); await nb.post(`/api/games/${T.gid}/join`, {});
  assert.ok(await until(() => sa.of('member')[0]), 'joining is announced as a member event');
  await a.c.patch(`${T.base}/characters/${a.char.id}/resources`, { hp: { cur: 3 } });
  assert.ok(await until(() => sa.of('character').some((e) => e.json.characterId === a.char.id && e.json.resources)), 'the owner gets the full resources');
  assert.ok(await until(() => sb.of('character').some((e) => e.json.characterId === a.char.id)), 'others get only the public part');
  assert.ok(!sb.of('character').some((e) => e.json.resources && e.json.characterId === a.char.id), 'other players do not receive someone else’s mana, AP or shield');
  assert.ok(!sb.of('character').some((e) => 'inv' in e.json || 'stats' in e.json));
  [sg, sa, sb, ss].forEach((x) => x.abort());
});

test('leaving or losing a character removes the player token; stop clears readiness; session messages are logged', async () => {
  const T = await makeTable(t); const [a, b] = T.ps;
  await a.c.post(`${T.base}/scenes/${T.sid}/tokens`, { x: 100, y: 100, characterId: a.char.id });
  await b.c.post(`${T.base}/scenes/${T.sid}/tokens`, { x: 200, y: 200, characterId: b.char.id });
  await T.gm.post(`/api/games/${T.gid}/session`, { action: 'stop' });
  assert.equal((await a.c.patch(`${T.base}/tokens/${(await a.c.get(T.base)).body.me.tokenId}`, { x: 5 })).body.error.code, 'session_not_live', 'moves need a running session');
  assert.equal((await T.gm.post(`${T.base}/scenes/${T.sid}/tokens`, { name: 'Prep', x: 10, y: 10, npc: true })).status, 200, 'the GM can prepare while the session is off');
  assert.equal((await a.c.post(`/api/games/${T.gid}/leave`, {})).status, 200);
  assert.equal((await T.gm.post(`/api/games/${T.gid}/members/${b.c.user.id}/remove-character`, {})).status, 200);
  const toks = (await T.gm.get(T.base)).body.scenes[0].tokens;
  assert.deepEqual(toks.filter((x) => !x.npc), [], 'no player tokens remain');
  const log = (await T.gm.get(`${T.base}/chat`)).body.messages.filter((m) => m.kind === 'system').map((m) => m.text);
  assert.ok(log.includes('The session has started.') && log.includes('The session has ended.'));
});
