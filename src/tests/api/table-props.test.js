// v0.5.0 (homebrew package HB-08, HB-16): the Props layer. Placed copies are independent; players never receive a hidden prop, a GM note,
// unopened contents, or another player's undecided loot; a shown item goes to exactly one claimer; hazards roll on the server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique, makeTable, openSse, until } from './helpers.js';

let t; let T; let gm; let p1; let p2; let base; let crate; let trap; let sword;
const STOCK = [{ source: 'compendium', name: 'Healing Potion', qty: 2 }, { source: 'homebrew', name: 'Ink Vial', qty: 1 }];
before(async () => {
  t = await startApp(); T = await makeTable(t); gm = T.gm; p1 = T.ps[0]; p2 = T.ps[1]; base = T.base;
  await gm.patch(`/api/games/${T.gid}`, { settings: { homebrew: true } });
  const mk = async (body) => { const r = await gm.post('/api/homebrew', { vis: 'private', ...body }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.item; };
  crate = await mk({ kind: 'Prop', name: unique('Crate'), propKind: 'container', widthFt: 5, depthFt: 5, playerText: 'A nailed crate.', gmNote: 'The key is in room 2.', contents: STOCK });
  trap = await mk({ kind: 'Prop', name: unique('Dart trap'), propKind: 'hazard', startsHidden: true, trigger: { on: 'step', after: 'spent', action: { name: 'Darts', roll: { type: 'custom', toHit: true, hitStat: 'Nothing', hitBonus: 5, count: 1, die: 'd6', dmgStat: 'Nothing', damageType: 'Poison' } } } });
  sword = await mk({ kind: 'Equipment', name: unique('Odd Sword'), category: 'weapon', slot: 'main_hand', burden: 2, scatter: true, mapSizeFt: 3 });
  for (const [i, p] of [p1, p2].entries()) { const r = await p.c.post(`${base}/scenes/${T.sid}/tokens`, { name: 'x', x: 100 + i * 40, y: 100, characterId: p.char.id }); assert.equal(r.status, 200, JSON.stringify(r.body)); }
});
after(async () => { await t.stop(); });
const place = (entryId, over = {}) => gm.post(`${base}/scenes/${T.sid}/props`, { x: 100, y: 100, entryId, ...over });
const propsOf = async (c) => (await c.get(`${base}/scenes/${T.sid}/props`)).body.props;

test('only the GM places; the copy takes its settings from the entry; a player never gets the GM note or the contents', async () => {
  assert.equal((await p1.c.post(`${base}/scenes/${T.sid}/props`, { x: 100, y: 100, entryId: crate.id })).status, 403);
  assert.equal((await place('hb_nope')).status, 400);
  const mon = (await gm.post('/api/homebrew', { kind: 'Monster', name: unique('M'), vis: 'private' })).body.item; assert.equal((await place(mon.id)).status, 400);
  const r = await place(crate.id); assert.equal(r.status, 200, JSON.stringify(r.body)); const g = r.body.prop;
  assert.equal(g.kind, 'container'); assert.equal(g.contents.length, 2); assert.equal(g.gmNote, 'The key is in room 2.'); assert.equal(g.edited, false);
  const seen = (await propsOf(p1.c)).find((x) => x.id === g.id); assert.ok(seen);
  for (const k of ['contents', 'stock', 'gmNote', 'hidden', 'log', 'trigger', 'playerText']) assert.equal(seen[k], undefined, `${k} is not sent to a player`);
  const snap = (await p1.c.get(base)).body.scenes[0].props.find((x) => x.id === g.id); assert.ok(snap && snap.contents === undefined);
  assert.equal(JSON.stringify((await p1.c.get(base)).body).includes('room 2'), false);
});

test('two copies of one crate have independent contents, an edit marks the copy, and reset brings the stock back', async () => {
  const a = (await place(crate.id)).body.prop; const b = (await place(crate.id, { x: 400, y: 400 })).body.prop;
  const e = await gm.patch(`${base}/props/${a.id}`, { contents: [{ source: 'compendium', name: 'Rope', qty: 1 }], rot: 90, widthFt: 10 });
  assert.equal(e.status, 200); assert.equal(e.body.prop.edited, true); assert.equal(e.body.prop.rot, 90); assert.equal(e.body.prop.w, 10);
  assert.equal((await propsOf(gm)).find((x) => x.id === b.id).contents.length, 2);
  assert.equal((await gm.get('/api/homebrew')).body.items.find((x) => x.id === crate.id).contents.length, 2, 'the entry is untouched');
  const back = await gm.post(`${base}/props/${a.id}/reset`); assert.equal(back.body.prop.edited, false); assert.equal(back.body.prop.contents.length, 2);
  assert.equal((await p1.c.patch(`${base}/props/${a.id}`, { rot: 10 })).status, 403);
  assert.equal((await gm.del(`${base}/props/${b.id}`)).status, 200); assert.equal((await gm.del(`${base}/props/${a.id}`)).status, 200);
});

test('a hidden prop is not sent to players at all, in the list or on the event stream, and cannot be used', async () => {
  const sse = await openSse(p1.c, `${base}/events`);
  const h = (await place(crate.id, { hidden: true })).body.prop;
  assert.equal((await propsOf(p1.c)).some((x) => x.id === h.id), false);
  assert.equal((await p1.c.post(`${base}/props/${h.id}/use`)).status, 404);
  await gm.patch(`${base}/props/${h.id}`, { name: 'Secret cache' });
  const shown = (await place(crate.id, { x: 300, y: 300 })).body.prop;
  await until(() => sse.raw.includes(shown.id));
  assert.equal(sse.raw.includes(h.id), false, 'no byte about the hidden prop reached the player'); assert.equal(sse.raw.includes('Secret cache'), false);
  sse.abort(); await gm.del(`${base}/props/${h.id}`); await gm.del(`${base}/props/${shown.id}`);
});

test('reach: from too far a player only reads the card; beside it the crate opens for them alone', async () => {
  const far = (await place(crate.id, { x: 900, y: 600 })).body.prop;
  const r = await p1.c.post(`${base}/props/${far.id}/use`); assert.equal(r.status, 200); assert.equal(r.body.tooFar, true); assert.equal(r.body.card.text, 'A nailed crate.'); assert.equal(r.body.prop, undefined);
  await gm.del(`${base}/props/${far.id}`);
  const near = (await place(crate.id)).body.prop;
  await gm.patch(`${base}/props/${near.id}`, { locked: true });
  assert.equal((await p1.c.post(`${base}/props/${near.id}/use`)).body.locked, true);
  await gm.patch(`${base}/props/${near.id}`, { locked: false });
  const sse2 = await openSse(p2.c, `${base}/events`);
  const o = await p1.c.post(`${base}/props/${near.id}/use`); assert.equal(o.body.opened, true);
  assert.deepEqual(o.body.prop.loot.map((l) => [l.name, l.qty, l.status, l.mine]), [['Healing Potion', 2, 'private', true], ['Ink Vial', 1, 'private', true]]);
  assert.deepEqual((await propsOf(p2.c)).find((x) => x.id === near.id).loot, [], 'the other player sees nothing before it is shown');
  assert.equal((await propsOf(gm)).find((x) => x.id === near.id).loot.length, 2, 'the GM sees all of it');
  const [potion, vial] = o.body.prop.loot;
  assert.equal((await p2.c.post(`${base}/props/${near.id}/loot`, { key: potion.key, choice: 'take' })).status, 404, 'an unshown item does not exist for anyone else');
  assert.equal((await p2.c.post(`${base}/props/${near.id}/loot`, { key: potion.key, choice: 'claim' })).status, 404);
  // take one
  const took = await p1.c.post(`${base}/props/${near.id}/loot`, { key: potion.key, choice: 'take' }); assert.equal(took.status, 200);
  const inv1 = (await p1.c.get(`/api/characters/${p1.char.id}`)).body.character.inv; assert.equal(inv1.find((i) => i.name === 'Healing Potion').qty, 2);
  assert.equal((await p1.c.post(`${base}/props/${near.id}/loot`, { key: potion.key, choice: 'take' })).status, 409);
  // show one; both players claim at once; exactly one wins
  assert.equal((await p1.c.post(`${base}/props/${near.id}/loot`, { key: vial.key, choice: 'show' })).status, 200);
  assert.equal(sse2.raw.includes('private'), false, 'no undecided loot on the other player\'s stream');
  const seen2 = (await propsOf(p2.c)).find((x) => x.id === near.id).loot; assert.deepEqual(seen2.map((l) => [l.name, l.status]), [['Healing Potion', 'taken'], ['Ink Vial', 'shown']]);
  const [c1, c2] = await Promise.all([p1.c.post(`${base}/props/${near.id}/loot`, { key: vial.key, choice: 'claim' }), p2.c.post(`${base}/props/${near.id}/loot`, { key: vial.key, choice: 'claim' })]);
  assert.deepEqual([c1.status, c2.status].sort(), [200, 409]);
  // opened and empty: clicking again says so
  assert.equal((await p2.c.post(`${base}/props/${near.id}/use`)).body.empty, true);
  sse2.abort(); await gm.del(`${base}/props/${near.id}`);
});

test('a step hazard stays hidden until a token ends its move on it; then it rolls once, shows itself and is spent', async () => {
  const z = (await place(trap.id, { x: 620, y: 420 })).body.prop; assert.equal(z.hidden, true); assert.equal(z.trigger.on, 'step');
  assert.equal((await propsOf(p1.c)).some((x) => x.id === z.id), false);
  const tok = (await gm.get(base)).body.scenes[0].tokens.find((x) => x.characterId === p1.char.id);
  assert.equal((await p1.c.patch(`${base}/tokens/${tok.id}`, { x: 620, y: 420 })).status, 200);
  const after = (await propsOf(gm)).find((x) => x.id === z.id); assert.equal(after.spent, true); assert.equal(after.hidden, false);
  assert.ok((await propsOf(p1.c)).some((x) => x.id === z.id), 'a sprung trap is visible');
  await p1.c.patch(`${base}/tokens/${tok.id}`, { x: 100, y: 100 }); await p1.c.patch(`${base}/tokens/${tok.id}`, { x: 620, y: 420 });
  assert.equal((await propsOf(gm)).find((x) => x.id === z.id).log.filter((l) => l.did === 'triggered').length, 1, 'spent: it does not go off twice');
  const again = await gm.post(`${base}/props/${z.id}/trigger`); assert.equal(again.status, 200); assert.equal(again.body.messages.length, 3); assert.equal(again.body.messages[1].roll.formula, '1d20+5');
  assert.equal((await p1.c.post(`${base}/props/${z.id}/trigger`)).status, 403);
  await p1.c.patch(`${base}/tokens/${tok.id}`, { x: 100, y: 100 }); await gm.del(`${base}/props/${z.id}`);
});

test('equipment its maker allows on the map is picked up by the first player beside it; other equipment cannot be placed', async () => {
  const s = (await place(sword.id)).body.prop; assert.equal(s.kind, 'item'); assert.equal(s.w, 3);
  const r = await p2.c.post(`${base}/props/${s.id}/use`); assert.equal(r.body.picked, true);
  assert.ok((await p2.c.get(`/api/characters/${p2.char.id}`)).body.character.inv.some((i) => i.name === sword.name && i.burden === 2));
  assert.equal((await propsOf(gm)).some((x) => x.id === s.id), false);
  const plain = (await gm.post('/api/homebrew', { kind: 'Equipment', name: unique('Kept'), vis: 'private', category: 'gear', slot: 'none' })).body.item;
  assert.equal((await place(plain.id)).status, 400);
  const bare = await gm.post(`${base}/scenes/${T.sid}/props`, { x: 50, y: 50, name: 'Barrel', kind: 'scenery' }); assert.equal(bare.status, 200); assert.equal(bare.body.prop.ref, null);
});
