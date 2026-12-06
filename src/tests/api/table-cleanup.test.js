// v0.5.6 hardening: when a scene, a prop or a character goes, nothing at the table is left pointing at it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, makeTable, openSse, until } from './helpers.js';

let t; let T; let gm; let p1; let base; let sid;
before(async () => { t = await startApp(); T = await makeTable(t); gm = T.gm; p1 = T.ps[0]; base = T.base; sid = T.sid; });
after(async () => { await t.stop(); });
const props = async (s = sid) => (await gm.get(`${base}/scenes/${s}/props`)).body.props;

test('deleting a scene: load zones and props that led to it are cleared, a player token in it follows the party, the GM is told', async () => {
  const cellar = (await gm.post(`${base}/scenes`, { name: 'Cellar' })).body.scene;
  await gm.post(`${base}/expedition/links`, { from: sid, to: cellar.id, via: 'zone' }); await gm.post(`${base}/expedition/links`, { from: sid, to: cellar.id, via: 'prop' });
  const door = (await props()).find((p) => p.toScene === cellar.id); assert.ok(door);
  const tok = (await p1.c.post(`${base}/scenes/${sid}/tokens`, { name: 'a', x: 80, y: 80, characterId: p1.char.id })).body.token;
  await t.app.db.run('UPDATE table_tokens SET scene_id = ? WHERE id = ?', cellar.id, tok.id);   // a token left behind in a scene that is not live
  const sse = await openSse(gm, `${base}/events`);
  assert.equal((await gm.del(`${base}/scenes/${cellar.id}`)).status, 200);
  await until(() => /"kind":"removed"/.test(sse.raw)); sse.abort();
  const snap = (await gm.get(base)).body; const s = snap.scenes.find((x) => x.id === sid);
  assert.equal(s.zones.length, 0, 'the load zone to the deleted scene is gone'); assert.equal((await props()).find((p) => p.id === door.id).toScene, '', 'the prop leads nowhere now');
  assert.ok(s.tokens.some((x) => x.id === tok.id), 'the player token moved to the live scene, not deleted');
  assert.equal((await gm.get(`${base}/expedition`)).body.scenes.find((x) => x.id === sid).links.length, 0);
});

test('deleting a prop, or picking one up: links from other props to it are removed in the same step', async () => {
  const mk = async (o) => (await gm.post(`${base}/scenes/${sid}/props`, { x: 100, y: 80, kind: 'scenery', ...o })).body.prop;
  const lever = await mk({ name: 'Lever' }); const a = await mk({ name: 'Door A', hidden: true }); const b = await mk({ name: 'Door B', hidden: true });
  await gm.patch(`${base}/props/${lever.id}`, { links: [{ to: a.id, do: 'reveal' }, { to: b.id, do: 'reveal' }] });
  assert.equal((await gm.del(`${base}/props/${a.id}`)).status, 200);
  assert.deepEqual((await props()).find((p) => p.id === lever.id).links, [{ to: b.id, do: 'reveal' }]);
  assert.equal((await p1.c.post(`${base}/props/${lever.id}/use`)).status, 200, 'using it still works with the one link left');
});

test('a character who falls: props forget what they found or tried, and their tokens leave every scene', async () => {
  const mk = async (o) => (await gm.post(`${base}/scenes/${sid}/props`, { x: 90, y: 80, kind: 'scenery', ...o })).body.prop;
  const cache = await mk({ name: 'Cache', hidden: true }); await gm.patch(`${base}/props/${cache.id}`, { find: { skill: 'Perception', dc: 1, within: 300 } });
  assert.equal((await p1.c.post(`${base}/scenes/${sid}/props/search`, { skill: 'Perception' })).body.found.length, 1);
  assert.equal((await props()).find((p) => p.id === cache.id).foundBy.length, 1);
  const dead = await gm.post(`${base}/characters/${p1.char.id}/confirm-death`, { confirmName: p1.char.name }); assert.equal(dead.status, 200, JSON.stringify(dead.body));
  assert.equal((await props()).find((p) => p.id === cache.id).foundBy.length, 0);
  assert.equal(t.app.db.get('SELECT data FROM table_props WHERE id = ?', cache.id).data.includes(p1.char.id), false, 'no trace of the character on the prop');
  assert.equal((await gm.get(base)).body.scenes.some((s) => s.tokens.some((x) => x.characterId === p1.char.id)), false);
});
