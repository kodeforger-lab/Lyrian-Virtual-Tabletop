// Pages, scripts and styles are revalidated every time, so an update is never shown as a mix of old and new files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startApp } from './helpers.js';

test('scripts and styles are revalidated: 304 when unchanged, the new file as soon as it changes', async () => {
  const t = await startApp();
  try {
    const pub = path.join(t.dir, 'public');
    fs.writeFileSync(path.join(pub, 'mod.js'), 'export const v = 1;');
    fs.writeFileSync(path.join(pub, 'a.css'), 'body{margin:0}');
    fs.writeFileSync(path.join(pub, 'pic.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    for (const f of ['/mod.js', '/a.css', '/']) {
      const r = await fetch(t.base + f);
      assert.equal(r.status, 200);
      assert.equal(r.headers.get('cache-control'), 'no-cache', f);
      assert.ok(r.headers.get('etag'), f);
    }
    assert.match((await fetch(t.base + '/pic.png')).headers.get('cache-control'), /max-age=300/, 'pictures may be kept briefly');
    const first = await fetch(t.base + '/mod.js');
    const etag = first.headers.get('etag');
    assert.equal((await fetch(t.base + '/mod.js', { headers: { 'if-none-match': etag } })).status, 304);
    assert.equal((await fetch(t.base + '/mod.js', { headers: { 'if-none-match': `W/${etag}` } })).status, 304, 'a weak validator matches too');
    assert.equal((await fetch(t.base + '/mod.js', { headers: { 'if-none-match': `"other", ${etag}` } })).status, 304, 'a list of validators matches');
    // an update: different size and time, same name
    fs.writeFileSync(path.join(pub, 'mod.js'), 'export const v = 2; // updated');
    const later = new Date(Date.now() + 5000); fs.utimesSync(path.join(pub, 'mod.js'), later, later);
    const after = await fetch(t.base + '/mod.js', { headers: { 'if-none-match': etag } });
    assert.equal(after.status, 200, 'the old validator no longer matches');
    assert.match(await after.text(), /v = 2/);
    assert.notEqual(after.headers.get('etag'), etag);
  } finally { await t.stop(); }
});

test('a backslash or null byte in a file address is never served (on Windows a backslash is a folder separator)', async () => {
  const t = await startApp();
  try {
    const pub = path.join(t.dir, 'public');
    fs.writeFileSync(path.join(pub, 'ok.txt'), 'fine');
    // Linux allows a backslash inside a file name; Windows would read it as a folder step. Either way it must not be served.
    fs.writeFileSync(path.join(pub, 'a\\b.txt'), 'odd name');
    fs.mkdirSync(path.join(pub, '.hidden'));
    fs.writeFileSync(path.join(pub, '.hidden', 'x.txt'), 'hidden');
    assert.equal((await fetch(t.base + '/ok.txt')).status, 200);
    for (const p of ['/a%5Cb.txt', '/%5C.hidden%5Cx.txt', '/.hidden/x.txt', '/ok.txt%00.png', '/%5C..%5Cpackage.json']) {
      const r = await fetch(t.base + p);
      assert.equal(r.status, 404, p);
      assert.doesNotMatch(await r.text(), /odd name|hidden|"name"/, p);
    }
  } finally { await t.stop(); }
});
