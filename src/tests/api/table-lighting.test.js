// v0.5.3: dynamic lighting at the table. The server decides, per viewer, what darkness hides: players are not sent monsters or props
// they cannot see. Light is shared by the party from whoever carries it; darkvision and nightvision are a character's own.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, makeTable, openSse, until } from './helpers.js';

let t; let T; let gm; let p1; let p2; let base; let tok1; let tok2; let orc;
const scene = async (c) => (await c.get(base)).body.scenes[0];
const sees = async (c, id) => (await scene(c)).tokens.some((x) => x.id === id);
const light = (l) => gm.patch(`${base}/scenes/${T.sid}`, { light: l });
before(async () => {
  t = await startApp(); T = await makeTable(t); gm = T.gm; p1 = T.ps[0]; p2 = T.ps[1]; base = T.base;
  // 40 px cells of 5 ft: 8 px to the foot
  tok1 = (await p1.c.post(`${base}/scenes/${T.sid}/tokens`, { name: 'a', x: 80, y: 80, characterId: p1.char.id })).body.token;
  tok2 = (await p2.c.post(`${base}/scenes/${T.sid}/tokens`, { name: 'b', x: 1000, y: 80, characterId: p2.char.id })).body.token;
  orc = (await gm.post(`${base}/scenes/${T.sid}/tokens`, { name: 'Orc', x: 240, y: 80, npc: true })).body.token;   // 20 ft from player one
});
after(async () => { await t.stop(); });

test('lighting is off until the GM turns it on; only the GM can; Day on the surface hides nothing', async () => {
  assert.deepEqual((await scene(p1.c)).light, { on: false, place: 'surface', sky: 'day' });
  assert.equal(await sees(p1.c, orc.id), true);
  assert.equal((await p1.c.patch(`${base}/scenes/${T.sid}`, { light: { on: true } })).status, 403);
  assert.equal((await light({ on: true, sky: 'dusk' })).status, 400);
  assert.equal((await light({ on: true })).status, 200); assert.equal(await sees(p1.c, orc.id), true, 'Day');
});

test('Night: a monster in the dark is not sent to players at all; the GM still gets it', async () => {
  assert.equal((await light({ sky: 'night' })).status, 200);
  assert.deepEqual((await scene(gm)).light, { on: true, place: 'surface', sky: 'night' }, 'a partial change keeps the rest');
  assert.equal(await sees(p1.c, orc.id), false); assert.equal(await sees(p2.c, orc.id), false); assert.equal(await sees(gm, orc.id), true);
  assert.equal(JSON.stringify((await p1.c.get(base)).body).includes(orc.id), false, 'not even its id');
  assert.ok((await scene(p1.c)).tokens.some((x) => x.id === tok2.id), 'the party\'s own tokens are always shown');
});

test('an equipped torch lights 30 feet for the whole party, from the one carrying it', async () => {
  const cid = p1.char.id; const give = await gm.post(`${base}/characters/${cid}/items`, { name: 'Torch', burden: 1 }).catch(() => null);
  let inv = (await p1.c.get(`/api/characters/${cid}`)).body.character.inv;
  if (!inv.some((i) => i.name === 'Torch')) { await t.app.db.run('UPDATE characters SET data = json_set(data, \'$.inv\', json(?)) WHERE id = ?', JSON.stringify([...inv, { name: 'Torch', qty: 1, burden: 1 }]), cid); inv = (await p1.c.get(`/api/characters/${cid}`)).body.character.inv; }
  void give; const idx = inv.findIndex((i) => i.name === 'Torch'); assert.ok(idx >= 0);
  assert.equal(await sees(p1.c, orc.id), false, 'a torch in the pack lights nothing');
  const sse = await openSse(p2.c, `${base}/events`);
  const eq = await p1.c.patch(`${base}/characters/${cid}/equip`, { index: idx, equip: true }); assert.equal(eq.status, 200, JSON.stringify(eq.body));
  assert.equal(await sees(p1.c, orc.id), true); assert.equal(await sees(p2.c, orc.id), true, 'the far player sees what the torch lights');
  await until(() => sse.raw.includes(orc.id)); sse.abort();   // and was told without asking
  const mine = (await scene(p1.c)).tokens.find((x) => x.id === tok1.id); assert.deepEqual(mine.light, { ft: 30 });
  assert.equal((await scene(gm)).tokens.find((x) => x.id === tok1.id).light.from, 'Torch');
  // the orc steps out of the light: 35 ft away
  await gm.patch(`${base}/tokens/${orc.id}`, { x: 80 + 35 * 8, y: 80 }); assert.equal(await sees(p2.c, orc.id), false);
  await gm.patch(`${base}/tokens/${orc.id}`, { x: 80 + 30 * 8, y: 80 }); assert.equal(await sees(p2.c, orc.id), true, 'exactly 30 feet is lit');
  // the carrier walks away and the light goes with them
  await p1.c.patch(`${base}/tokens/${tok1.id}`, { x: 80, y: 700 }); assert.equal(await sees(p2.c, orc.id), false);
  await p1.c.patch(`${base}/tokens/${tok1.id}`, { x: 80, y: 80 });
  await p1.c.patch(`${base}/characters/${cid}/equip`, { index: idx, equip: false }); assert.equal(await sees(p1.c, orc.id), false);
});

