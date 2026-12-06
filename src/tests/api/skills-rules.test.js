// v0.5.4: the skill list and the skill check formula are the rulebook's. Every quote must be in the official data word for word.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as K from '../../public/js/rules/skills.js';

const book = readFileSync(new URL('../../server/data/official/0.13.3/clean/rulebook.json', import.meta.url), 'utf8').replace(/\\n/g, '\n').replace(/\\"/g, '"');
test('every quoted rule and every skill name is in the rulebook', () => {
  for (const q of K.QUOTES) assert.ok(book.includes(q.text), q.about);
  for (const s of K.SKILL_NAMES) assert.ok(book.includes(`- ${s}`), s);
  for (const [n, name] of K.TARGETS) assert.ok(book.includes(`${n} = ${name} Task`), name);
  assert.equal(K.SKILL_NAMES.length, 21);
});
test('the bonus: sub stat, main skill, and only the highest expertise', () => {
  assert.equal(K.subStatOf('Roguecraft'), 'Cunning'); assert.equal(K.subStatOf('Magic'), 'Reason'); assert.equal(K.subStatOf('Perception'), 'Awareness'); assert.equal(K.subStatOf('Juggling'), null);
  const sheet = { sub: { Cunning: 2, Awareness: 4 }, skills: { Roguecraft: 3, 'Roguecraft, Lockpicking': 2, 'Roguecraft: Traps': 4, 'Stealth, Urban': 6 } };
  assert.deepEqual(K.skillBonus(sheet, 'Roguecraft'), { sub: 2, skill: 3, expertise: 4, subStat: 'Cunning', total: 9 });
  assert.equal(K.skillBonus(sheet, 'Perception').total, 4); assert.equal(K.skillBonus({}, 'Magic').total, 0); assert.equal(K.skillBonus(sheet, 'Juggling'), null);
});
