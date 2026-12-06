// v0.5.4: prop linking. A prop can act on other props, lead to another scene, belong to a group, and be found or unlocked by a skill check.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, makeTable, openSse, until } from './helpers.js';

let t; let T; let gm; let p1; let p2; let base; let sid; let tok1; let tok2;
const place = async (o) => (await gm.post(`${base}/scenes/${sid}/props`, { x: 120, y: 80, kind: 'scenery', ...o })).body.prop;
const gmProp = async (id) => (await gm.get(`${base}/scenes/${sid}/props`)).body.props.find((x) => x.id === id);
const seen = async (c, id, s = sid) => (await c.get(`${base}/scenes/${s}/props`)).body.props.some((x) => x.id === id);
const setSkill = (cid, sub, skills) => t.app.db.run("UPDATE characters SET data = json_set(data, '$.sub', json(?), '$.skills', json(?)) WHERE id = ?", JSON.stringify(sub), JSON.stringify(skills), cid);
before(async () => {
  t = await startApp(); T = await makeTable(t); gm = T.gm; p1 = T.ps[0]; p2 = T.ps[1]; base = T.base; sid = T.sid;
  tok1 = (await p1.c.post(`${base}/scenes/${sid}/tokens`, { name: 'a', x: 80, y: 80, characterId: p1.char.id })).body.token;
  tok2 = (await p2.c.post(`${base}/scenes/${sid}/tokens`, { name: 'b', x: 100, y: 80, characterId: p2.char.id })).body.token;
});
after(async () => { await t.stop(); });

test('a lever reveals a hidden door and unlocks a chest; only the GM can link; links stay inside the scene', async () => {
  const lever = await place({ name: 'Lever' }); const door = await place({ name: 'Door', hidden: true, x: 160 }); const chest = await place({ name: 'Chest', kind: 'container', x: 110 });
  await gm.patch(`${base}/props/${chest.id}`, { locked: true });
  assert.equal((await p1.c.patch(`${base}/props/${lever.id}`, { links: [] })).status, 403);
  assert.equal((await gm.patch(`${base}/props/${lever.id}`, { links: [{ to: lever.id, do: 'reveal' }] })).status, 400, 'not itself');
  assert.equal((await gm.patch(`${base}/props/${lever.id}`, { links: [{ to: 'prop_nope', do: 'reveal' }] })).status, 400);
  assert.equal((await gm.patch(`${base}/props/${lever.id}`, { links: [{ to: door.id, do: 'explode' }] })).status, 400);
  const set = await gm.patch(`${base}/props/${lever.id}`, { links: [{ to: door.id, do: 'reveal' }, { to: chest.id, do: 'unlock' }] }); assert.equal(set.status, 200); assert.equal(set.body.prop.links.length, 2);
  const mine = (await p1.c.get(`${base}/scenes/${sid}/props`)).body.props.find((x) => x.id === lever.id); assert.equal(mine.links, undefined, 'players are not told what it is linked to');
  assert.equal(await seen(p1.c, door.id), false); assert.equal((await p1.c.post(`${base}/props/${chest.id}/use`)).body.locked, true);
  const use = await p1.c.post(`${base}/props/${lever.id}/use`); assert.equal(use.status, 200); assert.equal(use.body.acted, true);
  assert.equal(await seen(p1.c, door.id), true); assert.equal(await seen(p2.c, door.id), true, 'revealed to everyone');
  assert.equal((await gmProp(chest.id)).locked, false);
  for (const id of [lever.id, door.id, chest.id]) await gm.del(`${base}/props/${id}`);
});

test('a group moves, hides and shows together; one prop can still be changed alone', async () => {
  const a = await place({ name: 'Wall A', x: 400, y: 400 }); const b = await place({ name: 'Wall B', x: 440, y: 400 }); const c = await place({ name: 'Other', x: 480, y: 400 });
  for (const x of [a, b]) assert.equal((await gm.patch(`${base}/props/${x.id}`, { group: 'secret wall' })).status, 200);
  await gm.patch(`${base}/props/${a.id}`, { x: 420, y: 430 });
  let B = await gmProp(b.id); assert.equal(B.x, 460); assert.equal(B.y, 430); assert.equal((await gmProp(c.id)).x, 480, 'not in the group');
  await gm.patch(`${base}/props/${a.id}`, { hidden: true }); assert.equal((await gmProp(b.id)).hidden, true); assert.equal(await seen(p1.c, b.id), false);
  await gm.patch(`${base}/props/${b.id}`, { hidden: false, alone: true }); assert.equal((await gmProp(a.id)).hidden, true, 'alone: the rest stay');
  // a link that reveals one of a group reveals the group
  await gm.patch(`${base}/props/${b.id}`, { hidden: true, alone: true });
  await gm.patch(`${base}/props/${c.id}`, { links: [{ to: a.id, do: 'reveal' }], x: 100, y: 80 }); await p1.c.post(`${base}/props/${c.id}/use`);
  assert.equal(await seen(p2.c, a.id), true); assert.equal(await seen(p2.c, b.id), true);
  for (const id of [a.id, b.id, c.id]) await gm.del(`${base}/props/${id}`);
});

