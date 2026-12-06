// Animated scene backgrounds (v0.3.11): a GM can put a GIF or an MP4 on a scene's background layer. Both are stored as uploaded,
// may be up to 20 MB, and an MP4 must be in a format browsers play. Videos are served in byte ranges. The world map takes stills only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startApp, makeTable, PNG_1x1 } from './helpers.js';

const fx = (n) => fs.readFileSync(new URL(`../fixtures/${n}`, import.meta.url));
const MP4 = fx('bg-h264.mp4'), HEVC = fx('bg-h265.mp4'), GIF = fx('bg-anim.gif');
let t; let T;
before(async () => { t = await startApp(); T = await makeTable(t); });
after(async () => { await t.stop(); });

test('an H.264 MP4 uploads as a map and becomes a video background that players see', async () => {
  const up = await T.gm.upload('map', MP4, 'video/mp4');
  assert.equal(up.status, 200, up.text);
  assert.deepEqual([up.body.asset.contentType, up.body.asset.w, up.body.asset.h], ['video/mp4', 320, 200]);
  const p = await T.gm.patch(`${T.base}/scenes/${T.sid}`, { bgAssetId: up.body.asset.id });
  assert.equal(p.status, 200, p.text); assert.equal(p.body.scene.bgType, 'video');
  const seen = (await T.ps[0].c.get(T.base)).body.scenes.find((s) => s.id === T.sid);
  assert.equal(seen.bgType, 'video'); assert.equal(seen.bgUrl, `/api/assets/${up.body.asset.id}`);
  // A browser labels an .m4v file video/x-m4v; it is the same thing.
  assert.equal((await T.gm.upload('map', MP4, 'video/x-m4v')).status, 200);
});

test('a GIF is a gif background, and an animated map may be bigger than a still one', async () => {
  const up = await T.gm.upload('map', GIF, 'image/gif');
  assert.equal(up.status, 200, up.text);
  assert.equal((await T.gm.patch(`${T.base}/scenes/${T.sid}`, { bgAssetId: up.body.asset.id })).body.scene.bgType, 'gif');
  const pad = (head, n) => Buffer.concat([head, Buffer.alloc(n - head.length)]);
  assert.equal((await T.gm.upload('map', pad(GIF, 8 * 1024 * 1024), 'image/gif')).status, 200, 'an 8 MB GIF fits under 20 MB');
  assert.equal((await T.gm.upload('map', pad(PNG_1x1, 25 * 1024 * 1024), 'image/png')).status, 413, 'a still picture has room for 4K (24 MB) and no more');
  assert.equal((await T.gm.upload('map', pad(GIF, 21 * 1024 * 1024), 'image/gif')).status, 413, 'nothing over 20 MB');
  assert.equal((await T.gm.patch(`${T.base}/scenes/${T.sid}`, { bgAssetId: null })).body.scene.bgType, null);
});

test('an MP4 the browsers cannot play, or an MP4 anywhere but a map, is refused', async () => {
  const hevc = await T.gm.upload('map', HEVC, 'video/mp4');
  assert.equal(hevc.status, 415); assert.match(hevc.body.error.message, /hvc1.*H\.264/);
  for (const purpose of ['token', 'portrait', 'banner', 'handout']) assert.equal((await T.gm.upload(purpose, MP4, 'video/mp4')).status, 415, purpose);
  assert.equal((await T.gm.upload('map', Buffer.from('not a video at all, just words'), 'video/mp4')).status, 415);
  assert.equal((await T.gm.upload('map', MP4, 'image/png')).status, 415, 'the declared type must match');
});

test('videos are served in byte ranges', async () => {
  const id = (await T.gm.upload('map', MP4, 'video/mp4')).body.asset.id, url = `/api/assets/${id}`;
  const whole = await T.ps[0].c.get(url);
  assert.equal(whole.status, 200); assert.equal(whole.headers.get('accept-ranges'), 'bytes'); assert.equal(+whole.headers.get('content-length'), MP4.length);
  const res = await fetch(t.base + url, { headers: { range: 'bytes=0-99' } });
  assert.equal(res.status, 206); assert.equal(res.headers.get('content-range'), `bytes 0-99/${MP4.length}`);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), MP4.subarray(0, 100));
  const tail = await fetch(t.base + url, { headers: { range: 'bytes=-16' } });
  assert.equal(tail.status, 206); assert.deepEqual(Buffer.from(await tail.arrayBuffer()), MP4.subarray(MP4.length - 16));
  const open = await fetch(t.base + url, { headers: { range: `bytes=${MP4.length - 10}-` } });
  assert.equal(open.status, 206); assert.equal((await open.arrayBuffer()).byteLength, 10);
  assert.equal((await fetch(t.base + url, { headers: { range: `bytes=${MP4.length}-` } })).status, 416);
});

test('the world map refuses a video', async () => {
  const admin = t.client(); await admin.signIn('Mara');
  const id = (await admin.upload('map', MP4, 'video/mp4')).body.asset.id;
  const r = await admin.patch('/api/staff/world-map', { bgAssetId: id });
  assert.equal(r.status, 400); assert.match(r.text, /still picture/);
});
