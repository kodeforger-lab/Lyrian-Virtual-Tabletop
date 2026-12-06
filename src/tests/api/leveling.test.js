// The level-up builder at a table: granted EXP and IP are the only budget, caps are 8 per class and 20 in total, the override never saves,
// a GM chooses free leveling or approval, and a sheet that runs ahead of its grants tells the GM.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, unique } from './helpers.js';
import * as B from '../../public/js/rules/build.js';

let t; let D;
before(async () => { t = await startApp(); D = (await t.client().get('/api/reference/builder')).body.data; });
after(async () => { await t.stop(); });

const clone = (o) => JSON.parse(JSON.stringify(o));
const T1 = () => D.classes.filter((c) => c.tier === 1 && (!c.req || !c.req.length)).map((c) => c.name);
const base = (over = {}) => ({
  ...B.emptyBuild(), game: 'lyrian', race: 'Human', hb: { main: 'Toughness', sub: 'Fitness' },
  main: { Power: 5, Focus: 4, Agility: 4, Toughness: 3 }, sub: { Fitness: 5, Cunning: 4, Reason: 3, Awareness: 2, Presence: 1 }, name: 'Test Hero',
  classes: [{ name: T1()[0], level: 2, picks: [], soul: '', picksDone: true }], ...over,
});
/** A GM with a public table, one player seated with a builder-made character, and the table in the lobby. */
async function table({ approve = false, build = base(), grant } = {}) {
  const gm = t.client(); await gm.signIn(unique('LvGm')); const g = (await gm.post('/api/games', { name: unique('Lv') })).body.game;
  await gm.patch(`/api/games/${g.id}`, { vis: 'public', open: true, settings: { approve } });
  const p = t.client(); await p.signIn(unique('LvPl')); await p.post(`/api/games/${g.id}/join`, {});
  const made = await p.post('/api/characters/build', { build });
  assert.equal(made.status, 200, made.text); const ch = made.body.character;
  assert.equal((await p.put(`/api/games/${g.id}/me/character`, { characterId: ch.id, saveMode: 'new' })).status, 200);
  if (grant) assert.equal((await gm.post(`/api/games/${g.id}/awards`, { characterId: ch.id, ...grant, note: 'test' })).status, 200);
  const ctx = async () => (await p.get(`/api/games/${g.id}/me/level-up`)).body;
  const sheet = async () => (await p.get(`/api/characters/${ch.id}`)).body.character;
  const notes = async (c) => (await c.get('/api/notifications')).body.notifications;
  return { gm, p, g, ch, ctx, sheet, notes };
}
const up = (b, n = 1, name = b.classes[0].name) => { const x = clone(b); x.classes.find((c) => c.name === name).level += n; return x; };

test('the level-up context: the saved build is the baseline, the wallet is the granted EXP and IP, and the caps are 8 and 20', async () => {
  const T = await table({ grant: { exp: 400, ip: 2 } });
  const c = await T.ctx();
  assert.equal(c.mode, 'build'); assert.deepEqual(c.caps, { perClass: 8, total: 20 });
  assert.equal(c.wallet.exp, 100 + 400, 'creation carry-over plus the grant'); assert.equal(c.wallet.ip, 2); assert.deepEqual(c.granted, { exp: 400, ip: 2 });
  assert.equal(c.base.classes[0].level, 2); assert.equal(c.base.override, false); assert.equal(c.pending, null); assert.equal(c.ahead, null);
  assert.equal(c.game.approve, false);
  assert.equal(D.rules.totalLevels, 20);
});

test('free leveling: a level-up inside the grants just happens, costs the right EXP, keeps hand edits, and unlocks the Lv 3 skill points', async () => {
  const T = await table({ grant: { exp: 400 } });
  await T.p.patch(`/api/characters/${T.ch.id}`, { traits: ['Hand-written trait'] });
  const c = await T.ctx(); const name = c.base.classes[0].name;
  const next = up(c.base); next.skills = { [`c:${name}`]: { Athletics: 5 } };
  const before = await T.sheet(); const r = await T.p.post(`/api/games/${T.g.id}/me/level-up`, { build: next });
  assert.equal(r.status, 200, r.text); assert.equal(r.body.approved, true);
  const after = await T.sheet();
  assert.equal(after.classes[0][1], 3); assert.equal(after.exp, before.exp - 100);
  assert.equal((after.skills.Athletics || 0) - (before.skills.Athletics || 0), 5, 'the new skill points land on the sheet');
  assert.ok(after.traits.includes('Hand-written trait'), 'a hand edit survives the level-up');
  assert.equal(after.build.classes[0].level, 3, 'the saved build moves forward, so the next level-up starts from here');
  assert.equal((await T.ctx()).ahead, null, 'a paid level-up never looks like an over-grant');
  // the same build again is no longer a level-up
  assert.equal((await T.p.post(`/api/games/${T.g.id}/me/level-up`, { build: next })).status, 400);
});

