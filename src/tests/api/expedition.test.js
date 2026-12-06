// v0.5.5: the expedition planner. A named set of linked scenes the GM saves to their account, shares with friends, and loads into a table.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, makeTable } from './helpers.js';

let t; let T; let gm; let p1; let base; let sid;
const exp = async () => (await gm.get(`${base}/expedition`)).body;
before(async () => { t = await startApp(); T = await makeTable(t); gm = T.gm; p1 = T.ps[0]; base = T.base; sid = T.sid; });
after(async () => { await t.stop(); });

test('the expedition map: only the GM; scenes with the layers they use, never a progress count', async () => {
  assert.equal((await p1.c.get(`${base}/expedition`)).status, 403);
  const e = await exp(); assert.deepEqual(e.expedition, { id: null, name: '', vis: 'private', savedAt: null }); assert.equal(e.scenes.length, 1);
  assert.deepEqual(e.scenes[0].layers, { map: false, light: false, tokens: false, props: false, loot: false }); assert.equal(e.scenes[0].prepared, false); assert.equal(e.scenes[0].live, true);
  await gm.patch(`${base}/scenes/${sid}`, { light: { on: true, sky: 'night' } }); await gm.post(`${base}/scenes/${sid}/tokens`, { name: 'Orc', x: 80, y: 80, npc: true });
  const chest = (await gm.post(`${base}/scenes/${sid}/props`, { x: 100, y: 100, kind: 'container', name: 'Chest' })).body.prop;
  assert.deepEqual((await exp()).scenes[0].layers, { map: false, light: true, tokens: true, props: true, loot: false });
  await gm.patch(`${base}/props/${chest.id}`, { contents: [{ source: 'compendium', name: 'Torch', qty: 1 }] }); assert.equal((await exp()).scenes[0].layers.loot, true);
  // "Save scene": prepared at any time, whatever layers it uses; and its place on the expedition map
  assert.equal((await p1.c.patch(`${base}/expedition/scenes/${sid}`, { prepared: true })).status, 403);
  const s = (await gm.patch(`${base}/expedition/scenes/${sid}`, { prepared: true, mapx: 300, mapy: 120 })).body.scenes[0]; assert.equal(s.prepared, true); assert.equal(s.mapx, 300); assert.equal(s.mapy, 120);
  assert.equal(JSON.stringify(await exp()).includes('steps'), false);
});

test('linking scenes on the expedition map: a load zone or a prop, one way or both, to a scene or a new one; it waits to be placed', async () => {
  const cellar = (await gm.post(`${base}/scenes`, { name: 'Cellar' })).body.scene;
  assert.equal((await p1.c.post(`${base}/expedition/links`, { from: sid, to: cellar.id, via: 'zone' })).status, 403);
  assert.equal((await gm.post(`${base}/expedition/links`, { from: sid, to: sid, via: 'zone' })).status, 400);
  assert.equal((await gm.post(`${base}/expedition/links`, { from: sid, via: 'zone' })).status, 400, 'a scene or a new name');
  assert.equal((await gm.post(`${base}/expedition/links`, { from: sid, to: cellar.id, via: 'door' })).status, 400);
  let e = (await gm.post(`${base}/expedition/links`, { from: sid, to: cellar.id, via: 'zone', both: true })).body;
  const a = e.scenes.find((x) => x.id === sid), b = e.scenes.find((x) => x.id === cellar.id);
  assert.deepEqual(a.links.map((l) => [l.via, l.to, l.unplaced, l.label]), [['zone', cellar.id, true, 'To Cellar']]); assert.equal(b.links[0].to, sid, 'both ways');
  assert.equal(a.layers.map, true, 'the map layer is in use once it has a zone');
  // placed inside the scene: moving the zone clears the mark; it can be re-aimed, but not at its own scene
  const z = a.links[0]; assert.equal((await gm.patch(`${base}/expedition/zones/${z.id}`, { sceneId: sid, to: sid })).status, 400);
  assert.equal((await gm.patch(`${base}/expedition/zones/${z.id}`, { sceneId: sid, x: 200, y: 200 })).body.zone.unplaced, undefined);
  assert.equal((await exp()).scenes.find((x) => x.id === sid).links[0].unplaced, false);
  // a prop that leads to a brand new scene
  e = (await gm.post(`${base}/expedition/links`, { from: sid, newName: 'Hidden shrine', via: 'prop' })).body; const shrine = e.scenes.find((x) => x.name === 'Hidden shrine'); assert.ok(shrine); assert.equal(e.made, shrine.id);
  const link = e.scenes.find((x) => x.id === sid).links.find((l) => l.via === 'prop'); assert.deepEqual([link.to, link.label, link.unplaced], [shrine.id, 'Way to Hidden shrine', true]);
  const prop = (await gm.get(`${base}/scenes/${sid}/props`)).body.props.find((p) => p.id === link.id); assert.equal(prop.toScene, shrine.id); assert.equal(prop.unplaced, true);
  await gm.patch(`${base}/props/${prop.id}`, { x: 300, y: 300 }); assert.equal((await gm.get(`${base}/scenes/${sid}/props`)).body.props.find((p) => p.id === link.id).unplaced, false);
  // an existing load zone picks another plotted scene
  assert.equal((await gm.patch(`${base}/expedition/zones/${z.id}`, { sceneId: sid, to: shrine.id })).body.zone.to, shrine.id);
});

