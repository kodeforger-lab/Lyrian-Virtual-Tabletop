// v0.5.3: the lighting rules module. Distances are the rulebook's; the test also checks every quoted line is in the data pack word for word.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as L from '../../public/js/rules/lighting.js';

test('every quoted rule is in the official data, word for word', () => {
  const dir = new URL('../../server/data/official/0.13.3/clean/', import.meta.url);
  const all = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n').replace(/\\u2018/g, '‘').replace(/\\u2019/g, '’').replace(/\\"/g, '"').replace(/\s+/g, ' ');
  const flat = all.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  for (const q of L.QUOTES) assert.ok(all.includes(q.text) || flat.includes(q.text) || flat.includes(q.text.replace(/^([^:(]+ \([^)]*\)): /, '- $1: ')), `${q.about}: "${q.text.slice(0, 60)}"`);
});

test('illumination values come from the equipped item, what it counts as, its mods, or its own value', () => {
  assert.equal(L.itemLight({ name: 'Torch' }), 30); assert.equal(L.itemLight({ name: 'Northi Lantern' }), 30);
  assert.equal(L.itemLight({ name: 'Northi Lantern', mods: ['Lumen Sphere'] }), 60); assert.equal(L.itemLight({ name: 'Longsword', mods: [{ name: 'Shining Weapon' }] }), 60);
  assert.equal(L.itemLight({ name: 'Glowcap Staff', light: 45 }), 45); assert.equal(L.itemLight({ name: 'My lamp', as: 'Torch' }), 30); assert.equal(L.itemLight({ name: 'Rope' }), 0);
  assert.deepEqual(L.carriedLight([{ name: 'Torch' }, { name: 'Rope', equip: true }]), { ft: 0, name: '' }, 'a torch in the pack lights nothing');
  assert.deepEqual(L.carriedLight([{ name: 'Torch', equip: true }, { name: 'Northi Lantern', equip: true, mods: ['Lumen Sphere'] }]), { ft: 60, name: 'Northi Lantern' });
  assert.deepEqual(L.carriedVision([{ name: 'Night Vision Goggles', equip: true }]), { dark: 0, night: 120 });
  assert.deepEqual(L.carriedVision([{ name: 'Night Vision Goggles', equip: true, mods: ['Darkvision Goggles', 'Increased Range'] }]), { dark: 180, night: 0 });
});

test('a scene is dark only with lighting on, and Day never reaches a dungeon', () => {
  assert.equal(L.isDark(null), false); assert.equal(L.isDark({ on: false, sky: 'night' }), false);
  assert.equal(L.isDark({ on: true, sky: 'day' }), false); assert.equal(L.isDark({ on: true, sky: 'night' }), true); assert.equal(L.isDark({ on: true, sky: 'moon' }), true);
  assert.equal(L.isDark({ on: true, place: 'enclosed', sky: 'day' }), true);
  assert.deepEqual(L.normLight({ on: 1, place: 'moon base', sky: 'dusk', unaided: 9999 }), { on: true, place: 'surface', sky: 'day' });
  assert.equal(L.isDark({ on: true, sky: 'full' }), true);
});

test('who sees what: light is shared, darkvision and nightvision are the viewer\'s own', () => {
  const night = { on: true, place: 'surface', sky: 'night' }, moon = { ...night, sky: 'moon' }, cave = { on: true, place: 'enclosed', sky: 'day' };
  const torch = [{ x: 100, y: 100, ft: 30 }], me = { x: 0, y: 0, dark: 0, night: 0 };
  assert.equal(L.seen(night, torch, me, { x: 120, y: 100 }), true, 'inside the torch light, however far the viewer stands');
  assert.equal(L.seen(night, torch, null, { x: 120, y: 100 }), true, 'a spectator sees what is lit');
  assert.equal(L.seen(night, torch, me, { x: 100, y: 131 }), false); assert.equal(L.seen(night, torch, me, { x: 100, y: 130 }), true);
  assert.equal(L.seen(night, [], me, { x: 5, y: 0 }), false, 'no light, no special sight: nothing, not even beside you');
  assert.equal(L.seen(cave, [], { ...me, dark: 60 }, { x: 60, y: 0 }), true); assert.equal(L.seen(cave, [], { ...me, dark: 60 }, { x: 61, y: 0 }), false);
  const nv = { ...me, night: 120 };
  assert.equal(L.seen(moon, [], nv, { x: 120, y: 0 }), true, 'a weak moon is enough'); assert.equal(L.seen(night, [], nv, { x: 20, y: 0 }), false, 'no moon and no light: nightvision has nothing to work with');
  assert.equal(L.seen(cave, torch, nv, { x: 20, y: 0 }), true, 'any light burning in the scene is a source of weak light'); assert.equal(L.seen(cave, [], nv, { x: 20, y: 0 }), false);
  assert.equal(L.seen({ on: false, sky: 'night' }, [], null, { x: 999, y: 999 }), true, 'lighting off: nothing is hidden by it');
});

