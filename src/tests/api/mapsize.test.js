// Per-scene map size (v0.3.2): a GM can make a scene anything from 6 by 6 to 160 by 160 and resize it live. Fog keeps its shape,
// nothing is left off the map after a shrink, saves remember their size, and only the GM may change it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, makeTable } from './helpers.js';
import { resizeFog } from '../../server/routes/table/index.js';
const fogOf = async (T, sid) => (await T.gm.get(T.base)).body.scenes.find((x) => x.id === sid).fog;

test('resizeFog keeps the shared top-left area row by row and fills new cells', () => {
  //  3 by 2:  110 / 011
  assert.equal(resizeFog('110011', 3, 2, 4, 3), '1100' + '0110' + '0000');
  assert.equal(resizeFog('110011', 3, 2, 2, 1), '11');
  assert.equal(resizeFog('110011', 3, 2, 2, 3, '1'), '11' + '01' + '11');
  assert.equal(resizeFog('110011', 3, 2, 3, 2), '110011');
  assert.equal(resizeFog('', 32, 20, 6, 6).length, 36);
});

test('scenes are 32 by 20 unless told otherwise, and accept 6 by 6 up to 160 by 160 only', async () => {
  const t = await startApp();
  try {
    const T = await makeTable(t);
    const snap = (await T.gm.get(T.base)).body;
    assert.equal(snap.scenes[0].cols, 32); assert.equal(snap.scenes[0].rows, 20); assert.equal(snap.scenes[0].fog.length, 640);
    const small = (await T.gm.post(`${T.base}/scenes`, { name: 'Closet', cols: 6, rows: 6 })).body.scene;
    assert.equal(small.cols, 6); assert.equal(small.fog.length, 36);
    const huge = (await T.gm.post(`${T.base}/scenes`, { name: 'Battlefield', cols: 160, rows: 160, cell: 120 })).body.scene;
    assert.equal(huge.fog.length, 25600);
    for (const bad of [{ cols: 5 }, { rows: 161 }, { cols: 12.5 }, { cols: '40' }]) assert.equal((await T.gm.post(`${T.base}/scenes`, { name: 'Bad', ...bad })).status, 400, JSON.stringify(bad));
    // The far corner of the largest map at the largest cell size is a legal place for a token, and one step past it is not.
    assert.equal((await T.gm.post(`${T.base}/scenes/${huge.id}/tokens`, { name: 'Far guard', npc: true, x: 19200, y: 19200 })).status, 200);
    assert.equal((await T.gm.post(`${T.base}/scenes/${huge.id}/tokens`, { name: 'Too far', npc: true, x: 19201, y: 10 })).status, 400);
    assert.equal((await T.gm.post(`${T.base}/scenes/${small.id}/tokens`, { name: 'Outside', npc: true, x: 241, y: 10 })).status, 400, 'a 6 by 6 map at 40 px is 240 px wide');
    // Fog cells are checked against this scene's own size, and the whole 160 by 160 map can be set in one request.
    assert.equal((await T.gm.put(`${T.base}/scenes/${small.id}/fog`, { op: 'set', cells: [[6, 0]], value: true })).status, 400);
    assert.equal((await T.gm.put(`${T.base}/scenes/${small.id}/fog`, { op: 'set', cells: [[5, 5]], value: true })).status, 200);
    assert.equal(await fogOf(T, small.id), '0'.repeat(35) + '1');
    const all = []; for (let y = 0; y < 160; y++) for (let x = 0; x < 160; x++) all.push([x, y]);
    const full = await T.gm.put(`${T.base}/scenes/${huge.id}/fog`, { op: 'set', cells: all, value: true });
    assert.equal(full.status, 200, full.text.slice(0, 200)); assert.equal(await fogOf(T, huge.id), '1'.repeat(25600));
    await T.gm.put(`${T.base}/scenes/${huge.id}/fog`, { op: 'all', value: false });
    assert.equal(await fogOf(T, huge.id), '0'.repeat(25600));
    // A copy keeps the size.
    const copy = (await T.gm.post(`${T.base}/scenes/${small.id}/duplicate`, {})).body.scene;
    assert.equal(copy.cols, 6); assert.equal(copy.rows, 6); assert.equal(copy.fog, '0'.repeat(35) + '1');
  } finally { await t.stop(); }
});

