// Official art (owner decision 2026-11-23): the app shows art saved on this computer by scripts/fetch-official-art.mjs.
// These tests use stand-in files; nothing here touches the network.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp } from './helpers.js';
import { collectArt, isWebp, artRel, alignOf, retryAfterMs, ART_HOST_PREFIX } from '../../scripts/fetch-official-art.mjs';
import { versionsAvailable } from '../../server/data/official.js';

// A real 1x1 webp, so the stand-in is a genuine image file.
const WEBP = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64');
const ID = '1e259654-b060-4062-a134-51b5cae21bb1';
const ID2 = '0d45401a-6db2-4a99-8d1f-b8b3e917ee33';
let t; let g; let art;
before(async () => { t = await startApp(); g = t.client(); art = path.join(t.dir, 'public', 'art', 'official'); });
after(async () => { await t.stop(); });

test('before the script has run, the art route answers 200 with installed:false', async () => {
  const r = await g.get('/api/official/art');
  assert.equal(r.status, 200);
  assert.equal(r.body.installed, false);
  assert.equal(r.body.count, 0);
  assert.deepEqual(r.body.art, {});
});

test('saved art is listed by name and served as a same-origin image; bad entries are dropped', async () => {
  fs.mkdirSync(path.join(art, 'class'), { recursive: true });
  fs.writeFileSync(path.join(art, 'class', `${ID}-sm.webp`), WEBP);
  fs.writeFileSync(path.join(art, 'class', `${ID}-lg.webp`), WEBP);
  fs.writeFileSync(path.join(art, 'index.json'), JSON.stringify({
    rulesVersion: '0.13.3',
    art: {
      class: {
        'Acolyte ': { align: 'top', sm: `class/${ID}-sm.webp`, lg: `class/${ID}-lg.webp` },
        traversal: { sm: '../../../secret.txt' },
        elsewhere: { sm: `item/${ID}-sm.webp` },
        missing: { sm: `class/${ID2}-sm.webp` },
        weird: { sm: `class/${ID}-sm.webp.exe`, lg: 'https://example.com/x.webp' },
        notAnObject: 7,
      },
      secrets: { x: { sm: `class/${ID}-sm.webp` } },
    },
  }));
  const r = await g.get('/api/official/art');
  assert.equal(r.status, 200);
  assert.equal(r.body.installed, true);
  assert.equal(r.body.count, 1, 'only the one valid entry survives');
  assert.deepEqual(r.body.art, { class: { acolyte: { align: 'top', sm: `/art/official/class/${ID}-sm.webp`, lg: `/art/official/class/${ID}-lg.webp` } } });
  const img = await fetch(t.base + r.body.art.class.acolyte.sm);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/webp');
  assert.ok(isWebp(Buffer.from(await img.arrayBuffer())));
});

test('the fetch script reads the copied data: every picture is on the official asset folder', () => {
  const v = versionsAvailable().pop();
  const { art: list, skipped } = collectArt(path.join(path.dirname(new URL('../../server/data/official/x', import.meta.url).pathname), v));
  assert.equal(list.length, 529);
  assert.deepEqual(skipped, []);
  assert.deepEqual([...new Set(list.map((a) => a.kind))].sort(), ['ancestry', 'class', 'item', 'monster', 'race']);
  assert.ok(list.every((a) => a.sm && a.lg && !a.sm.includes('/') && !a.lg.includes('/')), 'plain file names, small and large');
  assert.ok(list.every((a) => ['top', 'center', 'bottom'].includes(a.align)));
  assert.equal(artRel('class', ID, 'sm'), `class/${ID}-sm.webp`);
  assert.equal(alignOf('middle'), 'center'); assert.equal(alignOf(null), 'center'); assert.equal(alignOf('bottom'), 'bottom');
});

test('the fetch script refuses anything that is not on the official asset folder or is not a webp', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'art-'));
  fs.mkdirSync(path.join(dir, 'clean'));
  const rec = (over) => [{ indexId: ID, name: 'Thing ', imageAlignment: 'top', imageSmUrl: ART_HOST_PREFIX + 'ok.sm.webp', imageLgUrl: ART_HOST_PREFIX + 'ok.lg.webp', ...over }];
  const files = { class_details: rec({ imageSmUrl: 'https://evil.example/ttrpg/assets/x.webp', imageLgUrl: ART_HOST_PREFIX + '../up.webp' }), item_details: rec({ imageLgUrl: ART_HOST_PREFIX + 'sub/dir.webp' }), monster_details: rec({ indexId: 'not-a-uuid' }), primary_race_details: [], ancestry_details: rec({}) };
  for (const [n, rows] of Object.entries(files)) fs.writeFileSync(path.join(dir, 'clean', n + '.json'), JSON.stringify(rows));
  const { art: list, skipped } = collectArt(dir);
  assert.deepEqual(list.map((a) => [a.kind, a.sm || null, a.lg || null]), [['item', 'ok.sm.webp', null], ['ancestry', 'ok.sm.webp', 'ok.lg.webp']]);
  assert.equal(skipped.length, 4, "evil host, parent folder, sub folder, bad id");
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(isWebp(WEBP), true);
  assert.equal(isWebp(Buffer.from('<html>not an image</html>')), false);
});

// The real download path, run against a stand-in network in a copy of the app's folder layout. What it writes must be accepted by the server.
import { main as fetchArt } from '../../scripts/fetch-official-art.mjs';
import { artIndex } from '../../server/data/official.js';