test('the owner\'s rulings: Night 0, Low Moonlight 30 ft, Full Moon 90 ft, and nothing from the sky indoors', () => {
  const me = { x: 0, y: 0, dark: 0, night: 0 }, at = (ft) => ({ x: ft, y: 0 }), sky = (k, place = 'surface') => ({ on: true, place, sky: k });
  assert.deepEqual(L.SKIES, ['day', 'night', 'moon', 'full']); assert.equal(L.SKY_LABEL.full, 'Full Moon');
  assert.equal(L.seen(sky('night'), [], me, at(1)), false);
  assert.equal(L.seen(sky('moon'), [], me, at(30)), true); assert.equal(L.seen(sky('moon'), [], me, at(31)), false);
  assert.equal(L.seen(sky('full'), [], me, at(90)), true); assert.equal(L.seen(sky('full'), [], me, at(91)), false);
  assert.equal(L.seen(sky('full', 'enclosed'), [], me, at(5)), false);
  assert.equal(L.seen(sky('full'), [], { ...me, night: 120 }, at(120)), true, 'a full moon is weak light for nightvision');
  assert.equal(L.seen(sky('full'), [], null, at(5)), false, 'a viewer with no character here sees only what is lit');
});

test('sight from what a character is: abilities, key abilities and breakthroughs', () => {
  assert.deepEqual(L.abilityVision([]), { dark: 0, night: 0 });
  assert.deepEqual(L.abilityVision(['Darkvision (passive)', 'Nightvision']), { dark: 60, night: 120 });
  assert.deepEqual(L.abilityVision(['Curse of Vampirism']), { dark: 60, night: 0 });
  assert.deepEqual(L.abilityVision(['Nightstalker']), { dark: 60, night: 0 }); assert.deepEqual(L.abilityVision(['Nightstalker', 'Darkvision (passive)']), { dark: 120, night: 0 });
  assert.deepEqual(L.abilityVision(['Shared Darkness']), { dark: 0, night: 0 }, 'it lengthens darkvision; it does not grant it');
  assert.deepEqual(L.abilityVision(['Shared Darkness'], { dark: 60, night: 0 }), { dark: 120, night: 0 }, 'on top of goggles');
  assert.deepEqual(L.abilityVision(['Darkvision']), { dark: 0, night: 0 }, 'the touch ability shares darkvision; it is not darkvision');
  assert.deepEqual(L.sheetNames({ abilities: [{ name: 'Nightvision' }], bt: ['Curse of Vampirism'] }), ['Nightvision', 'Curse of Vampirism']);
});

test('cover and smoke: a prop that blocks sight hides what is beyond it, by day and from a light too', () => {
  const day = { on: true, place: 'surface', sky: 'day' }, night = { ...day, sky: 'night' }, me = { x: 0, y: 0, dark: 0, night: 0 };
  const wall = [{ id: 'w', x: 20, y: 0, w: 5, h: 20, rot: 0 }];
  assert.equal(L.seen(day, [], me, { x: 40, y: 0 }, wall), false, 'behind the wall'); assert.equal(L.seen(day, [], me, { x: 10, y: 0 }, wall), true, 'in front of it');
  assert.equal(L.seen(day, [], me, { x: 40, y: 40 }, wall), true, 'around it'); assert.equal(L.seen(day, [], me, { x: 20, y: 0 }, wall, 'w'), true, 'the wall itself is seen');
  assert.equal(L.seen(day, [], null, { x: 40, y: 0 }, wall), true, 'no character here: nothing to block');
  assert.equal(L.seen({ ...day, on: false }, [], me, { x: 40, y: 0 }, wall), true, 'lighting off: nothing is worked out');
  const torch = [{ x: 0, y: 5, ft: 60 }];
  assert.equal(L.seen(night, torch, { x: 40, y: 30, dark: 0, night: 0 }, { x: 40, y: 0 }, wall), false, 'the torch light stops at the wall');
  assert.equal(L.seen(night, torch, { x: 10, y: 30, dark: 0, night: 0 }, { x: 10, y: 0 }, wall), true);
  assert.equal(L.seen(day, [], me, { x: 40, y: 0 }, [{ ...wall[0], h: 5, rot: 90 }]), false); assert.equal(L.seen(day, [], me, { x: 40, y: 6 }, [{ id: 'w', x: 20, y: 0, w: 20, h: 2, rot: 90 }]), false, 'turned a quarter, it stands across the line');
});

test('the rule modules are pure: no imports, no page, no clock, no state, and their tables cannot be changed', async () => {
  const K = await import('../../public/js/rules/skills.js');
  for (const f of ['lighting.js', 'skills.js']) { const src = readFileSync(new URL(`../../public/js/rules/${f}`, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.equal(/^\s*import\s/m.test(src), false, `${f} imports nothing`);
    for (const bad of ['document', 'window', 'localStorage', 'Date.now', 'Math.random', 'fetch(', 'setTimeout', 'console.']) assert.equal(src.includes(bad), false, `${f} uses ${bad}`);
    assert.equal(/^(let|var)\s/m.test(src), false, `${f} keeps no module-level variable that can change`); }
  assert.throws(() => { L.SKY_SIGHT.night = 99; }, TypeError); assert.throws(() => { L.QUOTES[0].text = 'x'; }, TypeError); assert.throws(() => { L.SKIES.push('dusk'); }, TypeError);
  assert.throws(() => { K.SKILLS.Cunning.push('Juggling'); }, TypeError); assert.throws(() => { K.TARGETS[0][0] = 1; }, TypeError);
  const light = { on: true, place: 'surface', sky: 'night' }, src = [{ x: 0, y: 0, ft: 30 }], me = { x: 0, y: 0, dark: 0, night: 0 }, before = JSON.stringify([light, src, me]);
  assert.equal(L.seen(light, src, me, { x: 10, y: 0 }), L.seen(light, src, me, { x: 10, y: 0 })); assert.equal(JSON.stringify([light, src, me]), before, 'inputs are not changed');
});