test('new classes cost their unlock EXP and 1 IP; without granted IP the server refuses', async () => {
  const T = await table({ grant: { exp: 600 } });
  const c = await T.ctx(); const next = clone(c.base); next.classes.push({ name: T1()[1], level: 1, picks: [], soul: '', picksDone: true });
  const no = await T.p.post(`/api/games/${T.g.id}/me/level-up`, { build: next });
  assert.equal(no.status, 400); assert.match(no.body.error.message, /IP/);
  await T.gm.post(`/api/games/${T.g.id}/awards`, { characterId: T.ch.id, ip: 1, note: 'ip' });
  const ok = await T.p.post(`/api/games/${T.g.id}/me/level-up`, { build: next }); assert.equal(ok.status, 200, ok.text);
  const s = await T.sheet(); assert.equal(s.classes.length, 2); assert.equal(s.ip, 0); assert.equal(s.exp, 700 - 100);
});

test('rules the server enforces: no override, locked choices stay, no lowering, EXP within the grant, 8 per class, 20 in total, no empty level-up', async () => {
  const T = await table({ grant: { exp: 100 } });
  const c = await T.ctx(); const post = (b) => T.p.post(`/api/games/${T.g.id}/me/level-up`, { build: b });
  const ov = up(c.base); ov.override = true; const a = await post(ov);
  assert.equal(a.status, 400); assert.match(a.body.error.message, /override/i); assert.equal((await T.sheet()).classes[0][1], 2, 'nothing saved');
  const stats = up(c.base); stats.main = { Power: 4, Focus: 5, Agility: 4, Toughness: 3 }; assert.equal((await post(stats)).status, 400, 'stats are locked');
  const bt = up(c.base); bt.bt = ['Light Sleeper']; assert.equal((await post(bt)).status, 400, 'breakthroughs are locked');
  const eq = up(c.base); eq.eq = [{ name: D.items[0].name, qty: 1 }]; assert.equal((await post(eq)).status, 400, 'equipment is locked');
  const low = clone(c.base); low.classes[0].level = 1; assert.equal((await post(low)).status, 400, 'levels cannot go down');
  assert.equal((await post(clone(c.base))).status, 400, 'nothing changed');
  const poor = await post(up(c.base, 3)); assert.equal(poor.status, 400); assert.match(poor.body.error.message, /300 EXP/);
  await T.gm.post(`/api/games/${T.g.id}/awards`, { characterId: T.ch.id, exp: 5000, ip: 20, note: 'lots' });
  const nine = clone(c.base); nine.classes[0].level = 9; assert.equal((await post(nine)).status, 400, 'a class tops out at 8');
  const many = clone(c.base); many.classes = [8, 8, 5].map((lv, i) => ({ name: T1()[i], level: lv, picks: [], soul: 'Power', picksDone: true }));
  const cap = await post(many); assert.equal(cap.status, 400); assert.ok(cap.body.error.details.some((d) => /capped at 20/.test(d.message)), cap.text);
  assert.equal((await T.p.post(`/api/games/${T.g.id}/me/level-up`, { build: up(c.base), levels: [{ name: 'x', to: 3 }] })).status, 400, 'a build level-up takes only a build');
  assert.equal((await T.p.post(`/api/games/${T.g.id}/me/level-up`, {})).status, 400);
  assert.equal((await T.p.post(`/api/games/${T.g.id}/me/level-up`, { build: up(c.base), extra: 1 })).status, 400, 'unknown fields are refused');
  assert.equal((await T.sheet()).classes[0][1], 2);
});