test('darkvision is a character\'s own: 60 feet for them, nothing for the rest; nightvision needs a weak moon or a light', async () => {
  await gm.patch(`${base}/tokens/${orc.id}`, { x: 240, y: 80 });
  assert.equal((await p1.c.patch(`${base}/tokens/${tok1.id}`, { darkvision: 60 })).status, 403, 'players do not set their own sight');
  assert.equal((await gm.patch(`${base}/tokens/${tok1.id}`, { darkvision: 60 })).status, 200);
  assert.equal(await sees(p1.c, orc.id), true); assert.equal(await sees(p2.c, orc.id), false);
  assert.deepEqual((await scene(p1.c)).tokens.find((x) => x.id === tok1.id).vis.set, { dark: 60, night: 0 });
  assert.equal((await scene(p2.c)).tokens.find((x) => x.id === tok1.id).vis, undefined, 'another player is not told');
  await gm.patch(`${base}/tokens/${tok1.id}`, { darkvision: 0, nightvision: 120 });
  assert.equal(await sees(p1.c, orc.id), false, 'Night with no moon and no light');
  await light({ sky: 'moon' }); assert.equal(await sees(p1.c, orc.id), true, 'Low Moonlight'); assert.equal(await sees(p2.c, orc.id), false);
  await gm.patch(`${base}/tokens/${tok1.id}`, { nightvision: 0 }); assert.equal(await sees(p1.c, orc.id), true, 'Low Moonlight: 30 ft for everyone, and the orc is 20 ft away');
  await gm.patch(`${base}/tokens/${orc.id}`, { x: 80 + 60 * 8, y: 80 }); assert.equal(await sees(p1.c, orc.id), false, '60 ft is past 30');
  await light({ sky: 'full' }); assert.equal(await sees(p1.c, orc.id), true, 'Full Moon: 90 ft'); assert.equal(await sees(p2.c, orc.id), true, 'player two is 55 ft from it');
  await gm.patch(`${base}/tokens/${orc.id}`, { x: 240, y: 80 }); await gm.patch(`${base}/tokens/${tok1.id}`, { nightvision: 120 });
  await light({ place: 'enclosed' }); assert.equal(await sees(p1.c, orc.id), false, 'the moon does not reach a cave');
  await gm.patch(`${base}/tokens/${tok1.id}`, { nightvision: 0 });
});

test('the GM can give any token a light by hand and douse it; a hidden token\'s light is not counted', async () => {
  await light({ place: 'enclosed' });
  const lamp = (await gm.post(`${base}/scenes/${T.sid}/tokens`, { name: 'Brazier', x: 280, y: 80, npc: true, lightFt: 20 })).body.token;
  assert.equal(await sees(p2.c, orc.id), true); assert.equal(await sees(p2.c, lamp.id), true);
  await gm.patch(`${base}/tokens/${lamp.id}`, { lightOn: false }); assert.equal(await sees(p2.c, orc.id), false);
  await gm.patch(`${base}/tokens/${lamp.id}`, { lightOn: true, hidden: true }); assert.equal(await sees(p2.c, orc.id), false, 'hidden: its light would give it away');
  await gm.del(`${base}/tokens/${lamp.id}`);
  assert.equal((await light({ unaided: 25 })).status, 400, 'the distance for bare eyes is the owner\'s rule, not a setting');
});