test('the scene tester: the scene exactly as a seat would be sent it', async () => {
  assert.equal((await p1.c.get(`${base}/expedition/preview/${sid}`)).status, 403);
  const hidden = (await gm.post(`${base}/scenes/${sid}/tokens`, { name: 'Lurker', x: 400, y: 400, npc: true, hidden: true })).body.token;
  const none = (await gm.get(`${base}/expedition/preview/${sid}`)).body; assert.equal(none.as, null); assert.equal(none.scene.light.sky, 'night');
  assert.equal(none.scene.tokens.some((x) => x.id === hidden.id), false); assert.equal(none.scene.tokens.some((x) => x.name === 'Orc'), false, 'night, nothing lit: a player sees no monster');
  assert.equal((await gm.get(`${base}/expedition/preview/${sid}?as=chr_nope`)).status, 404);
  const tok = (await p1.c.post(`${base}/scenes/${sid}/tokens`, { name: 'a', x: 90, y: 80, characterId: p1.char.id })).body.token; await gm.patch(`${base}/tokens/${tok.id}`, { darkvision: 60 });
  const as = (await gm.get(`${base}/expedition/preview/${sid}?as=${p1.char.id}`)).body; assert.equal(as.hasToken, true); assert.equal(as.scene.tokens.some((x) => x.name === 'Orc'), true, 'with darkvision the orc 1 ft away is seen');
  assert.equal(as.scene.tokens.some((x) => x.id === hidden.id), false);
});

