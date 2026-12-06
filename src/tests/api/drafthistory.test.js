// v0.5.6: the web editor's undo/redo and autosave engines, on their own (staff/drafthistory.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftHistory, autosaver } from '../../public/js/staff/drafthistory.js';

test('undo and redo over a document; a new change forgets redo; the stack is capped', () => {
  let doc = { n: 0 }; const H = draftHistory({ get: () => doc, set: (d) => { doc = d; }, limit: 3 });
  assert.equal(H.canUndo(), false); assert.equal(H.undo(), false); assert.equal(H.redo(), false);
  for (let i = 1; i <= 5; i++) H.commit(() => { doc.n = i; });
  assert.equal(doc.n, 5); assert.equal(H.undo(), true); assert.equal(doc.n, 4); H.undo(); H.undo(); assert.equal(doc.n, 2); assert.equal(H.undo(), false, 'only three steps are kept');
  assert.equal(H.redo(), true); assert.equal(doc.n, 3); H.commit(() => { doc.n = 9; }); assert.equal(H.canRedo(), false);
  H.mark(); doc = { n: 100 }; H.undo(); assert.equal(doc.n, 9, 'mark remembers the document before it is replaced wholesale');
  H.reset(); assert.equal(H.canUndo(), false);
});

test('autosave: one save after the quiet delay, never two at once, and flush waits', async () => {
  const q = []; const timers = { set: (f, ms) => { const t = { f, ms }; q.push(t); return t; }, clear: (t) => { const i = q.indexOf(t); if (i >= 0) q.splice(i, 1); } };
  let saves = 0, release; const A = autosaver({ save: () => { saves += 1; return new Promise((r) => { release = r; }); }, timers });
  A.touch(); A.touch(); A.touch(); assert.equal(q.length, 1, 'three changes, one pending save'); assert.equal(q[0].ms, 600);
  const first = q.shift().f(); assert.equal(saves, 1); assert.equal(A.saving(), true);
  A.touch(); const again = q.shift().f(); assert.equal(saves, 1, 'a save is running: this one waits'); assert.equal(q[0].ms, 400);
  release(); await first; await again; assert.equal(A.saving(), false);
  const p = q.shift().f(); assert.equal(saves, 2); release(); await p;
  await A.flush(false); assert.equal(saves, 2, 'nothing to save');
  A.touch(); const f = A.flush(true); assert.equal(q.length, 0, 'flush cancels the pending timer'); assert.equal(saves, 3); release(); await f;
});
