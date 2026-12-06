// v0.5.16: the Making Enemies figures the homebrew creator's Random stats rolls inside, and the route behind the two Random buttons.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as EN from '../../public/js/rules/enemies.js';
import { startApp, unique } from './helpers.js';

let t, user;
before(async () => { t = await startApp(); user = t.client(); await user.signIn(unique('Rnd')); });
after(async () => { await t.stop(); });

const dir = new URL('../../server/data/official/0.13.3/clean/', import.meta.url);
const read = (f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8'));

test('every quoted rule is in the official data, word for word', () => {
  const all = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n').replace(/\\u2018/g, '‘').replace(/\\u2019/g, '’').replace(/\\"/g, '"');
  const flat = all.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  for (const q of EN.QUOTES) assert.ok(flat.includes(q), q.slice(0, 70));
});

test('the bands are the rulebook tables: each rank has five bands, in rising order, and its average total sits inside what the bands allow', () => {
  assert.deepEqual(Object.keys(EN.TIERS), ['Grunt', 'Heroic', 'Boss']);
  for (const [rank, T] of Object.entries(EN.TIERS)) {
    assert.equal(T.hp.length, 5); assert.equal(T.stat.length, 5);
    for (const list of [T.hp, T.stat]) for (let i = 0; i < 5; i++) { assert.ok(list[i][0] <= list[i][1], rank); if (i) assert.ok(list[i][0] >= list[i - 1][0], rank); }
    assert.ok(T.total[0] >= T.stat[0][0] * 4 && T.total[1] <= T.stat[4][1] * 4, rank);
  }
  // the table's own figures
  assert.deepEqual(EN.TIERS.Grunt.stat, [[1, 2], [2, 3], [3, 4], [4, 5], [6, 6]]); assert.deepEqual([EN.TIERS.Grunt.ap, EN.TIERS.Grunt.rp], [2, 1]);
  assert.equal(EN.TIERS.Heroic.ap, 4); assert.equal(EN.TIERS.Boss.ap, null, 'the rulebook gives a boss no AP figure, so none is set');
  assert.ok(EN.TIERS.Grunt.hp[2][0] <= 25 && 25 <= EN.TIERS.Grunt.hp[2][1]); assert.ok(EN.TIERS.Heroic.hp[2][0] <= 60 && 60 <= EN.TIERS.Heroic.hp[2][1]); assert.ok(EN.TIERS.Boss.hp[2][0] <= 210 && 210 <= EN.TIERS.Boss.hp[2][1]);
});

test('random stats stay inside the bands and near the average total, for any dice', () => {
  let seed = 7; const rand = (lo, hi) => { seed = (seed * 1103515245 + 12345) % 2147483648; return lo + (seed % (hi - lo + 1)); };
  for (const rank of ['Grunt', 'Heroic', 'Boss']) for (let i = 0; i < 300; i++) {
    const r = EN.randomStats(rank, rand), T = EN.TIERS[rank]; assert.equal(r.rank, rank);
    for (const s of EN.MAIN) assert.ok(r.main[s] >= T.stat[0][0] && r.main[s] <= T.stat[4][1], `${rank} ${s} ${r.main[s]}`);
    assert.ok(r.total >= T.total[0] - 1 && r.total <= T.total[1] + 1, `${rank} total ${r.total}`); assert.equal(r.total, EN.MAIN.reduce((n, s) => n + r.main[s], 0));
    assert.ok(r.derived.HP >= T.hp[0][0] && r.derived.HP <= T.hp[4][1]); assert.equal('Mana' in r.derived, false);
  }
  assert.equal(EN.randomStats('', rand).rank, 'Grunt', 'no rank picked rolls a Grunt');
});

test('POST /api/homebrew/random: stats by rank, abilities in the official wording, and what it gives saves as a monster', async () => {
  assert.equal((await t.client().post('/api/homebrew/random', { what: 'stats' })).status, 401);
  for (const bad of [{}, { what: 'gold' }, { what: 'stats', rank: 'Titan' }, { what: 'stats', rank: 'Boss', main: { Power: 99 } }]) assert.equal((await user.post('/api/homebrew/random', bad)).status, 400, JSON.stringify(bad));
  const g = await user.post('/api/homebrew/random', { what: 'stats', rank: 'Grunt' }); assert.equal(g.status, 200, g.text);
  assert.deepEqual([g.body.derived.AP, g.body.derived.RP], [2, 1]); assert.ok(g.body.total >= 12 && g.body.total <= 15);
  const b = (await user.post('/api/homebrew/random', { what: 'stats', rank: 'Boss' })).body; assert.ok(b.derived.HP >= 120 && !('AP' in b.derived));
  const names = new Set(read('monster_abilities.json').map((x) => x.name)), texts = new Set(read('monster_abilities.json').map((x) => x.descriptionText));
  const acts = new Map(read('monster_active_actions.json').map((x) => [x.name, x.descriptionsText]));
  const a = await user.post('/api/homebrew/random', { what: 'abilities', rank: 'Boss' }); assert.equal(a.status, 200, a.text);
  assert.equal(a.body.abilities.length, 3); assert.equal(a.body.actions.length, 4);
  for (const x of a.body.abilities) { assert.ok(names.has(x.n), x.n); assert.ok(texts.has(x.text), 'word for word'); }
  for (const x of a.body.actions) assert.equal(acts.get(x.name), x.effect, 'word for word');
  assert.equal(new Set(a.body.actions.map((x) => x.name)).size, 4, 'no action twice');
  const one = (await user.post('/api/homebrew/random', { what: 'abilities' })).body; assert.deepEqual([one.abilities.length, one.actions.length], [1, 1]);
  // what the buttons give goes through the ordinary save, with its ordinary checks
  const save = await user.post('/api/homebrew', { kind: 'Monster', name: unique('Rolled'), vis: 'private', main: b.main, derived: b.derived, abilities: a.body.abilities, actions: a.body.actions });
  assert.equal(save.status, 200, save.text);
});