test('searching: one roll by the rulebook formula; the finder alone sees what was found; one try each; the GM reveals to all', async () => {
  await setSkill(p1.char.id, { Fitness: 2, Cunning: 2, Reason: 2, Awareness: 30, Presence: 2 }, { Perception: 20 });   // d20+50: always finds a 30
  await setSkill(p2.char.id, { Fitness: 0, Cunning: 0, Reason: 0, Awareness: 0, Presence: 0 }, {});                   // d20+0: never reaches 30
  const trap = await place({ name: 'Tripwire', hidden: true, x: 120 }); const far = await place({ name: 'Far cache', hidden: true, x: 900, y: 600 }); const rune = await place({ name: 'Rune', hidden: true, x: 130 });
  assert.equal((await gm.patch(`${base}/props/${trap.id}`, { find: { skill: 'Juggling', dc: 10, within: 10 } })).status, 400, 'only the rulebook\'s skills');
  await gm.patch(`${base}/props/${trap.id}`, { find: { skill: 'Perception', dc: 30, within: 10 } }); await gm.patch(`${base}/props/${far.id}`, { find: { skill: 'Perception', dc: 30, within: 10 } });
  await gm.patch(`${base}/props/${rune.id}`, { find: { skill: 'Magic', dc: 3, within: 10 } });
  assert.equal((await gm.post(`${base}/scenes/${sid}/props/search`, { skill: 'Perception' })).status, 403, 'the GM does not search');
  assert.equal((await p1.c.post(`${base}/scenes/${sid}/props/search`, { skill: 'Juggling' })).status, 400);
  const sse = await openSse(p2.c, `${base}/events`);
  const r = await p1.c.post(`${base}/scenes/${sid}/props/search`, { skill: 'Perception' }); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.total >= 51 && r.body.total <= 70); assert.match(r.body.message.text, /Perception check/); assert.match(r.body.message.roll.formula, /1d20\s*\+\s*50/);
  assert.deepEqual(r.body.found.map((x) => x.name), ['Tripwire'], 'the far one is out of reach, the rune asks for another skill');
  assert.equal(r.body.found[0].found, true); assert.equal(JSON.stringify(r.body).includes('"dc"'), false, 'the target number is never sent to a player');
  assert.equal(await seen(p1.c, trap.id), true); assert.equal(await seen(p2.c, trap.id), false, 'only the finder');
  await new Promise((res) => setTimeout(res, 150)); assert.equal(sse.raw.includes(trap.id), false, 'the other player was told nothing of it'); sse.abort();
  assert.equal((await p1.c.post(`${base}/props/${trap.id}/use`)).status, 200, 'the finder can use it'); assert.equal((await p2.c.post(`${base}/props/${trap.id}/use`)).status, 404);
  const G = await gmProp(trap.id); assert.deepEqual(G.foundBy.map((x) => x.id), [p1.char.id]); assert.equal(G.find.dc, 30);
  // the other player fails, and has had their try
  const f = await p2.c.post(`${base}/scenes/${sid}/props/search`, { skill: 'Perception' }); assert.deepEqual(f.body.found, []);
  await setSkill(p2.char.id, { Awareness: 40 }, {}); assert.deepEqual((await p2.c.post(`${base}/scenes/${sid}/props/search`, { skill: 'Perception' })).body.found, [], 'already tried');
  await gm.patch(`${base}/props/${trap.id}`, { retry: true }); assert.equal((await p2.c.post(`${base}/scenes/${sid}/props/search`, { skill: 'Perception' })).body.found.length, 1, 'the GM allowed another try');
  // magic detection is the Magic skill
  assert.deepEqual((await p1.c.post(`${base}/scenes/${sid}/props/search`, { skill: 'Magic' })).body.found.map((x) => x.name), ['Rune']);
  // the GM reveals by hand: everyone, and nobody is "the finder" any more
  await gm.patch(`${base}/props/${far.id}`, { hidden: false }); assert.equal(await seen(p2.c, far.id), true);
  for (const id of [trap.id, far.id, rune.id]) await gm.del(`${base}/props/${id}`);
});