test('a prop in the dark is not sent either, and a lit prop is a light source', async () => {
  const crate = (await gm.post(`${base}/scenes/${T.sid}/props`, { x: 600, y: 600, name: 'Crate', kind: 'scenery' })).body.prop;
  const list = async (c) => (await c.get(`${base}/scenes/${T.sid}/props`)).body.props.map((x) => x.id);
  assert.equal((await list(p1.c)).includes(crate.id), false); assert.equal((await p1.c.post(`${base}/props/${crate.id}/use`)).status, 404);
  await light({ on: false }); assert.equal((await list(p1.c)).includes(crate.id), true);
  await light({ on: true });
});

test('homebrew equipment carries an illumination value: sent to a character and equipped, it lights that far', async () => {
  await light({ on: true, place: 'enclosed' }); await gm.patch(`${base}/tokens/${orc.id}`, { x: 80 + 45 * 8, y: 80 });   // 45 ft from player one
  const made = await gm.post('/api/homebrew', { kind: 'Equipment', name: 'Sunstone Lamp', vis: 'private', burden: 1, light: 50 }); assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.equal(made.body.item.light, 50);
  const sent = await gm.post(`${base}/characters/${p1.char.id}/items/addition`, { source: 'homebrew', id: made.body.item.id }); assert.equal(sent.status, 200);
  const idx = sent.body.inv.findIndex((i) => i.name === 'Sunstone Lamp'); assert.equal(sent.body.inv[idx].light, 50);
  assert.equal(await sees(p2.c, orc.id), false);
  assert.equal((await p1.c.patch(`${base}/characters/${p1.char.id}/equip`, { index: idx, equip: true })).status, 200);
  assert.equal(await sees(p2.c, orc.id), true); assert.deepEqual((await scene(p2.c)).tokens.find((x) => x.id === tok1.id).light, { ft: 50 });
});

test('an ability on the sheet gives its sight without the GM typing it', async () => {
  await light({ on: true, place: 'enclosed' }); await gm.patch(`${base}/tokens/${orc.id}`, { x: 1000 - 40 * 8, y: 80 });   // 40 ft from player two, 75 ft from player one's lamp
  assert.equal(await sees(p2.c, orc.id), false);
  const cid = p2.char.id; const abil = JSON.parse((await t.app.db.get('SELECT data FROM characters WHERE id = ?', cid)).data).abilities || [];
  await t.app.db.run("UPDATE characters SET data = json_set(data, '$.abilities', json(?)) WHERE id = ?", JSON.stringify([...abil, { id: 'dv', name: 'Darkvision (passive)', group: 'Passive' }]), cid);
  assert.equal(await sees(p2.c, orc.id), true); assert.equal((await scene(p2.c)).tokens.find((x) => x.id === tok2.id).vis.dark, 60);
});

test('cover and smoke: a prop that blocks sight hides what is beyond it, even by day; the GM switches it on the prop', async () => {
  await light({ on: true, place: 'surface', sky: 'day' }); await gm.patch(`${base}/tokens/${orc.id}`, { x: 80 + 40 * 8, y: 80 });   // 40 ft east of player one
  assert.equal(await sees(p1.c, orc.id), true);
  const smoke = (await gm.post(`${base}/scenes/${T.sid}/props`, { x: 80 + 20 * 8, y: 80, name: 'Smoke', kind: 'scenery' })).body.prop;
  assert.equal(await sees(p1.c, orc.id), true, 'a prop does not block sight until it is marked');
  const sse = await openSse(p1.c, `${base}/events`);
  assert.equal((await p1.c.patch(`${base}/props/${smoke.id}`, { blocksSight: true })).status, 403);
  const set = await gm.patch(`${base}/props/${smoke.id}`, { blocksSight: true, widthFt: 10, depthFt: 10 }); assert.equal(set.status, 200); assert.equal(set.body.prop.blocksSight, true);
  await until(() => /"kind":"light"/.test(sse.raw)); sse.abort();
  assert.equal(await sees(p1.c, orc.id), false, 'behind the smoke'); assert.equal(await sees(gm, orc.id), true);
  assert.ok((await p1.c.get(`${base}/scenes/${T.sid}/props`)).body.props.some((x) => x.id === smoke.id), 'the smoke itself is seen');
  await gm.patch(`${base}/tokens/${orc.id}`, { x: 80 + 40 * 8, y: 80 + 40 * 8 }); assert.equal(await sees(p1.c, orc.id), true, 'stepping out from behind it');
  await gm.patch(`${base}/tokens/${orc.id}`, { x: 80 + 40 * 8, y: 80 }); await gm.patch(`${base}/props/${smoke.id}`, { hidden: true }); assert.equal(await sees(p1.c, orc.id), true, 'a hidden prop blocks nothing');
  await light({ on: false });
});