function stubNetwork({ failFor = () => false, type = 'image/webp', body = WEBP } = {}) {
  const asked = [];
  const fn = async (url) => {
    asked.push(url);
    if (failFor(url)) return new Response('nope', { status: 503 });
    return new Response(body, { status: 200, headers: { 'content-type': type } });
  };
  fn.asked = asked; return fn;
}
function appCopy() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'art-root-'));
  const v = versionsAvailable().pop();
  fs.cpSync(new URL('../../server/data/official/' + v, import.meta.url).pathname, path.join(root, 'server', 'data', 'official', v), { recursive: true });
  return root;
}

test('the download saves every picture, asks only the official asset folder, and writes an index the server accepts', async () => {
  const root = appCopy(); const net = stubNetwork();
  const code = await fetchArt(['--sizes', 'sm,lg'], { root, fetch: net, quiet: true, pause: 0 });
  assert.equal(code, 0);
  assert.equal(net.asked.length, 1058);
  assert.ok(net.asked.every((u) => u.startsWith(ART_HOST_PREFIX) && !u.slice(ART_HOST_PREFIX.length).includes('/')), 'every request is a plain file name on the official asset folder');
  assert.ok(net.asked.some((u) => u.includes('%20')), 'file names with spaces are sent encoded');
  const served = artIndex(path.join(root, 'public'));
  assert.equal(served.installed, true);
  assert.equal(served.count, 529, 'the server accepts every entry the script wrote');
  for (const kind of ['class', 'item', 'monster', 'race', 'ancestry']) assert.ok(Object.keys(served.art[kind]).length > 0, kind);
  assert.ok(Object.values(served.art.class).every((a) => a.sm && a.lg && ['top', 'center', 'bottom'].includes(a.align)));
  assert.equal(fs.readdirSync(path.join(root, 'public', 'art', 'official', 'class')).filter((f) => f.endsWith('.part')).length, 0, 'no half-written files');
  // run again: nothing is asked for twice
  const again = stubNetwork();
  assert.equal(await fetchArt([], { root, fetch: again, quiet: true, pause: 0 }), 0);
  assert.equal(again.asked.length, 0);
  fs.rmSync(root, { recursive: true, force: true });
});

test('a failed, wrong-type or non-webp download is never saved, and the index lists only what is really there', async () => {
  const root = appCopy();
  const bad = (u) => u.includes('a');                       // fails for many names
  assert.equal(await fetchArt(['--sizes', 'sm'], { root, fetch: stubNetwork({ failFor: bad }), quiet: true, pause: 0 }), 1);
  const idx = JSON.parse(fs.readFileSync(path.join(root, 'public', 'art', 'official', 'index.json'), 'utf8'));
  const listed = Object.values(idx.art).reduce((n, k) => n + Object.keys(k).length, 0);
  const files = ['class', 'item', 'monster', 'race', 'ancestry'].flatMap((k) => { try { return fs.readdirSync(path.join(root, 'public', 'art', 'official', k)); } catch { return []; } });
  assert.equal(listed, files.length, 'index and files agree');
  assert.ok(listed < 529);
  fs.rmSync(root, { recursive: true, force: true });

  for (const [type, body] of [['text/html', WEBP], ['image/webp', Buffer.from('<html>not an image at all</html>')]]) {
    const r2 = appCopy();
    assert.equal(await fetchArt(['--sizes', 'sm'], { root: r2, fetch: stubNetwork({ type, body }), quiet: true, pause: 0 }), 1);
    const dir = path.join(r2, 'public', 'art', 'official');
    const saved = ['class', 'item', 'monster', 'race', 'ancestry'].flatMap((k) => { try { return fs.readdirSync(path.join(dir, k)); } catch { return []; } });
    assert.equal(saved.length, 0, `nothing saved for ${type}`);
    assert.equal(artIndex(path.join(r2, 'public')).installed, false);
    fs.rmSync(r2, { recursive: true, force: true });
  }
});

test('the download stops early when the network keeps failing', async () => {
  const root = appCopy(); const net = stubNetwork({ failFor: () => true });
  assert.equal(await fetchArt([], { root, fetch: net, quiet: true, pause: 0 }), 1);
  assert.ok(net.asked.length < 100 * 3 + 12, 'gave up after a run of failures instead of asking for all 1,058 files');
  fs.rmSync(root, { recursive: true, force: true });
});

test('"slow down" replies are honoured: Retry-After is read, capped at a minute, and every worker waits', async () => {
  assert.equal(retryAfterMs('2'), 2000);
  assert.equal(retryAfterMs('999'), 60000, 'capped at one minute');
  assert.equal(retryAfterMs(''), undefined);
  assert.equal(retryAfterMs(null), undefined);
  assert.equal(retryAfterMs('soon'), undefined);
  const now = Date.parse('2026-11-23T12:00:00Z');
  assert.equal(retryAfterMs('Mon, 23 Nov 2026 12:00:03 GMT', now), 3000);
  assert.equal(retryAfterMs('Mon, 23 Nov 2026 11:00:00 GMT', now), 0, 'a date in the past means no wait');

  const root = appCopy(); let first = true; const times = [];
  const net = async (url) => {
    times.push(Date.now());
    if (first) { first = false; return new Response('slow down', { status: 429, headers: { 'retry-after': '1' } }); }
    return new Response(WEBP, { status: 200, headers: { 'content-type': 'image/webp' } });
  };
  const t0 = Date.now();
  const code = await fetchArt(['--sizes', 'sm'], { root, fetch: net, quiet: true, pause: 0 });
  assert.equal(code, 0, 'nothing is lost: the refused request is retried');
  assert.ok(Date.now() - t0 >= 900, 'waited about a second after the 429');
  // the four workers' first requests go out together; after the 429 nobody asks again until the wait is over
  assert.ok(times.filter((t) => t - times[0] < 900).length <= 4, 'no worker asked again before the wait was over');
  fs.rmSync(root, { recursive: true, force: true });
});