test('an expedition is named and saved to the GM\'s account, shared with friends who save their own copy, and loaded as the active one', async () => {
  assert.equal((await gm.put(`${base}/expedition`, { name: '' })).status, 400); assert.equal((await p1.c.put(`${base}/expedition`, { name: 'x' })).status, 403);
  const saved = (await gm.put(`${base}/expedition`, { name: 'The road to the ruins' })).body; assert.ok(saved.expedition.id); assert.equal(saved.expedition.name, 'The road to the ruins');
  let lib = (await gm.get('/api/expeditions')).body; assert.equal(lib.mine.length, 1); assert.deepEqual([lib.mine[0].name, lib.mine[0].scenes, lib.mine[0].vis, lib.mine[0].mine], ['The road to the ruins', 3, 'private', true]);
  assert.equal(JSON.stringify(lib).includes('"data"'), false);
  assert.equal((await gm.put(`${base}/expedition`, { name: 'The road to the ruins' })).body.expedition.id, saved.expedition.id, 'saving again under the same name updates the same one');
  // v0.5.9: another name is another save; the first is left as it was; a name already taken by another save is refused
  const second = (await gm.put(`${base}/expedition`, { name: 'The long way round' })).body; assert.notEqual(second.expedition.id, saved.expedition.id); assert.equal(second.expedition.name, 'The long way round');
  assert.deepEqual((await gm.get('/api/expeditions')).body.mine.map((x) => x.name).sort(), ['The long way round', 'The road to the ruins']);
  const clash = await gm.put(`${base}/expedition`, { name: 'the road to the ruins' }); assert.equal(clash.status, 409); assert.equal(clash.body.error.code, 'name_taken');
  assert.equal((await gm.del(`/api/expeditions/${second.expedition.id}`)).status, 200);
  assert.equal((await gm.put(`${base}/expedition`, { name: 'The road to the ruins' })).status, 409, 'the table is on no saved expedition now, and that name belongs to a save: load it instead');
  assert.equal((await gm.post(`${base}/expedition/load`, { expeditionId: saved.expedition.id })).status, 200);
  for (const s of (await exp()).scenes.filter((x) => x.carried)) { const fresh = (await exp()).scenes.find((x) => !x.carried); await gm.post(`${base}/live`, { action: 'golive', sceneId: fresh.id }); void s; break; }
  // private: a friend does not see it; shared with friends: they do, and save their own copy; a stranger never does
  const friend = p1.c; const eid = saved.expedition.id;
  const now = Date.now(); for (const [a, b] of [[gm.user.id, p1.c.user.id], [p1.c.user.id, gm.user.id]]) await t.app.db.run('INSERT OR IGNORE INTO friends (user_id, friend_id, since) VALUES (?,?,?)', a, b, now);
  assert.equal((await friend.get('/api/expeditions')).body.friends.length, 0); assert.equal((await friend.post(`/api/expeditions/${eid}/copy`)).status, 404);
  assert.equal((await friend.patch(`/api/expeditions/${eid}`, { vis: 'friends' })).status, 404, 'only its owner shares it');
  assert.equal((await gm.patch(`/api/expeditions/${eid}`, { vis: 'everyone' })).status, 400); assert.equal((await gm.patch(`/api/expeditions/${eid}`, { vis: 'friends' })).body.expedition.vis, 'friends');
  const seen = (await friend.get('/api/expeditions')).body.friends; assert.equal(seen.length, 1); assert.equal(seen[0].mine, false); assert.ok(seen[0].owner);
  assert.equal((await T.ps[1].c.post(`/api/expeditions/${eid}/copy`)).status, 404, 'not a friend');
  const copy = (await friend.post(`/api/expeditions/${eid}/copy`)).body.expedition; assert.equal(copy.mine, true); assert.equal(copy.vis, 'private'); assert.notEqual(copy.id, eid);
  assert.equal((await friend.post(`${base}/expedition/load`, { expeditionId: copy.id })).status, 403, 'a player cannot load into the GM\'s table');
  assert.equal((await gm.post(`${base}/expedition/load`, { expeditionId: copy.id })).status, 404, 'the GM loads only their own');
  // a second expedition, then load the first back: the live scene stays until the GM takes a new one live
  assert.equal((await gm.post(`${base}/expedition/load`, { expeditionId: eid })).status, 409, 'already active');
  const mine2 = (await gm.post(`/api/expeditions/${eid}/copy`)).body.expedition; assert.equal(mine2.name, 'The road to the ruins copy');
  const before = (await gm.get(base)).body; const liveId = before.live[0];
  const loaded = await gm.post(`${base}/expedition/load`, { expeditionId: mine2.id }); assert.equal(loaded.status, 200, JSON.stringify(loaded.body));
  assert.equal(loaded.body.expedition.id, mine2.id); assert.equal(loaded.body.scenes.length, 4, 'three loaded, and the live one carried over');
  const carried = loaded.body.scenes.find((x) => x.carried); assert.equal(carried.id, liveId); assert.equal(carried.live, true);
  assert.deepEqual((await gm.get(base)).body.live, [liveId], 'still on the last scene');
  const fresh = loaded.body.scenes.filter((x) => !x.carried); assert.deepEqual(fresh.map((x) => x.name).sort(), ['Cellar', 'Hidden shrine', 'Scene 1'].sort());
  const first = fresh.find((x) => x.links.length >= 2); assert.ok(first, 'links came back, aimed at the new copies'); assert.ok(first.links.every((l) => fresh.some((x) => x.id === l.to)));
  assert.equal(first.prepared, true); assert.equal(first.layers.loot, true); assert.equal(first.mapx, 300);
  const props = (await gm.get(`${base}/scenes/${first.id}/props`)).body.props; assert.ok(props.find((p) => p.name === 'Chest').contents.length === 1);
  assert.equal((await gm.get(base)).body.scenes.find((x) => x.id === first.id).tokens.some((x) => x.name === 'Orc'), true); assert.equal((await gm.get(base)).body.scenes.find((x) => x.id === first.id).tokens.some((x) => !x.npc), false, 'player tokens are not part of an expedition');
  // the GM takes a scene of the new expedition live: the old scene goes, and the players follow
  assert.equal((await gm.post(`${base}/live`, { action: 'golive', sceneId: first.id })).status, 200);
  const after = await exp(); assert.equal(after.scenes.length, 3); assert.equal(after.scenes.some((x) => x.carried), false);
  assert.ok((await gm.get(base)).body.scenes.find((x) => x.id === first.id).tokens.some((x) => x.characterId === p1.char.id));
  // the one it replaced is still saved; deleting a saved one frees the table from it
  lib = (await gm.get('/api/expeditions')).body; assert.equal(lib.mine.length, 2);
  assert.equal((await friend.del(`/api/expeditions/${mine2.id}`)).status, 404); assert.equal((await gm.del(`/api/expeditions/${mine2.id}`)).status, 200);
  assert.equal((await exp()).expedition.id, null); assert.equal((await exp()).scenes.length, 3, 'the table keeps its working scenes');
});
