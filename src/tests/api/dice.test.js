import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roll, parseFormula, canonical, LIMITS } from '../../server/dice.js';

test('formulas are evaluated exactly as written or rejected, never rewritten (BUG-007)', () => {
  const rejected = ['0d6', '1d1', '1d0', '00d6', '000', '999d999', '51d6', '9999999999d6', '1d1001', '1d20+', '1d20-+3', '1d20--3', '1d20++3', '2d', 'd', '+5', '-1d4', '1d20+0003', '1d6+10000', '1d4+1d4+1d4+1d4+1d4+1d4+1d4+1d4+1d4+1d4+1', '1d20 3', '1d20;', '1e3', 'abc', '', '   ', '1d20+d', '1.5d6', '1d6.5', '0x10', '²d6', '1d20\n+3', '１d20'];
  for (const f of rejected) assert.throws(() => roll(f), (e) => e.name === 'Error' || e.constructor.name === 'DiceError', `should reject ${JSON.stringify(f)}`);
  assert.throws(() => roll(7), /must be text/);
  assert.throws(() => roll('1d20+'.padEnd(61, '1')), /too long/);
  assert.throws(() => parseFormula('25d6+26d6+50d6'), /100 dice in total/);
});

test('valid formulas parse to what they say; the canonical text keeps the meaning', () => {
  const cases = [['1d20+3', '1d20+3'], ['d20', '1d20'], ['1D20 + 3', '1d20+3'], ['2d6+1d4-2', '2d6+1d4-2'], ['50d1000', '50d1000'], ['7', '7'], ['1d2-1', '1d2-1'], ['3 + 4', '3+4']];
  for (const [input, canon] of cases) assert.equal(canonical(parseFormula(input)), canon, input);
  assert.equal(roll('7').total, 7);
  assert.equal(roll('3+4-2').total, 5);
});

test('totals always equal the sum of the dice shown, within range, and every face turns up', () => {
  const seen = new Set();
  for (let i = 0; i < 1500; i++) {
    const r = roll('1d6');
    assert.ok(r.total >= 1 && r.total <= 6);
    seen.add(r.total);
    const r2 = roll('2d8+3-1');
    const sum = r2.terms[0].rolls.reduce((a, b) => a + b, 0);
    assert.equal(r2.total, sum + 3 - 1);
    assert.ok(r2.terms[0].rolls.every((x) => x >= 1 && x <= 8) && r2.terms[0].rolls.length === 2);
  }
  assert.equal(seen.size, 6, 'all six faces are reachable');
  const big = roll('50d1000'); assert.equal(big.terms[0].rolls.length, 50);
  assert.ok(roll('1d1000').total <= 1000);
});

test('rolls look uniform (chi-square sanity on a d20), so the source is not biased', () => {
  const N = 20000; const counts = new Array(21).fill(0);
  for (let i = 0; i < N; i++) counts[roll('1d20').total]++;
  const exp = N / 20; let chi = 0;
  for (let f = 1; f <= 20; f++) chi += ((counts[f] - exp) ** 2) / exp;
  assert.ok(chi < 43.8, `chi-square ${chi.toFixed(1)} is far above what a fair d20 gives (df 19, p=0.001 is 43.8)`);
});

test('limits are exported for the docs', () => {
  assert.deepEqual(Object.keys(LIMITS).sort(), ['maxCount', 'maxDiceTotal', 'maxFlat', 'maxLength', 'maxSides', 'maxTerms', 'minSides']);
});
