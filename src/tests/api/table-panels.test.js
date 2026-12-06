// The Open Map table (v0.4.0), server side: the GM's Table rules (stored in the game's settings and enforced here), each person's own
// panel arrangement per table, the GM's starting layout for players, and the Look and Accessibility preferences on the account.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, makeTable } from './helpers.js';

let t; let T;
before(async () => { t = await startApp(); T = await makeTable(t); });
after(async () => { await t.stop(); });

test('Table rules: defaults, GM-only changes, and every member is told them', async () => {
  const g = (await T.gm.get(`/api/games/${T.gid}`)).body.game;
  assert.deepEqual({ draw: g.settings.draw, trade: g.settings.trade, monsterHp: g.settings.monsterHp, rollsHidden: g.settings.rollsHidden, weight: g.settings.weight },
    { draw: true, trade: true, monsterHp: 'hidden', rollsHidden: true, weight: true });
  assert.equal((await T.ps[0].c.patch(`/api/games/${T.gid}`, { settings: { draw: false } })).status, 403, 'players cannot change the rules');
  assert.equal((await T.gm.patch(`/api/games/${T.gid}`, { settings: { monsterHp: 'everything' } })).status, 400);
  assert.equal((await T.gm.patch(`/api/games/${T.gid}`, { settings: { rollsHidden: false } })).status, 200);
  for (const c of [T.gm, T.ps[0].c, T.spec]) assert.equal((await c.get(T.base)).body.rules.rollsHidden, false);
  await T.gm.patch(`/api/games/${T.gid}`, { settings: { rollsHidden: true } });
});

test('players may draw unless the GM turns it off; the GM always may', async () => {
  const mark = { kind: 'line', pts: [[10, 10], [60, 60]], color: '#dfb858', w: 3 };
  const url = `${T.base}/scenes/${T.sid}/marks`;
  assert.equal((await T.ps[0].c.post(url, mark)).status, 200);
  await T.gm.patch(`/api/games/${T.gid}`, { settings: { draw: false } });
  const no = await T.ps[0].c.post(url, mark); assert.equal(no.status, 403); assert.equal(no.body.error.code, 'drawing_off');
  assert.equal((await T.gm.post(url, mark)).status, 200);
  await T.gm.patch(`/api/games/${T.gid}`, { settings: { draw: true } });
});

test('players may trade items unless the GM turns it off', async () => {
  const [a, b] = T.ps;
  await T.gm.post(`${T.base}/characters/${a.char.id}/items`, { item: 'Rope', qty: 2 }).catch(() => {});
  const give = () => a.c.post(`${T.base}/characters/${a.char.id}/give`, { itemIndex: 0, toCharacterId: b.char.id });
  await T.gm.patch(`/api/games/${T.gid}`, { settings: { trade: false } });
  const no = await give(); assert.equal(no.status, 403); assert.equal(no.body.error.code, 'trade_off');
  await T.gm.patch(`/api/games/${T.gid}`, { settings: { trade: true } });
  assert.notEqual((await give()).body?.error?.code, 'trade_off');
});

test('monster health: hidden by default, a rounded bar, or the numbers', async () => {
  const tok = (await T.gm.post(`${T.base}/scenes/${T.sid}/tokens`, { name: 'Ogre', x: 200, y: 200, npc: true, hp: 17, max: 38 })).body.token;
  const seen = async () => (await T.ps[0].c.get(T.base)).body.scenes.flatMap((s) => s.tokens).find((x) => x.id === tok.id);
  let s = await seen(); assert.equal(s.hp, undefined); assert.equal(s.hpPct, undefined);
  await T.gm.patch(`/api/games/${T.gid}`, { settings: { monsterHp: 'bar' } });
  s = await seen(); assert.equal(s.hp, undefined); assert.equal(s.max, undefined); assert.equal(s.hpPct, 40, '17 of 38 is 45%, shown to the nearest 10');
  await T.gm.patch(`/api/games/${T.gid}`, { settings: { monsterHp: 'numbers' } });
  s = await seen(); assert.deepEqual([s.hp, s.max], [17, 38]);
  const gmView = (await T.gm.get(T.base)).body.scenes.flatMap((x) => x.tokens).find((x) => x.id === tok.id); assert.deepEqual([gmView.hp, gmView.max], [17, 38]);
  await T.gm.patch(`/api/games/${T.gid}`, { settings: { monsterHp: 'hidden' } });
});