test('a lock with a Roguecraft check: one try each, success unlocks it for everyone', async () => {
  await setSkill(p1.char.id, { Cunning: 0 }, {}); await setSkill(p2.char.id, { Cunning: 30 }, { Roguecraft: 10, 'Roguecraft, Lockpicking': 10 });
  const chest = await place({ name: 'Strongbox', kind: 'container', x: 100 }); await gm.patch(`${base}/props/${chest.id}`, { locked: true, lock: { skill: 'Roguecraft', dc: 40 } });
  const look = await p1.c.post(`${base}/props/${chest.id}/use`); assert.equal(look.body.locked, true); assert.equal(look.body.lockSkill, 'Roguecraft'); assert.equal(look.body.tried, false);
  const bad = await p1.c.post(`${base}/props/${chest.id}/check`); assert.equal(bad.status, 200); assert.equal(bad.body.success, false);
  assert.equal((await p1.c.post(`${base}/props/${chest.id}/check`)).status, 409, 'one try');
  const ok = await p2.c.post(`${base}/props/${chest.id}/check`); assert.equal(ok.body.success, true); assert.match(ok.body.message.roll.formula, /1d20\s*\+\s*50/, 'sub stat, skill and the expertise');
  assert.equal((await gmProp(chest.id)).locked, false); assert.equal((await p1.c.post(`${base}/props/${chest.id}/use`)).body.locked, undefined);
  assert.equal((await p1.c.post(`${base}/props/${chest.id}/check`)).status, 409, 'nothing left to try');
  assert.equal((await gm.post(`${base}/props/${chest.id}/check`)).status, 409);
  await gm.del(`${base}/props/${chest.id}`);
});

test('a prop that leads to another scene asks the GM; the GM chooses who goes; the master scene rule', async () => {
  const s2 = (await gm.post(`${base}/scenes`, { name: 'Cellar' })).body.scene; const s3 = (await gm.post(`${base}/scenes`, { name: 'Vault' })).body.scene;
  const door = await place({ name: 'Trapdoor', x: 100 });
  assert.equal((await gm.patch(`${base}/props/${door.id}`, { toScene: sid })).status, 400, 'not to its own scene'); assert.equal((await gm.patch(`${base}/props/${door.id}`, { toScene: 'scene_nope' })).status, 404);
  assert.equal((await gm.patch(`${base}/props/${door.id}`, { toScene: s2.id })).status, 200);
  const gs = await openSse(gm, `${base}/events`); const ps = await openSse(p2.c, `${base}/events`);
  const use = await p1.c.post(`${base}/props/${door.id}/use`); assert.equal(use.body.asked, true);
  await until(() => gs.raw.includes('link_prompt')); await new Promise((r) => setTimeout(r, 100)); assert.equal(ps.raw.includes('link_prompt'), false, 'only the GM is asked'); gs.abort(); ps.abort();
  assert.equal((await gm.get(base)).body.scenes.find((x) => x.id === sid).tokens.some((x) => x.id === tok1.id), true, 'nobody moves until the GM says');
  assert.equal((await p1.c.post(`${base}/props/${door.id}/travel`, { tokenIds: [tok1.id] })).status, 403);
  assert.equal((await gm.post(`${base}/props/${door.id}/travel`, { tokenIds: ['tok_nope'] })).status, 400);
  // one of two goes: the table splits, and the scene they left stays the master
  const go = await gm.post(`${base}/props/${door.id}/travel`, { tokenIds: [tok1.id] }); assert.equal(go.status, 200, JSON.stringify(go.body));
  assert.deepEqual(go.body.live, [sid, s2.id]); assert.equal(go.body.split, true); assert.equal(go.body.master, sid);
  let snap = (await p1.c.get(base)).body; assert.equal(snap.master, sid); assert.ok(snap.scenes.find((x) => x.id === s2.id).tokens.some((x) => x.id === tok1.id));
  // a link from the master to a third scene: the master view becomes the third scene, and everyone in it goes along
  await gm.patch(`${base}/props/${door.id}`, { toScene: s3.id });
  const third = await gm.post(`${base}/props/${door.id}/travel`, { tokenIds: [tok2.id] }); assert.deepEqual(third.body.live, [s3.id, s2.id]); assert.equal(third.body.master, s3.id); assert.equal(third.body.split, true);
  snap = (await gm.get(base)).body; assert.ok(snap.scenes.find((x) => x.id === s3.id).tokens.some((x) => x.id === tok2.id)); assert.ok(snap.scenes.find((x) => x.id === s2.id).tokens.some((x) => x.id === tok1.id));
  // the GM can name the other live scene the master; a scene that is not live cannot be
  assert.equal((await gm.post(`${base}/live`, { action: 'master', sceneId: sid })).status, 400);
  assert.equal((await gm.post(`${base}/live`, { action: 'master', sceneId: s2.id })).body.master, s2.id);
  assert.equal((await p1.c.post(`${base}/live`, { action: 'master', sceneId: s3.id })).status, 403);
  // back together in the master
  const back = await gm.post(`${base}/live`, { action: 'recombine', keep: s2.id }); assert.equal(back.body.master, s2.id); assert.deepEqual(back.body.live, [s2.id]);
  // not split and everyone goes: the table simply moves
  const stairs = (await gm.post(`${base}/scenes/${s2.id}/props`, { x: 100, y: 100, kind: 'scenery', name: 'Stairs' })).body.prop; await gm.patch(`${base}/props/${stairs.id}`, { toScene: s3.id });
  const all = await gm.post(`${base}/props/${stairs.id}/travel`, { tokenIds: [tok1.id, tok2.id] }); assert.deepEqual(all.body.live, [s3.id]); assert.equal(all.body.split, false); assert.equal(all.body.master, s3.id);
});
