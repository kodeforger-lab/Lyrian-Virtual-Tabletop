// v0.3.10: an image block's frame width and the picture's position and zoom inside it are part of the page draft.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.js';

let t; let admin;
before(async () => { t = await startApp(); admin = t.client(); await admin.signIn('Mara'); });
after(async () => { await t.stop(); });

test('an image block keeps its width, shape, focal point and zoom; values out of range and unknown fields are refused', async () => {
  const live = (await admin.get('/api/pages/help')).body.doc;
  const put = (block) => admin.put('/api/pages/help/draft', { doc: { blocks: [{ id: 'b1', t: 'image', ...block }], tiles: live.tiles || [], sections: live.sections || [], layout: live.layout || {} } });
  const ok = await put({ ratio: '1600/731', w: 65, x: 12.5, y: 80, z: 140, alt: 'A view' });
  assert.equal(ok.status, 200, ok.text);
  const b = (await admin.get('/api/pages/help/draft')).body.draft.doc.blocks[0];
  assert.deepEqual([b.ratio, b.w, b.x, b.y, b.z], ['1600/731', 65, 12.5, 80, 140]);
  const rev = ok.body.draft.rev; let n = 0;
  for (const bad of [{ w: 19 }, { w: 101 }, { w: 50.5 }, { x: -1 }, { y: 101 }, { z: 99 }, { z: 401 }, { ratio: '16/0' }, { ratio: '16:9' }, { ratio: 'auto' }, { ratio: '1/1;background:url(x)' }, { scale: 2 }]) {
    const r = await admin.put('/api/pages/help/draft', { baseRev: rev + n, doc: { blocks: [{ id: 'b1', t: 'image', ...bad }], tiles: live.tiles || [], sections: live.sections || [], layout: live.layout || {} } });
    assert.equal(r.status, 400, JSON.stringify(bad)); if (r.status === 200) n += 1;
  }
  // The older fixed shapes still work, and a block with none of the new fields is unchanged.
  assert.equal((await admin.put('/api/pages/help/draft', { baseRev: rev, doc: { blocks: [{ id: 'b1', t: 'image', ratio: '16/9' }], tiles: live.tiles || [], sections: live.sections || [], layout: live.layout || {} } })).status, 200);
  const user = t.client(); await user.signIn('Plainuser');
  assert.ok([401, 403].includes((await user.put('/api/pages/help/draft', { doc: { blocks: [], tiles: [], sections: [], layout: {} } })).status), 'only an admin edits a page');
  await admin.del('/api/pages/help/draft');
});
