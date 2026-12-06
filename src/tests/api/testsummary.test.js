// npm run test:all reads each suite's last lines into "passed / failed"; a wrong reading would say "all passed" over a failure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeTap, summarizePytest } from '../../scripts/lib/testsummary.mjs';

test('node:test output: all passed, a failure, a run that never finished', () => {
  const good = summarizeTap('ok 1 - a\n# tests 261\n# pass 259\n# fail 0\n# todo 2\n');
  assert.deepEqual([good.ok, good.text, good.failed], [true, '259 of 261 passed, 2 to do', []]);
  const bad = summarizeTap('not ok 7 - the thing\n  ---\nnot ok 8 - another # TODO open item\n# tests 9\n# pass 7\n# fail 1\n# todo 1\n');
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.failed, ['the thing'], 'a to-do item is not a failure');
  const cut = summarizeTap('ok 1 - a\n');
  assert.deepEqual([cut.ok, cut.ran, cut.text], [false, false, 'did not run to the end']);
  assert.equal(summarizeTap('# tests 0\n# pass 0\n# fail 0\n').ok, false, 'no tests is not a pass');
});

test('pytest output: all passed, a failure, an error, nothing ran', () => {
  const good = summarizePytest('.....\n75 passed, 2 skipped in 269.95s (0:04:29)\n');
  assert.deepEqual([good.ok, good.text], [true, '75 passed, 2 skipped']);
  const bad = summarizePytest('FAILED flows/a.py::t - boom\n1 failed, 3 passed in 2.00s\n');
  assert.deepEqual([bad.ok, bad.text, bad.failed], [false, '3 passed, 1 failed', ['flows/a.py::t']]);
  const err = summarizePytest('ERROR flows/a.py::t - setup\n3 passed, 1 error in 2.00s\n');
  assert.equal(err.ok, false);
  assert.equal(summarizePytest('no tests ran in 0.01s\n').ok, false);
  assert.equal(summarizePytest('Traceback (most recent call last)\n').ran, false);
});
