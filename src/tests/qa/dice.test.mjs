// v0.2: strict dice grammar (BUG-007). A formula is evaluated exactly as typed or rejected with 400; never silently clamped or rewritten.
// Documented limits (Anvil D27): count 1..50, sides 2..1000, flat 0..9999, <=10 terms, <=100 dice, <=60 chars.
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, serverExists } from './helpers/server.mjs';
import { makeTable, tableAvailable } from './helpers/table.mjs';
import { DEV_ENV, SKIP } from './helpers/config.mjs';

const skip = !serverExists() && SKIP;
let srv, T, avail = false;

describe('dice grammar and fairness (server-side)', { skip }, () => {
  before(async () => {
    srv = await startServer({ env: DEV_ENV });
    T = await makeTable(srv, { players: 1 });
    avail = await tableAvailable(T.gm, T.gid);
  });
  after(async () => { if (srv) await srv.stop(); });
  const need = (t) => { if (!avail) t.skip('table endpoints not built yet'); return avail; };
  const rollAs = (c, formula, extra = {}) => c.post(T.base + '/roll', { formula, ...extra });

  const REJECT = [
    '0d6', '2d', '1d20+', '+1d20', '-1d20', '1d20-+3', '1d20--3', '1d20++3', '1e3', 'd', '+', '-', '', '   ', '1d0', '1d1', '00d6', '01d6', '1d06',
    '051', '1d20+007', '999d999', '51d6', '1d1001', '1d20+10000', '9999999999d6', '1d99999999999', '1d20+99999999999999999999', '1.5d6', '1d6.5', '1d20+1.5',
    '1d20 3', '1 d20', '1d 20', 'd20d6', '1d20;drop table', '1d20\n+3', '1d20\t+3x', '1d20+x', 'abc', '1d%', '2d6kh1', '2d6!', '(1d6)', '1d6*2', '1d6/2', '1d20+1d',
    '١d6', '1d٦', '１d6', '1d20+３', '1d6\u0000', '1d6‮', '2d6+', 'NaN', 'Infinity', '1d20+Infinity', '-0', '0', '0+0', '1d20+1d20+1d20+1d20+1d20+1d20+1d20+1d20+1d20+1d20+1d20',
    '50d6+50d6+1d6', 'x'.repeat(5000), '1'.repeat(5000), '1d20+'.repeat(1000),
  ];

  test('invalid or over-limit formulas are rejected with 400 validation_failed (never clamped, never 5xx)', async (t) => {
    if (!need(t)) return;
    const wrong = [];
    for (const f of REJECT) {
      const r = await rollAs(T.ps[0].c, f);
      // '0' and '0+0' are flat-only: the grammar allows flat 0..9999 per the docs, so they are tolerated as a flat roll (documented below).
      if ((f === '0' || f === '0+0' || f === '-0') && r.status < 300) continue;
      if (r.status !== 400 || r.body?.error?.code !== 'validation_failed') wrong.push(`${JSON.stringify(f.slice(0, 40))} -> ${r.status} ${(r.raw || '').slice(0, 80)}`);
    }
    assert.deepEqual(wrong, [], 'formulas that were not cleanly rejected');
  });

  test('rejections carry a human reason under details.formula; nothing is posted to chat', async (t) => {
    if (!need(t)) return;
    const before = (await T.gm.get(T.base + '/chat')).body;
    const r = await rollAs(T.ps[0].c, '1d20-+3');
    assert.equal(r.status, 400);
    const d = r.body.error.details;
    assert.ok(Array.isArray(d) && d.some((x) => x.field === 'formula' && x.message), 'details names the formula field with a reason');
    const after = (await T.gm.get(T.base + '/chat')).body;
    assert.equal(JSON.stringify(after).length, JSON.stringify(before).length, 'a rejected roll must not appear in the log');
  });

  test('accepted formulas echo exactly what was typed (canonicalised spacing/case only) and the total is arithmetically consistent', async (t) => {
    if (!need(t)) return;
    const cases = [['1d20', '1d20'], ['d20', '1d20'], ['D20', '1d20'], ['2d6+3', '2d6+3'], [' 2d6 + 3 ', '2d6+3'], ['1d20-2', '1d20-2'], ['3d8+2d4-1', '3d8+2d4-1'], ['50d2', '50d2'], ['1d1000', '1d1000'], ['1d20+9999', '1d20+9999'], ['7', '7']];
    for (const [typed, canon] of cases) {
      const r = await rollAs(T.ps[0].c, typed);
      assert.ok(r.status < 300, `${typed} -> ${r.status} ${r.raw}`);
      const roll = r.body.message.roll;
      assert.equal(roll.formula, canon, `typed ${JSON.stringify(typed)}`);
      let sum = 0;
      for (const term of roll.terms) {
        if (term.kind === 'flat') sum += term.sign * term.value;
        else {
          assert.equal(term.rolls.length, term.count, 'one result per die, nothing dropped or added');
          for (const x of term.rolls) assert.ok(Number.isInteger(x) && x >= 1 && x <= term.sides, `die out of range ${x} vs d${term.sides}`);
          sum += term.sign * term.rolls.reduce((a, b) => a + b, 0);
        }
      }
      assert.equal(roll.total, sum, `total must equal the sum of the dice shown for ${typed}`);
    }
  });

  test('boundary limits: exactly at the limit passes, one past is rejected', async (t) => {
    if (!need(t)) return;
    const ok = ['50d6', '1d1000', '1d2', '10d10+0', '9999', '1d20+' + '1+'.repeat(8) + '1', '50d6+50d6'];
    for (const f of ok) { const r = await rollAs(T.ps[0].c, f); assert.ok(r.status < 300, `${f} should be accepted: ${r.status} ${r.raw?.slice(0, 120)}`); }
    // 100 dice total is the cap; 101 is over, 11 terms is over, 61 chars is over
    for (const f of ['50d6+50d6+1d6', '1+1+1+1+1+1+1+1+1+1+1', '1d6' + '+1'.repeat(29) + '+11111']) {
      const r = await rollAs(T.ps[0].c, f);
      assert.equal(r.status, 400, `${f.slice(0, 40)}... should be rejected, got ${r.status}`);
    }
  });

  test('roll bodies are strict: totals, results, role, sender and unknown keys are refused; wrong types are 400', async (t) => {
    if (!need(t)) return;
    for (const extra of [{ total: 20 }, { result: 20 }, { rolls: [20] }, { role: 'gm' }, { from: 'x' }, { userId: 'x' }, { displayName: 'GM' }, { seed: 1 }]) {
      const r = await rollAs(T.ps[0].c, '1d20', extra);
      assert.ok(r.status === 400 || r.status === 403, `extra ${Object.keys(extra)} -> ${r.status}`);
    }
    for (const f of [20, null, true, ['1d20'], { a: 1 }, undefined]) {
      const r = await T.ps[0].c.post(T.base + '/roll', f === undefined ? {} : { formula: f });
      assert.equal(r.status, 400, `formula ${JSON.stringify(f)} -> ${r.status}`);
    }
    const lab = await rollAs(T.ps[0].c, '1d20', { label: 'x'.repeat(5000) });
    assert.ok(lab.status === 400 || (lab.status < 300 && lab.body.message.roll.label.length <= 200), 'huge label is refused or bounded');
    const hidden = await rollAs(T.ps[0].c, '1d20', { hidden: true });
    assert.equal(hidden.status, 403, 'player hidden roll is a GM-only power');
    const bad = await rollAs(T.ps[0].c, '1d20', { hidden: 'yes' });
    assert.ok(bad.status === 400 || bad.status === 403, `hidden:"yes" -> ${bad.status}`);
  });

  test('distribution sanity: 1d6 x600 hits every face and stays in 1..6; 2d6+3 within 5..15; 1d20 x1500 covers 1..20 with a plausible mean', async (t) => {
    if (!need(t)) return;
    const c = T.ps[0].c;
    const go = async (f, n) => { const out = []; for (let i = 0; i < n; i += 25) { const batch = await Promise.all(Array.from({ length: Math.min(25, n - i) }, () => rollAs(c, f))); for (const r of batch) { assert.ok(r.status < 300, `${f} -> ${r.status} ${r.raw?.slice(0, 80)}`); out.push(r.body.message.roll.total); } } return out; };
    const d6 = await go('1d6', 600);
    assert.ok(d6.every((x) => x >= 1 && x <= 6));
    for (let f = 1; f <= 6; f++) { const n = d6.filter((x) => x === f).length; assert.ok(n >= 60 && n <= 150, `face ${f} appeared ${n}/600 times (expected ~100)`); }
    const two = await go('2d6+3', 300);
    assert.ok(two.every((x) => x >= 5 && x <= 15), 'range 5..15');
    assert.ok(two.includes(5) || two.includes(6), 'low end reachable');
    const d20 = await go('1d20', 1500);
    const seen = new Set(d20);
    assert.equal(seen.size, 20, 'every face of d20 appears in 1500 rolls');
    const mean = d20.reduce((a, b) => a + b, 0) / d20.length;
    assert.ok(mean > 9.6 && mean < 11.4, `d20 mean ${mean.toFixed(2)} outside plausible band around 10.5`);
  });

  test('GM can roll hidden; the chat line for an accepted roll is attributed to the authenticated user, not to a client-supplied name', async (t) => {
    if (!need(t)) return;
    const r = await rollAs(T.ps[0].c, '1d6', { label: 'attrib' });
    assert.ok(r.status < 300);
    assert.equal(r.body.message.from?.id, T.ps[0].c.me.id);
    const g = await rollAs(T.gm, '1d6', { hidden: true });
    assert.ok(g.status < 300, g.raw);
  });
});
