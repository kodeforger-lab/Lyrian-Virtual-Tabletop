// The live-update hub: a connection that stops reading is cut instead of piling up memory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Hub, MAX_BUFFERED_BYTES } from '../../server/hub.js';
import { startApp, makeTable, openSse, until } from './helpers.js';

function fakeRes(buffered = 0) {
  const r = new EventEmitter();
  r.written = []; r.writableLength = buffered; r.destroyed = false;
  r.write = (x) => { r.written.push(x); return true; };
  r.end = () => { r.emit('close'); };
  r.destroy = () => { r.destroyed = true; r.emit('close'); };
  return r;
}

test('a subscriber that is not reading is cut once too much is waiting to be sent, and the others still get events', () => {
  const hub = new Hub();
  const slow = fakeRes(), fine = fakeRes();
  hub.subscribe('g1', { userId: 'a', role: 'player' }, slow);
  hub.subscribe('g1', { userId: 'b', role: 'player' }, fine);
  hub.publish('g1', 'scene', { n: 1 });
  assert.equal(slow.destroyed, false, 'a little waiting data is normal');
  slow.writableLength = MAX_BUFFERED_BYTES + 1;     // its socket is full and it is not draining
  hub.publish('g1', 'scene', { n: 2 });
  assert.equal(slow.destroyed, true, 'cut');
  assert.equal(fine.destroyed, false);
  assert.equal(hub.games.get('g1').size, 1, 'and removed from the table');
  hub.publish('g1', 'scene', { n: 3 });
  assert.equal(fine.written.length, 3, 'the healthy connection kept receiving');
  hub.close();
});

test('the heartbeat also cuts a stalled connection, and a write after close cannot crash the server', () => {
  const hub = new Hub();
  const slow = fakeRes(MAX_BUFFERED_BYTES + 10);
  hub.subscribe('g2', { userId: 'a', role: 'player' }, slow);
  hub.heartbeat();
  assert.equal(slow.destroyed, true);
  assert.equal(hub.games.has('g2'), false, 'an empty table is forgotten');
  assert.doesNotThrow(() => slow.emit('error', new Error('write after end')), 'an error on a connection that just closed is absorbed');
  hub.close();
});

test('a table that is reopened is not forgotten when an old connection of it closes late', () => {
  const hub = new Hub();
  const old = fakeRes();
  hub.subscribe('g3', { userId: 'a', role: 'gm' }, old);
  hub.games.delete('g3');                                    // table state dropped while a connection was still open
  const fresh = fakeRes();
  hub.subscribe('g3', { userId: 'b', role: 'gm' }, fresh);
  old.emit('close');
  assert.equal(hub.games.get('g3').size, 1, 'the new connection is still registered');
  hub.close();
});

// ---- over a real connection ----

test('connecting and disconnecting live streams over and over leaves nothing behind', async () => {
  const t = await startApp();
  try {
    const T = await makeTable(t);
    const count = () => { let n = 0; for (const set of t.app.hub.games.values()) n += set.size; return n; };
    assert.equal(count(), 0);
    for (let round = 0; round < 6; round++) {
      const open = [];
      for (let i = 0; i < 8; i++) open.push(await openSse(T.ps[i % 2].c, `${T.base}/events`));
      assert.ok(await until(() => open.every((s) => s.of('hello').length === 1), 4000), 'every stream said hello');
      assert.ok(count() > 0 && count() <= 8, `connected: ${count()}`);
      for (const s of open) s.abort();
      assert.ok(await until(() => count() === 0, 4000), `streams left behind: ${count()}`);
    }
    assert.equal(t.app.hub.games.size, 0, 'every table with nobody watching is forgotten');
    const handles = process._getActiveHandles().filter((h) => h && h.constructor && h.constructor.name === 'Socket' && !h.destroyed && h.remotePort === t.app.port).length;
    assert.ok(handles <= 2, `${handles} sockets of the server are still open`);
  } finally { await t.stop(); }
});