test('each person keeps their own layout per table, and the GM can set the players\' starting layout', async () => {
  const mine = `${T.base}/my-layout`;
  assert.equal((await T.ps[0].c.get(mine)).body.layout, null);
  const lay = { preset: 'custom', lock: true, panels: { tools: { open: true, x: 14, y: 66, w: 64, h: 480, ax: 'l', ay: 't' }, chat: { open: true, x: 14, y: 64, w: 340, h: 700, ax: 'r', ay: 't' } } };
  const put = await T.ps[0].c.put(mine, { layout: lay }); assert.equal(put.status, 200, put.text);
  assert.deepEqual((await T.ps[0].c.get(mine)).body.layout.panels.tools, lay.panels.tools);
  assert.equal((await T.ps[0].c.get(T.base)).body.myLayout.lock, true, 'it comes with the table');
  assert.equal((await T.ps[1].c.get(mine)).body.layout, null, 'another player has their own');
  assert.equal((await T.spec.put(mine, { layout: { panels: { chat: { open: true } } } })).status, 200, 'spectators may arrange theirs too');
  assert.equal((await T.ps[0].c.put(mine, { layout: { panels: { teleporter: {} } } })).status, 400, 'only known panels');
  assert.equal((await T.ps[0].c.put(mine, { layout: { panels: { chat: { w: 'wide' } } } })).status, 400);
  assert.equal((await T.ps[0].c.put(mine, { layout: { theme: 'pink' } })).status, 400);
  assert.ok([403, 404].includes((await T.outsider.get(mine)).status), 'someone not at the table cannot read it');
  assert.equal((await T.ps[0].c.del(mine)).status, 200); assert.equal((await T.ps[0].c.get(mine)).body.layout, null);
  // the GM's starting layout
  assert.equal((await T.ps[0].c.put(`/api/games/${T.gid}/table-layout`, { layout: { panels: {} } })).status, 403);
  const gl = await T.gm.put(`/api/games/${T.gid}/table-layout`, { layout: { preset: 'classic', panels: { chat: { open: true, x: 20, y: 70, w: 360, h: 600, ax: 'r', ay: 't' } } } });
  assert.equal(gl.status, 200, gl.text);
  assert.equal((await T.ps[1].c.get(T.base)).body.layout.panels.chat.w, 360);
});

test('Look and Accessibility are saved on the account', async () => {
  const r = await T.ps[0].c.put('/api/me/prefs', { table: { frame: 'D', panel: '#1f1311', trim: '#c9ced6', alpha: 80, cb: 'rg', shapes: true, stillBg: true } });
  assert.equal(r.status, 200, r.text); assert.deepEqual(r.body.prefs.table, { frame: 'D', panel: '#1f1311', trim: '#c9ced6', alpha: 80, cb: 'rg', shapes: true, stillBg: true });
  const part = await T.ps[0].c.put('/api/me/prefs', { table: { alpha: 60 } }); assert.equal(part.body.prefs.table.frame, 'D', 'a partial change keeps the rest');
  for (const bad of [{ frame: 'F' }, { panel: 'red' }, { alpha: 10 }, { cb: 'pink' }]) assert.equal((await T.ps[0].c.put('/api/me/prefs', { table: bad })).status, 400, JSON.stringify(bad));
  assert.equal((await T.ps[1].c.get('/api/me')).body.user.prefs.table.frame, 'A', 'defaults for everyone else');
});
