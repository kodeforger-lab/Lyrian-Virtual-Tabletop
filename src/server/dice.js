// Server-side dice. Strict grammar, no silent rewriting (BUG-007): a formula is either evaluated exactly as written or rejected.
//
//   formula := term (("+" | "-") term)*          the first term has no sign; spaces are allowed around operators only
//   term    := [count] "d" sides  |  integer      count 1..50 (omitted = 1), sides 2..1000, flat modifier 0..9999
// Limits: at most 10 terms, at most 100 dice in total, at most 60 characters. Anything else is rejected with the reason.
// Randomness: crypto.randomInt (uniform, unbiased). The caller never supplies a number, only a formula.
import crypto from 'node:crypto';

export const LIMITS = { maxLength: 60, maxTerms: 10, maxCount: 50, maxSides: 1000, maxFlat: 9999, maxDiceTotal: 100, minSides: 2 };

export class DiceError extends Error {}
const bad = (m) => { throw new DiceError(m); };

// Returns the parsed terms; throws DiceError with a human reason.
export function parseFormula(input) {
  if (typeof input !== 'string') bad('The formula must be text.');
  const src = input.trim();
  if (!src) bad('Enter a formula such as 1d20+3.');
  if (src.length > LIMITS.maxLength) bad(`The formula is too long (${LIMITS.maxLength} characters at most).`);
  if (!/^[0-9dD+\- ]+$/.test(src)) bad('Use only numbers, d, + and -.');
  // Split into terms on + and -, keeping the operators. An empty term means a dangling or doubled operator.
  const parts = src.split(/([+-])/).map((s) => s.trim());
  const terms = [];
  let sign = 1;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (i % 2 === 1) { sign = p === '-' ? -1 : 1; continue; }
    if (p === '') bad(i === 0 ? 'A formula cannot start with + or -.' : (i === parts.length - 1 ? 'The formula ends with an operator.' : 'Two operators in a row.'));
    const m = /^(\d*)[dD](\d+)$/.exec(p);
    if (m) {
      if (m[1] !== '' && /^0\d/.test(m[1])) bad(`"${p}" has leading zeros.`);
      if (/^0\d/.test(m[2])) bad(`"${p}" has leading zeros.`);
      const count = m[1] === '' ? 1 : Number(m[1]); const sides = Number(m[2]);
      if (count < 1) bad('Roll at least one die.');
      if (count > LIMITS.maxCount) bad(`At most ${LIMITS.maxCount} dice per term.`);
      if (sides < LIMITS.minSides) bad(`Dice need at least ${LIMITS.minSides} sides.`);
      if (sides > LIMITS.maxSides) bad(`Dice can have at most ${LIMITS.maxSides} sides.`);
      terms.push({ kind: 'dice', sign, count, sides });
    } else if (/^\d+$/.test(p)) {
      if (/^0\d/.test(p)) bad(`"${p}" has leading zeros.`);
      const n = Number(p);
      if (n > LIMITS.maxFlat) bad(`A flat number can be at most ${LIMITS.maxFlat}.`);
      terms.push({ kind: 'flat', sign, value: n });
    } else bad(`"${p}" is not a die or a number.`);
    sign = 1;
  }
  if (terms.length > LIMITS.maxTerms) bad(`At most ${LIMITS.maxTerms} terms.`);
  if (terms.reduce((a, t) => a + (t.kind === 'dice' ? t.count : 0), 0) > LIMITS.maxDiceTotal) bad(`At most ${LIMITS.maxDiceTotal} dice in total.`);
  return terms;
}

// Canonical text of what was actually rolled ("d20 + 3" is shown as "1d20+3"; the meaning never changes).
export const canonical = (terms) => terms.map((t, i) => `${i === 0 ? (t.sign < 0 ? '-' : '') : (t.sign < 0 ? '-' : '+')}${t.kind === 'dice' ? `${t.count}d${t.sides}` : t.value}`).join('');

export function roll(input) {
  const terms = parseFormula(input);
  let total = 0;
  const out = terms.map((t) => {
    if (t.kind === 'flat') { total += t.sign * t.value; return { kind: 'flat', sign: t.sign, value: t.value }; }
    const rolls = Array.from({ length: t.count }, () => crypto.randomInt(1, t.sides + 1));
    total += t.sign * rolls.reduce((a, b) => a + b, 0);
    return { kind: 'dice', sign: t.sign, count: t.count, sides: t.sides, rolls };
  });
  return { formula: canonical(terms), terms: out, total };
}

// "1d20: [14] +3 = 17" for the chat log.
export function describe(r) {
  const bits = r.terms.map((t, i) => {
    const s = t.sign < 0 ? '-' : (i === 0 ? '' : '+');
    return t.kind === 'dice' ? `${s}${t.count}d${t.sides}[${t.rolls.join(',')}]` : `${s}${t.value}`;
  });
  return `${r.formula}: ${bits.join(' ')} = ${r.total}`;
}