test('resizing live keeps the fog shape, pulls tokens and the spawn point back onto a smaller map, and tells every seat', async () => {
  const t = await startApp();
  try {
    const T = await makeTable(t); const sid = T.sid; const sc = `${T.base}/scenes/${sid}`;
    await T.gm.put(`${sc}/fog`, { op: 'set', cells: [[0, 0], [1, 1], [31, 19]], value: true });
    await T.gm.patch(sc, { spawn: { x: 1200, y: 780 } });
    const far = (await T.gm.post(`${sc}/tokens`, { name: 'Far guard', npc: true, x: 1270, y: 790 })).body.token;
    const near = (await T.gm.post(`${sc}/tokens`, { name: 'Near guard', npc: true, x: 100, y: 100 })).body.token;
    assert.equal((await T.ps[0].c.patch(sc, { cols: 10 })).status, 403, 'a player cannot resize the map');
    assert.equal((await T.spec.patch(sc, { cols: 10 })).status, 403);
    // Shrink to 10 by 8: only the top-left survives.
    const small = (await T.gm.patch(sc, { cols: 10, rows: 8 })).body.scene;
    assert.equal(small.cols, 10); assert.equal(small.rows, 8); assert.equal(small.fog.length, 80);
    assert.equal(small.fog[0], '1'); assert.equal(small.fog[1 * 10 + 1], '1'); assert.equal(small.fog.split('1').length - 1, 2);
    assert.deepEqual(small.spawn, { x: 400, y: 320 });
    const tk = (id) => small.tokens.find((x) => x.id === id);
    assert.deepEqual([tk(far.id).x, tk(far.id).y], [400, 320]); assert.deepEqual([tk(near.id).x, tk(near.id).y], [100, 100]);
    // A player's own snapshot has the new size too.
    const pv = (await T.ps[0].c.get(T.base)).body.scenes.find((x) => x.id === sid);
    assert.equal(pv.cols, 10); assert.equal(pv.fog.length, 80);
    // Grow to 40 by 30: the kept fog stays where it was and the new cells are clear.
    const big = (await T.gm.patch(sc, { cols: 40, rows: 30 })).body.scene;
    assert.equal(big.fog.length, 1200); assert.equal(big.fog[0], '1'); assert.equal(big.fog[1 * 40 + 1], '1'); assert.equal(big.fog.split('1').length - 1, 2);
    // Changing only the cell size also keeps tokens on the map.
    await T.gm.patch(`${T.base}/tokens/${near.id}`, { x: 1500, y: 1100 });
    const tight = (await T.gm.patch(sc, { cell: 20 })).body.scene;
    assert.deepEqual([tight.tokens.find((x) => x.id === near.id).x, tight.tokens.find((x) => x.id === near.id).y], [800, 600]);
    // Renaming does not disturb the size or the fog.
    const renamed = (await T.gm.patch(sc, { name: 'Renamed' })).body.scene;
    assert.equal(renamed.cols, 40); assert.equal(renamed.fog, tight.fog);
  } finally { await t.stop(); }
});

test('a save remembers its map size, and a save from before map sizes restores as 32 by 20', async () => {
  const t = await startApp();
  try {
    const T = await makeTable(t); const sc = `${T.base}/scenes/${T.sid}`;
    await T.gm.patch(sc, { cols: 12, rows: 9 });
    await T.gm.put(`${sc}/fog`, { op: 'set', cells: [[11, 8]], value: true });
    const sv = (await T.gm.post(`${sc}/saves`, { name: 'Small room' })).body.save;
    const big = (await T.gm.patch(sc, { cols: 60, rows: 40 })).body.scene;
    assert.equal(big.fog.length, 2400);
    const placed = await T.ps[0].c.post(`${sc}/tokens`, { characterId: T.ps[0].char.id, x: 2000, y: 1500 });
    assert.equal(placed.status, 200, placed.text.slice(0, 200)); const mine = placed.body.token;
    assert.equal((await T.gm.post(`${sc}/saves/${sv.id}/restore`, {})).status, 200);
    const back = (await T.gm.get(T.base)).body.scenes.find((x) => x.id === T.sid);
    assert.equal(back.cols, 12); assert.equal(back.rows, 9); assert.equal(back.fog.length, 108); assert.equal(back.fog[8 * 12 + 11], '1');
    const pulled = back.tokens.find((x) => x.id === mine.id);
    assert.deepEqual([pulled.x, pulled.y], [480, 360], 'the player token is pulled back onto the restored map');
    // A save written before this version has no size in it.
    const row = t.app.db.get('SELECT saves FROM table_scenes WHERE id = ?', T.sid); const saves = JSON.parse(row.saves);
    saves.push({ id: 'sv_legacy', name: 'Old save', at: new Date().toISOString(), snap: { fog: '1' + '0'.repeat(639), marks: [], tokens: [] } });
    t.app.db.run('UPDATE table_scenes SET saves = ? WHERE id = ?', JSON.stringify(saves), T.sid);
    assert.equal((await T.gm.post(`${sc}/saves/sv_legacy/restore`, {})).status, 200);
    const old = (await T.gm.get(T.base)).body.scenes.find((x) => x.id === T.sid);
    assert.equal(old.cols, 32); assert.equal(old.rows, 20); assert.equal(old.fog.length, 640); assert.equal(old.fog[0], '1');
  } finally { await t.stop(); }
});

test('a hidden creature stays hidden from players through a resize', async () => {
  const t = await startApp();
  try {
    const T = await makeTable(t); const sc = `${T.base}/scenes/${T.sid}`;
    await T.gm.put(`${sc}/fog`, { op: 'set', cells: [[2, 2]], value: true });
    await T.gm.post(`${sc}/tokens`, { name: 'Lurker in fog', npc: true, x: 100, y: 100 });
    await T.gm.patch(sc, { cols: 50, rows: 50 });
    const pv = JSON.stringify((await T.ps[0].c.get(T.base)).body);
    assert.ok(!pv.includes('Lurker in fog'));
    await T.gm.patch(sc, { cols: 6, rows: 6 });
    assert.ok(!JSON.stringify((await T.ps[0].c.get(T.base)).body).includes('Lurker in fog'));
  } finally { await t.stop(); }
});