test('mastering a class to Lv 8 works; Lv 7 needs the Soul +1 main stat and applies it', async () => {
  const T = await table({ grant: { exp: 2000 } });
  const c = await T.ctx(); const next = up(c.base, 6); // 2 -> 8
  const lacks = await T.p.post(`/api/games/${T.g.id}/me/level-up`, { build: next }); assert.equal(lacks.status, 400); assert.match(lacks.body.error.message, /main stat/);
  next.classes[0].soul = 'Toughness'; const before = await T.sheet();
  const ok = await T.p.post(`/api/games/${T.g.id}/me/level-up`, { build: next }); assert.equal(ok.status, 200, ok.text);
  const s = await T.sheet(); assert.equal(s.classes[0][1], 8); assert.equal(s.main.Toughness, before.main.Toughness + 1); assert.equal(s.derived.HP, before.derived.HP + 10, 'derived stats follow the Soul stat');
  const again = up((await T.ctx()).base); assert.equal((await T.p.post(`/api/games/${T.g.id}/me/level-up`, { build: again })).status, 400, 'Lv 8 is mastered');
});

test('approval mode: the request waits, nothing is spent, one request at a time, the player can withdraw, the GM approves once', async () => {
  const T = await table({ approve: true, grant: { exp: 300 } });
  const c = await T.ctx(); assert.equal(c.game.approve, true); const next = up(c.base);
  const before = await T.sheet(); const r = await T.p.post(`/api/games/${T.g.id}/me/level-up`, { build: next });
  assert.equal(r.status, 200, r.text); assert.equal(r.body.approved, false); assert.equal(r.body.request.expCost, 100); assert.equal(r.body.request.summary.length, 1);
  assert.equal((await T.sheet()).exp, before.exp, 'nothing is spent yet'); assert.equal((await T.sheet()).classes[0][1], 2);
  assert.equal((await T.p.post(`/api/games/${T.g.id}/me/level-up`, { build: next })).status, 409, 'one request at a time');
  assert.equal((await T.ctx()).pending.id, r.body.request.id);
  assert.ok((await T.notes(T.gm)).some((n) => /asks to level/.test(n.text)));
  assert.equal((await T.p.get(`/api/games/${T.g.id}/level-requests`)).status, 403);
  // withdraw and resubmit
  assert.equal((await T.p.del(`/api/games/${T.g.id}/me/level-up`)).status, 200); assert.equal((await T.p.del(`/api/games/${T.g.id}/me/level-up`)).status, 404);
  assert.equal((await T.gm.get(`/api/games/${T.g.id}/level-requests`)).body.requests.length, 0);
  assert.equal((await T.p.post(`/api/games/${T.g.id}/me/level-up`, { build: next })).status, 200);
  const q = (await T.gm.get(`/api/games/${T.g.id}/level-requests`)).body.requests; assert.equal(q.length, 1);
  assert.equal((await T.p.post(`/api/games/${T.g.id}/level-requests/${q[0].id}/decision`, { decision: 'approve' })).status, 403, 'only the GM decides');
  const both = await Promise.all([T.gm.post(`/api/games/${T.g.id}/level-requests/${q[0].id}/decision`, { decision: 'approve' }), T.gm.post(`/api/games/${T.g.id}/level-requests/${q[0].id}/decision`, { decision: 'approve' })]);
  assert.equal(both.filter((x) => x.status === 200).length, 1, 'decided exactly once: ' + both.map((x) => x.status));
  const s = await T.sheet(); assert.equal(s.classes[0][1], 3); assert.equal(s.exp, before.exp - 100, 'exactly one level was paid for');
  assert.ok((await T.notes(T.p)).some((n) => /approved the level-up/.test(n.text)));
});

test('a declined request changes nothing; an approval that no longer fits the grants is refused and stays open', async () => {
  const T = await table({ approve: true, grant: { exp: 100 } });
  const c = await T.ctx();
  await T.p.post(`/api/games/${T.g.id}/me/level-up`, { build: up(c.base) });
  const q1 = (await T.gm.get(`/api/games/${T.g.id}/level-requests`)).body.requests[0];
  // the player spends the EXP another way (a hand edit lowers it) before the GM decides
  await T.p.patch(`/api/characters/${T.ch.id}`, { exp: 0 });
  const stale = await T.gm.post(`/api/games/${T.g.id}/level-requests/${q1.id}/decision`, { decision: 'approve' });
  assert.equal(stale.status, 400, stale.text); assert.equal((await T.sheet()).classes[0][1], 2);
  assert.equal((await T.gm.get(`/api/games/${T.g.id}/level-requests`)).body.requests.length, 1, 'still open for the GM to decline');
  assert.equal((await T.gm.post(`/api/games/${T.g.id}/level-requests/${q1.id}/decision`, { decision: 'decline' })).body.status, 'declined');
  assert.ok((await T.notes(T.p)).some((n) => /declined the level-up/.test(n.text)));
});

