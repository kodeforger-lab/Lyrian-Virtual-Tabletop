// Reads the end of a test run into numbers, so one command can say "all passed" or what failed. Pure, so it can be tested.
// node:test prints TAP lines (# tests 261, # pass 261, # fail 0, # todo 2, "not ok 7 - name"); pytest ends with "75 passed, 2 skipped in 269.95s".
export function summarizeTap(out) {
  const n = (k) => { const m = out.match(new RegExp(`^# ${k} (\\d+)`, 'm')); return m ? Number(m[1]) : null; };
  const failed = [...out.matchAll(/^\s*not ok \d+ - (.+?)(?: # (?:SKIP|TODO).*)?$/gm)].filter((m) => !/# (SKIP|TODO)/.test(m[0])).map((m) => m[1]);
  const tests = n('tests'), pass = n('pass'), fail = n('fail'), todo = n('todo');
  const ran = tests !== null;
  return { ran, ok: ran && fail === 0 && pass > 0, text: ran ? `${pass} of ${tests} passed${fail ? `, ${fail} failed` : ''}${todo ? `, ${todo} to do` : ''}` : 'did not run to the end', failed: [...new Set(failed)].slice(0, 10) };
}
export function summarizePytest(out) {
  const line = out.trim().split('\n').reverse().find((l) => /\b(passed|failed|error|errors|no tests ran)\b/.test(l) && / in [\d.]+s/.test(l)) || '';
  const g = (w) => { const m = line.match(new RegExp(`(\\d+) ${w}`)); return m ? Number(m[1]) : 0; };
  const passed = g('passed'), failed = g('failed'), errors = g('errors?'), skipped = g('skipped');
  const names = [...out.matchAll(/^(?:FAILED|ERROR) (\S+)/gm)].map((m) => m[1]);
  const ran = !!line;
  return { ran, ok: ran && passed > 0 && !failed && !errors, text: ran ? `${passed} passed${skipped ? `, ${skipped} skipped` : ''}${failed ? `, ${failed} failed` : ''}${errors ? `, ${errors} errors` : ''}` : 'did not run to the end', failed: [...new Set(names)].slice(0, 10) };
}
