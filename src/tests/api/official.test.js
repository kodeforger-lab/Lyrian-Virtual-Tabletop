// Official wording copy (owner decision 2026-11-23): the copied pack files must be intact, and what the API serves must be the pack's own text.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startApp } from './helpers.js';
import { verifyCopy, versionsAvailable } from '../../server/data/official.js';
import { builderData } from '../../server/data/builder-data.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const V = versionsAvailable().pop();
const clean = (n) => JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'server', 'data', 'official', V, 'clean', n + '.json'), 'utf8'));
const TAG = /<\/?[a-z][^>]*>/i;
const strings = (v, out = []) => { if (typeof v === 'string') out.push(v); else if (Array.isArray(v)) v.forEach((x) => strings(x, out)); else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out)); return out; };

let t; let g;
before(async () => { t = await startApp(); g = t.client(); });
after(async () => { await t.stop(); });

test('the copied pack files match the pack manifest, byte for byte', () => {
  assert.ok(V, 'a pack version is installed');
  const r = verifyCopy(V);
  assert.ok(r.checked >= 20, 'files were checked');
  assert.deepEqual(r.bad, []);
});

test('status says what this is: a copy, with its version and credit', async () => {
  const r = await g.get('/api/official/status');
  assert.equal(r.status, 200, 'guests can read it');
  assert.equal(r.body.version, V);
  assert.equal(r.body.mode, 'copied-for-now');
  assert.equal(r.body.counts.classes, 188);
  assert.equal(r.body.counts.abilities, 973);
  assert.match(r.body.credit, /Angel's Sword Studios/);
});

test('class wording is the pack text: eight levels, every slot filled, no markup', async () => {
  const r = await g.get('/api/official/class/Fighter');
  assert.equal(r.status, 200);
  const c = r.body.class;
  assert.equal(c.name, 'Fighter');
  assert.equal(c.levels.length, 8);
  assert.deepEqual(c.levels.map((l) => l.kind), ['key', 'ability', 'skills', 'ability', 'heart', 'ability', 'soul', 'ability']);
  assert.ok(c.levels[0].key.benefits.length >= 1);
  assert.ok(c.levels.filter((l) => l.ability).every((l) => l.ability.name && l.ability.text));
  const raw = clean('class_details').find((x) => x.name.trim() === 'Fighter');
  assert.equal(c.text, raw.descriptionText.trim(), 'description is the pack text twin, unchanged');
  assert.equal(c.guide, raw.guideText.trim());
  assert.equal(c.levels[4].text, raw.heart.trim());
  assert.ok(!strings(c).some((s) => TAG.test(s)), 'no markup in what is served');
});

test('names are matched on trimmed, case-insensitive names; unknown names are 404', async () => {
  assert.equal((await g.get('/api/official/class/' + encodeURIComponent('  fighter '))).body.class.name, 'Fighter');
  const r = await g.get('/api/official/class/No%20Such%20Class');
  assert.equal(r.status, 404);
  assert.equal(r.body.error.code, 'not_found');
  assert.equal((await g.get('/api/official/monster/Nothing%20Here')).status, 404);
});

test('every class in the builder has official wording, and tier and difficulty agree', async () => {
  const D = builderData();
  const missing = []; const differ = [];
  for (const c of D.classes) {
    const r = await g.get('/api/official/class/' + encodeURIComponent(c.name));
    if (r.status !== 200) { missing.push(c.name); continue; }
    if (r.body.class.tier !== c.tier || r.body.class.difficulty !== c.diff) differ.push(c.name);
  }
  assert.deepEqual(missing, []);
  assert.deepEqual(differ, []);
});

test('breakthroughs, items and races are served whole and match the pack text', async () => {
  const b = (await g.get('/api/official/breakthroughs')).body.breakthroughs;
  assert.equal(b.length, 90);
  const rawB = clean('breakthroughs');
  for (const x of rawB) assert.equal(b.find((y) => y.name === x.name.trim()).text, x.descriptionText.trim(), x.name);
  const items = (await g.get('/api/official/items')).body.items;
  assert.equal(items.length, 208);
  const rawI = clean('item_details');
  for (const x of rawI) assert.equal(items.find((y) => y.name === x.name.trim()).text, x.descriptionText.trim(), x.name);
  const races = (await g.get('/api/official/races')).body;
  assert.deepEqual(races.races.map((r) => r.name).sort(), ['Chimera', 'Demon', 'Fae', 'Human', 'Youkai']);
  assert.equal(races.ancestries.length, 44);
  for (const part of [b, items, races]) assert.ok(!strings(part).some((s) => TAG.test(s)), 'no markup');
});

test('every builder item and breakthrough name has official wording', async () => {
  const D = builderData();
  const items = new Set((await g.get('/api/official/items')).body.items.map((x) => x.name.toLowerCase()));
  const bt = (await g.get('/api/official/breakthroughs')).body.breakthroughs;
  const btKeys = new Set(bt.flatMap((x) => [x.name.toLowerCase(), x.base.toLowerCase()]));
  assert.deepEqual(D.items.filter((i) => !items.has(i.name.trim().toLowerCase())).map((i) => i.name), []);
  assert.deepEqual(D.breakthroughs.filter((x) => !btKeys.has(x.name.trim().toLowerCase())).map((x) => x.name), []);
});

test('monster wording resolves its abilities and actions', async () => {
  const r = await g.get('/api/official/monster/Acolyte');
  assert.equal(r.status, 200);
  const m = r.body.monster;
  assert.ok(m.abilities.length >= 1 && m.abilities.every((a) => a.name && a.text));
  assert.ok(m.actions.length >= 1 && m.actions.every((a) => a.name));
  assert.ok(!strings(m).some((s) => TAG.test(s)));
});

test('every one of the 84 monsters is served with all 41 of its pack fields, matched on indexId and kept as written', async () => {
  const rows = clean('monster_details'); assert.equal(rows.length, 84);
  const lists = new Map(clean('monster_ability_lists').map((r) => [r.indexId, r])); const abil = new Map(clean('monster_abilities').map((r) => [r.indexId, r]));
  const alists = new Map(clean('monster_active_action_lists').map((r) => [r.indexId, r])); const acts = new Map(clean('monster_active_actions').map((r) => [r.indexId, r]));
  const SERVED = ['type', 'dangerLevel', 'recommended', 'hp', 'mana', 'ap', 'rp', 'initiative', 'focus', 'power', 'agility', 'toughness', 'evasion', 'guard', 'movementSpeed', 'fitness', 'cunning', 'reason', 'awareness', 'presence', 'notableSkills', 'lightAttack', 'heavyAttack', 'strongAgainst', 'weakAgainst', 'appearance', 'habitat'];
  const OTHER = ['id', 'indexId', 'monsterId', 'name', 'abilities', 'activeActions', 'strategy', 'strategyText', 'runningMonster', 'runningMonsterText', 'lore', 'loreText', 'imageSmUrl', 'imageLgUrl'];
  assert.equal(Object.keys(rows[0]).length, 41);
  const unknown = Object.keys(rows[0]).filter((k) => !SERVED.includes(k) && !OTHER.includes(k));
  assert.deepEqual(unknown, [], 'a new pack field that nobody has looked at');
  for (const r of rows) {
    const m = (await g.get('/api/official/monster/' + encodeURIComponent(r.name.trim()))).body.monster;
    assert.equal(m.ref, r.indexId, r.name);
    for (const k of SERVED) assert.equal(m.stats[k], String(r[k] ?? '').trim(), r.name + ' ' + k);
    // Astral Tiger's strategy has no plain-text twin in the pack, so the loader strips its markup itself (the pack notes warn twins can be missing)
    for (const [f, got] of [['strategy', m.strategy], ['runningMonster', m.runningMonster], ['lore', m.lore]]) {
      if (r[f + 'Text'] !== undefined) assert.equal(got, r[f + 'Text'].trim(), r.name + ' ' + f);
      else { assert.ok(got.length > 50 && !TAG.test(got), r.name + ' ' + f + ' (no twin)'); assert.ok(got.startsWith(String(r[f]).replace(/<[^>]*>/g, '').trim().slice(0, 30)), r.name + ' ' + f + ' starts as the html does'); }
    }
    const al = lists.get(r.abilities); const want = al ? [1, 2, 3, 4, 5, 6].map((i) => abil.get(al['ability' + i])).filter(Boolean) : [];
    assert.deepEqual(m.abilities.map((a) => a.name), want.map((a) => a.name.trim()), r.name + ' abilities'); assert.deepEqual(m.abilities.map((a) => a.text), want.map((a) => a.descriptionText.trim()));
    const cl = alists.get(r.activeActions); const wantA = cl ? [1, 2, 3, 4, 5, 6].map((i) => acts.get(cl['action' + i])).filter(Boolean) : [];
    assert.deepEqual(m.actions.map((a) => a.name), wantA.map((a) => a.name.trim()), r.name + ' actions'); assert.deepEqual(m.actions.map((a) => a.text), wantA.map((a) => a.descriptionsText.trim()));
    assert.ok(!strings(m).some((s) => TAG.test(s)), r.name + ' has no markup');
  }
});

test('numbers that are really text stay text: "7 / 20", "+1", "20ft", "+2 Accuracy, 2d4+3" are served as the pack wrote them', async () => {
  const s = (await g.get('/api/official/monster/Acolyte')).body.monster.stats;
  assert.deepEqual([s.evasion, s.initiative, s.movementSpeed, s.lightAttack, s.hp], ['7 / 20', '+1', '20ft', '+2 Accuracy, 2d4+3', '30']);
});

test('keywords are tags: trimmed, and the "-" placeholder (38 abilities, 7 monster actions) is dropped', async () => {
  const mon = [...new Set(clean('monster_details').map((r) => r.name.trim()))];
  let seen = 0;
  for (const n of mon) for (const a of (await g.get('/api/official/monster/' + encodeURIComponent(n))).body.monster.actions) for (const k of a.keywords) { seen++; assert.ok(k === k.trim() && !/^[-–—]+$/.test(k), n + ': "' + k + '"'); }
  assert.ok(seen > 100);
  const placeholders = clean('monster_active_actions').filter((r) => /^\s*[-–—]\s*$/.test(r.keywords)).length; assert.equal(placeholders, 7);
  const fighter = (await g.get('/api/official/class/Fighter')).body.class;
  for (const l of fighter.levels) for (const a of [l.ability, l.key && l.key.associated].filter(Boolean)) assert.ok(a.keywords.every((k) => k === k.trim() && !/^[-–—]+$/.test(k)));
});

test('breakthroughs, items and monsters carry the pack indexId as `ref`, and the rulebook headings come with the copy', async () => {
  const b = (await g.get('/api/official/breakthroughs')).body.breakthroughs;
  const raw = clean('breakthroughs');
  for (const r of raw) assert.equal(b.find((x) => x.name === r.name.trim()).ref, r.indexId);
  const items = (await g.get('/api/official/items')).body.items; const rawI = clean('item_details');
  for (const r of rawI) assert.equal(items.find((x) => x.name === r.name.trim()).ref, r.indexId);
  assert.equal((await g.get('/api/official/status')).body.counts.rulebookSections, 204);
});