test('only the seated player levels, only in the lobby: spectators, the GM, strangers, guests and a running session are all refused', async () => {
  const T = await table({ grant: { exp: 300 } }); const c = await T.ctx(); const body = { build: up(c.base) }; const url = `/api/games/${T.g.id}/me/level-up`;
  const spec = t.client(); await spec.signIn(unique('Spec')); await spec.post(`/api/games/${T.g.id}/spectate`, {}).catch(() => {});
  const stranger = t.client(); await stranger.signIn(unique('Strn'));
  const noChar = t.client(); await noChar.signIn(unique('NoCh')); await noChar.post(`/api/games/${T.g.id}/join`, {});
  assert.equal((await noChar.post(url, body)).status, 409, 'no character chosen yet'); assert.equal((await noChar.post(url, body)).body.error.code, 'no_character');
  for (const [who, cl] of [['GM', T.gm], ['stranger', stranger], ['spectator', spec]]) assert.ok([403, 404].includes((await cl.post(url, body)).status), `${who} levels a player`);
  assert.equal((await t.client().post(url, body)).status, 401);
  assert.equal((await t.client().get(url)).status, 401);
  assert.equal((await T.gm.get(url)).status, 403, 'the GM does not get a player level-up context');
  assert.equal((await T.gm.get(`/api/games/${T.g.id}/leveling`)).status, 200); assert.equal((await T.p.get(`/api/games/${T.g.id}/leveling`)).status, 403);
  assert.equal((await T.gm.post(`/api/games/${T.g.id}/session`, { action: 'start' })).status, 200);
  const live = await T.p.post(url, body); assert.equal(live.status, 409); assert.equal(live.body.error.code, 'locked_in_session');
  assert.equal((await T.sheet()).classes[0][1], 2);
});

test('a sheet that runs ahead of its grants notifies the GM once, shows in lobby controls, and clears when the GM accepts or the player backs off', async () => {
  const T = await table({ grant: { exp: 100 } });
  assert.equal((await T.gm.get(`/api/games/${T.g.id}/leveling`)).body.players[0].ahead, null);
  const gmNotes = async () => (await T.notes(T.gm)).filter((n) => /ahead of what you granted/.test(n.text));
  // BUG-031: raising a class level by hand costs nothing, so the GM is told
  assert.equal((await T.p.patch(`/api/characters/${T.ch.id}`, { classes: [[T1()[0], 4]] })).status, 200);
  let n = await gmNotes(); assert.equal(n.length, 1); assert.match(n[0].text, /200 EXP/); assert.equal(n[0].href, `#/room/${T.g.id}`);
  await T.p.patch(`/api/characters/${T.ch.id}`, { classes: [[T1()[0], 4]] });
  assert.equal((await gmNotes()).length, 1, 'the same overage is not announced twice');
  const row = (await T.gm.get(`/api/games/${T.g.id}/leveling`)).body.players[0];
  assert.deepEqual([row.ahead.exp, row.ahead.ip], [200, 0]); assert.equal(row.ahead.unpaid[0].to, 4); assert.equal(row.tracked, true);
  assert.deepEqual((await T.ctx()).ahead && (await T.ctx()).ahead.exp, 200, 'the player is shown it too');
  // more EXP typed in by hand changes the amount, so the GM hears again
  await T.p.patch(`/api/characters/${T.ch.id}`, { exp: 1000 }); n = await gmNotes(); assert.equal(n.length, 2); assert.match(n[0].text, /EXP/);
  // the GM accepts: the points count as granted, the sheet is untouched
  assert.equal((await T.p.post(`/api/games/${T.g.id}/leveling/${T.ch.id}/accept`, {})).status, 403);
  const acc = await T.gm.post(`/api/games/${T.g.id}/leveling/${T.ch.id}/accept`, {}); assert.equal(acc.status, 200, acc.text);
  assert.ok(acc.body.accepted.exp >= 200);
  const after = await T.sheet(); assert.equal(after.classes[0][1], 4); assert.equal(after.exp, 1000); assert.equal(after.expG, 100 + acc.body.accepted.exp, 'accepted points are recorded as granted');
  assert.equal((await T.gm.get(`/api/games/${T.g.id}/leveling`)).body.players[0].ahead, null);
  assert.equal((await T.gm.post(`/api/games/${T.g.id}/leveling/${T.ch.id}/accept`, {})).status, 409, 'nothing left to accept');
  assert.ok((await T.gm.get(`/api/games/${T.g.id}/awards`)).body.awards.some((a) => /accepted/.test(a.note)));
  assert.ok((await T.notes(T.p)).some((x) => /accepted the changes/.test(x.text)));
  // backing off on their own also clears it
  await T.p.patch(`/api/characters/${T.ch.id}`, { exp: 5000 }); assert.equal((await gmNotes()).length, 3);
  await T.p.patch(`/api/characters/${T.ch.id}`, { exp: 1000 }); assert.equal((await T.gm.get(`/api/games/${T.g.id}/leveling`)).body.players[0].ahead, null);
});

test('honest changes never raise the alarm: grants, paid level-ups, spend-ip, a new arc and lowering a number', async () => {
  const T = await table({ grant: { exp: 300, ip: 2 } });
  const flagged = async () => (await T.gm.get(`/api/games/${T.g.id}/leveling`)).body.players[0].ahead;
  const c = await T.ctx(); await T.p.post(`/api/games/${T.g.id}/me/level-up`, { build: up(c.base) });
  const acts = (await T.p.get('/api/reference/interlude-actions')).body.actions; const paid = acts.find((a) => a.cost === 1).name;
  assert.equal((await T.p.post(`/api/characters/${T.ch.id}/spend-ip`, { action: paid })).status, 200);
  assert.equal(await flagged(), null);
  await T.p.patch(`/api/characters/${T.ch.id}`, { exp: 0 }); assert.equal(await flagged(), null, 'lowering is fine');
  assert.equal((await T.gm.post(`/api/games/${T.g.id}/arc`, {})).status, 200); assert.equal(await flagged(), null);
  assert.equal((await T.notes(T.gm)).filter((n) => /ahead of what you granted/.test(n.text)).length, 0);
});

test('a character that gives itself levels and EXP by hand cannot hide it by also leveling up properly', async () => {
  const T = await table({ grant: { exp: 100 } });
  await T.p.patch(`/api/characters/${T.ch.id}`, { exp: 600 }); // 100 carried over + 100 granted = 200 is legitimate, so 400 EXP nobody granted
  const c = await T.ctx(); assert.equal(c.wallet.exp, 600);
  const ok = await T.p.post(`/api/games/${T.g.id}/me/level-up`, { build: up(c.base, 3) }); assert.equal(ok.status, 200, ok.text);
  const row = (await T.gm.get(`/api/games/${T.g.id}/leveling`)).body.players[0]; assert.equal(row.ahead && row.ahead.exp, 400, 'the 400 stays on the books even though some of it was spent: ' + JSON.stringify(row.ahead));
});

test('the 8-per-class and 20-total caps are flagged when a sheet is edited past them, and a GM can accept that as a house rule', async () => {
  const T = await table({ grant: { exp: 100 } });
  await T.p.patch(`/api/characters/${T.ch.id}`, { classes: [[T1()[0], 9]] });
  const row = (await T.gm.get(`/api/games/${T.g.id}/leveling`)).body.players[0]; assert.ok(row.ahead.caps.some((x) => /above Lv 8/.test(x)), JSON.stringify(row.ahead));
  assert.equal((await T.gm.post(`/api/games/${T.g.id}/leveling/${T.ch.id}/accept`, {})).status, 200);
  assert.equal((await T.gm.get(`/api/games/${T.g.id}/leveling`)).body.players[0].ahead, null, 'accepted as a house rule');
});

test('imported sheets (no saved build) level in sheet mode: existing classes only, 100 EXP a level, Soul and Lv 3 skill points included', async () => {
  const gm = t.client(); await gm.signIn(unique('ShGm')); const g = (await gm.post('/api/games', { name: unique('Sh') })).body.game;
  await gm.patch(`/api/games/${g.id}`, { vis: 'public', open: true, settings: { approve: false } });
  const p = t.client(); await p.signIn(unique('ShPl')); await p.post(`/api/games/${g.id}/join`, {});
  const file = { format: 'angelssword-character', version: 1, character: { name: 'Imported', vaultId: unique('v'), race: { primaryRaceName: 'Human', ancestryName: 'Elaran' },
    effectiveMainStats: { power: 4, focus: 3, agility: 2, toughness: 5 }, effectiveSubStats: { fitness: 3, cunning: 2, reason: 2, awareness: 2, presence: 1 },
    derivedStats: { hp: 70, mana: 10, rp: 4, ap: 4, evasion: 9, guard: 5, savebonus: 5, initiative: 2, potency: 14, speed: 20 },
    classes: [{ name: 'Fighter', levels: 5 }, { name: 'Medic', levels: 2 }], skills: { Athletics: { points: 4 } }, resources: { classExp: 700 } } };
  const ch = (await p.post('/api/characters/import', { file })).body.character; assert.equal(ch.exp, 700);
  await p.put(`/api/games/${g.id}/me/character`, { characterId: ch.id, saveMode: 'new' });
  const url = `/api/games/${g.id}/me/level-up`; const c = (await p.get(url)).body; assert.equal(c.mode, 'sheet'); assert.equal(c.why, 'no_build'); assert.equal(c.base, null); assert.equal(c.wallet.exp, 700);
  assert.equal((await p.post(url, { build: base() })).status, 400, 'sheet mode takes levels, not a build');
  assert.equal((await p.post(url, { levels: [{ name: 'Mage', to: 2 }] })).status, 400, 'new classes need a build');
  assert.equal((await p.post(url, { levels: [{ name: 'Fighter', to: 5 }] })).status, 400, 'must go up');
  assert.equal((await p.post(url, { levels: [{ name: 'Fighter', to: 7 }] })).status, 400, 'Lv 7 needs a Soul stat');
  assert.equal((await p.post(url, { levels: [{ name: 'Medic', to: 3 }], skills: { Athletics: 6 } })).status, 400, 'only 5 new skill points');
  const ok = await p.post(url, { levels: [{ name: 'Fighter', to: 7, soul: 'Agility' }, { name: 'Medic', to: 3 }], skills: { Athletics: 3, Medicine: 2 } });
  assert.equal(ok.status, 200, ok.text);
  const s = (await p.get(`/api/characters/${ch.id}`)).body.character;
  assert.deepEqual(s.classes, [['Fighter', 7], ['Medic', 3]]); assert.equal(s.exp, 700 - 300); assert.equal(s.main.Agility, 3); assert.equal(s.derived.RP, 5); assert.equal(s.derived.Evasion, 10);
  assert.equal(s.skills.Athletics, 7); assert.equal(s.skills.Medicine, 2);
  assert.equal((await gm.get(`/api/games/${g.id}/leveling`)).body.players[0].ahead, null);
  // 20 total
  const big = await p.post(url, { levels: [{ name: 'Fighter', to: 8 }], skills: {} }); assert.equal(big.status, 200);
  await gm.post(`/api/games/${g.id}/awards`, { characterId: ch.id, exp: 5000, note: 'big' });
  await p.patch(`/api/characters/${ch.id}`, { classes: [['Fighter', 8], ['Medic', 8], ['Mage', 4]] });
  assert.equal((await p.post(url, { levels: [{ name: 'Mage', to: 5 }] })).status, 400, 'a 21st level is over the total');
  assert.equal((await p.post(url, { levels: [{ name: 'Mage', to: 4 }] })).status, 400, 'not higher than it is');
});

test('a sheet edited by hand no longer matches its saved build, so it falls back to sheet mode instead of overwriting the edit', async () => {
  const T = await table({ grant: { exp: 400 } });
  await T.p.patch(`/api/characters/${T.ch.id}`, { classes: [[T1()[0], 3]] });
  const c = await T.ctx(); assert.equal(c.mode, 'sheet'); assert.equal(c.why, 'sheet_edited');
  const r = await T.p.post(`/api/games/${T.g.id}/me/level-up`, { levels: [{ name: T1()[0], to: 4 }] }); assert.equal(r.status, 200, r.text);
  assert.equal((await T.sheet()).classes[0][1], 4);
});

test('the old per-character level-up route is gone, and the new routes are private to the right people', async () => {
  const T = await table({ grant: { exp: 100 } });
  assert.equal((await T.p.post(`/api/characters/${T.ch.id}/level-up`, { classIndex: 0 })).status, 404);
  const x = t.client(); await x.signIn(unique('Peek'));
  for (const [m, url] of [['get', `/api/games/${T.g.id}/me/level-up`], ['get', `/api/games/${T.g.id}/leveling`], ['get', `/api/games/${T.g.id}/level-requests`]]) assert.ok([403, 404].includes((await x[m](url)).status), url);
  assert.ok([403, 404].includes((await x.post(`/api/games/${T.g.id}/leveling/${T.ch.id}/accept`, {})).status), 'a stranger cannot accept');
});
